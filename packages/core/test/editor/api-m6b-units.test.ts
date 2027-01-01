import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { describeSelectionText, hoverInfo, nameRectWorld } from '../../src/editor/api-overlay.js';
import { createEditorFormats } from '../../src/editor/api-formats.js';
import { createEditorEvents } from '../../src/editor/events.js';
import { loadIntoStore } from '../../src/editor/replace.js';
import type { FormatAdapter } from '../../src/formats/registry.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { deviceRectOf } from '../../src/render/pipelines/overview.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { estimateTextWidth } from '../../src/render/table-size.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M6b 공개 API 보조 모듈의 경계(알림 묶음, 외부 교체 입력 검사, 오버레이 계산의 갈래, 축소 그림 영역 자르기).
// 동작은 api-m6·api-overlay·replace 시험에서 먼저 만들었고, 이 파일은 그 경계 갈래를 확인한다.

describe('알림 묶음(events.ts)', () => {
  it('모르는 이름·함수가 아닌 리스너는 무시하고, 알림 도중 끊어도 이번 알림은 시작할 때의 리스너가 받는다', () => {
    const events = createEditorEvents();
    expect(events.has('change')).toBe(false);
    events.on('nope' as never, () => undefined)();
    events.on('hover', 'x' as never)();
    events.emit('hover', null);
    const seen: string[] = [];
    let offB = (): void => {};
    events.on('hover', () => {
      seen.push('a');
      offB();
    });
    offB = events.on('hover', () => seen.push('b'));
    expect(events.has('hover')).toBe(true);
    events.emit('hover', null);
    events.emit('hover', null);
    expect(seen).toEqual(['a', 'b', 'a']);
  });

  it('dispose 뒤에는 연결도 알림도 없다', () => {
    const events = createEditorEvents();
    const seen: unknown[] = [];
    events.on('change', (e) => seen.push(e));
    events.dispose();
    events.on('change', (e) => seen.push(e));
    events.emit('change', {} as never);
    expect(seen).toEqual([]);
    expect(events.has('change')).toBe(false);
  });
});

describe('외부 교체 입력 검사(replace.ts)', () => {
  const thrower = (name: string, value: unknown): FormatAdapter => ({
    name,
    parse: () => {
      throw value;
    },
    serialize: () => '',
  });

  it('텍스트가 문자열이 아니면 INVALID_INPUT, 형식 이름이 문자열이 아니면 등록되지 않은 형식', () => {
    const store = createStore(keyboardSchema());
    const formats = createEditorFormats();
    expect(loadIntoStore(store, formats, { format: 'json', text: 1 as never })).toMatchObject({
      ok: false,
      reason: { code: 'INVALID_INPUT' },
    });
    expect(loadIntoStore(store, formats, { format: 3 as never, text: '{}' })).toMatchObject({
      ok: false,
      reason: { code: 'ADAPTER_NOT_REGISTERED' },
    });
    expect(loadIntoStore(store, formats, null as never).ok).toBe(false);
  });

  it('호스트 어댑터가 ErdError가 아닌 것을 던지면 LOAD_FAILED와 그 메시지(문자열이면 그대로)', () => {
    const store = createStore(keyboardSchema());
    const formats = createEditorFormats([
      thrower('bad', 'boom'),
      thrower('worse', new Error('kaput')),
    ]);
    expect(loadIntoStore(store, formats, { format: 'bad', text: '' })).toEqual({
      ok: false,
      reason: { code: 'LOAD_FAILED', message: 'boom' },
    });
    expect(loadIntoStore(store, formats, { format: 'worse', text: '' })).toEqual({
      ok: false,
      reason: { code: 'LOAD_FAILED', message: 'kaput' },
    });
  });
});

