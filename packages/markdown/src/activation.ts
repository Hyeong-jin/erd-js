// 클릭 활성화 상태 기계 (SPEC-MDVIEW-001 design.md §3·§4, REQ-MDV-003~009).
// 활성화 방식 'click'에서만 쓴다. 비활성 블록은 이미지(첫 이미지가 없으면 원문 사본)를 보이고, 읽는 사람이 고른 블록 하나에만
// 살아 있는 엔진(활성 엔진)이 붙는다. 첫 이미지는 엔진 하나(캡처 엔진)가 화면 가운데에 가까운 블록부터 한 번에 하나씩 찍는다.
// 엔진 풀(pool.ts)은 바꾸지 않고 "보임"과 거리로 몬다: 활성 블록과 지금 캡처 대상만 보이는 블록으로 두고 나머지는 보이지 않게 둔다.
// 붙이기·떼기·정지 이미지는 render-blocks.ts의 드라이버가 하고, 이 모듈은 언제 무엇을 붙일지만 정한다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(Node import 안전). index.ts가 다시 내보내지 않는 내부 모듈이다.
import type { ErdEditor } from '@erd-js/core';
import type { EnginePool } from './pool.js';
import type { ErdBlocksActivateOptions } from './render-blocks.js';

// @MX:NOTE: [AUTO] 안정 프레임 규칙 상수(design.md §3.3, DD6) — 스파이크 S3 실측(2026-11-18, Chromium SwiftShader, 800×300, 웹 글꼴 대기 끔).
// 위치 있는 블록(테이블 5·20·60개, 각 10회)은 첫 읽기부터 3초 뒤 기준 프레임과 같아 m = 2(최솟값)로 10/10 맞았다. 판정까지 가장 오래 걸린 시간 614 ms
// → T = 2배를 100 ms 단위로 올린 1300 ms. 1600×600 프레임 전체 해시 2.1 ms(8 ms 이하)라 표본 비교 없이 모든 픽셀을 비교한다.
// 위치 없는 블록(20개)은 m = 2에서 7/10만 배치 뒤 모습을 찍어 저장 제외(REQ-MDV-017)를 그대로 둔다
/** 안정 판정을 할 수 있는 가장 이른 읽기 번호(최소 프레임 수 m, 2 이상) */
export const STABLE_MIN_FRAMES = 2;
/** 두 프레임이 같아지지 않아도 이 시간(ms, 캡처 엔진을 붙인 때부터)이 지나면 판정한다 */
export const STABLE_TIMEOUT_MS = 1300;

/** 프레임 비교용 해시(FNV-1a 32비트 둘). 픽셀 4바이트를 한 단위로 본다 */
function frameHash(frame: ImageData): string {
  const { data } = frame;
  const words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2);
  let a = 0x811c9dc5;
  let b = 0x9e3779b9;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as number;
    a = Math.imul(a ^ w, 0x01000193);
    b = Math.imul(b ^ w, 0x01000193) ^ (b >>> 13);
  }
  return `${frame.width}x${frame.height}:${a >>> 0}:${b >>> 0}`;
}

/** 클릭 방식이 그리는 문구(REQ-MDV-012). 사용자 문자열은 텍스트·속성 값으로만 넣는다 */
export interface ErdBlocksLabels {
  /** 이미지 버튼 이름. `{n}`은 문서 안 블록 순서(1부터) */
  readonly image: string;
  /** 크게 보기 단추 이름 */
  readonly expand: string;
  /** 크게 보기 닫기 단추 이름 */
  readonly close: string;
  /** 크게 보기 대화 상자 이름 */
  readonly dialog: string;
}

/** 한국어 기본 문구(design.md §4.4) */
export const DEFAULT_LABELS: ErdBlocksLabels = {
  image: 'ERD 블록 {n} — 눌러서 열기',
  expand: '크게 보기',
  close: '닫기',
  dialog: 'ERD 크게 보기',
};

/** 부품 이름으로 받아들이는 모양(속성 값은 공백 구분 목록이므로 다른 문자는 버린다) */
const PART_NAME = /^[A-Za-z][\w-]*$/;

