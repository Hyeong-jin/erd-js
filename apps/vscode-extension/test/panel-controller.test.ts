// @vitest-environment happy-dom
// 웹뷰 패널 제어기 시험 (SPEC-VSCODE-001 AC-VSC-006 패널 부분, 009 단위 부분, 010, 011, 013 제어기 부분, design.md §2.5·§2.6·§2.9).
// 엔진은 ControllerEngine 가짜다. AC-VSC-011은 실제 core 어댑터(erd·json·yaml)로 읽고 쓰는 엔진 대역을 쓴다.
// 오류 띠·알림 띠 DOM(createDomView)은 happy-dom에서 확인한다.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFormatRegistry, loadSchema, type Schema } from '@erd-js/core/model';
import { yamlAdapter } from '@erd-js/core/yaml';
import { mermaidAdapter } from '@erd-js/mermaid';
import type { EngineTheme } from '@erd-js/vscode-common/theme';
import { describe, expect, it } from 'vitest';
import {
  CANONICAL_NOTICE,
  MERMAID_NOTICE,
  PanelController,
  UNSUPPORTED_MESSAGE,
  UNSUPPORTED_REOPEN_LABEL,
  YAML_COMMENT_NOTICE,
  createDomView,
  type ControllerEngine,
  type ControllerView,
  type EngineLoadIssue,
  type EngineLoadResult,
  type ViewportValue,
} from '../src/logic/panel-controller.ts';
import type { HostMessage, WebviewMessage } from '../src/logic/protocol.ts';
import { A0_ERD } from '../../../packages/core/test/support/area-schema.ts';

// ── 가짜 엔진 ─────────────────────────────────────────────────────────────────

interface FakeEngine extends ControllerEngine {
  readonly readOnly: boolean;
  /** 만들 때 받은 테마 */
  readonly theme: EngineTheme;
  /** setTheme 호출 기록 */
  readonly themeCalls: EngineTheme[];
  text: string;
  readonly loads: string[];
  /** load 입력 그대로(SPEC-AREA-001 §12.1: subjectAreaId 필드를 보려고 더함) */
  readonly loadInputs: { format: string; text: string; subjectAreaId?: string | null }[];
  /** 엔진 탭(SPEC-AREA-001 §12.1: 탭 읽기를 흉내 내려고 더함) */
  tab: string | null;
  getSubjectAreaId(): string | null;
  /** 탭을 바꾸고 cause 'view' 알림을 낸다(SPEC-AREA-001 §3.1) */
  setTab(id: string | null): void;
  readonly serializeFormats: string[];
  viewOptions: object;
  readonly viewportCalls: ViewportValue[];
  fitCalls: number;
  viewport: ViewportValue;
  released: boolean;
  userEdit(text: string, cause?: string): void;
  emitViewport(viewport: ViewportValue): void;
  /** 제어기가 구독하지 않는 알림(선택·초점) 흉내: 아무 리스너도 없어야 한다 */
  emitOther(name: string): void;
}

interface Rig {
  readonly controller: PanelController;
  readonly posted: WebviewMessage[];
  readonly engines: FakeEngine[];
  readonly events: string[];
  readonly view: RecordingView;
  readonly state: MemoryState;
  readonly edits: () => WebviewMessage[];
}

interface RecordingView extends ControllerView {
  errors: readonly EngineLoadIssue[] | null;
  notice: string | null;
  readonly noticeCalls: (string | null)[];
  unsupportedCalls: number;
}

interface MemoryState {
  value: unknown;
  getState(): unknown;
  setState(state: unknown): void;
}

const okResult = (): EngineLoadResult => ({ ok: true, errors: [] });

function rig(
  options: {
    resultFor?: (text: string, format: string) => EngineLoadResult;
    serialize?: (text: string, format: string, tab: string | null, previous?: string) => string;
    /** 읽은 뒤 엔진 탭(SPEC-AREA-001 §12.1). wanted = load 입력의 subjectAreaId(없으면 undefined). 기본 null */
    tabFor?: (text: string, format: string, wanted: string | null | undefined) => string | null;
    state?: MemoryState;
    events?: string[];
    /** WebGL2 확인 결과(기본 있음) */
    webgl2?: boolean;
  } = {},
): Rig {
  const posted: WebviewMessage[] = [];
  const engines: FakeEngine[] = [];
  const events = options.events ?? [];
  const resultFor = options.resultFor ?? okResult;
  const view: RecordingView = {
    errors: null,
    notice: null,
    noticeCalls: [],
    unsupportedCalls: 0,
    showUnsupported() {
      view.unsupportedCalls += 1;
      events.push('view.unsupported');
    },
    showErrors(errors) {
      view.errors = errors;
      events.push(`view.errors ${errors === null ? 'hide' : errors.length}`);
    },
    showNotice(text) {
      view.notice = text;
      view.noticeCalls.push(text);
      events.push(`view.notice ${text === null ? 'hide' : 'show'}`);
    },
  };
  const state = options.state ?? memoryState();
  const controller = new PanelController({
    createEngine: ({ readOnly, theme }) => {
      const engine = fakeEngine(
        { readOnly, theme },
        resultFor,
        options.serialize,
        events,
        engines.length,
        options.tabFor,
      );
      engines.push(engine);
      events.push(`create#${engines.length - 1} readOnly=${readOnly}`);
      return engine;
    },
    supportsWebgl2: () => {
      events.push('probe webgl2');
      return options.webgl2 ?? true;
    },
    post: (message) => {
      posted.push(message);
      events.push(`post ${message.type}`);
    },
    state,
    view,
  });
  return {
    controller,
    posted,
    engines,
    events,
    view,
    state,
    edits: () => posted.filter((m) => m.type === 'edit'),
  };
}

