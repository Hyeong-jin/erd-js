// 내장 UI 자리 기하 계약 (SPEC-UI-002 design.md §3, REQ-UIH-002·003).
// 자리 위치·크기는 CSS 사용자 정의 속성(변수)이고, 변수가 없으면 지금 값(대체값)이다. layout 옵션은 그 변수를 에디터 루트에 인라인으로 적는
// 손쉬운 길이다. 검사는 resolveLabels(labels.ts)와 같이 "아는 키, 올바른 값만" 받고 예외도 경고도 내지 않는다(design.md §3.3).
import type { UiLayout } from './types.js';

// @MX:ANCHOR: [AUTO] layout 키 → 자리 변수 이름 표(공개 계약, design.md §3.2·README) — mount.ts 자리 인라인 꼴과 layout 옵션이 함께 쓴다
// @MX:REASON: 호스트 스타일시트가 이 이름으로 값을 준다. 이름을 바꾸면 호스트 배치가 경고 없이 풀린다(style.ts 크기 규칙의 같은 이름도 함께 고쳐야 함)
/** layout 키 → CSS 변수 이름(design.md §3.2). zIndex만 단위가 없다 */
export const LAYOUT_VARS: Readonly<Record<keyof UiLayout, string>> = {
  toolbarTop: '--erd-ui-toolbar-top',
  toolbarLeft: '--erd-ui-toolbar-left',
  toolbarRight: '--erd-ui-toolbar-right',
  menuTop: '--erd-ui-menu-top',
  menuLeft: '--erd-ui-menu-left',
  inspectorTop: '--erd-ui-inspector-top',
  inspectorRight: '--erd-ui-inspector-right',
  inspectorBottom: '--erd-ui-inspector-bottom',
  inspectorWidth: '--erd-ui-inspector-width',
  zoomRight: '--erd-ui-zoom-right',
  zoomBottom: '--erd-ui-zoom-bottom',
  minimapRight: '--erd-ui-minimap-right',
  minimapBottom: '--erd-ui-minimap-bottom',
  minimapWidth: '--erd-ui-minimap-width',
  minimapHeight: '--erd-ui-minimap-height',
  zIndex: '--erd-ui-z',
};

// @MX:NOTE: [AUTO] 좁은 배치 판정(SPEC-EDIT-001 REQ-EDIT-018, DE10·DE11): 루트 내용 폭 < 600(소수 폭 그대로, 599.5는 좁음)이고
// §6.1 자리 변수(--erd-ui-z 밖의 모든 변수)가 계산된 값으로 하나도 없을 때만 좁다. 변수는 상속되므로 부모 요소에 준 값도 센다.
// 미디어·컨테이너 질의는 쓰지 않는다. 폭을 읽을 수 없으면(배치 전, happy-dom) 좁지 않다
/** 루트 내용 폭(CSS px, 소수 그대로). 읽을 수 없으면 NaN */
export function contentWidth(root: HTMLElement): number {
  const cs = root.ownerDocument.defaultView?.getComputedStyle(root);
  if (!cs) return NaN;
  let width = parseFloat(cs.width);
  if (cs.boxSizing === 'border-box')
    for (const p of ['padding-left', 'padding-right', 'border-left-width', 'border-right-width'])
      width -= parseFloat(cs.getPropertyValue(p)) || 0;
  return width;
}

/** 루트가 좁은 배치인가 */
export function isNarrow(root: HTMLElement): boolean {
  return contentWidth(root) < 600 && !hasHostLayout(root);
}

/** 호스트가 자리 변수(--erd-ui-z 밖)를 하나라도 줬는가. 주면 내장 UI는 붙박이 대신 띄운 배치를 쓴다 */
export function hasHostLayout(root: HTMLElement): boolean {
  const cs = root.ownerDocument.defaultView?.getComputedStyle(root);
  return Object.values(LAYOUT_VARS).some(
    (name) => name !== LAYOUT_VARS.zIndex && (cs?.getPropertyValue(name).trim() ?? '') !== '',
  );
}

/** 인라인 꼴 조각: var(<변수>,<대체값>) */
export const layoutVar = (key: keyof UiLayout, fallback: string): string =>
  `var(${LAYOUT_VARS[key]},${fallback})`;

/**
 * layout 옵션을 에디터 루트에 적고(design.md §3.3), mount 전 인라인 값으로 되돌리는 함수를 돌려준다.
 * 객체가 아니면 아무것도 쓰지 않는다. 모르는 키, 유한한 0 이상 숫자가 아닌 값, 정수가 아닌 zIndex는 버린다
 */
export function applyLayout(root: HTMLElement, layout: unknown): () => void {
  const previous: [string, string][] = [];
  if (typeof layout === 'object' && layout !== null) {
    for (const [key, value] of Object.entries(layout)) {
      if (!Object.hasOwn(LAYOUT_VARS, key)) continue;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) continue;
      const isZ = key === 'zIndex';
      if (isZ && !Number.isInteger(value)) continue;
      const name = LAYOUT_VARS[key as keyof UiLayout];
      previous.push([name, root.style.getPropertyValue(name)]);
      root.style.setProperty(name, isZ ? String(value) : `${value}px`);
    }
  }
  return () => {
    for (const [name, value] of previous.reverse()) {
      if (value === '') root.style.removeProperty(name);
      else root.style.setProperty(name, value);
    }
  };
}
