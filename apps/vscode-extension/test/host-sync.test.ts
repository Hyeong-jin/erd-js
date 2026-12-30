// 확장 호스트 동기화 시험 (SPEC-VSCODE-001 AC-VSC-006·007·008·013, design.md §2.2~§2.4·§2.6).
// 충돌 판정 표(AC-VSC-008)와 메아리 막기(AC-VSC-007)를 가장 먼저 쓴다 — 이 규칙이 틀리면 문서가 덮어써진다(plan.md M2).
// 문서·패널은 가짜다. 가짜 문서의 replace는 VS Code처럼 적용 도중(applyEdit가 끝나기 전) 문서 변경 알림을 낸다.
import { describe, expect, it } from 'vitest';
import {
  HostSync,
  editorRegistrationOptions,
  endPosition,
  panelWebviewOptions,
  type SyncDocument,
  type TextRange,
} from '../src/logic/host-sync.ts';
import {
  PanelController,
  type ControllerEngine,
  type EngineLoadResult,
} from '../src/logic/panel-controller.ts';
import type { HostMessage, WebviewMessage } from '../src/logic/protocol.ts';

interface FakeDocument extends SyncDocument {
  version: number;
  text: string;
  readonly replaces: { range: TextRange; text: string }[];
  sync: HostSync | null;
  /** VS Code가 문서 줄바꿈을 지키는 것처럼, 받은 텍스트를 문서 줄바꿈(CRLF)으로 바꿔 넣는다 */
  keepCrlf: boolean;
  /** 다음 replace가 실패한다(applyEdit가 false) */
  failNext: boolean;
  /** 외부 원인(텍스트 편집기, 실행 취소, 디스크)으로 텍스트를 바꾼다 */
  external(text: string): void;
}

function fakeDocument(text: string, version: number, fileName = '/work/a.erd'): FakeDocument {
  const doc: FakeDocument = {
    fileName,
    version,
    text,
    replaces: [],
    sync: null,
    keepCrlf: false,
    failNext: false,
    getText: () => doc.text,
    replace(range, next) {
      if (doc.failNext) {
        doc.failNext = false;
        return Promise.resolve(false);
      }
      doc.replaces.push({ range, text: next });
      doc.text = doc.keepCrlf ? next.replace(/\r?\n/g, '\r\n') : next;
      doc.version += 1;
      doc.sync?.documentChanged();
      return Promise.resolve(true);
    },
    external(next) {
      doc.text = next;
      doc.version += 1;
      doc.sync?.documentChanged();
    },
  };
  return doc;
}

interface FakePanel {
  readonly id: string;
  visible: boolean;
  readonly received: HostMessage[];
  post(message: HostMessage): boolean;
}

function fakePanel(id: string, deliver?: (message: HostMessage) => void): FakePanel {
  const panel: FakePanel = {
    id,
    visible: true,
    received: [],
    post(message) {
      // 숨은 웹뷰에는 메시지가 닿지 않는다(vscode.d.ts: postMessage가 false)
      if (!panel.visible) return false;
      panel.received.push(message);
      deliver?.(message);
      return true;
    },
  };
  return panel;
}

function setup(text = 'T0', version = 5) {
  const doc = fakeDocument(text, version);
  const sync = new HostSync(doc, { themeKind: () => 2 });
  doc.sync = sync;
  return { doc, sync };
}

const edit = (text: string, baseVersion: number): WebviewMessage => ({
  type: 'edit',
  text,
  baseVersion,
});
const types = (panel: FakePanel): string[] => panel.received.map((m) => m.type);
const last = (panel: FakePanel): HostMessage | undefined => panel.received.at(-1);

