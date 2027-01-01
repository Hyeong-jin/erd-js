// 툴바 여백 알림 (SPEC-UI-005 REQ-FIT-007~010, SPEC-UI-001 design.md §4.1 툴바 여백 글머리).
// 에디터 루트 안에 붙은 내장 툴바가 캔버스 위쪽을 덮는 높이를 공개 API setViewInsets({ top })로 엔진에 알린다. 엔진은 UI를 모른다.
import type { ErdEditor, ViewInsets } from '../editor/types.js';
import { fitBounds } from '../render/view.js';

/** 여백 알림이 쓰는 엔진 함수 둘(mount.ts가 붙이는 동안 알림을 모으는 대리를 넘긴다) */
export type InsetSink = Pick<ErdEditor, 'getViewInsets' | 'setViewInsets'>;

// @MX:NOTE: [AUTO] 루트 안 내장 툴바만(mount.ts가 바깥 툴바·툴바 끔·호스트 부품이면 부르지 않음), 위쪽만, 값이 다를 때만 알린다.
// 마지막 알린 값을 여기서 들고 있어 같은 값이면 엔진 공개 함수를 하나도 부르지 않는다(대응표 감시에 잡음 없음, REQ-FIT-008).
// 뗄 때는 알린 적이 있으면 위쪽을 붙이기 전 값으로 되돌린다(REQ-FIT-010). 재기는 getBoundingClientRect 읽기뿐(CSP, style 속성 안 씀)
// @MX:SPEC: SPEC-UI-005
/** 툴바 부품 요소가 캔버스 호스트 위쪽을 덮는 높이를 붙일 때 곧바로 알리고 크기가 바뀔 때마다 다시 잰다. 떼는 함수를 돌려준다 */
export function watchToolbarInset(
  toolbar: HTMLElement,
  canvasHost: HTMLElement,
  editor: InsetSink,
  tools?: FitTools,
): () => void {
  const before = editor.getViewInsets().top;
  let last: number | null = null;
  const measure = (): void => {
    // 도구 막대가 위에 있으면 툴바 아래에 이어지므로 그 아래 끝까지다
    const t = (tools?.side() === 'top' ? tools.bar : toolbar).getBoundingClientRect();
    const c = canvasHost.getBoundingClientRect();
    // 넓이가 없거나(숨김 속성으로 display:none) 캔버스 상자와 겹치지 않으면 0, 아니면 아래 끝 − 캔버스 위 끝(올림, 0~캔버스 높이)
    const top =
      t.width > 0 &&
      t.height > 0 &&
      t.left < c.right &&
      t.right > c.left &&
      t.top < c.bottom &&
      t.bottom > c.top
        ? Math.min(c.height, Math.max(0, Math.ceil(t.bottom - c.top)))
        : 0;
    if (top === last) return;
    last = top;
    editor.setViewInsets({ top });
  };
  measure();
  // 첫 값은 위에서 직접 쟀다(ResizeObserver 콜백은 엔진 첫 프레임보다 늦을 수 있음). 관찰은 그 뒤 변화만 맡는다. 없으면 붙일 때 한 번만
  const Observer = canvasHost.ownerDocument.defaultView?.ResizeObserver;
  const observer = Observer ? new Observer(measure) : null;
  observer?.observe(toolbar);
  observer?.observe(canvasHost);
  tools?.moved.add(measure);
  return () => {
    tools?.moved.delete(measure);
    observer?.disconnect();
    if (last !== null) editor.setViewInsets({ top: before });
  };
}

// @MX:NOTE: [AUTO] 아래 탭 띠의 아래 여백(SPEC-AREA-001 design.md §4.1): 위 툴바 여백과 같은 꼴. 띠가 보이면 덮는 높이(32), 숨으면 붙기 전 값.
// 띠가 쓴 뒤 호스트가 아래 여백을 바꾸면 그 값이 이기고 띠는 다시 쓰지 않는다. 지금 값과 같으면 엔진 함수를 부르지 않는다
/** 탭 띠가 캔버스 호스트 아래쪽을 덮는 높이를 setViewInsets({ bottom })로 알린다. 떼는 함수를 돌려준다 */
export function watchStripInset(
  strip: HTMLElement,
  canvasHost: HTMLElement,
  editor: InsetSink,
): () => void {
  return watchBottomInset([strip], canvasHost, editor);
}

/** 아래에 붙은 요소들(띠, 막대)이 캔버스 호스트 아래쪽을 덮는 높이를 setViewInsets({ bottom })로 알린다. 떼는 함수를 돌려준다 */
export function watchBottomInset(
  elements: readonly HTMLElement[],
  canvasHost: HTMLElement,
  editor: InsetSink,
): () => void {
  return watchFitInsets({ bars: elements }, canvasHost, editor);
}