// @MX:WARN: [AUTO] 줄 안 숨김 속성 — core 내장 UI의 공개 속성 data-erd-ui-hide(SPEC-UI-002 design.md §6.1, REQ-UIH-016)와 그 core 규칙(자리 display:none, 미니맵을 숨기면 확대 버튼을 미니맵 아래 거리로 내림)에 기댄다
// @MX:REASON: 패키지는 core 내장 UI 하위 경로(/ui)를 import하지 않고 공개 DOM 속성만 쓴다(REQ-MDV-002). core가 속성 이름이나 규칙을 바꾸면 숨김이 조용히 풀리므로 e2e AC-MDV-013이 실제 erdUi로 지킨다
const HIDE_ATTRIBUTE = 'data-erd-ui-hide';

/** 클릭 방식이 다루는 블록(render-blocks.ts의 블록 기록이 이 모양을 가진다) */
export interface ClickBlock {
  readonly frame: HTMLElement;
  readonly still: HTMLElement;
  editor: ErdEditor | null;
  /** 엔진 층(붙어 있을 때). 첫 자식이 엔진 컨테이너(캔버스 호스트)다 */
  root: HTMLElement | null;
}

/** 엔진 역할: 활성 엔진(활성 옵션을 합친다) 또는 캡처 엔진(editor 옵션만) */
export type EngineRole = 'active' | 'capture';

export interface ClickControllerOptions<B extends ClickBlock> {
  readonly doc: Document;
  readonly pool: EnginePool<B>;
  /** 문서 순서의 블록 */
  readonly blocks: readonly B[];
  /** 풀 상한(클릭 방식은 2 이하). 1이면 활성 블록이 있는 동안 캡처를 멈춘다 */
  readonly maxEngines: number;
  /** 화면 가운데에서 자리 가운데까지 거리(대기열에서 다음 블록 고르기) */
  readonly centerDistance: (block: B) => number;
  /** 줄 안에서만 숨길 내장 UI 부품 이름(줄 안 보기에서 블록 틀의 data-erd-ui-hide 값이 된다) */
  readonly hideInline?: readonly string[];
  /** 크게 보기 단추를 둘지(기본 true) */
  readonly expandable?: boolean;
  readonly labels?: Partial<ErdBlocksLabels>;
  /**
   * 이미지 저장소 찾기(REQ-MDV-014, 저장소가 있을 때만). 캡처 엔진을 만들기 전에 부른다. 적중이면 그 이미지를 블록에 그리는 함수,
   * 아니면 null로 끝난다. 그리기 함수는 그 사이 블록이 활성화·교체되지 않았을 때만 부른다
   */
  readonly lookup?: (block: B) => Promise<(() => void) | null>;
}

export interface ClickController<B extends ClickBlock> {
  /** 드라이버가 붙일 때 묻는다: 이 블록에 붙일 엔진의 역할. 클릭 방식이 붙이려는 블록이 아니면 null */
  roleOf(block: B): EngineRole | null;
  /** 캡처 대기열을 (다음 프레임에) 돌린다 */
  kick(): void;
  /** 블록을 대기열에 다시 넣는다(원문 교체, REQ-MDV-005). 앞 이미지는 새 이미지가 나올 때까지 그대로 둔다 */
  requeue(block: B): void;
  /** 풀이 엔진을 뗐다(드라이버 detach). 상태 기계 밖의 떼기(복원 시간 초과)면 활성 상태를 정리한다 */
  detached(block: B): void;
  /**
   * 드라이버가 뗄 때 묻는다: 이 블록의 캡처가 안정 판정으로 끝나 떼는 중인가. 참일 때만 떼기 직전 프레임이 첫 이미지다.
   * 그만둔 캡처(활성화로 멈춤)나 상태 기계 밖의 떼기는 거짓이다(REQ-MDV-006)
   */
  settled(block: B): boolean;
  activate(block: B, options?: ErdBlocksActivateOptions): boolean;
  deactivate(): void;
  activeBlock(): B | null;
  isExpanded(): boolean;
  /** 대기 중인 프레임과 관찰자를 정리하고 이후 호출을 무시한다(엔진 해제는 부른 쪽이 한다) */
  dispose(): void;
}