describe('HostSync conflict decision (AC-VSC-008, design.md §2.3)', () => {
  it('(1) discards an edit whose base version is older than another panel’s applied edit and resyncs the sender', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    const b = fakePanel('B');
    sync.addPanel(a);
    sync.addPanel(b);
    await sync.receive('A', { type: 'ready' });
    await sync.receive('B', { type: 'ready' });
    await sync.receive('B', edit('B1', 5));
    expect(doc.version).toBe(6);
    a.received.length = 0;

    await sync.receive('A', edit('A1', 5));

    expect(doc.replaces.map((r) => r.text)).toEqual(['B1']);
    expect(doc.version).toBe(6);
    expect(doc.text).toBe('B1');
    expect(a.received).toEqual([{ type: 'update', text: 'B1', version: 6 }]);
  });

  it('(2) applies two rapid edits from one panel sent on the same base version without an ack in between', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    const b = fakePanel('B');
    sync.addPanel(a);
    sync.addPanel(b);
    await sync.receive('A', { type: 'ready' });
    await sync.receive('B', { type: 'ready' });

    // ack를 기다리지 않고 연달아 보낸다(큐가 하나씩 처리한다)
    const first = sync.receive('A', edit('A1', 5));
    const second = sync.receive('A', edit('A2', 5));
    await Promise.all([first, second]);

    expect(doc.replaces.map((r) => r.text)).toEqual(['A1', 'A2']);
    expect(doc.version).toBe(7);
    expect(a.received.filter((m) => m.type === 'ack')).toEqual([
      { type: 'ack', version: 6 },
      { type: 'ack', version: 7 },
    ]);
    expect(a.received.some((m) => m.type === 'update')).toBe(false);
  });

  it('discards an edit when a foreign change landed after its base version', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    doc.external('X');
    a.received.length = 0;

    await sync.receive('A', edit('A1', 5));

    expect(doc.replaces).toEqual([]);
    expect(doc.text).toBe('X');
    expect(a.received).toEqual([{ type: 'update', text: 'X', version: 6 }]);
  });

  it('accepts an edit based on the version that already includes the foreign change', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    doc.external('X');

    await sync.receive('A', edit('A1', 6));

    expect(doc.replaces.map((r) => r.text)).toEqual(['A1']);
    expect(last(a)).toEqual({ type: 'ack', version: 7 });
  });

  it('discards an edit whose base version is newer than the document (malformed) and resyncs', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });

    await sync.receive('A', edit('A1', 9));

    expect(doc.replaces).toEqual([]);
    expect(last(a)).toEqual({ type: 'update', text: 'T0', version: 5 });
  });

  it('discards an edit whose base version is older than the kept history (safe side)', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });

    await sync.receive('A', edit('A1', 4));

    expect(doc.replaces).toEqual([]);
    expect(last(a)).toEqual({ type: 'update', text: 'T0', version: 5 });
  });

  it('resyncs the sender when applying the workspace edit fails', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    doc.failNext = true;

    await sync.receive('A', edit('A1', 5));

    expect(doc.text).toBe('T0');
    expect(last(a)).toEqual({ type: 'update', text: 'T0', version: 5 });
  });

  it('does not apply an edit equal to the document text (line endings normalized) and acks the current version', async () => {
    const { doc, sync } = setup('a\r\nb\r\n', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });

    await sync.receive('A', edit('a\nb\n', 5));

    expect(doc.replaces).toEqual([]);
    expect(last(a)).toEqual({ type: 'ack', version: 5 });
  });

  it('drops an edit from a panel that closed while the edit waited in the queue', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    const pending = sync.receive('A', edit('A1', 5));
    sync.removePanel('A');
    await pending;

    expect(doc.replaces).toEqual([]);
    expect(sync.panelCount).toBe(0);
  });

  it('ignores messages from unknown panels', async () => {
    const { doc, sync } = setup('T0', 5);
    await sync.receive('ghost', edit('G', 5));
    await sync.receive('ghost', { type: 'ready' });
    expect(doc.replaces).toEqual([]);
  });

  it('keeps deciding correctly after the history is pruned past its cap (old bases are discarded, recent ones accepted)', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    const b = fakePanel('B');
    sync.addPanel(a);
    sync.addPanel(b);
    await sync.receive('A', { type: 'ready' });
    await sync.receive('B', { type: 'ready' });
    // B는 편집을 보내지 않는 수동 패널이다. 외부 변경이 상한보다 많이 쌓인다
    for (let i = 0; i < 1100; i += 1) doc.external(`X${i}`);
    const current = doc.version;

    await sync.receive('A', edit('stale', 5));
    expect(doc.replaces).toEqual([]);
    await sync.receive('A', edit('fresh', current));
    expect(doc.replaces.map((r) => r.text)).toEqual(['fresh']);
  });
});

