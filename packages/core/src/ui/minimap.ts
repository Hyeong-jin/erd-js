// 미니맵 (SPEC-UI-001 design.md §4.4, REQ-UI-010, 대응표 U-36·U-37, 결정 D1·D4; SPEC-VIEW-001 design.md §2.2~§2.5, REQ-VIEW-001~005).
// 오른쪽 아래 DOM 틀(배경 투명) + 엔진 drawOverview(rect, bounds): 틀 자리(캔버스 CSS px)와 지도 범위(내용 가운데 기준으로 내용·화면을
// 담는 범위, 바뀌면 짧게 따라감)를 등록하고, 엔진이 같은 WebGL 컨텍스트의 그 scissor 영역에 축소 그림을 그린다(컨텍스트를 더 만들지 않는다).
// drawOverview가 돌려주는 월드 범위(D1)로 렌즈(DOM, 그림 영역 안으로 자르고 최소 3px)를 그리고, 누른 점을 화면 가운데로 옮긴다.
// 끄는 동안에도 지도 범위를 다시 계산해 따라간다(2026-12-25 사용자 결정, 전에는 놓을 때까지 고정). 화면이 내용과 안 겹치면 "내용으로 돌아가기" 단추를 보인다.
// 자리 요소가 aria-hidden이다(mount.ts).
import type { Viewport } from '../model/types.js';
import type { WorldRect } from '../editor/types.js';
import { createFrameBatch } from './batch.js';
import { applyTheme, busOf } from './bus.js';
import { el, iconButton } from './dom.js';
import type { UiPartFactory } from './types.js';