// @MX:ANCHOR: [AUTO] 클릭 방식 상태 기계의 진입점 — 이미지 누름, 키보드, 손잡이 activate, 미리보기 복원이 모두 여기로 온다
// @MX:REASON: 활성 1 + 캡처 1 상한(REQ-MDV-003)과 떼기 → 붙이기 순서를 지키는 곳이 여기 하나여야 엔진 수가 상한을 넘지 않는다
export function createClickController<B extends ClickBlock>(
  options: ClickControllerOptions<B>,
): ClickController<B> {
  const { doc, pool, blocks, maxEngines, centerDistance } = options;
  const now = (): number => globalThis.performance?.now() ?? Date.now();
  /** 첫 이미지를 기다리는 블록 */
  const queue = new Set<B>(blocks);
  /** 이미지를 찍을 때의 자리 CSS 크기(바뀌면 다시 찍는다) */
  const sizes = new Map<B, string>();
  let active: B | null = null;
  let capturing: B | null = null;
  /** 저장소를 찾는 중인 블록과 그 찾기 번호(늦게 온 결과를 버린다) */
  let looking: B | null = null;
  let lookSeq = 0;
  /** 상태 기계가 떼는 중(드라이버 detach 알림을 바깥 떼기로 보지 않는다) */
  let detaching = false;
  /** 안정 판정을 마치고 떼는 캡처 블록(그 떼기 동안만) */
  let settling: B | null = null;
  let frameHandle: number | null = null;
  let disposed = false;
  // 캡처 중인 블록의 안정 판정 상태
  let reads = 0;
  let startedAt = 0;
  let previous: string | null = null;

  // @MX:WARN: [AUTO] 풀 몰기 — 활성 블록은 거리 -Infinity, 캡처 대상은 0, 나머지는 보이지 않음(순위 밖)이다. pool.ts의 rank 규칙에 기댄다
  // @MX:REASON: 풀은 보이는 블록을 거리 순으로 상한까지 붙이고 나머지를 뗀다. 보임 표시를 활성·캡처 밖으로 남기거나 상한(2 이하)을 바꾸면 엔진 수가 REQ-MDV-003을 넘는다
  const distance = (b: B): number => (b === active ? -Infinity : 0);
  const sizeOf = (b: B): string => {
    const r = b.frame.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)}`;
  };

  /** 상태 기계가 블록의 엔진을 뗀다(드라이버가 정지 이미지를 읽어 보인다) */
  const detach = (b: B): void => {
    detaching = true;
    try {
      pool.setVisible(b, false);
      pool.rank(distance);
    } finally {
      detaching = false;
    }
    if (pool.state(b) !== 'unsupported') sizes.set(b, sizeOf(b));
  };

  const cancelFrame = (): void => {
    if (frameHandle !== null) globalThis.cancelAnimationFrame(frameHandle);
    frameHandle = null;
  };
  const request = (fn: () => void): void => {
    frameHandle = globalThis.requestAnimationFrame(() => {
      frameHandle = null;
      fn();
    });
  };

  const finishCapture = (b: B): void => {
    capturing = null;
    detach(b);
    kick();
  };

  // @MX:NOTE: [AUTO] 안정 프레임 규칙(design.md §3.3, AC-MDV-006): 프레임마다 한 번 읽어 앞 프레임과 비교한다. m번째 읽기부터 두 프레임이
  // 같으면 안정, 시간 상한 T가 지나면 그때 판정한다. 판정 뒤 drawOverview(null)을 부르고, 이미지는 떼기 직전 드라이버가 한 번 더 읽은 프레임이다
  const tick = (): void => {
    const b = capturing;
    if (!b || disposed) return;
    const editor = b.editor;
    if (!editor) {
      // 상태 기계 밖에서 떼어졌다(복원 시간 초과 등)
      finishCapture(b);
      return;
    }
    reads++;
    const frame = editor.readFrame();
    const hash = frame ? frameHash(frame) : null;
    const same = hash !== null && hash === previous;
    previous = hash;
    if (!(same && reads >= STABLE_MIN_FRAMES) && now() - startedAt < STABLE_TIMEOUT_MS) {
      request(tick);
      return;
    }
    editor.drawOverview(null);
    settling = b;
    try {
      finishCapture(b);
    } finally {
      settling = null;
    }
  };

  /** 대기열에서 화면 가운데에 가장 가까운 블록 */
  const nearest = (): B | null => {
    let best: B | null = null;
    let bestDistance = Infinity;
    for (const b of queue) {
      const d = centerDistance(b);
      if (best === null || d < bestDistance) {
        best = b;
        bestDistance = d;
      }
    }
    return best;
  };

  /** 캡처 엔진을 붙여 안정 프레임 규칙을 시작한다. 엔진을 만들 수 없으면 false */
  const capture = (next: B): boolean => {
    capturing = next;
    pool.setVisible(next, true);
    pool.rank(distance);
    if (pool.state(next) === 'unsupported') {
      // 엔진을 만들 수 없었다(O8): 원문을 보이고 다음 블록으로 간다(REQ-MDV-009)
      capturing = null;
      return false;
    }
    reads = 0;
    previous = null;
    startedAt = now();
    request(tick);
    return true;
  };

  // @MX:NOTE: [AUTO] 저장소 찾기(REQ-MDV-014, design.md §3.3): 캡처와 같은 한 번에 하나 규칙이다. 찾는 동안에는 다음 블록으로 가지 않고, 적중이면 엔진 없이
  // 그린 뒤 다음으로, 아니면 그 블록을 찍는다. 찾는 사이 활성화·교체·해제가 오면 찾기 번호가 바뀌어 늦게 온 결과를 버린다
  const look = (next: B, find: (block: B) => Promise<(() => void) | null>): void => {
    const seq = ++lookSeq;
    looking = next;
    const done = (draw: (() => void) | null): void => {
      if (disposed || seq !== lookSeq) return;
      looking = null;
      if (draw) {
        draw();
        sizes.set(next, sizeOf(next));
      } else if (active && maxEngines < 2) {
        // 찾는 사이 활성화되어 엔진 자리가 없다: 비활성화 뒤 다시 찾는다
        queue.add(next);
        return;
      } else {
        capture(next);
      }
      kick();
    };
    // 찾기가 뜻밖에 실패해도(거부) 대기열이 멈추지 않게 "없음"으로 본다
    find(next).then(done, () => done(null));
  };
  /** 찾기를 그만둔다(늦게 온 결과는 버린다) */
  const dropLookup = (): void => {
    looking = null;
    lookSeq++;
  };

  const startCapture = (): void => {
    if (capturing || looking || disposed) return;
    // 상한 1이면 활성 블록이 있는 동안 멈춘다(design.md §3.2)
    if (active && maxEngines < 2) return;
    for (;;) {
      const next = nearest();
      if (!next) return;
      queue.delete(next);
      if (pool.state(next) === 'unsupported') continue;
      if (options.lookup) {
        look(next, options.lookup);
        return;
      }
      if (capture(next)) return;
    }
  };

  function kick(): void {
    if (disposed || frameHandle !== null || capturing || looking) return;
    request(startCapture);
  }

  /** 진행 중인 캡처를 그만두고 블록을 대기열에 되돌린다 */
  const abortCapture = (): void => {
    const b = capturing;
    if (!b) return;
    cancelFrame();
    capturing = null;
    detach(b);
    queue.add(b);
  };

  const RO = globalThis.ResizeObserver;
  const resizeObserver =
    typeof RO === 'function'
      ? new RO((entries) => {
          for (const entry of entries) {
            const b = blocks.find((x) => x.frame === entry.target);
            if (!b || b === active || b === capturing || b === looking) continue;
            const size = sizes.get(b);
            if (size !== undefined && size !== sizeOf(b)) {
              sizes.delete(b);
              queue.add(b);
            }
          }
          kick();
        })
      : null;
  for (const b of blocks) resizeObserver?.observe(b.frame);

  /** 활성 블록의 엔진 컨테이너(캔버스 호스트, 엔진이 tabIndex 0을 단다) */
  const containerOf = (b: B): HTMLElement | null =>
    (b.root?.firstElementChild as HTMLElement | null) ?? null;

  const labels: ErdBlocksLabels = { ...DEFAULT_LABELS, ...options.labels };
  const expandable = options.expandable ?? true;
  const hidden = (options.hideInline ?? []).filter((part) => PART_NAME.test(part)).join(' ');
  /** 줄 안 숨김 켜고 끄기: 활성 블록의 줄 안 보기에서만 틀에 단다(크게 보기·비활성화에서는 뗀다) */
  const setHidden = (b: B, on: boolean): void => {
    if (on && hidden !== '') b.frame.setAttribute(HIDE_ATTRIBUTE, hidden);
    else b.frame.removeAttribute(HIDE_ATTRIBUTE);
  };
  blocks.forEach((b, i) => {
    b.frame.setAttribute('data-erd-js-view', 'inline');
    // 이미지 버튼(REQ-MDV-012). 첫 이미지 전(원문 사본)에도 누를 수 있다
    b.still.setAttribute('role', 'button');
    b.still.tabIndex = 0;
    b.still.setAttribute('aria-label', labels.image.replace('{n}', String(i + 1)));
    b.still.style.cursor = 'pointer';
  });

  // 활성 블록의 단추(크게 보기·닫기)와 크게 보기 상태
  let controls: HTMLElement | null = null;
  let expanded: {
    readonly placeholder: HTMLElement;
    readonly backdrop: HTMLElement;
    readonly style: string;
  } | null = null;

  const button = (control: 'expand' | 'close', label: string, glyph: string): HTMLButtonElement => {
    const el = doc.createElement('button');
    el.type = 'button';
    el.setAttribute('data-erd-js-control', control);
    el.setAttribute('aria-label', label);
    el.title = label;
    el.textContent = glyph;
    el.style.cssText = 'min-width:24px;min-height:24px;padding:2px 6px;cursor:pointer;font:inherit';
    return el;
  };

  const syncControls = (): void => {
    if (!controls) return;
    for (const el of controls.querySelectorAll<HTMLElement>('[data-erd-js-control]')) {
      const show = (el.dataset.erdJsControl === 'close') === (expanded !== null);
      el.style.display = show ? '' : 'none';
    }
  };

  // @MX:NOTE: [AUTO] 크게 보기 열고 닫기에서 화면 위치 값 지키기(REQ-MDV-011 "viewport kept"). 엔진은 컨테이너 크기가 바뀌면
  // 화면 가운데를 지키도록 위치를 옮긴다(core resizeViewport). 크기를 바꾸기 직전 값을, 엔진의 크기 알림 뒤(같은 알림 전달, 엔진 관찰자가
  // 먼저 만들어졌으므로 먼저 불린다) 한 번 되살린다. 그래서 열고 닫기만 하면 화면 위치가 정확히 돌아온다
  const keepViewport = (b: B): void => {
    const editor = b.editor;
    const container = containerOf(b);
    if (!editor || !container) return;
    const saved = editor.getViewport();
    const Observer = globalThis.ResizeObserver;
    if (typeof Observer !== 'function') return;
    let done = false;
    const once = new Observer(() => {
      once.disconnect();
      if (done) return;
      done = true;
      if (b.editor === editor) editor.setViewport(saved);
    });
    once.observe(container);
  };

  const collapse = (): void => {
    const b = active;
    if (!b || !expanded) return;
    keepViewport(b);
    const hadFocus = b.frame.contains(doc.activeElement);
    b.frame.style.cssText = expanded.style;
    for (const name of ['role', 'aria-modal', 'aria-label']) b.frame.removeAttribute(name);
    b.frame.setAttribute('data-erd-js-view', 'inline');
    setHidden(b, true);
    expanded.placeholder.remove();
    expanded.backdrop.remove();
    expanded = null;
    syncControls();
    if (hadFocus || doc.activeElement === doc.body) containerOf(b)?.focus();
  };

  // 크게 보기(design.md §4.3, 스파이크 S5): DOM을 옮기지 않는다. 자리 앞에 같은 높이의 자리 표시 요소를 두고 자리를 고정 위치로 바꾼다.
  // 엔진은 컨테이너 크기를 ResizeObserver로 따라간다
  const expand = (focus = true): void => {
    const b = active;
    if (!b || expanded || !expandable) return;
    const placeholder = doc.createElement('div');
    placeholder.setAttribute('data-erd-js-placeholder', '');
    placeholder.style.height = b.frame.style.height;
    const backdrop = doc.createElement('div');
    backdrop.setAttribute('data-erd-js-backdrop', '');
    backdrop.style.cssText =
      'position:fixed;inset:0;background:rgba(0,0,0,0.45);z-index:2147483000';
    backdrop.addEventListener('click', collapse);
    keepViewport(b);
    expanded = { placeholder, backdrop, style: b.frame.style.cssText };
    b.frame.before(placeholder);
    b.frame.after(backdrop);
    Object.assign(b.frame.style, {
      position: 'fixed',
      inset: '5vh 5vw',
      width: 'auto',
      height: 'auto',
      zIndex: '2147483001',
    });
    b.frame.setAttribute('role', 'dialog');
    b.frame.setAttribute('aria-modal', 'true');
    b.frame.setAttribute('aria-label', labels.dialog);
    b.frame.setAttribute('data-erd-js-view', 'expanded');
    setHidden(b, false);
    syncControls();
    if (focus) containerOf(b)?.focus();
  };

  // @MX:ANCHOR: [AUTO] 비활성화 — Esc, 활성 자리 밖 pointerdown, 다른 블록 activate, 손잡이 deactivate가 모두 이 함수다
  // @MX:REASON: 크게 보기 닫기 → 단추 지우기 → drawOverview(null) → 떼기 순서(REQ-MDV-006·007)를 바꾸면 미니맵이 이미지에 들어가거나 활성 엔진이 남아 엔진 수가 상한을 넘는다
  const deactivate = (): void => {
    const b = active;
    if (!b) return;
    collapse();
    controls?.remove();
    controls = null;
    // 미니맵이 이미지에 들어가지 않게 축소 그림을 먼저 멈춘다(REQ-MDV-006·007)
    b.editor?.drawOverview(null);
    setHidden(b, false);
    active = null;
    detach(b);
    queue.delete(b);
    kick();
  };

  // @MX:ANCHOR: [AUTO] 활성화 — 이미지 누름·Enter·Space, 손잡이 activate, 미리보기 갱신 복원(M3)이 모두 이 함수다
  // @MX:REASON: 앞 활성 블록 떼기 → 새 엔진 붙이기 → 화면 위치 복원 → 초점 순서(REQ-MDV-004)를 바꾸면 엔진 수가 잠깐 상한을 넘거나 키가 엔진에 가지 않는다
  const activate = (b: B, how: ErdBlocksActivateOptions = {}): boolean => {
    if (disposed || pool.state(b) === 'unsupported') return false;
    // 손잡이의 focus: false(미리보기 갱신 복원, REQ-MDV-020)면 어느 경로에서도 초점을 옮기지 않는다. 누름·키보드는 늘 기본값이다
    const focus = how.focus !== false;
    if (b === active) {
      if (how.expanded) expand(focus);
      else if (focus) containerOf(b)?.focus();
      return true;
    }
    deactivate();
    // 캡처 엔진에는 활성 옵션이 없으므로 같은 블록이면 캡처를 그만두고 새로 붙인다. 상한 1이면 다른 블록 캡처도 멈춘다
    if (capturing === b || (capturing && maxEngines < 2)) abortCapture();
    if (looking === b) dropLookup();
    queue.delete(b);
    active = b;
    // 엔진·부품을 붙이기 전에 단다: 미니맵이 처음부터 크기 0으로 등록되어 줄 안에서 그리지 않는다(AC-MDV-013)
    setHidden(b, true);
    pool.setVisible(b, true);
    pool.rank(distance);
    if (pool.state(b) !== 'attached') {
      setHidden(b, false);
      active = null;
      pool.setVisible(b, false);
      kick();
      return false;
    }
    if (expandable) {
      controls = doc.createElement('div');
      controls.className = 'erd-js-controls';
      controls.style.cssText = 'position:absolute;top:8px;left:8px;z-index:2;display:flex;gap:4px';
      const open = button('expand', labels.expand, '⤢');
      open.addEventListener('click', () => expand());
      const close = button('close', labels.close, '✕');
      close.addEventListener('click', collapse);
      controls.append(open, close);
      b.frame.append(controls);
      syncControls();
    }
    // 화면 위치는 드라이버 attach가 되살린다. 초점을 엔진 컨테이너로 옮겨야 Esc 같은 키가 엔진에 먼저 간다
    if (focus) containerOf(b)?.focus();
    if (how.expanded) expand(focus);
    return true;
  };

  // 이미지 버튼: 누름, Enter·Space(REQ-MDV-004)
  const offs: (() => void)[] = [];
  const listen = <K extends keyof HTMLElementEventMap>(
    target: HTMLElement | Document,
    type: K,
    fn: (event: HTMLElementEventMap[K]) => void,
    capture = false,
  ): void => {
    target.addEventListener(type, fn as EventListener, capture);
    offs.push(() => target.removeEventListener(type, fn as EventListener, capture));
  };
  for (const b of blocks) {
    listen(b.still, 'click', () => {
      activate(b);
    });
    listen(b.still, 'keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      activate(b);
    });
    // @MX:WARN: [AUTO] Esc 단계 — 자리의 버블 단계에서, 다른 처리기(엔진의 안쪽 → 테이블 초점, 선택 해제, 속성 패널)가 막지 않은 Esc만 받는다
    // @MX:REASON: 캡처 단계로 바꾸거나 defaultPrevented 검사를 빼면 엔진의 Esc 단계보다 먼저 비활성화해 선택 해제가 사라진다(design.md §4.2)
    listen(b.frame, 'keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || b !== active) return;
      event.preventDefault();
      // 크게 보기면 닫기만 한다(같은 키로 비활성화까지 가지 않는다, REQ-MDV-011)
      if (expanded) {
        collapse();
        return;
      }
      deactivate();
      b.still.focus();
    });
  }
  // @MX:WARN: [AUTO] 문서 캡처 단계 pointerdown — 활성 자리 밖을 누르면 비활성화한다. 다른 블록 이미지를 누르면 그 click보다 먼저 떼므로 엔진이 2개를 넘지 않는다
  // @MX:REASON: 버블 단계로 바꾸면 엔진·부품이 전파를 멈춘 누름을 놓치고, click 단계로 바꾸면 새 엔진을 붙인 뒤에 떼게 되어 순서(REQ-MDV-004 "먼저 비활성화")가 뒤집힌다
  listen(
    doc,
    'pointerdown',
    (event) => {
      const b = active;
      if (!b) return;
      // 크게 보기의 배경은 "밖"이 아니다(배경 누름은 크게 보기만 닫는다, REQ-MDV-007·011)
      const owners: Node[] = expanded ? [b.frame, expanded.backdrop] : [b.frame];
      const path = event.composedPath();
      const target = event.target as Node | null;
      const inside = owners.some((owner) =>
        path.length > 0 ? path.includes(owner) : target !== null && owner.contains(target),
      );
      if (!inside) deactivate();
    },
    true,
  );

  return {
    roleOf: (b) => (b === active ? 'active' : b === capturing ? 'capture' : null),
    kick,
    requeue(b) {
      if (disposed || b === active) return;
      if (looking === b) dropLookup();
      sizes.delete(b);
      queue.add(b);
      kick();
    },
    detached(b) {
      if (detaching || disposed) return;
      if (b === active) {
        collapse();
        controls?.remove();
        controls = null;
        active = null;
        pool.setVisible(b, false);
        kick();
      }
    },
    settled: (b) => b === settling,
    activate,
    deactivate,
    activeBlock: () => active,
    isExpanded: () => expanded !== null,
    dispose() {
      collapse();
      controls?.remove();
      controls = null;
      disposed = true;
      dropLookup();
      cancelFrame();
      resizeObserver?.disconnect();
      for (const off of offs) off();
      offs.length = 0;
    },
  };
}