describe('오버레이 계산의 갈래(api-overlay.ts)', () => {
  const schema = (): Schema => {
    const s = keyboardSchema();
    return {
      ...s,
      tables: s.tables.map((t) =>
        t.id === 'T2'
          ? {
              ...t,
              collapsed: true,
              columns: t.columns.map((c) => ({ ...c, logicalName: `논리 ${c.physicalName}` })),
            }
          : t,
      ),
      subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['T1', 'T2'] }],
    };
  };

  it('이름 표시가 물리명이면 헤더는 물리명 폭, 둘 다면 컬럼 이름은 물리명 열 앞에서 끝난다', () => {
    const physical = createRenderData({
      ...schema(),
      view: { names: 'physical', notation: 'ie', visibleFields: ['type'] },
    });
    const header = nameRectWorld(physical, estimateTextWidth, 1, 'T1');
    expect(header?.w).toBeCloseTo(estimateTextWidth('t1', 13), 6);
    const both = createRenderData({
      ...schema(),
      view: { names: 'both', notation: 'ie', visibleFields: [] },
    });
    const i = both.tables.indexOf('T2');
    const layout = both.layoutAt(i);
    const r = nameRectWorld(both, estimateTextWidth, 1, 'T2.id');
    const box = both.tables.rect(i);
    expect(layout?.physicalX).not.toBeNull();
    expect((r?.x ?? 0) + (r?.w ?? 0)).toBeLessThanOrEqual(box.x + (layout?.physicalX ?? 0));
  });

  it('보이는 항목 열이 없으면 오른쪽 여백 절반까지, 중간 단계 헤더는 화면 9px 이상 크기', () => {
    const data = createRenderData({
      ...schema(),
      view: { names: 'logical', notation: 'ie', visibleFields: [] },
    });
    expect(nameRectWorld(data, estimateTextWidth, 1, 'c2')?.h).toBe(12);
    const middle = nameRectWorld(data, estimateTextWidth, 0.45, 'T1');
    expect((middle?.h ?? 0) * 0.45).toBeGreaterThanOrEqual(9);
  });

  it('주제 영역 필터로 숨긴 테이블, 접혀 보이지 않는 컬럼, 문자열이 아닌 ID는 null', () => {
    const data = createRenderData({
      ...schema(),
      view: { names: 'logical', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    expect(nameRectWorld(data, estimateTextWidth, 1, 'T3')).toBeNull();
    expect(nameRectWorld(data, estimateTextWidth, 1, 'T3.id')).toBeNull();
    expect(nameRectWorld(data, estimateTextWidth, 1, 'T2.t1_id')).toBeNull();
    expect(nameRectWorld(data, estimateTextWidth, 1, 'T2.id')).not.toBeNull();
    expect(nameRectWorld(data, estimateTextWidth, 1, 5 as never)).toBeNull();
  });

  it('마우스 올림 정보: 이름 없는 관계는 name이 없고, 논리명이 있는 컬럼은 logicalName을 준다', () => {
    const s = schema();
    expect(hoverInfo(s, 'r2')).not.toHaveProperty('name');
    expect(hoverInfo(s, 'T2.id')).toMatchObject({ logicalName: '논리 id', nullable: false });
    expect(hoverInfo(s, 7 as never)).toBeNull();
  });

  it('마우스 올림 정보: 관계의 부모·자식 이름은 캔버스 헤더의 앞 이름이다(이름 표시를 따른다)', () => {
    const s = schema();
    const rel = s.relationships[0] as (typeof s.relationships)[number];
    const table = (id: string) => s.tables.find((t) => t.id === id) as (typeof s.tables)[number];
    const [parent, child] = [table(rel.parentTableId), table(rel.childTableId)];
    parent.logicalName = '부모표';
    delete child.logicalName;
    const named = (names: 'logical' | 'physical') =>
      hoverInfo({ ...s, view: { names, notation: 'ie', visibleFields: [] } }, rel.id);
    expect(named('logical')).toMatchObject({
      parentName: '부모표',
      childName: child.physicalName,
    });
    expect(named('physical')).toMatchObject({
      parentName: parent.physicalName,
      childName: child.physicalName,
    });
  });

  it('선택 설명: 이름 있는 관계, NOT NULL 컬럼, 모델에 없는 요소 하나는 개수 문장', () => {
    const s: Schema = {
      ...keyboardSchema(),
      relationships: keyboardSchema().relationships.map((r) =>
        r.id === 'r1' ? { ...r, name: 'fk_ship' } : r,
      ),
      tables: keyboardSchema().tables.map((t) => (t.id === 'T3' ? { ...t, logicalName: '' } : t)),
    };
    expect(describeSelectionText(s, [{ kind: 'relationship', id: 'r1' }])).toBe(
      'fk_ship: 주문(t1) → 배송(t2) 관계, 비식별',
    );
    expect(describeSelectionText(s, [{ kind: 'column', id: 'c1', tableId: 'T1' }])).toBe(
      '주문(t1) 테이블의 id 컬럼, BIGINT, NOT NULL',
    );
    expect(describeSelectionText(s, [{ kind: 'table', id: 'T3' }])).toBe(
      't3 테이블, 컬럼 1개, 관계 1개',
    );
    expect(describeSelectionText(s, [{ kind: 'group', id: 'none' }])).toBe(
      '요소 1개 선택: 그룹 1개',
    );
    expect(describeSelectionText(s, [{ kind: 'column', id: 'x', tableId: 'T1' }])).toBe(
      '요소 1개 선택: 컬럼 1개',
    );
    expect(describeSelectionText(s, [{ kind: 'relationship', id: 'x' }])).toBe(
      '요소 1개 선택: 관계 1개',
    );
    expect(describeSelectionText(s, [{ kind: 'table', id: 'x' }])).toBe(
      '요소 1개 선택: 테이블 1개',
    );
  });
});

describe('축소 그림 영역(overview.ts)', () => {
  it('숫자가 아닌 값은 null, DPR을 곱해 반올림하고 왼쪽 아래 원점으로 바꾼다', () => {
    expect(deviceRectOf({ x: Number.NaN, y: 0, width: 10, height: 10 }, 1, 100, 100)).toBeNull();
    expect(deviceRectOf({ x: 10.2, y: 20.4, width: 30, height: 40 }, 2, 200, 200)).toEqual({
      x: 20,
      y: 200 - 121,
      width: 60,
      height: 80,
    });
  });

  it('테이블이 없으면 영역 바탕만 지우고 그리기 호출은 없다', () => {
    const host = createFakeDomHost();
    const recorder = createGLRecorder();
    let internals: EditorInternals | undefined;
    const editor = createErd(host.container, {
      fonts: { webFonts: [] },
      instrumentation: recorder,
      onInternals: (v: EditorInternals) => {
        internals = v;
      },
    } as InternalCreateErdOptions);
    host.flush();
    expect(internals?.store.getSchema().tables).toEqual([]);
    editor.drawOverview({ x: 0, y: 0, width: 100, height: 100 });
    host.flush();
    expect(recorder.frames.at(-1)?.drawCallsByPipeline.overview).toBeUndefined();
    expect(host.gl.calls('scissor').at(-1)?.args).toEqual([0, 300, 100, 100]);
    editor.release();
    editor.drawOverview({ x: 0, y: 0, width: 10, height: 10 });
  });
});

describe('WebGL2를 만들 수 없는 에디터의 M6b API(headless)', () => {
  it('형식·외부 교체·검색·붙여넣기·변경 알림은 동작하고, 화면이 필요한 항목은 빈 결과다', () => {
    const host = createFakeDomHost({ webgl2: false });
    const editor = createErd(host.container, { schema: keyboardSchema() });
    const changes: string[] = [];
    editor.on('change', (e) => changes.push(e.cause));
    expect(editor.on('hover', () => undefined)).toBeTypeOf('function');
    expect(editor.listFormats()).toEqual(['json', 'erd']);
    expect(editor.search('고객').map((r) => r.id)).toEqual(['T3']);
    expect(editor.copySelection()).toBeNull();
    expect(editor.focusElement('T1')).toBe(false);
    expect(editor.getNameRect('T1')).toBeNull();
    expect(editor.getHoverInfo('c2')).toMatchObject({ kind: 'column', dataType: 'VARCHAR(40)' });
    expect(editor.describeSelection()).toBe('선택 없음');
    editor.drawOverview({ x: 0, y: 0, width: 10, height: 10 });
    const store = createStore(keyboardSchema());
    store.execute({ type: 'removeTable', tableId: 'T2' });
    const text = editor.serialize('erd');
    expect(editor.load({ format: 'json', text: JSON.stringify(store.getSchema()) }).ok).toBe(true);
    expect(editor.serialize('erd')).not.toBe(text);
    const pasted = editor.paste(text);
    expect(pasted.ok).toBe(true);
    expect(changes).toEqual(['replace', 'command']);
    editor.release();
    editor.execute({ type: 'removeTable', tableId: 'T1' });
    expect(changes).toEqual(['replace', 'command']);
  });
});

describe('그룹 제목 이름 사각형', () => {
  const base = keyboardSchema();
  const schema: Schema = {
    ...base,
    groups: [{ id: 'g', name: '영역' }],
    tables: base.tables.map((t) => ({ ...t, groupId: 'g' })),
  };

  // SPEC-EDIT-001 DE14: 펼친 제목 탭 앞에 ▾ 자리를 두어 글자는 상자 왼쪽 30px에서 시작한다
  it('어느 배율에서나 화면에서 같은 자리·크기다(왼쪽 27px, 글자 13px). 상자 윗변 위 탭 안이다', () => {
    const data = createRenderData(schema);
    const box = data.groups.rect(data.groups.indexOf('g'));
    expect(nameRectWorld(data, estimateTextWidth, 1, 'g')).toMatchObject({
      x: box.x + 27,
      y: box.y - 19.5,
      h: 13,
    });
    for (const zoom of [0.4, 0.7, 2, 4]) {
      const name = nameRectWorld(data, estimateTextWidth, zoom, 'g');
      expect((name?.h ?? 0) * zoom).toBeCloseTo(13, 6);
      expect(((name?.x ?? 0) - box.x) * zoom).toBeCloseTo(27, 6);
    }
  });

  it('너무 멀어 제목을 그리지 않으면 null', () => {
    const data = createRenderData(schema);
    expect(nameRectWorld(data, estimateTextWidth, 0.05, 'g')).toBeNull();
  });
});