function fakeEngine(
  { readOnly, theme }: { readonly readOnly: boolean; readonly theme: EngineTheme },
  resultFor: (text: string, format: string) => EngineLoadResult,
  serialize:
    ((text: string, format: string, tab: string | null, previous?: string) => string) | undefined,
  events: string[],
  index: number,
  tabFor?: (text: string, format: string, wanted: string | null | undefined) => string | null,
): FakeEngine {
  const change: ((cause: string) => void)[] = [];
  const viewportListeners: ((viewport: ViewportValue) => void)[] = [];
  const engine: FakeEngine = {
    readOnly,
    theme,
    themeCalls: [],
    text: '',
    loads: [],
    loadInputs: [],
    tab: null,
    getSubjectAreaId: () => engine.tab,
    setTab(id) {
      engine.tab = id;
      for (const listener of change) listener('view');
    },
    serializeFormats: [],
    viewOptions: {},
    getViewOptions: () => engine.viewOptions,
    setViewOptions(options) {
      engine.viewOptions = options;
      for (const listener of change) listener('command');
    },
    viewportCalls: [],
    fitCalls: 0,
    viewport: { x: 0, y: 0, zoom: 1 },
    released: false,
    load(input) {
      const { format, text } = input;
      engine.loads.push(text);
      engine.loadInputs.push({ ...input });
      events.push(`load#${index}`);
      const result = resultFor(text, format);
      if (result.ok) {
        engine.text = text;
        engine.viewOptions = {};
        engine.tab = tabFor ? tabFor(text, format, input.subjectAreaId) : null;
        for (const listener of change) listener('replace');
      }
      return result;
    },
    serialize(format, previous) {
      engine.serializeFormats.push(format);
      return serialize ? serialize(engine.text, format, engine.tab, previous) : engine.text;
    },
    onChange: (listener) => void change.push(listener),
    onViewportChange: (listener) => void viewportListeners.push(listener),
    getViewport: () => engine.viewport,
    fitAll() {
      engine.fitCalls += 1;
    },
    setViewport(viewport) {
      engine.viewportCalls.push(viewport);
      engine.viewport = viewport;
      events.push(`setViewport#${index}`);
    },
    release() {
      engine.released = true;
      events.push(`release#${index}`);
    },
    userEdit(text, cause = 'command') {
      engine.text = text;
      for (const listener of change) listener(cause);
    },
    emitViewport(viewport) {
      engine.viewport = viewport;
      for (const listener of viewportListeners) listener(viewport);
    },
    emitOther: () => undefined,
    setTheme(next) {
      engine.themeCalls.push(next);
      events.push(`setTheme#${index} ${next}`);
    },
  };
  return engine;
}

/** index번째로 만든 엔진(만들지 않았으면 시험 실패) */
function nth(list: readonly FakeEngine[], index: number): FakeEngine {
  const engine = list[index];
  if (engine === undefined) throw new Error(`engine #${index} was not created`);
  return engine;
}

function memoryState(initial?: unknown): MemoryState {
  const state: MemoryState = {
    value: initial,
    getState: () => state.value,
    setState: (next) => {
      state.value = next;
    },
  };
  return state;
}

const init = (
  text: string,
  version = 5,
  format: 'erd' | 'json' | 'yaml' | 'mermaid' | null = 'erd',
  themeKind = 1,
): HostMessage => ({
  type: 'init',
  text,
  version,
  format,
  themeKind,
  diagnostics: false,
});
const update = (text: string, version: number): HostMessage => ({ type: 'update', text, version });

// ── 시험 ──────────────────────────────────────────────────────────────────────

