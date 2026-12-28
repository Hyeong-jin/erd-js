// 미리보기 스파이크 스크립트 (SPEC-MDVIEW-001 plan.md §F M3 S1·S2·S4, design.md §7.3·§7.4·§7.6·§7.7). 출하하지 않는다.
// scripts/build-preview-spike.mjs가 out/preview-spike/preview.js(고전 IIFE)로 묶고, 그 폴더의 스파이크 확장이
// markdown.previewScripts로 미리보기에 넣는다. 실제 M1·M2 코드(renderErdBlocks, activation: 'click')를 그대로 부른다.
// 관찰값은 미리보기 오른쪽 위의 고정 상자 <pre id="erd-spike">와 콘솔 "[erd-spike] ..." 줄로 남긴다(화면 캡처로 읽는다).
// acquireVsCodeApi를 부르지 않고 확장에 메시지를 보내지 않으며 문서를 고치지 않는다(design.md §7.3).
import { createErd, erdAdapter, loadSchema, type ErdEditor, type Viewport } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import {
  RENDERED_ATTR,
  renderErdBlocks,
  type ErdBlocks,
  type ErdImageStore,
} from '../../../../packages/markdown/src/index.ts';

const T_SCRIPT = performance.now();
const BLOCK_SELECTOR = 'div.erd-js-block[data-erd-js]';
const VERSION = 'spike-0';
const ms = (n: number): string => `${n.toFixed(1)}ms`;
const describe = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);
const countBlocks = (): number => document.querySelectorAll(BLOCK_SELECTOR).length;

// ---------- 관찰 상자 ----------
const lines = new Map<string, string>();
const logged = new Map<string, string>();
let panel: HTMLPreElement | null = null;
let compact = false;

function ensurePanel(): HTMLPreElement {
  if (panel?.isConnected) return panel;
  panel = document.createElement('pre');
  panel.id = 'erd-spike';
  panel.title = '누르면 접기/펴기';
  panel.style.cssText = [
    'position:fixed',
    'top:4px',
    'right:4px',
    'z-index:2147483647',
    'margin:0',
    'max-width:min(62ch,56vw)',
    'max-height:70vh',
    'overflow:auto',
    'padding:8px 10px',
    'background:#000',
    'color:#ffeb3b',
    'border:3px solid #ffeb3b',
    'font:13px/1.4 Menlo,Consolas,monospace',
    'white-space:pre-wrap',
    'word-break:break-all',
    'pointer-events:auto',
  ].join(';');
  panel.addEventListener('click', () => {
    compact = !compact;
    paint();
  });
  // morphdom은 body의 자식을 맞춘다. 상자를 html 바로 아래에 두어 갱신이 지우지 않게 한다(지워지면 다시 단다)
  document.documentElement.append(panel);
  return panel;
}

function set(key: string, text: string): void {
  lines.set(key, text);
  paint();
}

function paint(): void {
  const order = [
    'S1-4',
    'S1-1',
    'S1-2',
    'S1-3',
    'S1',
    'S2-w',
    'S2-e',
    'S2-l',
    'S2-i',
    'S2-d',
    'S2-g',
    'S2-v',
    'S4',
    'S4-q',
    'err',
  ];
  const body = order
    .filter((k) => lines.has(k) && (!compact || k === 'S1' || k === 'S4' || k === 'S2-v'))
    .map((k) => `[${k}] ${lines.get(k) ?? ''}`);
  const header = `erd-spike ${VERSION}  t=${ms(performance.now())}  theme=${themeKind() ?? '-'}`;
  ensurePanel().textContent = [header, ...body].join('\n');
  for (const k of order) {
    const v = lines.get(k);
    if (v !== undefined && logged.get(k) !== v) {
      logged.set(k, v);
      console.log(`[erd-spike] [${k}] ${v}`);
    }
  }
}

