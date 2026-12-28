import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { searchSchema } from '../../src/editor/api-search.js';
import { readClipboardFragment } from '../../src/clipboard/index.js';
import type { Schema } from '../../src/model/types.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M6b T-055 공개 API ① (design.md §8.1, REQ-ENG-021): copySelection·paste, search·focusElement, listFormats·serialize.

function mount(schema: Schema = keyboardSchema(), extra: Partial<InternalCreateErdOptions> = {}) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
    ...extra,
  } as InternalCreateErdOptions);
  host.flush();
  return { host, editor, internals: internals as EditorInternals };
}

/** 화면 중심(월드) */
const centerOf = (v: { x: number; y: number; zoom: number }) => ({
  x: v.x + 640 / 2 / v.zoom,
  y: v.y + 400 / 2 / v.zoom,
});

describe('copySelection·paste', () => {
  it('copySelection은 선택의 SPEC-CORE-001 클립보드 조각 { text, json }을 돌려주고 시스템 클립보드는 쓰지 않는다', () => {
    const { host, editor, internals } = mount();
    expect(editor.copySelection()).toBeNull();
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    const copied = editor.copySelection();
    expect(copied?.text.startsWith('erd 1\n')).toBe(true);
    const read = readClipboardFragment(copied?.json ?? '');
    expect(read.ok && read.fragment.schema.tables.map((t) => t.physicalName)).toEqual(['t1']);
    // copy 이벤트를 받지 않았고 이벤트 리스너도 부르지 않았다(시스템 클립보드 없음)
    expect(host.elements().length).toBe(0);
  });

  it('paste(text, at)은 at(월드)에 조각을 붙이고 새 테이블 ID를 돌려준다. 같은 조각을 같은 곳에 다시 붙이면 (+20, +20)', () => {
    const { editor, internals } = mount();
    internals.interaction.selection.replace([{ kind: 'table', id: 'T3' }]);
    const copied = editor.copySelection();
    if (!copied) throw new Error('no copy');
    const first = editor.paste(copied.text, { x: 1000, y: 500 });
    expect(first).toMatchObject({ ok: true });
    if (!first.ok) return;
    const t = internals.store.getSchema().tables.find((x) => x.id === first.tableIds[0]);
    expect(t?.position).toEqual({ x: 1000, y: 500 });
    const second = editor.paste(copied.text, { x: 1000, y: 500 });
    if (!second.ok) throw new Error('second paste failed');
    const t2 = internals.store.getSchema().tables.find((x) => x.id === second.tableIds[0]);
    expect(t2?.position).toEqual({ x: 1020, y: 520 });
    // 붙인 테이블을 선택하지는 않는다(사용자 붙여넣기와 같음)
    expect(editor.getSelection()).toEqual(['T3']);
  });

  it('at이 없으면 화면 가운데(월드)에 붙인다', () => {
    const { editor, internals } = mount();
    editor.setViewport({ x: 100, y: 200, zoom: 2 });
    internals.interaction.selection.replace([{ kind: 'table', id: 'T3' }]);
    const copied = editor.copySelection();
    const result = editor.paste(copied?.text ?? '');
    if (!result.ok) throw new Error('paste failed');
    const t = internals.store.getSchema().tables.find((x) => x.id === result.tableIds[0]);
    expect(t?.position).toEqual(centerOf(editor.getViewport()));
  });

  it('읽을 수 없는 텍스트는 이유를 돌려주고 캔버스에 문구를 띄우지 않으며 모델을 바꾸지 않는다', () => {
    const { host, editor, internals } = mount();
    const before = internals.store.getSchema();
    const result = editor.paste('not an erd text', { x: 0, y: 0 });
    expect(result).toMatchObject({ ok: false, reason: { code: 'PARSE_ERROR' } });
    expect(host.elements().filter((e) => e.attributes.has('data-erd-rejection'))).toHaveLength(0);
    expect(internals.store.getSchema()).toBe(before);
  });

  it('읽기 전용에서도 호스트 호출 paste는 실행된다(execute와 같음, REQ-ENG-016은 사용자 입력만 막는다)', () => {
    const { editor, internals } = mount(keyboardSchema(), { readOnly: true });
    internals.interaction.selection.replace([{ kind: 'table', id: 'T3' }]);
    const copied = editor.copySelection();
    expect(editor.paste(copied?.text ?? '', { x: 0, y: 900 }).ok).toBe(true);
    expect(internals.store.getSchema().tables).toHaveLength(4);
  });
});

describe('search', () => {
  it('논리명·물리명 모두로(대소문자 무시, 부분 일치) 테이블과 컬럼을 모델 순서로 찾는다', () => {
    const { editor } = mount();
    expect(editor.search('주문').map((r) => r.id)).toEqual(['T1']);
    expect(editor.search('T2').map((r) => r.id)).toEqual(['T2']);
    expect(editor.search('id').map((r) => `${r.kind}:${r.id}`)).toEqual([
      'column:c1',
      'column:c3',
      'column:T2.id',
      'column:T2.t1_id',
      'column:T3.id',
    ]);
    expect(editor.search('MEMO')).toEqual([
      { kind: 'column', id: 'c2', tableId: 'T1', physicalName: 'memo' },
    ]);
    expect(editor.search('고객')[0]).toEqual({
      kind: 'table',
      id: 'T3',
      tableId: 'T3',
      physicalName: 't3',
      logicalName: '고객',
    });
  });

  it('빈 질의는 결과 없음, 주제 영역 필터로 숨긴 테이블과 그 컬럼은 찾지 않는다', () => {
    const schema: Schema = {
      ...keyboardSchema(),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['T1'] }],
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    };
    expect(searchSchema(schema, '   ')).toEqual([]);
    expect(searchSchema(schema, 'id').map((r) => r.id)).toEqual(['c1', 'c3']);
    expect(searchSchema(schema, 't3').map((r) => r.id)).toEqual(['c3']);
  });
});

