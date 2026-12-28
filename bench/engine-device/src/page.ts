// 기준 기기 측정 페이지 (SPEC-ENGINE-001 T-006·T-067, design.md §9.3). kit.ts가 배포 빌드 설정으로 묶어 내준다.
// 순서: GPU·브라우저 확인 → (사용자가 "측정 시작"을 누르면) 모든 시나리오를 차례로 재생 → 서버에 한 번 보내 기록 파일들을 쓴다.
// GPU는 WEBGL_debug_renderer_info 문자열로만 판정한다. CPU 모델로 GPU를 추정하지 않는다.
// M2: 테이블 드래그(전체 보기·컬럼 수준 확대, 합성 포인터 이벤트)와 속성 편집 반영(공개 API execute → 다음 프레임).
// M4: 엔진을 기본 옵션으로 붙인다(웹 글꼴 "Pretendard" 대기 → SDF 글리프). 시나리오마다 시작 화면에서 글리프 생성이
// 끝날 때까지 settle 프레임 기다린 뒤 잰다(첫 화면 글리프 생성은 "불러오기 → 첫 프레임"과 별개의 일회성 비용).
// M8 일괄 측정(T-067): 보기 옵션·그림자 켬(기록만), 웹 글꼴 늦게 도착(테이블 크기 다시 맞추기, 기록만), 자동 배치 중 패닝(M7),
// 그리고 진단 묶음(diag.js, 개발 빌드)으로 멀리 단계 관계선 상한 자료와 AC-ENG-006 (a) 재판정을 한 흐름에서 잰다.
import { createErd, type ErdEditor, type Schema } from '@erd-js/core';
import { nextFrame, runFrames, waitFrames, type Viewport } from './frames.js';
import {
  classifyBrowser,
  classifyGpu,
  latencyStats,
  type BrandVersion,
  type FontRefit,
  type FrameStats,
  type LatencyStats,
  type LayoutPanInfo,
  type ScenarioKey,
  type SessionPayload,
} from './metrics.js';
import type { PageConfig } from './kit.js';

/** kit.ts FONT_FAMILY와 같은 이름(측정 페이지 @font-face). page.ts는 브라우저 묶음이라 kit.ts를 값으로 import하지 않는다 */
const FONT_FAMILY = 'Pretendard';

let warmup = 30;
/** 시나리오 시작 화면에서 기다리는 프레임 수(기본 120 = 글리프 생성 예산 4 ms로 화면 하나의 글자를 만드는 데 충분한 2초) */
let settleFrames = 120;

interface UaData {
  getHighEntropyValues(hints: string[]): Promise<{
    fullVersionList?: BrandVersion[];
    platform?: string;
    platformVersion?: string;
  }>;
}

const panel = document.createElement('div');
panel.style.cssText =
  'position:fixed;left:16px;top:16px;max-width:760px;max-height:calc(100% - 32px);overflow:auto;' +
  'background:#fff;border:1px solid #C5CED8;padding:16px 20px;z-index:1;color:#1E2A36';
document.body.appendChild(panel);

/** 측정 중 진행 표시(시나리오 사이에만 바뀐다. 측정 구간 동안은 그대로라 그리기에 끼어들지 않는다) */
const progressBox = document.createElement('div');
progressBox.style.cssText =
  'position:fixed;left:8px;bottom:8px;z-index:2;background:#1E2A36;color:#fff;padding:4px 10px;' +
  'font:13px/1.4 system-ui,sans-serif;display:none';
document.body.appendChild(progressBox);

function show(html: string): void {
  panel.style.display = 'block';
  panel.innerHTML = html;
}

const esc = (s: string): string =>
  s.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string,
  );

function probeGpu(): { renderer: string; vendor: string } {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return { renderer: '', vendor: '' };
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const info = {
    renderer: ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '',
    vendor: ext ? String(gl.getParameter(ext.UNMASKED_VENDOR_WEBGL)) : '',
  };
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return info;
}

const localDate = (): string => {
  const d = new Date();
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

let hidden = false;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') hidden = true;
});