describe('HostSync echo guard and foreign changes (AC-VSC-007, design.md §2.3 step 4, §2.4)', () => {
  it('sends an update to every panel on a foreign change and an update — not an echo — only to other panels on a self edit', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    const b = fakePanel('B');
    sync.addPanel(a);
    sync.addPanel(b);
    await sync.receive('A', { type: 'ready' });
    await sync.receive('B', { type: 'ready' });
    a.received.length = 0;
    b.received.length = 0;

    doc.external('X');
    expect(a.received).toEqual([{ type: 'update', text: 'X', version: 6 }]);
    expect(b.received).toEqual([{ type: 'update', text: 'X', version: 6 }]);

    await sync.receive('A', edit('Y', 6));
    expect(a.received.slice(1)).toEqual([{ type: 'ack', version: 7 }]);
    expect(b.received.slice(1)).toEqual([{ type: 'update', text: 'Y', version: 7 }]);
  });

  it('recognizes its own edit when the document keeps CRLF line endings (normalized comparison)', async () => {
    const { doc, sync } = setup('T0\r\n', 5);
    doc.keepCrlf = true;
    const a = fakePanel('A');
    const b = fakePanel('B');
    sync.addPanel(a);
    sync.addPanel(b);
    await sync.receive('A', { type: 'ready' });
    await sync.receive('B', { type: 'ready' });
    a.received.length = 0;
    b.received.length = 0;

    await sync.receive('A', edit('Y1\nY2\n', 5));

    expect(doc.text).toBe('Y1\r\nY2\r\n');
    expect(a.received).toEqual([{ type: 'ack', version: 6 }]);
    expect(b.received).toEqual([{ type: 'update', text: 'Y1\r\nY2\r\n', version: 6 }]);
  });

  it('treats a change arriving while no own edit is pending as foreign, even if it repeats the panel’s text', async () => {
    const { doc, sync } = setup('T0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    await sync.receive('A', edit('Y', 5));
    a.received.length = 0;

    // VS Code 실행 취소 뒤 다시 실행: 텍스트는 A가 만든 것과 같지만 원인은 A가 아니다
    doc.external('T0');
    doc.external('Y');
    expect(a.received).toEqual([
      { type: 'update', text: 'T0', version: 7 },
      { type: 'update', text: 'Y', version: 8 },
    ]);
  });

  it('end to end: panels with fake engines load foreign text, do not reload their own edit, and ignore an EOL-only change (AC-VSC-007)', async () => {
    const { doc, sync } = setup('T0', 5);
    const pending: Promise<void>[] = [];
    const side = (id: string) => {
      const engine = fakeEngine();
      const controller = new PanelController({
        createEngine: () => engine,
        supportsWebgl2: () => true,
        post: (message) => pending.push(sync.receive(id, message)),
        state: memoryState(),
        view: silentView(),
      });
      const panel = fakePanel(id, (message) => controller.handle(message));
      sync.addPanel(panel);
      return { engine, controller, panel };
    };
    const a = side('A');
    const b = side('B');
    const flush = async (): Promise<void> => {
      for (let next = pending.shift(); next !== undefined; next = pending.shift()) await next;
    };
    a.controller.start();
    b.controller.start();
    await flush();
    expect(a.engine.loads).toEqual(['T0']);
    expect(b.engine.loads).toEqual(['T0']);
    for (const s of [a, b]) {
      s.engine.loads.length = 0;
      s.panel.received.length = 0;
    }

    // (1) 외부 원인으로 X
    doc.external('X');
    expect(types(a.panel)).toEqual(['update']);
    expect(types(b.panel)).toEqual(['update']);
    expect(a.engine.loads).toEqual(['X']);
    expect(b.engine.loads).toEqual(['X']);

    // (2) A가 Y를 만든다 → A는 ack만, B는 update{Y}를 받아 한 번 load
    const y = 'Y1\nY2\n';
    a.engine.userEdit(y);
    await flush();
    expect(types(a.panel)).toEqual(['update', 'ack']);
    expect(types(b.panel)).toEqual(['update', 'update']);
    expect(last(b.panel)).toEqual({ type: 'update', text: y, version: 7 });
    expect(a.engine.loads).toEqual(['X']);
    expect(b.engine.loads).toEqual(['X', y]);

    // (3) 외부 원인으로 줄바꿈만 CRLF로 바뀐 Y → 둘 다 update를 받지만 load하지 않는다
    doc.external('Y1\r\nY2\r\n');
    expect(types(a.panel)).toEqual(['update', 'ack', 'update']);
    expect(types(b.panel)).toEqual(['update', 'update', 'update']);
    expect(a.engine.loads).toEqual(['X']);
    expect(b.engine.loads).toEqual(['X', y]);
    // 어느 단계에서도 A의 편집(Y)이 그대로 A에게 update로 돌아오지 않았다
    expect(a.panel.received.some((m) => m.type === 'update' && m.text === y)).toBe(false);
  });
});