// ---------- S2: CSP 위반, 워커 관찰(엔진보다 먼저 단다) ----------
const violations = new Map<string, number>();
let lastBlocked = '';
document.addEventListener('securitypolicyviolation', (event) => {
  const key = event.effectiveDirective || event.violatedDirective;
  violations.set(key, (violations.get(key) ?? 0) + 1);
  lastBlocked = `${key} ← ${event.blockedURI || '(inline)'}`;
  const total = [...violations.values()].reduce((a, b) => a + b, 0);
  const list = [...violations.entries()].map(([k, n]) => `${k}×${n}`).join(', ');
  set('S2-v', `CSP violations=${total} {${list}} last: ${lastBlocked}`);
});
set('S2-v', 'CSP violations=0');

interface WorkerAttempt {
  readonly type: string;
  outcome: string;
}
const engineWorkers: WorkerAttempt[] = [];
let mainThreadWarning = false;
const OriginalWorker = window.Worker;
if (typeof OriginalWorker === 'function') {
  // 엔진이 여는 워커를 관찰만 한다(동작은 바꾸지 않는다). 아래 직접 시험은 OriginalWorker를 쓴다
  window.Worker = class WatchedWorker extends OriginalWorker {
    constructor(url: string | URL, options?: WorkerOptions) {
      const attempt: WorkerAttempt = { type: options?.type ?? 'classic', outcome: 'pending' };
      engineWorkers.push(attempt);
      try {
        super(url, options);
      } catch (error) {
        attempt.outcome = `sync-throw(${describe(error)})`;
        reportEngineWorkers();
        throw error;
      }
      attempt.outcome = 'created';
      this.addEventListener('error', () => {
        attempt.outcome = 'error-event';
        reportEngineWorkers();
      });
      this.addEventListener('message', () => {
        if (attempt.outcome === 'created') attempt.outcome = 'message(works)';
        reportEngineWorkers();
      });
      reportEngineWorkers();
    }
  };
}
const originalWarn = console.warn.bind(console);
console.warn = (...args: unknown[]) => {
  if (args.some((a) => typeof a === 'string' && a.includes('Web Worker is unavailable'))) {
    mainThreadWarning = true;
    reportEngineWorkers();
  }
  originalWarn(...args);
};
function reportEngineWorkers(): void {
  // 엔진마다 워커를 하나씩 열므로 결과별 개수로 줄인다
  const counts = new Map<string, number>();
  for (const w of engineWorkers) {
    const k = `${w.type}:${w.outcome}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const list = [...counts.entries()].map(([k, n]) => `${k}×${n}`).join(', ') || 'none yet';
  set('S2-e', `engine workers [${list}] mainThreadWarning=${mainThreadWarning}`);
}

// ---------- S1-3: WebGL2 컨텍스트 세기(엔진 해제는 loseContext를 부른다, create-erd.ts) ----------
interface TrackedContext {
  readonly gl: WebGL2RenderingContext;
  readonly canvas: HTMLCanvasElement;
}
const tracked: TrackedContext[] = [];
const seen = new WeakSet<object>();
const probeCanvases = new WeakSet<HTMLCanvasElement>();
type GetContext = (this: HTMLCanvasElement, type: string, attributes?: unknown) => unknown;
const originalGetContext = HTMLCanvasElement.prototype.getContext as unknown as GetContext;
(HTMLCanvasElement.prototype as unknown as { getContext: GetContext }).getContext = function (
  this: HTMLCanvasElement,
  type: string,
  attributes?: unknown,
): unknown {
  const context = originalGetContext.call(this, type, attributes);
  if (type === 'webgl2' && context && !seen.has(context as object) && !probeCanvases.has(this)) {
    seen.add(context as object);
    tracked.push({ gl: context as WebGL2RenderingContext, canvas: this });
  }
  return context;
};
const liveContexts = (): number => tracked.filter((t) => !t.gl.isContextLost()).length;
const canvasesInBlocks = (): number => document.querySelectorAll(`${BLOCK_SELECTOR} canvas`).length;

// ---------- 테마(design.md §7.5 대응 표) ----------
function themeKind(): string | undefined {
  return document.body?.dataset.vscodeThemeKind;
}
const themeName = (): 'light' | 'dark' => {
  const kind = themeKind();
  return kind === 'vscode-dark' || kind === 'vscode-high-contrast' ? 'dark' : 'light';
};

// ---------- 렌더와 블록 키(design.md §7.4) ----------
const images = new Map<string, Blob>();
const memoryStore: ErdImageStore = {
  get: async (key) => images.get(key) ?? null,
  set: async (key, image) => {
    images.set(key, image);
  },
};

/** FNV-1a 32비트(패키지 캐시 키와 같은 계열) */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

let handle: ErdBlocks | null = null;
const keyOf = new Map<HTMLElement, string>();
const blockByKey = new Map<string, HTMLElement>();
/** renderErdBlocks가 블록에 더한 자식(되돌림 관찰용) */
const addedChildren = new Map<HTMLElement, Element[]>();
let renders = 0;

function render(): void {
  const found = [...document.querySelectorAll<HTMLElement>(BLOCK_SELECTOR)].filter(
    (el) => !el.hasAttribute(RENDERED_ATTR),
  );
  const before = new Map(found.map((el) => [el, new Set(el.children)]));
  const counts = new Map<string, number>();
  const keys = found.map((el) => {
    const hash = fnv(el.querySelector('code')?.textContent ?? '');
    const n = counts.get(hash) ?? 0;
    counts.set(hash, n + 1);
    return `${hash}#${n}`;
  });
  handle = renderErdBlocks(document.body, {
    activation: 'click',
    height: 360,
    editor: { theme: themeName(), fonts: { webFonts: [] } },
    active: {
      editor: { readOnly: true, ui: erdUi({ toolbar: false }) },
      hideInline: ['inspector', 'minimap'],
    },
    cache: { store: memoryStore, version: VERSION },
  });
  renders += 1;
  keyOf.clear();
  blockByKey.clear();
  addedChildren.clear();
  handle.blocks.forEach((block) => {
    const i = found.indexOf(block);
    const key = i >= 0 ? keys[i] : undefined;
    if (key === undefined) return;
    keyOf.set(block, key);
    blockByKey.set(key, block);
    const old = before.get(block) ?? new Set<Element>();
    addedChildren.set(
      block,
      [...block.children].filter((c) => !old.has(c)),
    );
  });
}