/** 시작 화면을 두고 settle 프레임 기다린다(글꼴·글리프 준비) */
async function settleAt(editor: ErdEditor, viewport: Viewport) {
  editor.setViewport(viewport);
  await waitFrames(settleFrames);
}

async function panFitScenario(editor: ErdEditor, frames: number, w: number): Promise<FrameStats> {
  // 전체 보기 패닝: 화면 너비의 1/4만큼 좌우로 흔든다(4초 주기)
  editor.fitAll();
  const fit = editor.getViewport();
  await settleAt(editor, fit);
  return runFrames(frames, warmup, (i) => {
    const dx = (w / fit.zoom) * 0.25 * Math.sin((2 * Math.PI * i) / 240);
    editor.setViewport({ x: fit.x + dx, y: fit.y, zoom: fit.zoom });
  });
}

async function panColumnScenario(
  editor: ErdEditor,
  frames: number,
  schema: Schema,
): Promise<FrameStats> {
  // 컬럼 수준 확대(배율 1) 패닝: 첫 테이블 근처에서 400 CSS px 범위로 대각선 왕복
  const first = schema.tables[0]?.position ?? { x: 0, y: 0 };
  await settleAt(editor, { x: first.x - 40, y: first.y - 40, zoom: 1 });
  return runFrames(frames, warmup, (i) => {
    const t = Math.sin((2 * Math.PI * i) / 240) * 200;
    editor.setViewport({ x: first.x - 40 + t, y: first.y - 40 + t * 0.6, zoom: 1 });
  });
}

async function zoomScenario(
  editor: ErdEditor,
  frames: number,
  w: number,
  h: number,
): Promise<FrameStats> {
  // 확대·축소 반복: 전체 보기 가운데를 고정하고 배율을 전체 보기 ↔ 1 사이에서 로그 비율로 오간다
  editor.fitAll();
  const fit = editor.getViewport();
  await settleAt(editor, fit);
  const cx = fit.x + w / 2 / fit.zoom;
  const cy = fit.y + h / 2 / fit.zoom;
  return runFrames(frames, warmup, (i) => {
    const s = (1 - Math.cos((2 * Math.PI * i) / 240)) / 2;
    const z = Math.exp(Math.log(fit.zoom) * (1 - s));
    editor.setViewport({ x: cx - w / 2 / z, y: cy - h / 2 / z, zoom: z });
  });
}

// ── M2 시나리오: 테이블 드래그(두 배율), 속성 편집 반영 ─────────────────────────────────────────────
/** 속성 편집 반영: 버리는 준비 편집 수와 재는 편집 수 */
const EDIT_WARMUP = 4;
const EDIT_SAMPLES = 30;
/** 편집 사이에 쉬는 프레임 수(앞 편집의 그리기가 다음 표본에 섞이지 않게) */
const EDIT_GAP_FRAMES = 5;
/** 잡을 테이블을 찾을 때 눌러 보는 후보 수 */
const GRAB_CANDIDATES = 60;

/** 캔버스에 포인터 이벤트를 보낸다. 측정 중에는 사람이 손을 대지 않으므로 드래그를 합성 포인터 이벤트로 재생한다 */
function pointer(canvas: HTMLCanvasElement, type: string, x: number, y: number, buttons: number) {
  canvas.dispatchEvent(
    new PointerEvent(type, {
      pointerId: 1,
      pointerType: 'mouse',
      isPrimary: true,
      clientX: x,
      clientY: y,
      button: 0,
      buttons,
      bubbles: true,
      cancelable: true,
    }),
  );
}

/**
 * 잡을 수 있는 테이블 헤더의 화면 점. 화면 가운데에 가까운 테이블부터 헤더 자리를 눌러 보고, 테이블 하나만 선택되면 그 점을 쓴다
 * (멀리 단계에서는 관계선이 테이블 위에 그려져 먼저 잡힐 수 있다). 고른 테이블이 아니어도 테이블이면 받는다: 벤치마크 위치는
 * SPEC-CORE-001 추정 크기로 배치해 엔진의 내용 맞춤 크기(design.md §3.3.1)로는 테이블이 겹칠 수 있고, 그 점의 맨 위 테이블이 잡힌다.
 * 눌러 보기는 끌지 않고 놓으므로 모델을 바꾸지 않는다.
 */
