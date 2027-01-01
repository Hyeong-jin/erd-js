// 보기 도구 줄 (SPEC-VIEW-001 design.md §3.2~§3.5, REQ-VIEW-011·014). 보기 카드의 아래 줄로, 왼쪽부터 접기 토글, 축소, 확대 막대,
// 확대, 확대 비율 단추, 전체 화면 단추. 축소·확대는 zoomBy(0.8)·zoomBy(1.25)(화면 가운데 기준), 범위 끝에서는 aria-disabled.
// 컨테이너는 role="group"이다(role="toolbar"는 화살표 이동 계약을 알리는데 화살표는 확대 막대가 쓴다, design.md §3.2).
// 읽기 전용에서도 쓴다(SPEC-UI-001 D2).
import { createFrameBatch } from './batch.js';
import { applyTheme, busOf } from './bus.js';
import { el, iconButton, setIconButton } from './dom.js';
import type { UiPartFactory } from './types.js';

// @MX:NOTE: [AUTO] 확대·축소 배율 1.25·0.8(REQ-UI-023 고정 배율, 대응표 U-29·U-30). 두 번 누르면 서로 되돌린다(1.25 × 0.8 = 1)
export const ZOOM_STEP_IN = 1.25;
export const ZOOM_STEP_OUT = 0.8;

/** 확대 비율 글자: floor(배율 × 100 + 0.5)% (design.md §3.3) */
export const zoomPercent = (zoom: number): string => `${Math.floor(zoom * 100 + 0.5)}%`;

// @MX:NOTE: [AUTO] 확대 막대는 로그 대응이다(design.md §3.3): 값 = log2(배율), 범위 log2(MIN_ZOOM)~log2(MAX_ZOOM). 같은 막대 거리가 같은
// 배율 비라 ×1.25·×0.8 단계와 맞는다. 두 끝은 render/view.ts MIN_ZOOM·MAX_ZOOM과 같은 값이다. 가져오면 엔진 청크가 이름 둘을
// 더 내보내 index가 4 B 커지므로 여기 적고, zoom-controls.test.ts가 엔진 값과 같은지 본다
const MIN_ZOOM = 0.005;
const MAX_ZOOM = 4;
const LOG_MIN = Math.log2(MIN_ZOOM);
const LOG_MAX = Math.log2(MAX_ZOOM);

/** 에디터 루트의 전체 화면을 켜고 끈다(확대 줄 단추와 보기 메뉴) */
export function toggleFullscreen(root: HTMLElement | null | undefined): void {
  if (!root) return;
  const doc = root.ownerDocument;
  const done = doc.fullscreenElement === root ? doc.exitFullscreen() : root.requestFullscreen?.();
  // 거부(몸짓 없음, 정책)는 상태를 바꾸지 않고 버린다
  done?.catch(() => {});
}