describe('PanelController start and edits (AC-VSC-006 panel part, design.md §2.5)', () => {
  it('posts ready on start and nothing else', () => {
    const r = rig();
    r.controller.start();
    expect(r.posted).toEqual([{ type: 'ready' }]);
    expect(r.controller.state).toBe('loading');
  });

  it('sends exactly one edit with the serialization in the document format for a command change and none for replace', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    const engine = nth(r.engines, 0);
    expect(r.controller.state).toBe('editable');

    engine.userEdit('T1', 'command');
    engine.userEdit('T1-replaced', 'replace');

    expect(r.edits()).toEqual([{ type: 'edit', text: 'T1', baseVersion: 5 }]);
    expect(engine.serializeFormats.at(-1)).toBe('erd');
  });

  it('sends engine undo/redo changes as edits too, so the document and engine never diverge (design.md §2.5)', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    nth(r.engines, 0).userEdit('U', 'undo');
    nth(r.engines, 0).userEdit('R', 'redo');
    expect(r.edits().map((m) => (m.type === 'edit' ? m.text : ''))).toEqual(['U', 'R']);
  });

  it('does not send an edit when the serialization equals the last text (line endings normalized)', () => {
    const r = rig();
    r.controller.handle(init('a\r\nb\r\n', 5));
    nth(r.engines, 0).userEdit('a\nb\n');
    expect(r.edits()).toEqual([]);
  });

  it('keeps the base version until an ack arrives, then moves to the acked version (AC-VSC-008 (2) panel side)', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    nth(r.engines, 0).userEdit('A1');
    nth(r.engines, 0).userEdit('A2');
    r.controller.handle({ type: 'ack', version: 6 });
    r.controller.handle({ type: 'ack', version: 7 });
    // 늦게 온 낡은 ack는 기준 버전을 되돌리지 않는다
    r.controller.handle({ type: 'ack', version: 6 });
    nth(r.engines, 0).userEdit('A3');
    expect(r.edits()).toEqual([
      { type: 'edit', text: 'A1', baseVersion: 5 },
      { type: 'edit', text: 'A2', baseVersion: 5 },
      { type: 'edit', text: 'A3', baseVersion: 7 },
    ]);
  });

  it('ignores messages before init and duplicate inits', () => {
    const r = rig();
    r.controller.handle(update('X', 6));
    r.controller.handle({ type: 'ack', version: 6 });
    expect(r.engines).toHaveLength(0);
    r.controller.handle(init('T0', 5));
    r.controller.handle(init('T9', 9));
    expect(r.engines).toHaveLength(1);
    expect(nth(r.engines, 0).loads).toEqual(['T0']);
  });

  it('ignores host messages that are not part of the sync protocol', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    r.controller.handle({ type: 'clipboardText', text: 'x' });
    expect(nth(r.engines, 0).loads).toEqual(['T0']);
    expect(nth(r.engines, 0).themeCalls).toEqual([]);
  });
});

describe('PanelController updates (AC-VSC-007 panel part, REQ-VSC-007)', () => {
  it('loads a different text, skips a text equal after EOL normalization, and edits on the new base version', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    const engine = nth(r.engines, 0);
    r.controller.handle(update('X\n', 6));
    r.controller.handle(update('X\r\n', 7));
    expect(engine.loads).toEqual(['T0', 'X\n']);
    engine.userEdit('Y');
    expect(r.edits()).toEqual([{ type: 'edit', text: 'Y', baseVersion: 7 }]);
    // 보낸 편집의 텍스트가 lastText가 된다: 같은 텍스트의 update는 다시 불러오지 않는다
    r.controller.handle(update('Y', 8));
    expect(engine.loads).toEqual(['T0', 'X\n']);
  });
});

describe('PanelController view-only operations (AC-VSC-009 unit part, REQ-VSC-009)', () => {
  it('sends no edit for viewport, selection and focus notifications or a theme call', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    const engine = nth(r.engines, 0);
    engine.emitViewport({ x: 3, y: 4, zoom: 2 });
    engine.emitOther('selectionchange');
    engine.emitOther('focuschange');
    engine.setTheme('dark');
    expect(r.edits()).toEqual([]);
  });
});