/** 그리기 도구 막대: 있는 변의 여백에 넣고, 자리가 바뀌면 다시 잰다(tool-dock.ts) */
export interface FitTools {
  readonly bar: HTMLElement;
  readonly side: () => 'left' | 'right' | 'top' | 'bottom';
  readonly moved: Set<() => void>;
}

/** 화면 맞춤이 피할 겹침 부품(SPEC-CANVAS-001 K26) */
export interface FitOverlays {
  /** 아래에 붙은 막대(탭 띠): 가장 작은 위 끝까지가 아래 여백 */
  readonly bars: readonly HTMLElement[];
  readonly tools?: FitTools | null;
  /** 보기 카드의 부품(손잡이 막대·미니맵·확대 단추). 합친 상자가 카드다. 접힌 카드·숨은 부품은 없음으로 친다 */
  readonly card?: readonly HTMLElement[];
  /** 속성 패널 부품: 보이고 캔버스 오른쪽 절반에 있을 때 오른쪽 여백 */
  readonly inspector?: HTMLElement | null;
}

/** 여백 감시가 더 쓰는 엔진 함수: 카드 자리 고르기에 내용 범위를 읽고, 내용이 바뀌면 다시 고른다 */
export type FitSink = InsetSink &
  Partial<Pick<ErdEditor, 'getContentBounds' | 'on'>> & {
    /** 엔진을 부르지 않고 아는 지금 여백(붙인 뒤 이 감시들이 쓴 값까지). 없으면 getViewInsets */
    peekInsets?: () => ViewInsets;
    /** 아래 막대만 덮는 높이. 카드 몫이 섞인 아래 여백과 따로 알린다 */
    setBarBottom?: (px: number) => void;
  };

type Box = { left: number; top: number; right: number; bottom: number };
type Insets = { -readonly [K in keyof ViewInsets]: ViewInsets[K] };
type Bounds = { x: number; y: number; w: number; h: number } | null;
const contentBounds = (editor: FitSink): Bounds => {
  const b = editor.getContentBounds?.() ?? null;
  return b && { x: b.x, y: b.y, w: b.width, h: b.height };
};

/**
 * 보기 카드를 오른쪽(왼쪽에 붙었으면 왼쪽) 여백과 아래 여백 가운데 맞춘 배율이 더 큰 쪽에 넣은 여백(K26).
 * 내용 범위가 없으면 가로세로 1인 상자로 비교한다(남는 칸의 짧은 변이 긴 쪽)
 */
export function chooseCardInsets(
  base: ViewInsets,
  card: Box,
  canvas: { width: number; height: number },
  bounds: Bounds,
): ViewInsets {
  const onRight = card.left + card.right >= canvas.width;
  const sideInset = Math.ceil(onRight ? canvas.width - card.left : card.right);
  const bottomInset = Math.ceil(canvas.height - card.top);
  const viaSide: ViewInsets = onRight
    ? { ...base, right: Math.max(base.right, sideInset) }
    : { ...base, left: Math.max(base.left, sideInset) };
  const viaBottom: ViewInsets = { ...base, bottom: Math.max(base.bottom, bottomInset) };
  const target = bounds ?? { x: 0, y: 0, w: 1, h: 1 };
  // 남는 칸이 없는 쪽은 고르지 않는다(fitBounds는 그때 여백을 무시해 오히려 큰 배율을 낸다). 48 = 맞춤 여백 24 × 2
  const zoom = (insets: ViewInsets): number =>
    canvas.width - insets.left - insets.right > 48 &&
    canvas.height - insets.top - insets.bottom > 48
      ? fitBounds(target, canvas.width, canvas.height, insets).zoom
      : -1;
  return zoom(viaSide) >= zoom(viaBottom) ? viaSide : viaBottom;
}

const SIDES = ['bottom', 'right', 'left'] as const;

