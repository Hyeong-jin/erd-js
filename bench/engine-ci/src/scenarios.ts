// CI 대리 지표 시나리오 (SPEC-ENGINE-001 T-065, design.md §9.2, AC-ENG-023). 브라우저에서 돈다.
// collect.ts가 esbuild로 묶어 엔진 시험 페이지(packages/core/e2e/support)에 넣고, window.erdBench로 부른다.
// 시나리오마다 새로 마운트하고(앞 시나리오의 아틀라스·캐시가 섞이지 않게), 준비(prepare, 감속 없음)와 측정(run, CDP CPU 4배 감속)을
// 나눈다. 측정은 "화면 상태를 바꾸고 → 다음 프레임"을 걸음마다 되풀이하고 그리기 일정이 멈출 때까지 기다린다. 엔진 프레임 수와
// 결정적 지표는 시간이 아니라 걸음 순서로 정해진다(실행마다 같아야 한다 — compare.ts aggregateRuns가 확인).
// 글리프 생성 예산은 끈다(Infinity: 한 프레임에 보이는 글자를 모두 만든다 — 기준선 collect M4와 같은 이유).
// 기준 기기 측정 키트(bench/engine-device/src/page.ts)의 시나리오와 같은 움직임을 쓴다(한 주기 = 측정 걸음 수 = 240, 키트의 한 주기와 같아
// 걸음당 움직임도 같다. M8a 첫 판은 60걸음이었다 — measure.ts SCENARIO_FRAMES).
import type {
  BenchRegression,
  CpuFrame,
  FrameSummary,
} from '../../../packages/core/e2e/support/harness-types.js';
import '../../../packages/core/e2e/support/harness-types.js';
import { DRAG_THRESHOLD_PX } from '../../../packages/core/src/interaction/state-machine.js';

export const SCENARIOS = ['panFit', 'panColumn', 'zoom', 'tableDrag', 'load', 'layoutPan'] as const;
export type ScenarioName = (typeof SCENARIOS)[number];

export interface ScenarioOptions {
  readonly tables: number;
  /** 측정 걸음 수(화면 상태를 바꾸는 횟수, load는 1). 그린 프레임 수는 이보다 많을 수 있다(measureSteps) */
  readonly frames: number;
  readonly regression?: BenchRegression;
  /** SPEC-PLUGIN-002 M3(design.md §6.4): 열 번째 컬럼마다 장식(decor-* 항목의 decorated) */
  readonly decorate?: 'every-10th';
}

export interface ScenarioRaw {
  /** 측정 구간에 엔진이 그린 프레임 요약(차례대로) */
  readonly frames: FrameSummary[];
  /** 같은 프레임의 CPU 프레임 시간(ms) */
  readonly cpuMs: number[];
  /** load: createErd 호출부터 첫 프레임 함수가 끝날 때까지(ms) */
  readonly loadMs?: number;
}

export interface ErdBench {
  /** 시나리오 시작 상태를 만든다(감속 없이) */
  prepare(name: ScenarioName, options: ScenarioOptions): Promise<void>;
  /** 측정 구간을 재생한다(collect.ts가 이 호출 동안만 CPU 감속을 건다) */
  run(name: ScenarioName): Promise<ScenarioRaw>;
}

declare global {
  interface Window {
    erdBench: ErdBench;
  }
}

/** AC-ENG-007 드래그 대상 테이블(test/support/drag-subject.ts, 관계 5개) */
const SUBJECT = 'ac007_subject';
const BUDGET = Number.POSITIVE_INFINITY;

let current: { name: ScenarioName; options: ScenarioOptions } | null = null;
let grab: { x: number; y: number } | null = null;

const h = () => window.erdHarness;