function grabTable(
  editor: ErdEditor,
  canvas: HTMLCanvasElement,
  schema: Schema,
): { x: number; y: number } | null {
  const v = editor.getViewport();
  const r = canvas.getBoundingClientRect();
  const cx = v.x + r.width / 2 / v.zoom;
  const cy = v.y + r.height / 2 / v.zoom;
  const placed = schema.tables.filter((t) => t.position);
  const dist = (t: (typeof placed)[number]) =>
    Math.hypot((t.position?.x ?? 0) - cx, (t.position?.y ?? 0) - cy);
  const candidates = [...placed].sort((a, b) => dist(a) - dist(b)).slice(0, GRAB_CANDIDATES);
  const tableIds = new Set(schema.tables.map((t) => t.id));
  for (const t of candidates) {
    const x = r.left + ((t.position?.x ?? 0) + 20 - v.x) * v.zoom;
    const y = r.top + ((t.position?.y ?? 0) + 10 - v.y) * v.zoom;
    if (x < r.left || y < r.top || x >= r.right || y >= r.bottom) continue;
    pointer(canvas, 'pointerdown', x, y, 1);
    const selected = editor.getSelection();
    pointer(canvas, 'pointerup', x, y, 0);
    if (selected.length === 1 && tableIds.has(selected[0] as string)) return { x, y };
  }
  return null;
}

/**
 * 테이블 드래그: 잡은 테이블을 화면 반지름 100 CSS px로 원을 그리며 끈다(4초 주기). 끝나면 실행 취소로 되돌린다.
 * grabView가 있으면 그 화면에서 테이블을 잡은 뒤(누른 채로) measureView로 바꿔 잰다. 전체 보기(멀리 단계)에서는 관계선이
 * 테이블 위에 그려져 먼저 잡히므로(design.md §5 마우스 아래 요소 순서) 컬럼 수준에서 잡고 전체 보기로 바꾼다.
 */
async function dragScenario(
  editor: ErdEditor,
  canvas: HTMLCanvasElement,
  frames: number,
  schema: Schema,
  measureView: Viewport,
  grabView: Viewport = measureView,
): Promise<FrameStats> {
  await settleAt(editor, grabView);
  const grab = grabTable(editor, canvas, schema);
  if (!grab) throw new Error('잡을 테이블을 찾지 못함');
  pointer(canvas, 'pointerdown', grab.x, grab.y, 1);
  if (grabView !== measureView) await settleAt(editor, measureView);
  let last = grab;
  const stats = await runFrames(frames, warmup, (i) => {
    const a = (2 * Math.PI * i) / 240;
    last = { x: grab.x + 100 * Math.sin(a), y: grab.y + 100 * (1 - Math.cos(a)) };
    pointer(canvas, 'pointermove', last.x, last.y, 1);
  });
  pointer(canvas, 'pointerup', last.x, last.y, 0);
  editor.undo();
  return stats;
}

/**
 * 속성 편집 반영: 공개 API execute로 첫 테이블의 논리명을 두 값 사이에서 바꾸고, 그 변경을 그린 프레임 다음 프레임까지의 시간을 잰다.
 * 앞쪽 편집은 버린다(새 글자의 글리프 생성은 첫 편집에서 끝난다). 끝나면 실행 취소로 되돌린다.
 */
async function editScenario(editor: ErdEditor, schema: Schema): Promise<LatencyStats> {
  const first = schema.tables[0];
  if (!first?.position) throw new Error('첫 테이블에 위치가 없음');
  await settleAt(editor, { x: first.position.x - 40, y: first.position.y - 40, zoom: 1 });
  const original = first.logicalName ?? first.physicalName;
  const names = [`${original} 수정`, original];
  const samples: number[] = [];
  let done = 0;
  try {
    for (let i = 0; i < EDIT_WARMUP + EDIT_SAMPLES; i++) {
      const t0 = performance.now();
      const result = editor.execute({
        type: 'updateTable',
        tableId: first.id,
        set: { logicalName: names[i % 2] as string },
      });
      if (!result.ok) throw new Error(`execute 거부: ${result.reason.code}`);
      done++;
      await nextFrame();
      await nextFrame();
      if (i >= EDIT_WARMUP) samples.push(performance.now() - t0);
      for (let k = 0; k < EDIT_GAP_FRAMES; k++) await nextFrame();
    }
  } finally {
    for (let k = 0; k < done; k++) editor.undo();
  }
  return latencyStats(samples);
}