describe('PanelController error state (AC-VSC-010, REQ-VSC-010, design.md §2.5)', () => {
  const broken = (text: string): EngineLoadResult =>
    text.startsWith('BROKEN')
      ? {
          ok: true,
          errors: [
            { line: 3, message: 'unexpected token at 3' },
            { line: 7, message: 'unclosed bracket at 7' },
          ],
        }
      : { ok: true, errors: [] };

  it('recreates the engine read-only for text with errors, lists each error with its line, and sends no edits', () => {
    const r = rig({ resultFor: broken });
    r.controller.handle(init('BROKEN', 5));

    expect(r.controller.state).toBe('error');
    expect(r.engines.map((e) => e.readOnly)).toEqual([false, true]);
    expect(nth(r.engines, 0).released).toBe(true);
    expect(nth(r.engines, 1).loads).toEqual(['BROKEN']);
    expect(r.view.errors).toEqual([
      { line: 3, message: 'unexpected token at 3' },
      { line: 7, message: 'unclosed bracket at 7' },
    ]);
    // 해제한 뒤에 새로 만든다(WebGL 컨텍스트를 한꺼번에 둘 잡지 않는다)
    expect(r.events.indexOf('release#0')).toBeLessThan(r.events.indexOf('create#1 readOnly=true'));

    nth(r.engines, 1).userEdit('changed', 'command');
    expect(r.edits()).toEqual([]);
  });

  it('shows the reason for unreadable text on an empty read-only engine and sends no edits', () => {
    const r = rig({
      resultFor: (text) =>
        text === '{bad' ? { ok: false, reason: { message: 'bad json' } } : okResult(),
    });
    r.controller.handle(init('{bad', 5, 'json'));

    expect(r.controller.state).toBe('error');
    expect(r.engines.map((e) => e.readOnly)).toEqual([false, true]);
    expect(nth(r.engines, 1).loads).toEqual([]);
    expect(r.view.errors).toEqual([{ message: 'bad json' }]);
    nth(r.engines, 1).userEdit('x');
    expect(r.edits()).toEqual([]);
  });

  it('returns to an editable engine when text without errors arrives, and then sends one edit per command change', () => {
    const r = rig({ resultFor: broken });
    r.controller.handle(init('BROKEN', 5));
    r.controller.handle(update('GOOD', 6));

    expect(r.controller.state).toBe('editable');
    expect(r.engines.map((e) => e.readOnly)).toEqual([false, true, false]);
    expect(nth(r.engines, 1).released).toBe(true);
    expect(nth(r.engines, 2).loads).toEqual(['GOOD']);
    expect(r.view.errors).toBe(null);

    nth(r.engines, 2).userEdit('GOOD2');
    expect(r.edits()).toEqual([{ type: 'edit', text: 'GOOD2', baseVersion: 6 }]);
  });

  it('fits the whole diagram once on the first load when no viewport was saved (not stuck at the top-left)', () => {
    const r = rig({ resultFor: broken });
    r.controller.handle(init('GOOD', 5));
    expect(nth(r.engines, 0).fitCalls).toBe(1);
    expect(nth(r.engines, 0).viewportCalls).toEqual([]);
    r.controller.handle(update('GOOD2', 6));
    expect(nth(r.engines, 0).fitCalls).toBe(1);
  });

  it('goes from editable to error on an update with errors and carries the viewport to the new engine', () => {
    const r = rig({ resultFor: broken });
    r.controller.handle(init('GOOD', 5));
    nth(r.engines, 0).viewport = { x: 10, y: 20, zoom: 0.5 };
    r.controller.handle(update('BROKEN2', 6));

    expect(r.controller.state).toBe('error');
    expect(r.engines.map((e) => e.readOnly)).toEqual([false, true]);
    expect(nth(r.engines, 1).viewportCalls).toEqual([{ x: 10, y: 20, zoom: 0.5 }]);
  });

  it('stays in the error state (same read-only engine) when another text with errors arrives', () => {
    const r = rig({ resultFor: broken });
    r.controller.handle(init('BROKEN', 5));
    r.controller.handle(update('BROKEN again', 6));
    expect(r.engines.map((e) => e.readOnly)).toEqual([false, true]);
    expect(nth(r.engines, 1).loads).toEqual(['BROKEN', 'BROKEN again']);
  });

  it('treats a document without a known format as unreadable', () => {
    const r = rig();
    r.controller.handle(init('anything', 5, null));
    expect(r.controller.state).toBe('error');
    expect(r.view.errors).toHaveLength(1);
    expect(r.view.errors?.[0]?.message).toContain('.erd');
    expect(r.engines.map((e) => e.readOnly)).toEqual([true]);
    r.controller.handle(update('more', 6));
    expect(nth(r.engines, 0).loads).toEqual([]);
  });

  it('posts runCommand reopenAsText for the error band action', () => {
    const r = rig();
    r.controller.reopenAsText();
    expect(r.posted).toEqual([{ type: 'runCommand', command: 'erdJs.reopenAsText' }]);
  });

  it('releases the engine on dispose', () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    r.controller.dispose();
    expect(nth(r.engines, 0).released).toBe(true);
    r.controller.dispose();
  });
});

describe('PanelController viewport keep (AC-VSC-013 controller part, design.md §2.6)', () => {
  it('stores viewport changes in the webview state and restores them exactly once after the first load of a new controller', () => {
    const state = memoryState({ unrelated: 1 });
    const first = rig({ state });
    first.controller.handle(init('T0', 5));
    nth(first.engines, 0).emitViewport({ x: 120, y: -40, zoom: 1.5 });
    expect(state.value).toEqual({ unrelated: 1, viewport: { x: 120, y: -40, zoom: 1.5 } });

    const second = rig({ state });
    second.controller.handle(init('T0', 6));
    const engine = nth(second.engines, 0);
    expect(engine.viewportCalls).toEqual([{ x: 120, y: -40, zoom: 1.5 }]);
    expect(second.events.indexOf('load#0')).toBeLessThan(second.events.indexOf('setViewport#0'));

    second.controller.handle(update('T1', 7));
    expect(engine.viewportCalls).toHaveLength(1);
  });

  it('restores the saved viewport once even when the first text opens in the error state', () => {
    const state = memoryState({ viewport: { x: 1, y: 2, zoom: 3 } });
    const r = rig({
      state,
      resultFor: () => ({ ok: true, errors: [{ line: 1, message: 'x' }] }),
    });
    r.controller.handle(init('BROKEN', 5));
    expect(nth(r.engines, 0).viewportCalls).toEqual([]);
    expect(nth(r.engines, 1).viewportCalls).toEqual([{ x: 1, y: 2, zoom: 3 }]);
  });

  it('ignores a malformed saved viewport', () => {
    for (const saved of [
      { viewport: { x: '1', y: 2, zoom: 3 } },
      { viewport: { x: 1, y: 2, zoom: 0 } },
      { viewport: { x: Number.NaN, y: 2, zoom: 1 } },
      { viewport: null },
      'string state',
      null,
    ]) {
      const r = rig({ state: memoryState(saved) });
      r.controller.handle(init('T0', 5));
      expect(nth(r.engines, 0).viewportCalls).toEqual([]);
    }
  });
});