// ---------- S1-4: 처음 내용 삽입과 우리 스크립트 순서 ----------
const startState = {
  readyState: document.readyState,
  blocksAtScript: countBlocks(),
};
let firstContentAt: number | null = startState.blocksAtScript > 0 ? T_SCRIPT : null;
let startRuleAt: number | null = null;
let blocksAtStartRule = -1;
let lateRender = false;

function reportOrder(): void {
  const first =
    firstContentAt === null
      ? 'not yet'
      : startState.blocksAtScript > 0
        ? 'before script (blocks already present)'
        : `${ms(firstContentAt)} (after script)`;
  set(
    'S1-4',
    `script start ${ms(T_SCRIPT)} readyState=${startState.readyState} blocksAtScript=${startState.blocksAtScript}; ` +
      `first content: ${first}; start rule ran ${startRuleAt === null ? '-' : ms(startRuleAt)} ` +
      `blocksAtStartRule=${blocksAtStartRule}${lateRender ? ' → rendered late on first insertion' : ''}`,
  );
}

const contentObserver = new MutationObserver(() => {
  if (firstContentAt === null && countBlocks() > 0) {
    firstContentAt = performance.now();
    reportOrder();
    // 시작 규칙이 블록을 못 찾았으면 처음 삽입 때 렌더한다(관찰값에 표시)
    if (startRuleAt !== null && blocksAtStartRule === 0 && handle === null) {
      lateRender = true;
      render();
      reportOrder();
    }
  }
  if (firstContentAt !== null) contentObserver.disconnect();
});
contentObserver.observe(document.documentElement, { childList: true, subtree: true });