export const createZoomButtons: UiPartFactory = (slot, editor, subscribe) => {
  const doc = slot.ownerDocument;
  const bus = busOf(editor);
  const L = bus.labels;
  const zoom = (): number => editor.getViewport().zoom;
  const part = el(doc, 'div', {
    'data-erd-part': 'zoomButtons',
    role: 'group',
    'aria-label': L.zoom,
  });
  // 접기 토글(design.md §3.4): 지도가 없는 카드면 숨긴다. 접기 상태는 카드(view-dock.ts)가 갖는다
  const card = slot.closest('[data-erd-view-card]');
  const toggle = iconButton(
    doc,
    L.minimapToggle,
    card ? 'dropdown' : 'map',
    () => bus.viewFold?.toggle(),
    { 'aria-expanded': 'true' },
  );
  // 아래 줄에 붙은 단추(카드 밖)는 미니맵이 있을 때 mount.ts가 data-erd-map을 단다
  toggle.hidden = !(card ? !card.hasAttribute('data-erd-no-map') : slot.dataset.erdMap);
  const zoomOut = iconButton(doc, L.zoomOut, 'zoom-out', () => {
    if (zoom() !== MIN_ZOOM) editor.zoomBy(ZOOM_STEP_OUT);
  });
  const zoomIn = iconButton(doc, L.zoomIn, 'zoom-in', () => {
    if (zoom() !== MAX_ZOOM) editor.zoomBy(ZOOM_STEP_IN);
  });
  const slider = el(doc, 'input', {
    type: 'range',
    min: LOG_MIN,
    max: LOG_MAX,
    step: 'any',
    'aria-label': L.zoomLevel,
    'data-erd-zoom-level': true,
  });
  slider.addEventListener('input', () => editor.zoomBy(2 ** Number(slider.value) / zoom()));
  // 화살표는 단추와 같은 단계(브라우저 기본 step="any" 이동을 쓰지 않음), Home·End는 범위 끝
  const STEPS: Readonly<Record<string, () => number>> = {
    ArrowRight: () => ZOOM_STEP_IN,
    ArrowUp: () => ZOOM_STEP_IN,
    ArrowLeft: () => ZOOM_STEP_OUT,
    ArrowDown: () => ZOOM_STEP_OUT,
    Home: () => MIN_ZOOM / zoom(),
    End: () => MAX_ZOOM / zoom(),
  };
  slider.addEventListener('keydown', (event) => {
    const step = STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    editor.zoomBy(step());
  });
  const ratio = el(doc, 'button', {
    type: 'button',
    title: L.zoomReset,
    'data-erd-zoom-ratio': true,
  });
  ratio.addEventListener('click', () => editor.zoomBy(1 / zoom()));
  // 전체 화면(design.md §3.5): 대상은 에디터 루트, 상태 기준은 fullscreenElement === 루트 하나
  const rootOf = (): HTMLElement | null => bus.canvasHost?.parentElement ?? null;
  const fullscreen = iconButton(doc, L.fullscreenEnter, 'fullscreen', () =>
    toggleFullscreen(rootOf()),
  );
  fullscreen.hidden = !doc.fullscreenEnabled;
  // @MX:WARN: [AUTO] 전체 화면 단추 상태는 document의 fullscreenchange 하나로 맞춘다 — 단추 누름 결과로 상태를 바꾸면 안 된다
  // @MX:REASON: 브라우저 Esc, 스크립트 exitFullscreen, 같은 페이지 다른 에디터 루트의 전체 화면은 단추를 거치지 않는다. 약속 결과로 바꾸면
  // 거부·다른 루트에서 이름표가 어긋난다(AC-VIEW-014). document 듣개라 떼기에서 꼭 풀어야 한다
  const onFullscreen = (): void => {
    const on = rootOf() !== null && doc.fullscreenElement === rootOf();
    const label = on ? L.fullscreenExit : L.fullscreenEnter;
    setIconButton(fullscreen, on ? 'fullscreen-exit' : 'fullscreen', label);
    fullscreen.setAttribute('aria-label', label);
  };
  doc.addEventListener('fullscreenchange', onFullscreen);
  // 아래 줄에서는 확대 막대 없이 비율을 두 단추 사이에 둔다
  part.append(toggle, zoomOut, ...(card ? [slider, zoomIn, ratio] : [ratio, zoomIn]), fullscreen);
  slot.appendChild(part);

  const setDisabled = (button: HTMLElement, disabled: boolean): void => {
    if (disabled) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  };
  const syncFold = (): void => {
    toggle.setAttribute('aria-expanded', String(!(bus.viewFold?.folded() ?? false)));
  };
  const sync = (): void => {
    const z = zoom();
    const text = zoomPercent(z);
    slider.value = String(Math.log2(z));
    slider.setAttribute('aria-valuetext', text);
    if (ratio.textContent !== text) ratio.textContent = text;
    ratio.setAttribute('aria-label', `${text} ${L.zoomReset}`);
    // 엔진이 clampZoom으로 정확히 끝값에 두므로 같음 비교(design.md §3.3)
    setDisabled(zoomOut, z === MIN_ZOOM);
    setDisabled(zoomIn, z === MAX_ZOOM);
    syncFold();
    applyTheme(part, editor);
  };
  sync();
  const batch = createFrameBatch(doc.defaultView as (Window & typeof globalThis) | null, sync);
  const off = subscribe('viewportchange', () => batch.mark('viewport'));
  const onTheme = (): void => batch.mark('theme');
  bus.themeListeners.add(onTheme);
  bus.viewListeners.add(syncFold);
  return () => {
    off();
    doc.removeEventListener('fullscreenchange', onFullscreen);
    bus.themeListeners.delete(onTheme);
    bus.viewListeners.delete(syncFold);
    batch.dispose();
    part.remove();
  };
};
