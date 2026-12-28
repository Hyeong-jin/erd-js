import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { serializeErd } from '../../src/formats/erd/index.js';
import { serializeJsonSchema } from '../../src/formats/json.js';
import type { ChangeEvent, Command } from '../../src/model/commands/types.js';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { movedBytesUpperBound } from '../../src/render/move.js';
import { yamlAdapter } from '../../src/yaml/index.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M6b T-054 외부 교체 (REQ-ENG-019, AC-ENG-019): load({ format, text })는 형식 등록부로 읽어 SPEC-CORE-001 외부 교체 경로
// (Store.setSchema)로 반영한다. 화면 상태와 아직 있는 요소의 선택을 지키고, 바뀐 요소의 렌더링 데이터만 다시 쓴다.

function mount(schema: Schema = keyboardSchema(), extra: Partial<InternalCreateErdOptions> = {}) {
  const host = createFakeDomHost();
  const recorder = createGLRecorder();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: recorder,
    onInternals: (value) => {
      internals = value;
    },
    ...extra,
  } as InternalCreateErdOptions);
  host.flush();
  return { host, editor, recorder, internals: internals as EditorInternals };
}

/** 컬럼 하나(T1.c2 타입)를 바꾸고 T3을 지우는 변경. 명령 경로와 같은 결과를 얻으려고 SPEC-CORE-001 명령으로 만든다 */
const CHANGE: Command = {
  type: 'batch',
  commands: [
    { type: 'updateColumn', tableId: 'T1', columnId: 'c2', set: { dataType: 'VARCHAR(80)' } },
    // T3은 관계 r2(T3 → T1)의 부모: 지우면 r2와 그 소유 FK 컬럼 T1.c3도 빠진다(SPEC-CORE-001 연쇄)
    { type: 'removeTable', tableId: 'T3' },
  ],
};

/** keyboardSchema에 CHANGE를 적용한 스키마(외부 교체로 넣을 새 스키마) */
function replaced(): Schema {
  const store = createStore(keyboardSchema());
  if (!store.execute(CHANGE).ok) throw new Error('change rejected');
  return store.getSchema();
}