describe('HostSync full-document replacement (AC-VSC-006 host part, REQ-VSC-006)', () => {
  it('applies each accepted edit as exactly one replacement covering the whole document and acks the new version', async () => {
    const { doc, sync } = setup('line one\nline two\r\nlast', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });

    await sync.receive('A', edit('new text\n', 5));

    expect(doc.replaces).toEqual([
      {
        range: { start: { line: 0, character: 0 }, end: { line: 2, character: 4 } },
        text: 'new text\n',
      },
    ]);
    expect(last(a)).toEqual({ type: 'ack', version: 6 });
  });

  it('computes the end position for LF, CRLF, lone CR, empty and trailing-newline texts', () => {
    expect(endPosition('')).toEqual({ line: 0, character: 0 });
    expect(endPosition('abc')).toEqual({ line: 0, character: 3 });
    expect(endPosition('a\nbc')).toEqual({ line: 1, character: 2 });
    expect(endPosition('a\r\nbc\r\n')).toEqual({ line: 2, character: 0 });
    expect(endPosition('a\rb')).toEqual({ line: 1, character: 1 });
    expect(endPosition('한글\n😀')).toEqual({ line: 1, character: 2 });
  });
});

describe('HostSync init and hidden panels (AC-VSC-003 init format, AC-VSC-013 sync part, design.md §2.6)', () => {
  it('answers ready with one init carrying text, version, format from the file name and the theme kind', async () => {
    const doc = fakeDocument('T0', 3, '/work/Model.ERD');
    const sync = new HostSync(doc, { themeKind: () => 4, diagnostics: true });
    const a = fakePanel('A');
    sync.addPanel(a);

    await sync.receive('A', { type: 'ready' });

    expect(a.received).toEqual([
      { type: 'init', text: 'T0', version: 3, format: 'erd', themeKind: 4, diagnostics: true },
    ]);
  });

  it('sends a null format for a file name without a known extension', async () => {
    const doc = fakeDocument('x', 1, '/work/notes.txt');
    const sync = new HostSync(doc, { themeKind: () => 1 });
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    expect(a.received[0]).toMatchObject({ type: 'init', format: null, diagnostics: false });
  });

  it('rebuilds a panel that was hidden during a foreign change with exactly one init of the current text', async () => {
    const { doc, sync } = setup('X0', 5);
    const a = fakePanel('A');
    sync.addPanel(a);
    await sync.receive('A', { type: 'ready' });
    a.received.length = 0;

    a.visible = false;
    doc.external('X1');
    expect(sync.needsResync('A')).toBe(true);
    a.visible = true;
    await sync.receive('A', { type: 'ready' });

    expect(a.received).toEqual([
      { type: 'init', text: 'X1', version: 6, format: 'erd', themeKind: 2, diagnostics: false },
    ]);
    expect(sync.needsResync('A')).toBe(false);

    // 새 제어기가 그 init으로 엔진 load를 X1로 정확히 한 번 부른다
    const engine = fakeEngine();
    const controller = new PanelController({
      createEngine: () => engine,
      supportsWebgl2: () => true,
      post: () => undefined,
      state: memoryState(),
      view: silentView(),
    });
    const received = a.received.at(0);
    if (received === undefined) throw new Error('A received no init');
    controller.handle(received);
    expect(engine.loads).toEqual(['X1']);
  });

  it('ignores a late "not delivered" result from before the panel became visible again', async () => {
    const { doc, sync } = setup('X0', 5);
    let resolveLate: (ok: boolean) => void = () => undefined;
    const late = new Promise<boolean>((resolve) => (resolveLate = resolve));
    let first = true;
    sync.addPanel({
      id: 'A',
      post: () => {
        if (first) {
          first = false;
          return late;
        }
        return true;
      },
    });
    doc.external('X1');
    await sync.receive('A', { type: 'ready' });
    resolveLate(false);
    await late;
    await Promise.resolve();
    expect(sync.needsResync('A')).toBe(false);
  });

  it('marks a panel for resync when an asynchronous post reports it was not delivered', async () => {
    const { doc, sync } = setup('X0', 5);
    sync.addPanel({ id: 'A', post: () => Promise.resolve(false) });
    doc.external('X1');
    await Promise.resolve();
    await Promise.resolve();
    expect(sync.needsResync('A')).toBe(true);
  });

  it('builds webview options without retainContextWhenHidden (REQ-VSC-013, S1)', () => {
    const options = panelWebviewOptions('dist-root');
    expect(options).toEqual({ enableScripts: true, localResourceRoots: ['dist-root'] });
    const registration = editorRegistrationOptions();
    expect(registration.webviewOptions?.retainContextWhenHidden ?? false).toBe(false);
  });
});