// ── M6·M8 기록 전용 시나리오 ─────────────────────────────────────────────────────────────────────
/** 웹 글꼴 늦게 도착: 이 이름의 @font-face는 서버가 늦게 내준다(kit.ts) */
async function fontRefitScenario(
  container: HTMLElement,
  schema: Schema,
  family: string,
): Promise<FontRefit> {
  const loaded = (): boolean =>
    [...document.fonts].some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded');
  const t0 = performance.now();
  const editor = createErd(container, { schema, fonts: { webFonts: [family] } });
  await nextFrame();
  await nextFrame();
  const firstFrameMs = performance.now() - t0;
  // 첫 프레임 뒤 프레임 간격을 모은다: 글꼴이 오면 60프레임 더, 끝까지 안 오면 600프레임에서 멈춘다
  const times: number[] = [await nextFrame()];
  let arrival: number | null = null;
  for (let i = 0; i < 600; i++) {
    if (arrival === null && loaded()) arrival = times.length - 1;
    if (arrival !== null && times.length - 1 - arrival >= 60) break;
    times.push(await nextFrame());
  }
  editor.release();
  const intervals = times.slice(1).map((t, i) => t - (times[i] as number));
  const after = arrival === null ? [] : intervals.slice(arrival, arrival + 5);
  return {
    firstFrameMs,
    arrivalMs: arrival === null ? null : (times[arrival] as number) - t0,
    refitFrameMs: after.length ? Math.max(...after) : null,
    maxMs: intervals.length ? Math.max(...intervals) : 0,
    frames: intervals.length,
  };
}

interface HoldingWorkers {
  /** 워커가 처음 결과를 보낸 시각(performance.now). 아직이면 null */
  arrivedAt(): number | null;
  /** 붙잡은 결과를 엔진에 넘기고 이후 결과는 바로 넘긴다 */
  release(): void;
  /** 창의 Worker를 되돌린다 */
  restore(): void;
}

interface LayoutWorkerShape {
  onmessage: ((event: MessageEvent) => void) | null;
  onerror: ((event: unknown) => void) | null;
  postMessage(message: unknown, transfer: Transferable[]): void;
  terminate(): void;
}

/**
 * 배치 워커 결과를 붙잡는 창 Worker 대체(엔진 코드는 바꾸지 않는다. 엔진은 마운트 때 창의 Worker로 모듈 워커를 연다, design.md §7).
 * 요청은 실제 모듈 워커로 그대로 보내고, 결과는 release 전까지 엔진에 넘기지 않는다(CI 대리 지표 layoutPan과 같은 방식).
 */
function installHoldingWorker(): HoldingWorkers {
  const holder = window as unknown as { Worker: unknown };
  const Real = holder.Worker as new (url: URL | string, options?: WorkerOptions) => Worker;
  let arrivedAt: number | null = null;
  let holding = true;
  const held: { target: LayoutWorkerShape; event: MessageEvent }[] = [];
  class HoldingWorker implements LayoutWorkerShape {
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    private readonly real: Worker;
    constructor(url: URL | string, options?: WorkerOptions) {
      this.real = new Real(url, options);
      this.real.onmessage = (event) => {
        arrivedAt ??= performance.now();
        if (holding) held.push({ target: this, event });
        else this.onmessage?.(event);
      };
      this.real.onerror = (event) => this.onerror?.(event);
    }
    postMessage(message: unknown, transfer: Transferable[]) {
      this.real.postMessage(message, transfer);
    }
    terminate() {
      this.real.terminate();
    }
  }
  holder.Worker = HoldingWorker;
  return {
    arrivedAt: () => arrivedAt,
    release() {
      holding = false;
      for (const { target, event } of held.splice(0)) target.onmessage?.(event);
    },
    restore() {
      holder.Worker = Real;
    },
  };
}