function pointer(type: string, x: number, y: number, buttons: number): void {
  // 기준 기기 키트와 같은 합성 포인터 이벤트. 받는 요소는 그 점의 요소(엔진 캔버스)
  const target = document.elementFromPoint(x, y);
  if (!target) throw new Error(`no element at ${x},${y}`);
  target.dispatchEvent(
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
 * 측정 구간: steps번 화면을 바꾸고(step(i), i = 1..steps) 그때마다 다음 프레임을 기다린 뒤, 그리기 일정이 멈출 때까지 기다린다.
 * 화면이 움직인 뒤 엔진은 "화면 멈춤 확인" 프레임을 하나 더 그릴 수 있다(glyph-atlas/instances.ts, 화면 열쇠 비교라 시간과 무관).
 * 그래서 구간의 프레임 수는 steps 이상이고, 구간 끝을 settle로 닫아 마지막 확인 프레임까지 늘 같은 프레임이 들어오게 한다.
 */
async function measureSteps(steps: number, step: (i: number) => void): Promise<ScenarioRaw> {
  const harness = h();
  const from = harness.lastFrame().index + 1;
  // 그린 프레임이 없었던 걸음(화면이 바뀌지 않은 걸음) — 프레임 수가 모자랄 때 어느 걸음인지 알린다
  const idle: number[] = [];
  for (let i = 1; i <= steps; i++) {
    const before = harness.lastFrame().index;
    step(i);
    await harness.nextFrame();
    if (harness.lastFrame().index === before) idle.push(i);
  }
  await harness.settle();
  const frames = harness.frames().filter((f) => f.index >= from);
  const cpu: CpuFrame[] = harness.cpuFrames(from);
  if (frames.length < steps || cpu.length !== frames.length)
    throw new Error(
      `${current?.name}: ${steps} steps drew ${frames.length} engine frames (cpu ${cpu.length}), no frame at steps [${idle.join(', ')}]`,
    );
  return { frames, cpuMs: cpu.map((c) => c.ms) };
}

// 시험용 웹 글꼴을 마운트 전에 불러 둔다(preloadFont): 첫 프레임이 웹 글꼴 도착 앞뒤 어느 쪽이냐에 따라 글자 폭 다시 재기가
// 한 번 더 일어나 결정적 지표가 실행마다 4 B 달라지던 것을 막는다(리눅스 컨테이너 panColumn, progress.md M8b-3B)
const mountOptions = (options: ScenarioOptions) => ({
  tables: options.tables,
  glyphBudgetMs: BUDGET,
  preloadFont: true,
  ...(options.regression ? { regression: options.regression } : {}),
  ...(options.decorate ? { decorate: options.decorate } : {}),
});

// @MX:NOTE: [AUTO] 측정 준비는 웹 글꼴이 도착(상태 web)한 뒤 settle한다(T-082). 글꼴 도착은 그리기 일정을 다시 깨우는데(onChange →
// glyphPending), 마운트 첫 프레임(10,000개)이 길면 그 작업이 첫 프레임 뒤로 밀려 settle의 마지막 한 프레임 기다림에 떨어진다
// ("not settled after 1 frames"). waitForFont는 대기 상한(3초)에 대체 글꼴로 넘어가도 돌아오므로 끝 상태(web)까지 기다린다
async function fontReady(): Promise<void> {
  await h().waitForFont();
  await h().waitForWebFont();
}

async function ready(): Promise<void> {
  await fontReady();
  await h().settle();
}

const bench: ErdBench = {
  async prepare(name, options) {
    current = { name, options };
    grab = null;
    const harness = h();
    harness.release();
    switch (name) {
      case 'panFit':
      case 'zoom':
        // 첫 화면 = 전체 보기(마운트 기본)
        await harness.mount(mountOptions(options));
        await ready();
        return;
      case 'panColumn':
        await harness.mount(mountOptions(options));
        await fontReady();
        harness.columnZoom();
        await harness.settle();
        return;
      case 'tableDrag': {
        await harness.mount({ ...mountOptions(options), dragSubject: true });
        await fontReady();
        harness.zoomToTable(SUBJECT);
        await harness.settle();
        grab = harness.headerPoint(SUBJECT);
        pointer('pointerdown', grab.x, grab.y, 1);
        // 드래그 문턱(DRAG_THRESHOLD_PX = 3 px)을 측정 전에 넘겨 두고 잡은 점으로 돌아온다. 240걸음의 첫 걸음은 2.6 px라
        // 문턱 안이어서 아무것도 그리지 않는다(측정 M8a 후속: "no frame at steps [1]"). 기준 기기 키트도 드래그 시작을 준비 프레임에서 지난다
        pointer('pointermove', grab.x + DRAG_THRESHOLD_PX + 1, grab.y, 1);
        await harness.nextFrame();
        pointer('pointermove', grab.x, grab.y, 1);
        await harness.settle();
        return;
      }
      case 'layoutPan': {
        // 위치 없는 데이터 + 결과를 붙잡는 배치 워커: 측정 동안 배치 결과가 오지 않는다(첫 프레임 임시 격자 위에서 패닝)
        await harness.mount({ ...mountOptions(options), unpositioned: true, layoutHold: true });
        await ready();
        const start = performance.now();
        while (harness.layoutHeld().length === 0) {
          if (performance.now() - start > 60_000) throw new Error('layoutPan: no layout result');
          await harness.wait(20);
        }
        return;
      }
      case 'load':
        // 데이터 파일을 미리 받아 둔다(불러오기 시간은 createErd 호출부터라 내려받기는 원래 빠지지만, 측정 전 캐시를 채운다)
        // 글꼴을 기다리지 않고 settle하면 첫 프레임 뒤에 도착한 글꼴이 settle 끝에서 비트를 켠다(T-082 원인)
        await harness.mount(mountOptions(options));
        await ready();
        harness.release();
        return;
    }
  },

  async run(name) {
    if (!current || current.name !== name) throw new Error(`run(${name}) before prepare`);
    const { options } = current;
    const harness = h();
    const n = options.frames;
    switch (name) {
      case 'panFit':
      case 'layoutPan': {
        // 전체 보기에서 화면 너비의 1/4만큼 좌우로 한 번 흔든다(기준 기기 키트 panFit)
        const fit = harness.getViewport();
        const w = harness.canvasSize().cssWidth;
        return measureSteps(n, (i) => {
          const dx = (w / fit.zoom) * 0.25 * Math.sin((2 * Math.PI * i) / n);
          harness.setViewport({ x: fit.x + dx, y: fit.y, zoom: fit.zoom });
        });
      }
      case 'panColumn': {
        // 배율 1에서 400 CSS px 범위로 대각선 왕복(기준 기기 키트 panColumn)
        const start = harness.getViewport();
        return measureSteps(n, (i) => {
          const t = Math.sin((2 * Math.PI * i) / n) * 200;
          harness.setViewport({ x: start.x + t, y: start.y + t * 0.6, zoom: 1 });
        });
      }
      case 'zoom': {
        // 전체 보기 가운데를 고정하고 배율을 전체 보기 → 1 → 전체 보기로 로그 비율로 오간다(기준 기기 키트 zoom)
        const fit = harness.getViewport();
        const { cssWidth: w, cssHeight: hh } = harness.canvasSize();
        const cx = fit.x + w / 2 / fit.zoom;
        const cy = fit.y + hh / 2 / fit.zoom;
        return measureSteps(n, (i) => {
          const s = (1 - Math.cos((2 * Math.PI * i) / n)) / 2;
          const z = Math.exp(Math.log(fit.zoom) * (1 - s));
          harness.setViewport({ x: cx - w / 2 / z, y: cy - hh / 2 / z, zoom: z });
        });
      }
      case 'tableDrag': {
        // 잡은 테이블을 반지름 100 CSS px 원을 따라 끈다(기준 기기 키트 drag)
        const g = grab;
        if (!g) throw new Error('tableDrag: not grabbed');
        let last = g;
        const raw = await measureSteps(n, (i) => {
          const a = (2 * Math.PI * i) / n;
          last = { x: g.x + 100 * Math.sin(a), y: g.y + 100 * (1 - Math.cos(a)) };
          pointer('pointermove', last.x, last.y, 1);
        });
        pointer('pointerup', last.x, last.y, 0);
        return raw;
      }
      case 'load': {
        // 불러오기: createErd 호출부터 첫 프레임 함수가 끝날 때까지(위치 있는 데이터, 전체 보기)
        await harness.mount(mountOptions(options));
        while (harness.cpuFrames().length === 0) await harness.nextFrame();
        const first = harness.cpuFrames()[0] as CpuFrame;
        const frame = harness.frames()[0] as FrameSummary;
        return { frames: [frame], cpuMs: [first.ms], loadMs: first.end - harness.mountedAt() };
      }
    }
  },
};

// measure.ts(Node)가 시나리오 이름만 가져다 쓸 때는 창이 없다
if (typeof window !== 'undefined') window.erdBench = bench;