// ---------- S1-1·2·3: 갱신 처리(기본안 (a): 해제 → 다시 렌더 → 키로 복원) ----------
const timings: { usable: number; activated: number; key: string }[] = [];
let refreshes = 0;
let lastRestore = '';

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length === 0
    ? Number.NaN
    : s.length % 2
      ? (s[m] ?? 0)
      : ((s[m - 1] ?? 0) + (s[m] ?? 0)) / 2;
}

function reportS1(): void {
  const last = timings.slice(-10);
  const usable = last.map((t) => t.usable);
  const med = median(usable);
  set(
    'S1-2',
    `last ${last.length} (event→usable frame) [${usable.map((v) => v.toFixed(0)).join(', ')}] ` +
      `median=${Number.isNaN(med) ? '-' : ms(med)}; activate() returned [${last.map((t) => t.activated.toFixed(0)).join(', ')}]; ${lastRestore}`,
  );
  const live = liveContexts();
  set(
    'S1-3',
    `after N=${refreshes} refreshes: live WebGL2=${live} (created ${tracked.length}), canvases in blocks=${canvasesInBlocks()}, renders=${renders}`,
  );
  const verdict =
    timings.length === 0
      ? 'no timed refresh yet (activate the 50-table block, then edit)'
      : med <= 500 && live <= 2
        ? '(a) keeps: median<=500ms and live<=2'
        : '(a) FAILS rule → blocker for (b)';
  set('S1', `verdict hint: ${verdict}`);
}

window.addEventListener('vscode.markdown.updateContent', () => {
  const t0 = performance.now();
  refreshes += 1;
  ensurePanel();
  const prev = handle;
  // (1) 되돌림: 갱신(morphdom) 직후, 해제 전에 앞 블록을 본다
  if (prev) {
    const blocks = prev.blocks;
    const connected = blocks.filter((b) => b.isConnected).length;
    const kept = blocks.filter((b) => b.hasAttribute(RENDERED_ATTR)).length;
    const extras = [...addedChildren.values()].flat();
    const detached = extras.filter((c) => !c.isConnected).length;
    // 세 결과: 같은 요소가 제자리에서 원래 모양으로 돌아감(morphdom 예상) / 요소째 바뀜 / 처리 상태가 남음
    const outcome =
      connected === 0
        ? 'REPLACED (old block elements detached)'
        : kept === 0 && detached === extras.length
          ? 'REVERTED in place (attr removed, placeholders detached)'
          : 'NOT reverted (processed state survived)';
    set(
      'S1-1',
      `refresh #${refreshes}: old blocks connected ${connected}/${blocks.length}, processed attr kept ${kept}/${blocks.length}, ` +
        `added placeholders detached ${detached}/${extras.length}, live WebGL2 before release=${liveContexts()}, ` +
        `blocks in DOM=${countBlocks()} → ${outcome}`,
    );
  }
  // (2) 기본안 (a)
  const active = prev?.activeBlock() ?? null;
  const key = active ? keyOf.get(active) : undefined;
  const expanded = prev?.isExpanded() ?? false;
  let viewport: Viewport | null = null;
  if (active && prev) viewport = prev.editorOf(active)?.getViewport() ?? null;
  prev?.release();
  handle = null;
  render();
  if (!key) {
    lastRestore = 'no active block before refresh';
    reportS1();
    return;
  }
  const target = blockByKey.get(key);
  const next = handle as ErdBlocks | null;
  if (!target || !next || !next.activate(target, { expanded })) {
    lastRestore = `restore FAILED key=${key} found=${Boolean(target)}`;
    reportS1();
    return;
  }
  if (viewport) next.editorOf(target)?.setViewport(viewport);
  const tActivated = performance.now() - t0;
  requestAnimationFrame(() => {
    const editor: ErdEditor | null = next.editorOf(target);
    const usable = editor !== null && target.querySelector('canvas') !== null;
    const after = editor?.getViewport();
    const same =
      viewport && after
        ? Math.abs(after.x - viewport.x) < 0.5 &&
          Math.abs(after.y - viewport.y) < 0.5 &&
          Math.abs(after.zoom - viewport.zoom) < 1e-6
        : null;
    timings.push({ usable: performance.now() - t0, activated: tActivated, key });
    lastRestore = `restored key=${key} usable=${usable} expanded=${next.isExpanded()} viewportSame=${same}`;
    reportS1();
  });
});