/** 자동 배치 중 패닝(M7): 위치 없는 데이터로 붙이고 배치 결과를 붙잡은 채 전체 보기에서 패닝한다 */
async function layoutPanScenario(
  container: HTMLElement,
  schema: Schema,
  frames: number,
): Promise<{ stats: FrameStats; info: LayoutPanInfo }> {
  const workers = installHoldingWorker();
  try {
    const t0 = performance.now();
    const editor = createErd(container, { schema });
    await nextFrame();
    await nextFrame();
    // 엔진이 마운트 때 맞춘 화면(임시 격자 전체 보기)에서 화면 너비의 1/4만큼 좌우로 흔든다(panFit과 같은 움직임)
    const fit = editor.getViewport();
    const w = container.clientWidth;
    const times: number[] = [];
    const stats = await runFrames(frames, warmup, (i) => {
      times.push(performance.now());
      const dx = (w / fit.zoom) * 0.25 * Math.sin((2 * Math.PI * i) / 240);
      editor.setViewport({ x: fit.x + dx, y: fit.y, zoom: fit.zoom });
    });
    const arrivedAt = workers.arrivedAt();
    const measured = times.slice(warmup + 1);
    const beforeArrival =
      arrivedAt === null ? measured.length : measured.filter((t) => t < arrivedAt).length;
    workers.release();
    const after = [await nextFrame()];
    for (let k = 0; k < 3; k++) after.push(await nextFrame());
    const applyFrameMs = Math.max(...after.slice(1).map((t, k) => t - (after[k] as number)));
    editor.release();
    return {
      stats,
      info: {
        beforeArrival: Math.min(beforeArrival, stats.frames),
        arrivalMs: arrivedAt === null ? null : arrivedAt - t0,
        applyFrameMs: arrivedAt === null ? null : applyFrameMs,
      },
    };
  } finally {
    workers.restore();
  }
}

/** 진단 묶음(diag.ts, 개발 빌드). 묶음 경로는 실행 때 정해 esbuild가 page.js에 합치지 않게 한다 */
type DiagModule = typeof import('./diag.js');

/** 저사양 비교를 뺀 측정 단계 수(진행 표시 "측정 중 n/전체"). M9에 깊이 버퍼 비트 수 읽기를 더해 16 */
const MEASURE_STEPS = 16;