describe('load — 외부 교체', () => {
  it('화면 상태를 그대로 두고, 선택에는 아직 있는 요소만 선택 순서대로 남는다', () => {
    const { editor, internals } = mount();
    editor.setViewport({ x: -37, y: 12, zoom: 1.7 });
    internals.interaction.selection.replace([
      { kind: 'table', id: 'T3' },
      { kind: 'table', id: 'T2' },
      { kind: 'column', id: 'c2', tableId: 'T1' },
    ]);
    const result = editor.load({ format: 'json', text: serializeJsonSchema(replaced()) });
    expect(result.ok).toBe(true);
    expect(editor.getViewport()).toEqual({ x: -37, y: 12, zoom: 1.7 });
    expect(editor.getSelection()).toEqual(['T2', 'c2']);
    expect(internals.store.getSchema().tables.map((t) => t.id)).toEqual(['T1', 'T2']);
  });

  it('erd 형식도 읽는다. 결과에 문법 오류·불러오기 검사 목록을 담는다', () => {
    const { editor, internals } = mount();
    const result = editor.load({ format: 'erd', text: serializeErd(replaced()) });
    expect(result).toMatchObject({ ok: true, changed: true, errors: [], findings: [] });
    expect(internals.store.getSchema().tables.map((t) => t.id)).toEqual(['T1', 'T2']);
  });

  it('erd 문법 오류가 있으면 읽을 수 있는 부분을 반영하고 오류의 줄 번호를 돌려준다', () => {
    const { editor, internals } = mount();
    const text = `${serializeErd(replaced())}???\n`;
    const result = editor.load({ format: 'erd', text });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0]?.line).toBeGreaterThan(1);
    expect(internals.store.getSchema().tables.map((t) => t.id)).toEqual(['T1', 'T2']);
  });

  it('등록되지 않은 형식·읽을 수 없는 텍스트는 예외 없이 이유를 돌려주고 모델을 바꾸지 않는다', () => {
    const { editor, internals } = mount();
    const before = internals.store.getSchema();
    const unknown = editor.load({ format: 'xml', text: '<a/>' });
    expect(unknown).toMatchObject({ ok: false, reason: { code: 'ADAPTER_NOT_REGISTERED' } });
    const broken = editor.load({ format: 'json', text: '{ not json' });
    expect(broken.ok).toBe(false);
    if (!broken.ok) expect(broken.reason.message.length).toBeGreaterThan(0);
    expect(internals.store.getSchema()).toBe(before);
  });

  it('같은 내용을 다시 넣으면 바뀐 것이 없다(changed false, 변경 알림·업로드 없음)', () => {
    const { host, editor, recorder } = mount();
    const events: ChangeEvent[] = [];
    editor.on('change', (e) => events.push(e));
    const frames = recorder.frames.length;
    const result = editor.load({ format: 'json', text: serializeJsonSchema(keyboardSchema()) });
    expect(result).toMatchObject({ ok: true, changed: false });
    host.flush();
    expect(events).toEqual([]);
    expect(recorder.frames.length).toBe(frames);
  });

  it('바뀐 요소만 다시 쓴다: 교체 프레임의 업로드는 바뀐 테이블과 빠진 테이블 몫(상한) 이하이고, 같은 변경을 명령으로 한 것과 같다', () => {
    // 비교 대상: 같은 변경을 명령 두 개(컬럼 수정, 테이블 삭제)로 한 에디터
    const viaCommands = mount();
    const viaLoad = mount();
    for (const m of [viaCommands, viaLoad]) {
      m.editor.setViewport({ x: -50, y: -50, zoom: 1 });
      // 화면 이동이 끝난 프레임(글리프 전체 다시 만들기)까지 그린다
      for (let k = 0; k < 3; k++) m.host.flush();
    }
    const bound =
      movedBytesUpperBound(viaLoad.internals.renderData, 'T1') +
      movedBytesUpperBound(viaLoad.internals.renderData, 'T3');
    viaCommands.editor.execute(CHANGE);
    viaCommands.host.flush();
    viaLoad.editor.load({ format: 'json', text: serializeJsonSchema(replaced()) });
    viaLoad.host.flush();
    const last = (m: ReturnType<typeof mount>) => m.recorder.frames[m.recorder.frames.length - 1];
    const load = last(viaLoad);
    const command = last(viaCommands);
    if (!load || !command) throw new Error('no frame');
    expect(load.uploadBytes).toBeGreaterThan(0);
    expect(load.uploadBytes).toBe(command.uploadBytes);
    expect(load.uploadsAfterFirstDraw).toBe(0);
    // 버퍼 업로드(상자·행·관계선·기호·글리프 인스턴스)는 바뀐 테이블 T1과 빠진 테이블 T3 몫의 상한 이하
    const buffers = load.calls
      .filter((c) => c.kind === 'upload' && c.name !== 'texSubImage2D')
      .reduce((sum, c) => sum + c.bytes, 0);
    expect(buffers).toBeLessThanOrEqual(bound);
    // 아틀라스 업로드는 바뀐 글자(새 타입 VARCHAR(80)에 처음 나온 글자)의 글리프뿐이다
    expect(load.glyphsGenerated.map((g) => g.char)).toEqual(['8']);
  });

  it('교체도 변경 알림(cause replace)을 한 번 낸다', () => {
    const { editor } = mount();
    const events: ChangeEvent[] = [];
    editor.on('change', (e) => events.push(e));
    editor.load({ format: 'json', text: serializeJsonSchema(replaced()) });
    expect(events).toHaveLength(1);
    expect(events[0]?.cause).toBe('replace');
    expect(events[0]?.tables.removed).toEqual(['T3']);
  });

  it('호스트가 등록한 형식(YAML)도 load·listFormats·serialize에 쓴다', () => {
    const { editor, internals } = mount(keyboardSchema(), { formats: [yamlAdapter] });
    expect(editor.listFormats()).toEqual(['json', 'erd', 'yaml']);
    const text = yamlAdapter.serialize(replaced());
    expect(editor.load({ format: 'yaml', text }).ok).toBe(true);
    expect(internals.store.getSchema().tables.map((t) => t.id)).toEqual(['T1', 'T2']);
    expect(editor.serialize('yaml')).toBe(yamlAdapter.serialize(internals.store.getSchema()));
    expect(yamlAdapter.parse(editor.serialize('yaml')).tables.map((t) => t.id)).toEqual([
      'T1',
      'T2',
    ]);
  });
});