// AC-VSC-011: 실제 core 어댑터로 읽고 쓰는 엔진 대역
const registry = createFormatRegistry();
registry.register(yamlAdapter);
registry.register(mermaidAdapter);

function adapterResult(
  text: string,
  format: string,
): { schema: Schema | null; result: EngineLoadResult } {
  try {
    const read = loadSchema(text, registry.get(format));
    return { schema: read.schema, result: { ok: true, errors: read.errors } };
  } catch (error) {
    return { schema: null, result: { ok: false, reason: { message: String(error) } } };
  }
}

function adapterRig() {
  let schema: Schema | null = null;
  return rig({
    resultFor: (text, format) => {
      const read = adapterResult(text, format);
      if (read.schema) schema = read.schema;
      return read.result;
    },
    serialize: (_text, format, _tab, previous) =>
      schema ? registry.get(format).serialize(schema, previous) : '',
  });
}

// happy-dom 환경에서는 전역 URL이 happy-dom 것이라 파일 경로는 node:path로 만든다
const fixture = (name: string): string =>
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '..', 'smoke', 'fixtures', name),
    'utf8',
  );

describe('canonical-shape notice (AC-VSC-011, REQ-VSC-011, design.md §2.9)', () => {
  const positioned = fixture('positioned.erd');
  const crlf = fixture('crlf.erd');
  const schema = registry.get('erd').parse(positioned);
  const json = registry.get('json').serialize(schema);
  const reindentedJson = JSON.stringify(JSON.parse(json), null, 4);
  const commentedYaml = `# 주석 한 줄\n${registry.get('yaml').serialize(schema)}`;

  it('uses real fixtures: positioned.erd is LF and crlf.erd really has CRLF', () => {
    expect(positioned.includes('\r\n')).toBe(false);
    expect(crlf.includes('\r\n')).toBe(true);
    expect(reindentedJson).not.toBe(json);
  });

  it('shows no notice for canonical text, LF or CRLF', () => {
    for (const text of [positioned, crlf]) {
      const r = adapterRig();
      r.controller.handle(init(text, 1, 'erd'));
      expect(r.controller.state).toBe('editable');
      expect(r.view.notice).toBe(null);
    }
  });

  it('shows the notice without the YAML sentence for re-indented JSON, before any edit', () => {
    const r = adapterRig();
    r.controller.handle(init(reindentedJson, 1, 'json'));
    expect(r.view.notice).toBe(CANONICAL_NOTICE);
    expect(r.view.notice).not.toContain(YAML_COMMENT_NOTICE);
    expect(r.edits()).toEqual([]);
  });

  it('shows the notice with the YAML comment sentence for YAML with a comment, before any edit', () => {
    const r = adapterRig();
    r.controller.handle(init(commentedYaml, 1, 'yaml'));
    expect(r.view.notice).toContain(CANONICAL_NOTICE);
    expect(r.view.notice).toContain('YAML 주석은 사라집니다');
    expect(r.edits()).toEqual([]);
    expect(r.events.findIndex((e) => e === 'view.notice show')).toBeGreaterThanOrEqual(0);
  });

  it('keeps Mermaid text as written and warns once, only when an edit cannot be saved in it', () => {
    const text = 'erDiagram\n  %% 주석\n  A }o--o{ B : x\n';
    let erd = 'erd 1\n';
    const r = rig({ serialize: (_text, format) => (format === 'erd' ? erd : text) });
    r.controller.handle(init(text, 1, 'mermaid'));
    expect(r.controller.state).toBe('editable');
    expect(r.view.notice).toBe(null);
    // 테이블을 옮긴 것은 알리지 않는다
    nth(r.engines, 0).userEdit('');
    expect(r.view.notice).toBe(null);
    erd = 'erd 1\nnote n "메모"\n';
    nth(r.engines, 0).userEdit('');
    expect(r.view.notice).toBe(MERMAID_NOTICE);
    expect(r.edits()).toEqual([]);
  });

  it('keeps the chosen view settings when Mermaid text is read again, without an edit', () => {
    const r = adapterRig();
    r.controller.handle(init('erDiagram\n  A }o--o{ B : x\n', 1, 'mermaid'));
    const chosen = { relationshipSides: false };
    nth(r.engines, 0).setViewOptions(chosen);
    r.controller.handle(update('erDiagram\n  A }o--o{ C : x\n', 2));
    expect(nth(r.engines, 0).viewOptions).toEqual(chosen);
    // 읽을 수 없는 글을 거쳐 엔진을 새로 만들어도 남는다
    r.controller.handle(update('erDiagram\n  A }o--\n', 3));
    expect(r.controller.state).toBe('error');
    r.controller.handle(update('erDiagram\n  A }o--o{ B : x\n', 4));
    expect(r.engines.at(-1)?.viewOptions).toEqual(chosen);
    expect(r.edits()).toEqual([]);
  });

  it('keeps Mermaid text with a relationship to a subgraph editable', () => {
    const r = adapterRig();
    const text = 'erDiagram\n  subgraph S\n    A\n  end\n  B ||--o{ S : in\n';
    r.controller.handle(init(text, 1, 'mermaid'));
    expect(r.controller.state).toBe('editable');
  });

  it('re-judges the notice on every newly loaded text and hides it in the error state', () => {
    const r = adapterRig();
    r.controller.handle(init(reindentedJson, 1, 'json'));
    expect(r.view.notice).toBe(CANONICAL_NOTICE);
    r.controller.handle(update(json, 2));
    expect(r.view.notice).toBe(null);
    r.controller.handle(update('{ not json', 3));
    expect(r.controller.state).toBe('error');
    expect(r.view.notice).toBe(null);
  });
});