async function measure(
  config: PageConfig,
  gpu: { renderer: string; vendor: string },
  chromeVersion: string,
  platform: string,
): Promise<void> {
  show('<p>데이터를 불러오는 중… (테이블 10,000개)</p>');
  const schema = (await (await fetch('schema.json')).json()) as Schema;
  const unpositioned = (await (await fetch('schema-unpositioned.json')).json()) as Schema;
  panel.style.display = 'none';
  const container = document.createElement('div');
  container.style.cssText = 'position:fixed;inset:0';
  document.body.appendChild(container);
  hidden = document.visibilityState !== 'visible';
  const lowEndRuns = window.devicePixelRatio > 1;
  const total = MEASURE_STEPS + (lowEndRuns ? 1 : 0);
  let step = 0;
  const progress = (label: string, sub = false): void => {
    if (!sub) step++;
    const text = `측정 중 ${step}/${total} — ${label}`;
    progressBox.textContent = text;
    progressBox.style.display = 'block';
    document.title = text;
  };
  const errors: string[] = [];
  /** 한 시나리오의 실패가 나머지를 막지 않게 한다. 실패한 시나리오는 "측정하지 못함"으로 남는다 */
  const attempt = async <T>(label: string, run: () => Promise<T>): Promise<T | null> => {
    progress(label);
    try {
      return await run();
    } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      console.error(error);
      return null;
    }
  };
  const scenarios: Partial<Record<ScenarioKey, FrameStats>> = {};
  const put = (key: ScenarioKey, s: FrameStats | null): void => {
    if (s) scenarios[key] = s;
  };

  progress('불러오기 → 첫 프레임');
  const t0 = performance.now();
  const editor = createErd(container, { schema });
  await nextFrame();
  await nextFrame();
  const firstFrameMs = performance.now() - t0;
  const w = container.clientWidth;
  const h = container.clientHeight;
  // 캔버스 CSS 크기와 드로잉 버퍼 크기를 같은 순간에 읽는다(따로 읽으면 그 사이 창 크기 변화가 섞인다)
  const startCanvas = container.querySelector('canvas');
  const startSize = {
    cssWidth: w,
    cssHeight: h,
    bufferWidth: startCanvas?.width ?? 0,
    bufferHeight: startCanvas?.height ?? 0,
  };
  // 측정 중 창 크기 변화를 기록한다(시나리오마다 화면 크기가 달라지면 값을 비교할 수 없다)
  const windowChanges: string[] = [];
  const sizeText = (): string => `${window.innerWidth}×${window.innerHeight}`;
  let lastSize = sizeText();
  const onWindowResize = (): void => {
    const now = sizeText();
    if (now === lastSize) return;
    if (windowChanges.length === 0) windowChanges.push(lastSize);
    windowChanges.push(now);
    lastSize = now;
  };
  window.addEventListener('resize', onWindowResize);
  put('panFit', await attempt('전체 보기 패닝', () => panFitScenario(editor, config.frames, w)));
  put(
    'panColumn',
    await attempt('컬럼 수준 확대 패닝', () => panColumnScenario(editor, config.frames, schema)),
  );
  put('zoom', await attempt('확대·축소 반복', () => zoomScenario(editor, config.frames, w, h)));
  const canvas = container.querySelector('canvas');
  // M2: 테이블 드래그(전체 보기·컬럼 수준 확대)와 속성 편집 반영
  let edit: LatencyStats | null = null;
  if (canvas) {
    editor.fitAll();
    const fitView = editor.getViewport();
    const firstPos = schema.tables[0]?.position ?? { x: 0, y: 0 };
    const columnView = { x: firstPos.x - 40, y: firstPos.y - 40, zoom: 1 };
    put(
      'dragFit',
      await attempt('테이블 드래그 — 전체 보기', () =>
        dragScenario(editor, canvas, config.frames, schema, fitView, columnView),
      ),
    );
    put(
      'dragColumn',
      await attempt('테이블 드래그 — 컬럼 수준 확대', () =>
        dragScenario(editor, canvas, config.frames, schema, columnView),
      ),
    );
    edit = await attempt('속성 편집 반영', () => editScenario(editor, schema));
  }
  // M6 보기 옵션 비교(기록만): 같은 컬럼 수준 확대 패닝을 이름 모드 both, 어두운 테마로
  put(
    'viewNamesBoth',
    await attempt('보기 옵션 — 이름 모드 both', async () => {
      const r = editor.setView({ names: 'both' });
      if (!r.ok) throw new Error(`setView names: ${r.reason.code}`);
      try {
        return await panColumnScenario(editor, config.frames, schema);
      } finally {
        editor.undo();
      }
    }),
  );
  put(
    'viewDark',
    await attempt('보기 옵션 — 어두운 테마', async () => {
      editor.setTheme('dark');
      try {
        return await panColumnScenario(editor, config.frames, schema);
      } finally {
        editor.setTheme('light');
      }
    }),
  );
  // 그림자 켬(기록만, design.md §11): 그림자는 중간·가까이 단계에서만 그리므로 컬럼 수준 확대 패닝
  put(
    'shadowColumn',
    await attempt('그림자 켬', async () => {
      const r = editor.setView({ tableShadow: true });
      if (!r.ok) throw new Error(`setView tableShadow: ${r.reason.code}`);
      try {
        return await panColumnScenario(editor, config.frames, schema);
      } finally {
        editor.undo();
      }
    }),
  );
  editor.release();
  // 장치 픽셀 비율이 1보다 크면 저사양 상한 1로 같은 패닝을 다시 잰다(픽셀 비용 확인과 DPR 상한 기본값 판단 자료, 기록만)
  if (lowEndRuns) {
    await attempt('저사양 DPR 상한 1 비교', async () => {
      const capped = createErd(container, { schema, lowEnd: { maxPixelRatio: 1 } });
      try {
        put('panFitLowEnd', await panFitScenario(capped, config.frames, w));
        put('panColumnLowEnd', await panColumnScenario(capped, config.frames, schema));
      } finally {
        capped.release();
      }
    });
  }
  const fontRefit = await attempt('웹 글꼴 늦게 도착', () =>
    fontRefitScenario(container, schema, config.lateFont.family),
  );
  const layoutPan = await attempt('자동 배치 중 패닝', () =>
    layoutPanScenario(container, unpositioned, config.frames),
  );
  put('layoutPan', layoutPan?.stats ?? null);
  const diagUrl = new URL('diag.js', location.href).href;
  const diag = await attempt('진단 묶음 불러오기', () => import(diagUrl) as Promise<DiagModule>);
  const farEdges = diag
    ? await attempt('멀리 단계 관계선 상한', () =>
        diag.runFarEdgeSweep({
          container,
          schema,
          frames: config.diagFrames,
          warmup,
          settle: Math.min(settleFrames, 30),
          caps: config.caps,
          zoomSteps: config.zoomSteps,
          progress: (label) => progress(label, true),
        }),
      )
    : null;
  const glyphBudget = diag
    ? await attempt('AC-ENG-006 (a) 글리프 생성 예산', () =>
        diag.runGlyphBudget({ container, progress: (label) => progress(label, true) }),
      )
    : null;
  // M9(T-097): 깊이 버퍼 비트 수(읽은 DEPTH_BITS와 쓴 B_eff)는 계측 래퍼가 있는 진단 묶음에서 읽는다
  const depthBits = diag
    ? await attempt('깊이 버퍼 비트 수', () => diag.readDepthBits({ container, schema }))
    : null;
  progressBox.style.display = 'none';
  window.removeEventListener('resize', onWindowResize);

  const record: SessionPayload = {
    milestones: config.milestones,
    date: localDate(),
    gpu,
    chromeVersion,
    userAgent: navigator.userAgent,
    platform,
    hardwareConcurrency: navigator.hardwareConcurrency,
    devicePixelRatio: window.devicePixelRatio,
    window: startSize,
    data: config.data,
    scenarios,
    ...(edit ? { edit } : {}),
    firstFrameMs,
    font: {
      family: FONT_FAMILY,
      source: '저장소 시험용 글꼴, Pretendard 1.3.9 부분집합',
      loaded: [...document.fonts].some(
        (f) => f.family.replace(/"/g, '') === FONT_FAMILY && f.status === 'loaded',
      ),
    },
    ...(layoutPan ? { layoutPanInfo: layoutPan.info } : {}),
    ...(fontRefit ? { fontRefit } : {}),
    ...(farEdges ? { farEdges } : {}),
    ...(glyphBudget ? { glyphBudget } : {}),
    ...(depthBits ? { depthBits } : {}),
    ...(windowChanges.length ? { windowChanges } : {}),
    ...(errors.length ? { errors } : {}),
    dryRun: config.dryRun,
  };
  container.remove();
  document.title = 'erd-js 기준 기기 측정';
  if (hidden) {
    show(
      '<h2>측정 무효</h2><p>측정 중에 창이 가려지거나 최소화되었습니다. 창을 띄운 채로 새로고침해 다시 측정해 주세요. 기록은 저장하지 않았습니다.</p>',
    );
    return;
  }
  const response = await fetch('record', { method: 'POST', body: JSON.stringify(record) });
  const result = (await response.json()) as { paths?: string[]; error?: string };
  const errorList = errors.length
    ? `<p><b>측정하지 못한 시나리오 ${errors.length}개</b> (기록 파일 "참고"에도 남았습니다)</p><ul>${errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`
    : '';
  show(
    response.ok
      ? `<h2>기록 저장 완료</h2><ul>${(result.paths ?? []).map((p) => `<li><code>${esc(p)}</code></li>`).join('')}</ul>${errorList}<p>터미널의 안내에 따라 이 파일들을 커밋해 주세요. 이 창은 닫아도 됩니다.</p>`
      : `<h2>기록 저장 실패</h2><p>${esc(result.error ?? response.statusText)}</p>${errorList}`,
  );
  panel.insertAdjacentHTML(
    'beforeend',
    `<pre style="white-space:pre-wrap">${esc(JSON.stringify(record, null, 2))}</pre>`,
  );
}