describe('focusElement', () => {
  // SPEC-VIEW-001 M5(DV9, design.md §7.4): focusElement는 키보드 초점도 그 요소로 옮긴다 — 마지막 단정을 T2 → T3로 고쳤다
  it('테이블을 단독 선택하고 그 테이블 중심을 화면 중심으로 옮긴다(배율 그대로, 키보드 초점도 그 테이블로)', () => {
    const { editor, internals } = mount();
    editor.setViewport({ x: 5000, y: 5000, zoom: 1.5 });
    editor.setFocus('T2');
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    expect(editor.focusElement('T3')).toBe(true);
    expect(editor.getSelection()).toEqual(['T3']);
    const v = editor.getViewport();
    expect(v.zoom).toBe(1.5);
    const r = internals.renderData.tables.rect(internals.renderData.tables.indexOf('T3'));
    const c = centerOf(v);
    expect(Math.abs(c.x - (r.x + r.w / 2))).toBeLessThan(1e-6);
    expect(Math.abs(c.y - (r.y + r.h / 2))).toBeLessThan(1e-6);
    expect(editor.getFocus()?.id).toBe('T3');
  });

  it('focusElement는 키보드 포커스도 옮긴다(AC-VIEW-023): 테이블·컬럼·관계, focuschange 한 번, 같은 값이면 없음', () => {
    const { editor, internals } = mount();
    editor.setViewport({ x: 0, y: 0, zoom: 1.5 });
    editor.setFocus('T2');
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    const events: unknown[] = [];
    editor.on('focuschange', (f) => events.push(f));
    expect(editor.focusElement('T3')).toBe(true);
    expect(editor.getFocus()).toEqual({ kind: 'table', id: 'T3', level: 'table', tableId: null });
    expect(events).toHaveLength(1);
    // (5) 같은 값으로 한 번 더: 알림 없음
    expect(editor.focusElement('T3')).toBe(true);
    expect(events).toHaveLength(1);
    // (3) 컬럼
    expect(editor.focusElement('c2')).toBe(true);
    expect(editor.getFocus()).toMatchObject({
      kind: 'column',
      id: 'c2',
      level: 'inner',
      tableId: 'T1',
    });
    // (4) 관계 r1(T1 → T2): 자식 테이블
    expect(editor.focusElement('r1')).toBe(true);
    expect(editor.getFocus()).toMatchObject({
      kind: 'relationship',
      id: 'r1',
      level: 'inner',
      tableId: 'T2',
    });
    expect(events).toHaveLength(3);
    expect(editor.getViewport().zoom).toBe(1.5);
  });

  it('컬럼은 그 컬럼만 선택하고 소속 테이블 중심으로, 관계는 그 관계만 선택하고 자식 테이블 중심으로 옮긴다', () => {
    const { editor, internals } = mount();
    const center = (id: string) => {
      const r = internals.renderData.tables.rect(internals.renderData.tables.indexOf(id));
      return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    };
    expect(editor.focusElement('T2.t1_id')).toBe(true);
    expect(editor.getSelection()).toEqual(['T2.t1_id']);
    expect(centerOf(editor.getViewport())).toEqual(center('T2'));
    // r2: T3(부모) → T1(자식)
    expect(editor.focusElement('r2')).toBe(true);
    expect(editor.getSelection()).toEqual(['r2']);
    expect(centerOf(editor.getViewport())).toEqual(center('T1'));
  });

  it('없는 ID·숨긴 테이블의 요소는 false를 돌려주고 선택·화면을 바꾸지 않는다', () => {
    const { editor, internals } = mount({
      ...keyboardSchema(),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['T1'] }],
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    internals.interaction.selection.replace([{ kind: 'table', id: 'T1' }]);
    const before = editor.getViewport();
    expect(editor.focusElement('nope')).toBe(false);
    expect(editor.focusElement('T3')).toBe(false);
    expect(editor.getSelection()).toEqual(['T1']);
    expect(editor.getViewport()).toEqual(before);
  });
});

describe('listFormats·serialize', () => {
  it('기본 형식 json·erd를 등록 순서로 돌려주고, serialize는 지금 모델을 그 형식으로 쓴다', () => {
    const { editor, internals } = mount();
    expect(editor.listFormats()).toEqual(['json', 'erd']);
    const list = editor.listFormats();
    list.push('x');
    expect(editor.listFormats()).toEqual(['json', 'erd']);
    expect(editor.serialize('erd').startsWith('erd 1\n')).toBe(true);
    expect(JSON.parse(editor.serialize('json')).tables).toHaveLength(3);
    editor.execute({ type: 'removeTable', tableId: 'T3' });
    expect(JSON.parse(editor.serialize('json')).tables).toHaveLength(2);
    expect(internals.store.getSchema().tables).toHaveLength(2);
    expect(() => editor.serialize('xml')).toThrow(/not registered/);
  });
});