// ── SPEC-AREA-001 AC-AREA-022 (4)(5)(5a)~(5e): 탭 바꾸기·다시 읽기(A9, design.md §3.1) ──

/** core 엔진 load 규칙(editor/replace.ts, store.ts withSubjectArea)을 흉내 낸 탭 덮어쓰기 */
function withTab(schema: Schema, tab: string | null): Schema {
  const view = { ...(schema.view ?? { names: 'logical' as const, notation: 'ie' as const }) };
  if (tab === null) delete view.subjectAreaId;
  else view.subjectAreaId = tab;
  if (schema.view === undefined && tab === null) return schema;
  return { ...schema, view };
}

const UNREADABLE = '<읽을 수 없는 글>';

/** 실제 core 형식으로 읽고 쓰며, 탭은 엔진 load 규칙대로 정하는 엔진 대역 */
function areaRig() {
  const parse = (text: string, format: string): Schema => registry.get(format).parse(text);
  return rig({
    resultFor: (text, format) =>
      text === UNREADABLE
        ? { ok: false, reason: { message: 'unreadable' } }
        : adapterResult(text, format).result,
    tabFor: (text, format, wanted) => {
      const schema = parse(text, format);
      if (wanted === undefined) return schema.view?.subjectAreaId ?? null;
      return typeof wanted === 'string' && schema.subjectAreas.some((a) => a.id === wanted)
        ? wanted
        : null;
    },
    serialize: (text, format, tab) =>
      text === '' ? '' : registry.get(format).serialize(withTab(parse(text, format), tab)),
  });
}

const A0 = registry.get('erd').parse(A0_ERD);
/** 표준 모양 글: 스키마를 그 형식으로 쓴 것 */
const canonical = (schema: Schema, format = 'erd'): string =>
  registry.get(format).serialize(schema);
const lastInput = (engine: FakeEngine) => engine.loadInputs.at(-1);