// ---------- S2: 직접 시험 ----------
function tryWorker(type: WorkerType): Promise<string> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      const url = URL.createObjectURL(
        new Blob(['self.postMessage("ok")'], { type: 'text/javascript' }),
      );
      worker = new OriginalWorker(url, { type });
    } catch (error) {
      resolve(`sync-throw(${describe(error)})`);
      return;
    }
    const timer = setTimeout(() => {
      worker.terminate();
      resolve('timeout(3s, no message/error)');
    }, 3000);
    worker.addEventListener('message', () => {
      clearTimeout(timer);
      worker.terminate();
      resolve('works(message)');
    });
    worker.addEventListener('error', (event) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(`error-event(${event.message || 'no message'})`);
    });
  });
}

function pngBlob(): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = 4;
  canvas.height = 3;
  const g = canvas.getContext('2d');
  if (g) {
    g.fillStyle = '#c00';
    g.fillRect(0, 0, 4, 3);
  }
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

async function decodeChecks(): Promise<void> {
  const blob = await pngBlob().catch(() => null);
  if (!blob) {
    set('S2-i', 'createImageBitmap(Blob): skipped (toBlob gave null)');
    return;
  }
  try {
    const bitmap = await createImageBitmap(blob);
    set('S2-i', `createImageBitmap(Blob): ok ${bitmap.width}x${bitmap.height}`);
    bitmap.close();
  } catch (error) {
    set('S2-i', `createImageBitmap(Blob): FAIL ${describe(error)}`);
  }
  const loadImage = (src: string): Promise<string> =>
    new Promise((resolve) => {
      const image = new Image();
      const timer = setTimeout(() => resolve('timeout(3s)'), 3000);
      image.onload = () => {
        clearTimeout(timer);
        resolve(`ok ${image.naturalWidth}x${image.naturalHeight}`);
      };
      image.onerror = () => {
        clearTimeout(timer);
        resolve('FAIL(error event)');
      };
      image.src = src;
    });
  const dataUrl = await new Promise<string | null>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(blob);
  });
  const viaData = dataUrl ? await loadImage(dataUrl) : 'FAIL(FileReader)';
  const blobUrl = URL.createObjectURL(blob);
  const viaBlob = await loadImage(blobUrl);
  URL.revokeObjectURL(blobUrl);
  set('S2-d', `data: URL + Image: ${viaData}; (info) blob: URL + Image: ${viaBlob}`);
}