// @MX:NOTE: [AUTO] 맞춤 여백 감시 하나(SPEC-CANVAS-001 DC15·K26, design.md §13.3): 아래 막대(탭 띠·편집 도구 막대)는 아래 여백,
// 보이는 속성 패널은 오른쪽 여백, 보기 카드(미니맵·확대 단추)는 오른쪽과 아래 가운데 맞춘 배율이 큰 쪽에 넣는다(K26: SPEC-UI-005 결정 2 개정).
// 둘이 따로 쓰면 서로를 호스트 변경으로 읽어 물러나므로(yielded) 한 감시가 아래·오른쪽·왼쪽을 맡는다. 방향마다 호스트가 바꾸면 그 방향은 물러난다.
// 같은 값이면 setViewInsets를 부르지 않는다. 내용 범위는 붙일 때와 change 때만 읽는다(크기 변화마다 엔진을 부르지 않게)
/** 겹침 부품이 캔버스 호스트를 덮는 만큼을 setViewInsets로 알린다. 떼는 함수를 돌려준다 */
export function watchFitInsets(
  overlays: FitOverlays,
  canvasHost: HTMLElement,
  editor: FitSink,
): () => void {
  const start = editor.getViewInsets();
  const before = { bottom: start.bottom, right: start.right, left: start.left };
  const wrote: Partial<Record<(typeof SIDES)[number], number>> = {};
  const yielded = new Set<string>();
  const cards = overlays.card ?? [];
  let bounds = cards.length > 0 ? contentBounds(editor) : null;
  const shown = (element: HTMLElement | null | undefined, c: DOMRect): DOMRect | null => {
    if (!element || element.closest('[hidden]')) return null;
    const s = element.getBoundingClientRect();
    return s.width > 0 &&
      s.height > 0 &&
      s.top < c.bottom &&
      s.bottom > c.top &&
      s.left < c.right &&
      s.right > c.left
      ? s
      : null;
  };
  const measure = (): void => {
    const c = canvasHost.getBoundingClientRect();
    const clampH = (v: number): number => Math.min(c.height, Math.max(0, Math.ceil(v)));
    const clampW = (v: number): number => Math.min(c.width, Math.max(0, Math.ceil(v)));
    let top = Infinity;
    const tools = overlays.tools;
    const at = tools?.side();
    for (const element of [...overlays.bars, ...(tools && at === 'bottom' ? [tools.bar] : [])]) {
      const s = shown(element, c);
      if (s) top = Math.min(top, s.top);
    }
    // 위 여백은 비교에만 쓴다. 크기 변화마다 엔진을 부르지 않게 붙인 쪽이 아는 값(없으면 붙일 때 값)
    const next: Insets = {
      top: editor.peekInsets?.().top ?? start.top,
      bottom: top === Infinity ? before.bottom : clampH(c.bottom - top),
      right: before.right,
      left: before.left,
    };
    editor.setBarBottom?.(next.bottom);
    const panel = shown(overlays.inspector, c);
    if (panel && panel.left + panel.right > c.left + c.right)
      next.right = Math.max(next.right, clampW(c.right - panel.left));
    const bar = shown(tools?.bar, c);
    if (bar && at === 'left') next.left = Math.max(next.left, clampW(bar.right - c.left));
    if (bar && at === 'right') next.right = Math.max(next.right, clampW(c.right - bar.left));
    let card: Box | null = null;
    if (!cards.some((e) => e.closest('[data-erd-folded]'))) {
      for (const element of cards) {
        const s = shown(element, c);
        if (!s) continue;
        const r = {
          left: s.left - c.left,
          top: s.top - c.top,
          right: s.right - c.left,
          bottom: s.bottom - c.top,
        };
        card = card
          ? {
              left: Math.min(card.left, r.left),
              top: Math.min(card.top, r.top),
              right: Math.max(card.right, r.right),
              bottom: Math.max(card.bottom, r.bottom),
            }
          : r;
      }
    }
    const chosen = card ? chooseCardInsets(next, card, c, bounds) : next;
    const change: Partial<Insets> = {};
    let any = false;
    for (const side of SIDES) {
      const value = side === 'bottom' ? chosen.bottom : clampW(chosen[side]);
      if (yielded.has(side) || value === (wrote[side] ?? before[side])) continue;
      change[side] = value;
      any = true;
    }
    // 같은 값이면 엔진 함수를 하나도 부르지 않는다. 쓰기 전에만 호스트가 바꿨는지 읽는다
    if (!any) return;
    if (Object.keys(wrote).length > 0) {
      const now = editor.getViewInsets();
      for (const side of SIDES) {
        if (side in change && wrote[side] !== undefined && now[side] !== wrote[side]) {
          yielded.add(side);
          Reflect.deleteProperty(change, side);
        }
      }
      if (Object.keys(change).length === 0) return;
    }
    Object.assign(wrote, change);
    editor.setViewInsets(change);
  };
  measure();
  const Observer = canvasHost.ownerDocument.defaultView?.ResizeObserver;
  const observer = Observer ? new Observer(measure) : null;
  for (const element of [...overlays.bars, ...cards]) observer?.observe(element);
  if (overlays.inspector) observer?.observe(overlays.inspector);
  if (overlays.tools) observer?.observe(overlays.tools.bar);
  overlays.tools?.moved.add(measure);
  observer?.observe(canvasHost);
  // 내용이 바뀌면 카드 자리(오른쪽·아래)를 다시 고른다. VS Code처럼 빈 엔진에 load한 뒤 fitAll하는 호스트도 load 알림에서 맞춰진다
  const off =
    cards.length > 0 && editor.on
      ? editor.on('change', () => {
          bounds = contentBounds(editor);
          measure();
        })
      : null;
  return () => {
    observer?.disconnect();
    overlays.tools?.moved.delete(measure);
    off?.();
    editor.setBarBottom?.(Infinity);
    const restore: Partial<Insets> = {};
    for (const side of SIDES)
      if (wrote[side] !== undefined && !yielded.has(side)) restore[side] = before[side];
    if (Object.keys(restore).length > 0) editor.setViewInsets(restore);
  };
}