describe('SPEC-AREA-001 AC-AREA-022 VS Code panel (design.md §3.1, A9)', () => {
  it("AC-AREA-022 view: (4) a 'view' change sends no edit, a 'command' change still does", () => {
    const r = rig();
    r.controller.handle(init('T0', 5));
    const engine = nth(r.engines, 0);
    engine.userEdit('T-view', 'view');
    expect(r.edits()).toEqual([]);
    engine.userEdit('T-command', 'command');
    expect(r.edits()).toEqual([{ type: 'edit', text: 'T-command', baseVersion: 5 }]);
  });

  it('AC-AREA-022 다시 읽기: (5) init follows the file tab, then (5a)~(5d) every update passes the held tab', () => {
    const r = areaRig();
    const x1 = canonical(withTab(A0, 'a1'));
    expect(x1).toContain('@view names=logical notation=ie area=a1\n');

    // (5) init: subjectAreaId 필드 없음, 파일의 탭 a1
    r.controller.handle(init(x1, 1));
    const first = nth(r.engines, 0);
    expect(r.controller.state).toBe('editable');
    expect(first.loadInputs).toHaveLength(1);
    expect('subjectAreaId' in (lastInput(first) ?? {})).toBe(false);
    expect(first.tab).toBe('a1');
    first.setTab('a2');
    expect(r.edits()).toEqual([]);

    // (5a) 호스트 실행 취소로 돌아온 다른 표준 모양 글(area=a1)
    const moved = withTab(
      {
        ...A0,
        tables: A0.tables.map((t) => (t.id === 'member' ? { ...t, position: { x: 5, y: 5 } } : t)),
      },
      'a1',
    );
    const x2 = canonical(moved);
    expect(x2).not.toBe(x1);
    r.controller.handle(update(x2, 2));
    expect(r.engines).toHaveLength(1);
    expect(lastInput(first)).toEqual({ format: 'erd', text: x2, subjectAreaId: 'a2' });
    expect(first.tab).toBe('a2');
    expect(r.edits()).toEqual([]);
    expect(r.view.noticeCalls.at(-1)).toBe(null);

    // (5b) 읽을 수 없는 글: 지금처럼 빈 읽기 전용 엔진과 오류 표시
    r.controller.handle(update(UNREADABLE, 3));
    expect(r.controller.state).toBe('error');
    const blank = nth(r.engines, 1);
    expect(blank.readOnly).toBe(true);
    expect(blank.loadInputs).toEqual([]);
    expect(r.view.errors).toEqual([{ message: 'unreadable' }]);

    // (5c) area=a1이고 a2가 있는 표준 모양 글: 들고 있던 a2(빈 엔진의 null 아님)
    r.controller.handle(update(x1, 4));
    expect(r.controller.state).toBe('editable');
    expect(lastInput(blank)).toEqual({ format: 'erd', text: x1, subjectAreaId: 'a2' });
    const editable = nth(r.engines, 2);
    expect(editable.readOnly).toBe(false);
    expect(lastInput(editable)).toEqual({ format: 'erd', text: x1, subjectAreaId: 'a2' });
    expect(editable.tab).toBe('a2');
    expect(r.view.noticeCalls.at(-1)).toBe(null);

    // (5d) a2를 지운 글: 탭 없음("전체")
    const noA2 = withTab(
      { ...A0, subjectAreas: A0.subjectAreas.filter((a) => a.id !== 'a2') },
      'a1',
    );
    r.controller.handle(update(canonical(noA2), 5));
    expect(lastInput(editable)?.subjectAreaId).toBe('a2');
    expect(editable.tab).toBe(null);
    expect(r.edits()).toEqual([]);
  });

  it.each(['erd', 'json', 'yaml'] as const)(
    'AC-AREA-022 @view 없는 글 (%s): (5e) a tab-only difference keeps the tab and shows no canonical-form notice',
    (format) => {
      const r = areaRig();
      const t0 = canonical(A0, format);
      expect(t0).not.toContain('subjectAreaId');
      expect(t0).not.toContain('@view');
      r.controller.handle(init(t0, 1, format));
      const engine = nth(r.engines, 0);
      expect(r.view.notice).toBe(null);
      engine.setTab('a1');
      if (format === 'erd') {
        expect(engine.serialize('erd')).toContain('@view names=logical notation=ie area=a1\n');
      }

      // 호스트 실행 취소로 돌아온 같은 글
      r.controller.handle(update(t0, 2));
      expect(lastInput(engine)).toEqual({ format, text: t0, subjectAreaId: 'a1' });
      expect(engine.tab).toBe('a1');
      expect(r.edits()).toEqual([]);
      expect(r.view.noticeCalls.at(-1)).toBe(null);
    },
  );

  it('(5e) boundary: a difference other than the tab still shows the canonical-form notice', () => {
    const r = areaRig();
    const t0 = canonical(A0);
    r.controller.handle(init(t0, 1));
    nth(r.engines, 0).setTab('a1');
    r.controller.handle(update(`${t0}\n`, 2));
    expect(r.view.notice).toBe(CANONICAL_NOTICE);
  });
});