// ── 가짜 엔진·상태·화면 ─────────────────────────────────────────────────────────────

interface FakeEngine extends ControllerEngine {
  text: string;
  readonly loads: string[];
  /** 사용자가 웹뷰에서 고친 것처럼 모델을 바꾸고 원인 command 변경을 낸다 */
  userEdit(text: string): void;
}

function fakeEngine(): FakeEngine {
  const changeListeners: ((cause: string) => void)[] = [];
  const engine: FakeEngine = {
    text: '',
    loads: [],
    load({ text }): EngineLoadResult {
      engine.loads.push(text);
      engine.text = text;
      for (const listener of changeListeners) listener('replace');
      return { ok: true, errors: [] };
    },
    serialize: () => engine.text,
    // SPEC-AREA-001 A9(design.md §3.1): ControllerEngine의 탭 읽기를 더함(탭 없음)
    getSubjectAreaId: () => null,
    getViewOptions: () => ({}),
    setViewOptions: () => undefined,
    onChange: (listener) => void changeListeners.push(listener),
    onViewportChange: () => undefined,
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setViewport: () => undefined,
    fitAll: () => undefined,
    setTheme: () => undefined,
    release: () => undefined,
    userEdit(text) {
      engine.text = text;
      for (const listener of changeListeners) listener('command');
    },
  };
  return engine;
}

function memoryState(): { getState(): unknown; setState(state: unknown): void } {
  let state: unknown;
  return {
    getState: () => state,
    setState: (next) => {
      state = next;
    },
  };
}

function silentView() {
  return {
    showErrors: () => undefined,
    showNotice: () => undefined,
    showUnsupported: () => undefined,
  };
}