function webgl2Check(): void {
  try {
    const canvas = document.createElement('canvas');
    probeCanvases.add(canvas);
    const gl = canvas.getContext('webgl2');
    set('S2-g', `WebGL2 available: ${gl ? 'yes' : 'NO'}`);
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch (error) {
    set('S2-g', `WebGL2 available: NO (${describe(error)})`);
  }
}

/** 위치 없는 스키마로 화면 밖 엔진을 만들어 자동 배치가 끝나는지(워커 실패 시 메인 스레드 대체) 본다 */
function layoutProbe(): void {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:480px;height:320px';
  document.documentElement.append(host);
  const text =
    'erd 1\ntable pa {\n  id INTEGER [pk]\n}\ntable pb {\n  id INTEGER [pk]\n  pa_id INTEGER\n}\n' +
    'table pc {\n  id INTEGER [pk]\n  pb_id INTEGER\n}\nrel pa(id) ||..o{ pb(pa_id)\nrel pb(id) ||..o{ pc(pb_id)\n';
  const start = performance.now();
  let editor: ErdEditor;
  try {
    editor = createErd(host, {
      fonts: { webFonts: [] },
      schema: loadSchema(text, erdAdapter).schema,
    });
  } catch (error) {
    set('S2-l', `layout probe: engine FAILED ${describe(error)}`);
    host.remove();
    return;
  }
  for (const c of host.querySelectorAll('canvas')) probeCanvases.add(c);
  const timer = setInterval(() => {
    const positioned = (editor.serialize('erd').match(/^@pos /gm) ?? []).length;
    const elapsed = performance.now() - start;
    if (positioned >= 3 || elapsed > 15000) {
      clearInterval(timer);
      set(
        'S2-l',
        positioned >= 3
          ? `layout probe (3 unpositioned tables): layout DONE in ${ms(elapsed)}`
          : `layout probe: NOT done after ${ms(elapsed)} (@pos=${positioned}/3)`,
      );
      editor.release();
      host.remove();
    } else {
      set('S2-l', `layout probe: waiting ${ms(elapsed)} (@pos=${positioned}/3)`);
    }
  }, 100);
}

async function s2(): Promise<void> {
  webgl2Check();
  set(
    'S2-w',
    `blob: module worker: ${await tryWorker('module')}; classic: ${await tryWorker('classic')}`,
  );
  await decodeChecks();
  layoutProbe();
}

// ---------- S4: IndexedDB 유지 ----------
const DB = 'erd-js-preview-spike';
const STORE = 'kv';
const FIRST_KEY = 'erd-js:spike:first-run';
const LOADS_KEY = 'erd-js:spike:loads';

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IDBRequest error'));
  });
}

async function s4(): Promise<void> {
  let db: IDBDatabase;
  try {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
    };
    db = await request(open);
  } catch (error) {
    set('S4', `IndexedDB open FAILED ${describe(error)} origin=${location.origin}`);
    return;
  }
  try {
    const read = db.transaction(STORE, 'readonly').objectStore(STORE);
    const first = (await request(read.get(FIRST_KEY))) as string | undefined;
    const loads = ((await request(read.get(LOADS_KEY))) as number | undefined) ?? 0;
    const write = db.transaction(STORE, 'readwrite').objectStore(STORE);
    const now = new Date().toISOString();
    if (first === undefined) await request(write.put(now, FIRST_KEY));
    await request(write.put(loads + 1, LOADS_KEY));
    let local = 'n/a';
    try {
      local = localStorage.getItem(FIRST_KEY) ?? 'absent';
      if (local === 'absent') localStorage.setItem(FIRST_KEY, now);
    } catch (error) {
      local = `FAIL ${describe(error)}`;
    }
    set(
      'S4',
      `IndexedDB open=ok key ${first === undefined ? 'ABSENT (wrote now ' + now + ')' : 'EXISTS stored=' + first} ` +
        `loads(before this)=${loads}; localStorage key=${local}; origin=${location.origin}`,
    );
  } catch (error) {
    set('S4', `IndexedDB read/write FAILED ${describe(error)}`);
  }
  try {
    const estimate = await navigator.storage?.estimate();
    const persisted = await navigator.storage?.persisted();
    set(
      'S4-q',
      `storage estimate usage=${estimate?.usage ?? '?'} quota=${estimate?.quota ?? '?'} persisted=${persisted ?? '?'}`,
    );
  } catch (error) {
    set('S4-q', `storage estimate FAILED ${describe(error)}`);
  }
}

// ---------- 시작(design.md §7.3 시작 규칙) ----------
window.addEventListener('error', (event) => set('err', `window error: ${event.message}`));
window.addEventListener('unhandledrejection', (event) =>
  set('err', `unhandled rejection: ${describe(event.reason)}`),
);

function start(): void {
  startRuleAt = performance.now();
  blocksAtStartRule = countBlocks();
  ensurePanel();
  if (blocksAtStartRule > 0) render();
  reportOrder();
  reportEngineWorkers();
  reportS1();
  void s2();
  void s4();
}

reportOrder();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => setTimeout(start, 0), { once: true });
} else {
  start();
}