describe('createDomView (error band and notice band, text nodes only)', () => {
  it('renders each error with its line number and a reopen action, and hides on null', () => {
    const root = document.createElement('div');
    let reopened = 0;
    const view = createDomView(root, () => (reopened += 1));
    view.showErrors([
      { line: 3, message: 'm3' },
      { line: 7, message: 'm7' },
      { message: 'no line' },
    ]);
    const band = root.querySelector('[data-erd-errors]') as HTMLElement;
    expect(band.hidden).toBe(false);
    const items = [...band.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual(['3행: m3', '7행: m7', 'no line']);
    const button = band.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toBe('텍스트로 다시 열기');
    button.click();
    expect(reopened).toBe(1);

    view.showErrors(null);
    expect(band.hidden).toBe(true);
    expect(band.querySelectorAll('li')).toHaveLength(0);
  });

  it('puts untrusted error text into text nodes only', () => {
    const root = document.createElement('div');
    const view = createDomView(root, () => undefined);
    view.showErrors([{ line: 1, message: '<img src=x onerror=alert(1)>' }]);
    view.showNotice('<b>bold</b>');
    expect(root.querySelector('img')).toBe(null);
    expect(root.querySelector('b')).toBe(null);
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('shows a closable notice and hides it on null or on close', () => {
    const root = document.createElement('div');
    const view = createDomView(root, () => undefined);
    view.showNotice('표준 모양 알림');
    const band = root.querySelector('[data-erd-notice]') as HTMLElement;
    expect(band.hidden).toBe(false);
    expect(band.textContent).toContain('표준 모양 알림');
    (band.querySelector('button') as HTMLButtonElement).click();
    expect(band.hidden).toBe(true);
    view.showNotice('again');
    expect(band.hidden).toBe(false);
    view.showNotice(null);
    expect(band.hidden).toBe(true);
  });

  it('shows the WebGL2 notice with a reopen-in-text-editor action, text nodes only (AC-VSC-017)', () => {
    const root = document.createElement('div');
    let reopened = 0;
    const view = createDomView(root, () => (reopened += 1));
    expect(root.querySelector('[data-erd-unsupported]')?.hasAttribute('hidden')).toBe(true);
    view.showUnsupported();
    const band = root.querySelector('[data-erd-unsupported]') as HTMLElement;
    expect(band.hidden).toBe(false);
    expect(band.getAttribute('role')).toBe('alert');
    expect(band.textContent).toContain(UNSUPPORTED_MESSAGE);
    const button = band.querySelector('button') as HTMLButtonElement;
    expect(button.textContent).toBe(UNSUPPORTED_REOPEN_LABEL);
    button.click();
    expect(reopened).toBe(1);
  });
});

describe('PanelController theme (AC-VSC-018 controller part, REQ-VSC-018, design.md §4.5)', () => {
  it('creates the engine with the theme of init.themeKind and calls setTheme once per theme message, with no edit', () => {
    const r = rig();
    r.controller.handle(init('T0', 5, 'erd', 2));
    const engine = nth(r.engines, 0);
    expect(engine.theme).toBe('dark');

    r.controller.handle({ type: 'theme', themeKind: 4 });
    expect(engine.themeCalls).toEqual(['light']);
    expect(r.edits()).toEqual([]);
    expect(engine.loads).toEqual(['T0']);
  });

  it('maps high contrast to dark and an unknown kind to light, each message calling setTheme exactly once', () => {
    const r = rig();
    r.controller.handle(init('T0', 5, 'erd', 1));
    const engine = nth(r.engines, 0);
    expect(engine.theme).toBe('light');
    r.controller.handle({ type: 'theme', themeKind: 3 });
    r.controller.handle({ type: 'theme', themeKind: 3 });
    r.controller.handle({ type: 'theme', themeKind: 9 });
    // 같은 값도 다시 부른다: 툴바 테마 전환(그 패널에만 잠깐)을 다음 VS Code 테마 변경이 덮는다(design.md §4.5)
    expect(engine.themeCalls).toEqual(['dark', 'dark', 'light']);
    expect(r.edits()).toEqual([]);
  });

  it('creates a replacement engine (editable ↔ error) with the latest theme', () => {
    const r = rig({
      resultFor: (text) =>
        text === 'BROKEN'
          ? { ok: true, errors: [{ line: 1, message: 'bad' }] }
          : { ok: true, errors: [] },
    });
    r.controller.handle(init('T0', 5, 'erd', 1));
    r.controller.handle({ type: 'theme', themeKind: 2 });
    r.controller.handle(update('BROKEN', 6));
    expect(r.engines.map((e) => [e.readOnly, e.theme])).toEqual([
      [false, 'light'],
      [true, 'dark'],
    ]);
  });

  it('remembers a theme that arrives before init but lets init decide the first theme', () => {
    const r = rig();
    r.controller.handle({ type: 'theme', themeKind: 2 });
    expect(r.engines).toHaveLength(0);
    r.controller.handle(init('T0', 5, 'erd', 4));
    expect(nth(r.engines, 0).theme).toBe('light');
  });
});

describe('PanelController without WebGL2 (AC-VSC-017 controller part, REQ-VSC-017, design.md §2.5·§4.4)', () => {
  it('creates no engine, enters the unsupported state and shows the notice once', () => {
    const r = rig({ webgl2: false });
    r.controller.start();
    r.controller.handle(init('T0', 5));
    expect(r.engines).toHaveLength(0);
    expect(r.controller.state).toBe('unsupported');
    expect(r.view.unsupportedCalls).toBe(1);
    expect(r.view.errors).toBe(null);
    expect(r.events.filter((e) => e === 'probe webgl2')).toHaveLength(1);
  });

  it('stays without an engine on later update, ack and theme messages and sends nothing but ready', () => {
    const r = rig({ webgl2: false });
    r.controller.start();
    r.controller.handle(init('T0', 5));
    r.controller.handle(update('T1', 6));
    r.controller.handle({ type: 'ack', version: 6 });
    r.controller.handle({ type: 'theme', themeKind: 2 });
    r.controller.handle(init('T2', 7));
    expect(r.engines).toHaveLength(0);
    expect(r.view.unsupportedCalls).toBe(1);
    expect(r.posted).toEqual([{ type: 'ready' }]);
  });

  it('asks the host to reopen the file as text from the notice action exactly once per click', () => {
    const r = rig({ webgl2: false });
    r.controller.handle(init('T0', 5));
    r.controller.reopenAsText();
    expect(r.posted).toEqual([{ type: 'runCommand', command: 'erdJs.reopenAsText' }]);
  });

  it('probes WebGL2 only when init arrives (before creating the engine), not at start', () => {
    const r = rig();
    r.controller.start();
    expect(r.events).not.toContain('probe webgl2');
    r.controller.handle(init('T0', 5));
    expect(r.events.slice(0, 2)).toEqual(['post ready', 'probe webgl2']);
    expect(r.events[2]).toBe('create#0 readOnly=false');
  });
});