/** 미니맵 영역(캔버스 왼쪽 위 기준 CSS px) */
export interface Region {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** 지도 범위 여백·짧은 변 최소(지도 px)·그림 영역 안쪽 여백·렌즈 최소(erd-editor 값, design.md §2.2·§2.3) */
const PAD = 100;
const SHORT_MIN = 30;
const INSET = 4;
const LENS_MIN = 3;
/** 따라가기 시간 상수(ms): 150 ms에 남은 차이의 90%(τ = 150 / ln 10). 끝내기 = 남은 차이 < 크기의 1/1000 */
const EASE_TAU = 150 / Math.LN10;
const EASE_DONE = 1e-3;
/** 앞 프레임 시각이 없을 때(따라가기 시작) 한 프레임 간격으로 본다 */
const FIRST_DT = 1000 / 60;

// @MX:NOTE: [AUTO] D1 좌표 규칙 — drawOverview가 돌려준 WorldRect는 자른 영역 전체에 대응한다. 엔진 overview.ts의 overviewFit과 같은 계산이어야 누른 점이 맞는다
/** 영역 안의 점(영역 왼쪽 위 기준 CSS px) → 월드 좌표(D1 반환값 규칙) */
export function worldAt(
  fit: WorldRect,
  region: Region,
  px: number,
  py: number,
): { x: number; y: number } {
  return {
    x: fit.x + (px / region.width) * fit.width,
    y: fit.y + (py / region.height) * fit.height,
  };
}

// @MX:NOTE: [AUTO] D4 — getViewport()의 x·y는 화면 왼쪽 위 월드 점이다(가운데가 아님). 가운데 (cx, cy)로 바꾸려면 x = cx − W/(2·zoom)
/** 화면 표시 사각형(영역 왼쪽 위 기준 CSS px). 화면 = 왼쪽 위 (x, y)(D4), 크기 W/zoom × H/zoom */
export function indicatorRect(
  fit: WorldRect,
  region: Region,
  viewport: Viewport,
  cssWidth: number,
  cssHeight: number,
): { left: number; top: number; width: number; height: number } {
  const sx = region.width / fit.width;
  const sy = region.height / fit.height;
  return {
    left: (viewport.x - fit.x) * sx,
    top: (viewport.y - fit.y) * sy,
    width: (cssWidth / viewport.zoom) * sx,
    height: (cssHeight / viewport.zoom) * sy,
  };
}

// @MX:ANCHOR: [AUTO] 지도 범위 규칙 한 곳 — 부품 등록·다시 계산·시험(AC-VIEW-001)이 이 함수를 쓴다
// @MX:REASON: 범위가 바뀌면 지도 배율·렌즈·누른 점 변환이 함께 바뀐다. 상수(여백 100, 짧은 변 30px)는 design.md §2.2 값이다.
// 2026-12-08 고침(사용자 결정): 500 격자 맞춤을 없애고 가운데를 내용 가운데에 고정했다 — 화면을 옮겨도 범위가 계단 없이 이어지고 그림이 옆으로 튀지 않는다
/**
 * 지도 범위(design.md §2.2, 2026-12-08 고침): 가운데 = 내용 가운데(내용이 없으면 화면 가운데).
 * 반폭 = max(내용 반폭, 가운데에서 화면 양 끝까지 먼 쪽) + 100, 세로도 같다. 지도에서 짧은 변이 30px보다 작으면 가운데 기준으로 넓힌다
 */
export function mapBounds(
  content: WorldRect | null,
  view: WorldRect,
  width: number,
  height: number,
): WorldRect {
  const c = content ?? view;
  const cx = c.x + c.width / 2;
  const cy = c.y + c.height / 2;
  let hw = Math.max(c.width / 2, Math.abs(view.x - cx), Math.abs(view.x + view.width - cx)) + PAD;
  let hh = Math.max(c.height / 2, Math.abs(view.y - cy), Math.abs(view.y + view.height - cy)) + PAD;
  const s = Math.min(Math.max(1, width) / (2 * hw), Math.max(1, height) / (2 * hh));
  const min = SHORT_MIN / s;
  if (2 * hw < min) hw = min / 2;
  if (2 * hh < min) hh = min / 2;
  return { x: cx - hw, y: cy - hh, width: 2 * hw, height: 2 * hh };
}

/**
 * 보이는 지도 범위를 목표 쪽으로 dt(ms)만큼 따라가게 한다(프레임 간격과 상관없는 지수 따라가기, 150 ms에 90%).
 * 남은 차이가 목표 크기의 1/1000보다 작으면 목표 그대로를 돌려준다(끝). dt ≤ 0이면 움직이지 않는다
 */
export function easeBounds(from: WorldRect, to: WorldRect, dt: number): WorldRect {
  const k = 1 - Math.exp(-Math.max(0, dt) / EASE_TAU);
  const next = {
    x: from.x + (to.x - from.x) * k,
    y: from.y + (to.y - from.y) * k,
    width: from.width + (to.width - from.width) * k,
    height: from.height + (to.height - from.height) * k,
  };
  const left = Math.max(
    Math.abs(to.x - next.x),
    Math.abs(to.y - next.y),
    Math.abs(to.width - next.width),
    Math.abs(to.height - next.height),
  );
  return left < EASE_DONE * Math.max(to.width, to.height) ? { ...to } : next;
}

/** 한 축의 [a, b]를 [lo, hi] 안으로 자르고, LENS_MIN보다 짧으면 가운데 기준으로 넓힌 뒤 안으로 민다 */
function clampSpan(a: number, b: number, lo: number, hi: number): [number, number] {
  let l = Math.min(Math.max(a, lo), hi);
  let r = Math.min(Math.max(b, lo), hi);
  if (r - l < LENS_MIN) {
    const c = (l + r) / 2;
    l = c - LENS_MIN / 2;
    r = c + LENS_MIN / 2;
    if (l < lo) [l, r] = [lo, lo + LENS_MIN];
    if (r > hi) [l, r] = [hi - LENS_MIN, hi];
  }
  return [l, r];
}

/** 렌즈(design.md §2.3, 영역 왼쪽 위 기준 CSS px): 화면 표시 사각형을 그림 영역(사방 4 안쪽) 안으로 자르고 가로·세로 3px 이상 */
export function lensRect(
  fit: WorldRect,
  region: Region,
  viewport: Viewport,
  cssWidth: number,
  cssHeight: number,
): { left: number; top: number; width: number; height: number } {
  const box = indicatorRect(fit, region, viewport, cssWidth, cssHeight);
  const [l, r] = clampSpan(box.left, box.left + box.width, INSET, region.width - INSET);
  const [t, b] = clampSpan(box.top, box.top + box.height, INSET, region.height - INSET);
  return { left: l, top: t, width: r - l, height: b - t };
}

const sameRect = (a: WorldRect | Region | null, b: WorldRect | Region | null): boolean =>
  !!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export const createMinimap: UiPartFactory = (slot, editor, subscribe) => {
  const doc = slot.ownerDocument;
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const bus = busOf(editor);
  const frame = el(doc, 'div', { 'data-erd-part': 'minimap' });
  const indicator = el(doc, 'div', { 'data-erd-indicator': true });
  // 내용으로 돌아가기(design.md §2.5): 포인터 전용(tabindex −1), 누르면 fitAll 한 번
  const back = iconButton(doc, bus.labels.backToContent, 'fit', () => editor.fitAll(), {
    'data-erd-back-to-content': true,
    tabindex: '-1',
  });
  back.hidden = true;
  const keep = (event: Event): void => {
    // 초점을 받지 않고(누른 뒤 사라져도 초점 그대로) 틀의 지도 누르기가 시작되지 않게
    event.preventDefault();
    event.stopPropagation();
  };
  back.addEventListener('pointerdown', keep);
  back.addEventListener('mousedown', keep);
  frame.append(indicator, back);
  slot.appendChild(frame);
  let region: Region = { x: 0, y: 0, width: 0, height: 0 };
  /** 지금 그린(보이는) 지도 범위. 목표(mapBounds)를 따라간다 */
  let bounds: WorldRect | null = null;
  let fit: WorldRect | null = null;
  /** 따라가는 중이면 앞 프레임 시각(ms), 멈춰 있으면 null */
  let last: number | null = null;
  const motion = win?.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;

  const host = (): HTMLElement | null => bus.canvasHost;
  const surfaceRect = (): DOMRect | null => {
    const h = host();
    return (h?.querySelector('canvas') ?? h)?.getBoundingClientRect() ?? null;
  };
  const size = (): { width: number; height: number } => ({
    width: host()?.clientWidth ?? 0,
    height: host()?.clientHeight ?? 0,
  });
  /** 지금 화면의 월드 사각형 V */
  const viewRect = (): WorldRect => {
    const v = editor.getViewport();
    const { width, height } = size();
    return { x: v.x, y: v.y, width: width / v.zoom, height: height / v.zoom };
  };

  // @MX:NOTE: [AUTO] 2026-12-08 고침(사용자 결정) — 목표 범위를 프레임마다 계산하고, 보이는 범위는 easeBounds로 짧게 따라간다.
  // 처음 등록·prefers-reduced-motion은 바로 맞춘다. 렌즈·누른 점은 늘 보이는 범위로 받은 fit을 쓴다
  /** 틀 안쪽(테두리 안) 자리와 지도 범위를 계산해, 바뀌었으면 등록하고 맞춘 범위를 받는다. 덜 따라갔으면 다음 프레임을 건다 */
  const register = (): void => {
    // 접었거나(보기 카드 접힘 표시) 숨김 속성 등으로 그려지지 않으면 등록을 풀고 다시 그려질 때까지 부르지 않는다
    // (SPEC-VIEW-001 design.md §3.4·§3.8). 크기 0으로 보지 않는 것은 happy-dom이 크기를 재지 않기 때문이다
    if (frame.closest('[data-erd-folded]') || frame.checkVisibility?.() === false) {
      if (fit) editor.drawOverview(null);
      fit = null;
      bounds = null;
      last = null;
      region = { x: 0, y: 0, width: 0, height: 0 };
      return;
    }
    const surface = surfaceRect();
    const r = frame.getBoundingClientRect();
    const next: Region = {
      x: Math.round(r.left - (surface?.left ?? 0) + frame.clientLeft),
      y: Math.round(r.top - (surface?.top ?? 0) + frame.clientTop),
      width: Math.round(frame.clientWidth),
      height: Math.round(frame.clientHeight),
    };
    const target = mapBounds(
      editor.getContentBounds(),
      viewRect(),
      next.width - 2 * INSET,
      next.height - 2 * INSET,
    );
    let b = target;
    if (bounds && motion?.matches === false && !sameRect(target, bounds)) {
      const now = globalThis.performance.now();
      b = easeBounds(bounds, target, last === null ? FIRST_DT : now - last);
      last = sameRect(b, target) ? null : now;
    } else last = null;
    if (last !== null) batch.mark('layout');
    if (fit && sameRect(next, region) && sameRect(b, bounds)) return;
    region = next;
    bounds = b;
    fit = editor.drawOverview(region, b);
  };
  const sync = (): void => {
    applyTheme(frame, editor);
    const content = editor.getContentBounds();
    const v = viewRect();
    back.hidden =
      !content ||
      (v.x < content.x + content.width &&
        content.x < v.x + v.width &&
        v.y < content.y + content.height &&
        content.y < v.y + v.height);
    if (!fit || region.width <= 0 || region.height <= 0) {
      indicator.hidden = true;
      return;
    }
    const { width, height } = size();
    const box = lensRect(fit, region, editor.getViewport(), width, height);
    indicator.hidden = false;
    indicator.style.left = `${box.left}px`;
    indicator.style.top = `${box.top}px`;
    indicator.style.width = `${box.width}px`;
    indicator.style.height = `${box.height}px`;
  };

  /** 틀 안의 포인터 위치(영역 기준 CSS px) */
  const local = (event: PointerEvent): { x: number; y: number } => {
    const r = frame.getBoundingClientRect();
    return {
      x: event.clientX - r.left - frame.clientLeft,
      y: event.clientY - r.top - frame.clientTop,
    };
  };
  /** 누르는 중인 포인터와 그 앞 자리(영역 기준 CSS px, design.md §2.4) */
  let press: { readonly id: number; x: number; y: number } | null = null;

  // @MX:WARN: [AUTO] 끄는 동안 포인터 이동마다 setViewport를 부른다 — 렌즈 갱신은 viewportchange를 프레임 단위로 모아 한 번 한다
  // @MX:REASON: 포인터 이벤트마다 레이아웃을 읽고 쓰면(getBoundingClientRect + style) 끄는 동안 프레임이 끊긴다
  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !fit || press) return;
    event.preventDefault();
    // 렌즈 위든 밖이든 누른 지도 점을 화면 가운데로
    const p = local(event);
    press = { id: event.pointerId, ...p };
    const w = worldAt(fit, region, p.x, p.y);
    const { width, height } = size();
    const zoom = editor.getViewport().zoom;
    editor.setViewport({ x: w.x - width / 2 / zoom, y: w.y - height / 2 / zoom, zoom });
    try {
      frame.setPointerCapture(event.pointerId);
    } catch {
      // 합성 이벤트는 캡처하지 않는다
    }
  };
  // @MX:NOTE: [AUTO] 끌기는 포인터 점을 가운데로 맞추지 않고 옮긴 거리만큼(지금 지도 배율) 화면을 옮긴다. 끄는 동안 지도가 넓어지므로
  // 점으로 맞추면 멈춘 포인터 아래 월드 점이 계속 멀어져 화면이 저절로 흘러간다. 지도 밖으로 끌어도 옮긴 만큼 계속 간다
  const onPointerMove = (event: PointerEvent): void => {
    if (press?.id !== event.pointerId || !fit) return;
    const p = local(event);
    const v = editor.getViewport();
    editor.setViewport({
      x: v.x + ((p.x - press.x) / region.width) * fit.width,
      y: v.y + ((p.y - press.y) / region.height) * fit.height,
      zoom: v.zoom,
    });
    press.x = p.x;
    press.y = p.y;
  };
  /** 끝내기: pointerup·pointercancel·lostpointercapture 중 처음 것. 지도는 끄는 동안 이미 따라왔으므로 다시 맞추지 않는다 */
  const onPointerEnd = (event: PointerEvent): void => {
    if (press?.id === event.pointerId) press = null;
  };
  frame.addEventListener('pointerdown', onPointerDown);
  frame.addEventListener('pointermove', onPointerMove);
  frame.addEventListener('pointerup', onPointerEnd);
  frame.addEventListener('pointercancel', onPointerEnd);
  frame.addEventListener('lostpointercapture', onPointerEnd);

  const batch = createFrameBatch(win, () => {
    // 모델·틀 크기·화면이 바뀌면 지도 범위를 다시 계산한다(같으면 등록하지 않음). 따라가는 중이면 register가 다음 프레임을 건다
    register();
    sync();
  });
  register();
  sync();
  const offs = [
    subscribe('viewportchange', () => batch.mark('viewport')),
    subscribe('change', () => batch.mark('model')),
  ];
  const Observer = win?.ResizeObserver;
  const observer = Observer ? new Observer(() => batch.mark('layout')) : null;
  const h = host();
  if (h) observer?.observe(h);
  observer?.observe(frame);
  const onTheme = (): void => batch.mark('theme');
  bus.themeListeners.add(onTheme);
  const onView = (): void => batch.mark('layout');
  bus.viewListeners.add(onView);
  return () => {
    for (const off of offs) off();
    observer?.disconnect();
    bus.themeListeners.delete(onTheme);
    bus.viewListeners.delete(onView);
    batch.dispose();
    frame.removeEventListener('pointerdown', onPointerDown);
    frame.removeEventListener('pointermove', onPointerMove);
    frame.removeEventListener('pointerup', onPointerEnd);
    frame.removeEventListener('pointercancel', onPointerEnd);
    frame.removeEventListener('lostpointercapture', onPointerEnd);
    press = null;
    editor.drawOverview(null);
    frame.remove();
  };
};
