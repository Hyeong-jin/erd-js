// 내장 부품이 함께 쓰는 DOM 도우미. 사용자 문자열은 textContent·속성으로만 넣는다(spec.md §4 입력 신뢰, plan.md §D).
// HTML 문자열을 요소에 대입하는 API(inner·outer HTML 속성, insertAdjacent HTML 함수)는 이 폴더 어디에도 쓰지 않는다(grep 검사).

import { icon, type IconName } from './icons.js';

export type Attrs = Readonly<Record<string, string | number | boolean | undefined>>;

/** 요소를 만든다. 속성 값이 false·undefined면 넣지 않고, true면 빈 값으로 넣는다. text는 텍스트 노드로 넣는다 */
export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Attrs = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? '' : String(value));
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

/** 일반 버튼(type=button). 보이는 글자와 aria-label을 같이 단다 */
export function button(
  doc: Document,
  label: string,
  onClick: (event: MouseEvent) => void,
  attrs: Attrs = {},
): HTMLButtonElement {
  const node = el(doc, 'button', { type: 'button', 'aria-label': label, ...attrs }, label);
  node.addEventListener('click', onClick);
  return node;
}

/**
 * 아이콘 버튼(2026-11-21 사용자 결정 "아이콘만 + 마우스 설명"): 아이콘과 숨은 글자(data-erd-label)를 담고, aria-label·title은 label.
 * 숨은 글자는 넘침 메뉴·메뉴 안에서만 보인다(style.ts). textContent는 여전히 label이다
 */
export function iconButton(
  doc: Document,
  label: string,
  iconName: IconName,
  onClick: (event: MouseEvent) => void,
  attrs: Attrs = {},
): HTMLButtonElement {
  const node = button(doc, label, onClick, {
    title: label,
    'data-erd-icon-button': true,
    ...attrs,
  });
  node.replaceChildren(icon(doc, iconName), el(doc, 'span', { 'data-erd-label': true }, label));
  return node;
}

/** 아이콘 버튼의 아이콘과 이름을 바꾼다(테마 버튼: 지금 테마에 따라 달·해) */
export function setIconButton(node: HTMLElement, iconName: IconName, label: string): void {
  const doc = node.ownerDocument;
  if (node.querySelector('svg')?.getAttribute('data-erd-icon') !== iconName)
    node.replaceChildren(icon(doc, iconName), el(doc, 'span', { 'data-erd-label': true }, label));
  else {
    const span = node.querySelector('[data-erd-label]');
    if (span && span.textContent !== label) span.textContent = label;
  }
  if (node.title !== label) node.title = label;
}

const SVG = 'http://www.w3.org/2000/svg';

/** 경고 기호: 직접 그린 삼각형과 느낌표(design.md §4.2 "⚠ 대신 직접 그린 경고 도형", 글꼴 아이콘 없음) */
export function warningIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-erd-icon', 'warning');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M6 1 L11 11 L1 11 Z M6 4.5 V7.5 M6 9 V9.6');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.2');
  svg.appendChild(path);
  return svg;
}

/** 정보 기호: 원 안의 i(연쇄 결과 표시) */
export function infoIcon(doc: Document): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('width', '12');
  svg.setAttribute('height', '12');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-erd-icon', 'info');
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', 'M6 1 A5 5 0 1 1 5.99 1 Z M6 5 V9 M6 3 V3.6');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.2');
  svg.appendChild(path);
  return svg;
}

let idSeq = 0;
/** 문서 안에서 겹치지 않는 요소 ID(aria-describedby 연결용) */
export function uniqueDomId(prefix: string): string {
  idSeq += 1;
  return `erd-js-${prefix}-${idSeq}`;
}

// @MX:WARN: [AUTO] IME 조합 중 키 판정 — 이 검사 없이 Enter·Tab·Escape·F6를 처리하면 한글 마지막 글자가 빠지거나 조합이 끊긴다
// @MX:REASON: 브라우저마다 조합 중 신호가 다르다(compositionstart 상태, isComposing, keyCode 229). 셋 중 하나라도 빼면 일부 브라우저에서 AC-UI-009가 깨진다. 툴바·속성 패널·구역 이동·인라인 편집기가 모두 이 함수를 쓴다
/** 한글 등 조합 중의 키 입력인가(REQ-UI-009). keyCode 229는 조합 중 키를 처리 중인 브라우저가 내는 값이다 */
export function isComposingKey(event: KeyboardEvent, composing: boolean): boolean {
  return composing || event.isComposing || event.keyCode === 229;
}

/** Ctrl·Meta·Alt가 눌린 키인가(Shift는 보지 않는다) */
export const modified = (event: KeyboardEvent): boolean =>
  event.altKey || event.ctrlKey || event.metaKey;

/** 막대의 묶음 사이 구분선 */
export const separator = (doc: Document): HTMLElement =>
  el(doc, 'div', {
    role: 'separator',
    'aria-orientation': 'vertical',
    'data-erd-separator': true,
  });

/**
 * 목록 키가 가리키는 자리: 화살표는 끝에서 반대쪽으로 돌고 Home·End는 양 끝, 다른 키는 -1.
 * axis는 듣는 화살표다('y' 위아래, 'x' 좌우, 'xy' 모두)
 */
export function wrapIndex(key: string, at: number, n: number, axis: 'x' | 'y' | 'xy'): number {
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  const x = axis !== 'y';
  const y = axis !== 'x';
  if ((x && key === 'ArrowRight') || (y && key === 'ArrowDown')) return (at + 1) % n;
  if ((x && key === 'ArrowLeft') || (y && key === 'ArrowUp')) return (at - 1 + n) % n;
  return -1;
}

/**
 * 겹침 층(layer) 안에서 캔버스 호스트 기준 점(x, y, CSS px)에 요소를 둔다(SPEC-REL-001 메뉴·관계 목록).
 * 층의 크기를 알면 층 밖으로 넘치지 않게 왼쪽·위로 당긴다. 층 안의 부품 요소(크기 0, 층 왼쪽 위)를 받으면 그 겹침 층으로 잰다
 */
export function placeAt(
  node: HTMLElement,
  layer: HTMLElement,
  host: HTMLElement | null,
  x: number,
  y: number,
): void {
  const box = (layer.closest('[data-erd-layer]') ?? layer).getBoundingClientRect();
  const origin = host?.getBoundingClientRect() ?? box;
  let left = origin.left - box.left + x;
  let top = origin.top - box.top + y;
  if (box.width > 0) left = Math.max(0, Math.min(left, box.width - node.offsetWidth));
  if (box.height > 0) top = Math.max(0, Math.min(top, box.height - node.offsetHeight));
  node.style.left = `${left}px`;
  node.style.top = `${top}px`;
}