async function main(): Promise<void> {
  const config = (await (await fetch('config.json')).json()) as PageConfig;
  warmup = config.warmup;
  settleFrames = config.settle;
  const gpu = probeGpu();
  const uaData = (navigator as Navigator & { userAgentData?: UaData }).userAgentData;
  const high = uaData
    ? await uaData.getHighEntropyValues(['fullVersionList', 'platform', 'platformVersion'])
    : {};
  const browser = classifyBrowser(high.fullVersionList);
  const gpuVerdict = classifyGpu(gpu.renderer);
  const platform = `${high.platform ?? navigator.platform} ${high.platformVersion ?? ''}`.trim();
  const rows = [
    ['만들 기록', config.milestones.join(', ')],
    ['WEBGL_debug_renderer_info 렌더러', gpu.renderer || '(읽을 수 없음)'],
    ['GPU 판정', gpuVerdict.ok ? '통합 GPU(Intel UHD 620) — 통과' : `거부: ${gpuVerdict.reason}`],
    ['브라우저', browser.ok ? `Google Chrome ${browser.version}` : `거부: ${browser.reason}`],
    [
      '장치 픽셀 비율 / 창 크기',
      `${window.devicePixelRatio} / ${window.innerWidth}×${window.innerHeight}`,
    ],
  ];
  const table = `<table>${rows.map(([k, v]) => `<tr><th style="text-align:left;padding-right:12px">${esc(k as string)}</th><td>${esc(v as string)}</td></tr>`).join('')}</table>`;
  // 창을 최대화하지 않았으면 알린다(측정 중 크기가 바뀌면 값이 섞인다). 막지는 않는다
  const notMaximized =
    window.innerWidth < screen.availWidth - 40 || window.outerHeight < screen.availHeight - 40;
  const accepted = (gpuVerdict.ok && browser.ok) || config.dryRun;
  if (!accepted) {
    show(
      `<h2>이 상태로는 측정할 수 없습니다</h2>${table}` +
        '<ol><li>Windows 설정 → 시스템 → 디스플레이 → 그래픽에서 Google Chrome을 고르고 <b>절전(Intel UHD Graphics 620)</b>으로 바꿉니다.</li>' +
        '<li>Chrome 창을 모두 닫고(작업 표시줄 아이콘까지) 다시 연 뒤 이 주소로 돌아옵니다.</li>' +
        '<li>chrome://gpu 의 GL_RENDERER에 Intel UHD Graphics 620이 보이는지 확인하고 이 페이지를 새로고침합니다.</li></ol>' +
        '<p>기록은 저장하지 않았습니다.</p>',
    );
    return;
  }
  const dry = config.dryRun ? '<p><b>시험 실행(--dry-run)</b>: 기준 기기 기록이 아닙니다.</p>' : '';
  const maximize = notMaximized
    ? '<p style="color:#B42318"><b>창이 최대화되지 않은 것 같습니다.</b> 창을 최대화한 뒤 이 페이지를 새로고침하고 시작해 주세요.</p>'
    : '';
  show(
    `<h2>erd-js 기준 기기 측정</h2>${dry}${maximize}${table}` +
      `<p>창을 최대화하고, 측정이 끝날 때까지 마우스와 키보드를 건드리지 마세요. 창을 가리거나 최소화하지 마세요. 시나리오 ${MEASURE_STEPS + (window.devicePixelRatio > 1 ? 1 : 0)}단계를 차례로 재며, 왼쪽 아래에 "측정 중 n/${MEASURE_STEPS + (window.devicePixelRatio > 1 ? 1 : 0)}"이 보입니다. 끝나면 기록 저장 화면이 나옵니다.</p>` +
      '<button id="start" style="font-size:16px;padding:6px 16px">측정 시작</button>',
  );
  panel.querySelector('#start')?.addEventListener('click', () => {
    void measure(config, gpu, browser.version ?? 'unknown', platform);
  });
}

void main();
