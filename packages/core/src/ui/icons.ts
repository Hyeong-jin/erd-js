// 툴바·확대 버튼·메뉴 아이콘(2026-11-21 사용자 요청, docs/erd-toolbar.zip 아이콘 33개). 24×24 보기 상자, 채움 없음, currentColor 선
// 굵기 1.7, 둥근 끝·모서리. 원(light의 해)은 경로로 바꿔 아이콘마다 경로 하나만 담는다(점선 줄이 있는 관계 아이콘만 점선 경로 하나를 더 담는다).
// 글꼴 아이콘이나 이미지 파일은 쓰지 않는다.
const SVG = 'http://www.w3.org/2000/svg';

// 객체 안의 주석은 빌드 결과물(dist/ui.js)에 남아 node-import의 "ASCII가 아닌 글자" 검사가 막으므로 묶음 설명은 여기에 둔다.
// - shape-*: 도형 모양 다섯(아래 막대 도형 단추·모양 고르기, 2026-12-09 사용자 요청)
// - line-*: 선 종류 여섯(아래 막대 선 단추·선 고르기, K30)
// - arrow-*·route-*·width-*·stroke-*: 속성 패널 아이콘 단추 줄(K33). 화살촉 넷(가로줄 + 양끝 화살촉), 선 모양 셋(화살촉 없음),
//   굵기(같은 줄, 선 굵기는 ICON_STROKE_WIDTHS), 테두리 없음(빗금 원), 실선·점선
// - align-*: 글 맞춤 셋(속성 패널 "글자 꾸밈" 팝업, K32). 가로줄 넷, 짧은 줄의 자리가 맞춤
// - rel-*: 관계 종류 여섯(아래 막대 관계 단추·관계 고르기, K31). 56×24 넓은 그림에 가로 줄 하나, 왼쪽 끝 = 부모 기호, 오른쪽 끝 = 자식 기호
//   (IE 까마귀발: 막대 | 하나, 원 0, 까마귀발 여럿, 테이블에 가까운 쪽이 최대). 비식별 가운데 줄은 ICON_DASHED_PATHS의 점선 경로다
/** 아이콘 이름 → 경로(d) */
export const ICON_PATHS = {
  both: 'M3 4h10m-1 0q0 6-8 8m12-9v9m0-5h4M3 17l3 4 3-4m4 4h7',
  clock: 'M12 3a9 9 0 1 0 .01 0zM12 7v5l3 2',
  close: 'M6 6l12 12M18 6 6 18',
  copy: 'M8 8h13v13H8zM5 16H3V3h13v2',
  dark: 'M19 16A8 8 0 0 1 9 4a9 9 0 1 0 10 12z',
  default: 'M3 8h9M3 13h6m12-5v6a3 3 0 0 1-3 3h-6m3-3-3 3 3 3',
  description: 'M3 4h18v13H9l-6 4zM7 8h10M7 12h7',
  dropdown: 'M6 9l6 6 6-6',
  export: 'M12 15V3m-5 5 5-5 5 5M3 15v6h18v-6',
  eye: 'M2 12q4-7 10-7t10 7q-4 7-10 7T2 12zM12 9a3 3 0 1 0 .01 0z',
  fit: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6M8 9h8v6H8z',
  map: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14',
  wing: 'M3 4h18v16H3zM15 4v16',
  folder: 'M3 5h6l2 3h10v11H3z',
  fullscreen: 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6',
  'fullscreen-exit': 'M9 3v6H3m18 0h-6V3M3 15h6v6m12-6h-6v6',
  grip: 'M9 5a1 1 0 1 0 .01 0zM15 5a1 1 0 1 0 .01 0zM9 11a1 1 0 1 0 .01 0zM15 11a1 1 0 1 0 .01 0zM9 17a1 1 0 1 0 .01 0zM15 17a1 1 0 1 0 .01 0z',
  group: 'M2 7V2h5m10 0h5v5M2 17v5h5m10 0h5v-5M6 6h8v8H6zM11 17h6v-6',
  idef: 'M2 12h14 M19 9a3 3 0 1 0 .01 0z',
  ie: 'M2 12h19m-7 0 7-6m-7 6 7 6M6 8v8',
  import: 'M12 2v12m-5-5 5 5 5-5M3 15v6h18v-6',
  key: 'M14 10a4 4 0 1 1 1 1L4 22m3-3 2 2m1-5 2 2',
  layout: 'M2 9h7v6H2zM15 3h7v6h-7zM15 15h7v6h-7zM9 12h3V6h3m-3 6v6h3',
  light:
    'M8 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0 M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19',
  logical: 'M3 7h9m-1 0q0 8-8 9m12-12v16m0-9h5',
  more: 'M4 12h1m6.5 0h1m6.5 0h1',
  nn: 'M3 18V6l7 12V6m4 12V6l7 12V6',
  paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9z',
  physical: 'M2 9l4 6 4-6m3 9h8',
  plus: 'M12 5v14M5 12h14',
  redo: 'M16 4l5 5-5 5m4-5H10a6 6 0 0 0 0 12',
  'line-name': 'M2 19h20M8 14l4-10 4 10M9.5 10.5h5',
  search: 'M10 3a7 7 0 1 0 .01 0zM15 15l6 6',
  sides: 'M7 7h10v10H7zM12 2v5m0 10v5M2 12h5m10 0h5',
  shadow: 'M3 3h14v14H3zM7 21h14V7',
  'text-style': 'M4 21h16M7 17l5-13 5 13M9 12.5h6',
  'table-add': 'M13 20H3V4h17v8M3 9h17M18 14v8m-4-4h8',
  table: 'M3 4h18v16H3zM3 9h18M9 9v11',
  column: 'M5 5h14v14H5zM5 12h14',
  check: 'M5 12l5 5 9-10',
  tables: 'M3 6h13v14H3zM3 11h13M7 3h13v13',
  trash: 'M4 7h16M10 11v6m4-6v6M6 7l1 13h10l1-13M9 7V4h6v3',
  type: 'M4 5h16M12 5v15m-4 0h8',
  undo: 'M8 4 3 9l5 5M4 9h10a6 6 0 0 1 0 12',
  'zoom-in': 'M10 3a7 7 0 1 0 .01 0zM15 15l6 6M7 10h6m-3-3v6',
  'zoom-out': 'M10 3a7 7 0 1 0 .01 0zM15 15l6 6M7 10h6',
  pointer: 'M5 3l14 7.5-6.5 1.8L9.5 19z',
  hand: 'M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-6.5a1.5 1.5 0 0 1 3 0V11m0-5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7l-2.6-4.2a1.5 1.5 0 0 1 2.5-1.6L8 15',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  note: 'M4 4h16v11l-5 5H4zM15 20v-5h5M8 9h8M8 13h5',
  shape: 'M3 13h8v8H3zM17 3a4 4 0 1 0 .01 0zM13.5 21l3.5-6 3.5 6z',
  'shape-rect': 'M4 6h16v12H4z',
  'shape-rounded': 'M8 6h8a4 4 0 0 1 4 4v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4v-4a4 4 0 0 1 4-4z',
  'shape-ellipse': 'M2 12a10 7 0 1 0 20 0a10 7 0 1 0-20 0z',
  'shape-diamond': 'M12 3l9 9-9 9-9-9z',
  'shape-cylinder': 'M4 6a8 3 0 1 0 16 0a8 3 0 1 0-16 0M4 6v12a8 3 0 0 0 16 0V6',
  spark: 'M12 3q1.5 7.5 9 9-7.5 1.5-9 9-1.5-7.5-9-9 7.5-1.5 9-9z',
  stop: 'M7 7h10v10H7z',
  text: 'M5 7V4h14v3M12 4v16m-3 0h6',
  line: 'M4 20L20 4',
  'line-plain': 'M4 20L20 4',
  'line-arrow': 'M4 20L20 4m-7 0h7v7',
  'line-both': 'M4 20L20 4m-7 0h7v7M4 13v7h7',
  'line-dashed': 'M4 20l2.5-2.5m3-3 2.5-2.5m3-3L20 4m-7 0h7v7',
  'line-elbow': 'M4 20V8h15m-4-4 4 4-4 4',
  'line-curve': 'M4 20C4 10 11 7 20 7m-4-4 4 4-4 4',
  'arrow-none': 'M3 12h18',
  'arrow-start': 'M3 12h18M8 7l-5 5 5 5',
  'arrow-end': 'M3 12h18M16 7l5 5-5 5',
  'arrow-both': 'M3 12h18M8 7l-5 5 5 5M16 7l5 5-5 5',
  'route-straight': 'M4 20L20 4',
  'route-elbow': 'M4 20V8h16',
  'route-curve': 'M4 20C4 10 11 7 20 7',
  'width-1': 'M3 12h18',
  'width-2': 'M3 12h18',
  'width-4': 'M3 12h18',
  'width-none': 'M12 4a8 8 0 1 0 .01 0zM6.5 17.5l11-11',
  'stroke-solid': 'M3 12h18',
  'stroke-dashed': 'M3 12h3m4 0h4m4 0h3',
  'align-left': 'M4 6h16M4 10h10M4 14h16M4 18h10',
  'align-center': 'M4 6h16M7 10h10M4 14h16M7 18h10',
  'align-right': 'M4 6h16M10 10h10M4 14h16M10 18h10',
  'rel-one-many':
    'M2 12H7M7 6v12M37 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M45 12H54M45 12L54 6M45 12L54 18',
  'rel-one-one-many': 'M2 12H7M7 6v12M41 6v12M41 12H54M44 12L54 6M44 12L54 18',
  'rel-one-one': 'M2 12H7M7 6v12M44 6v12M49 6v12M44 12H54',
  'rel-one-zero-one': 'M2 12H7M7 6v12M38 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M46 12H54M50 6v12',
  'rel-identifying':
    'M2 12H7M7 6v12M7 12H37M37 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M45 12H54M45 12L54 6M45 12L54 18',
  'rel-zero-one-many':
    'M2 12H10M6 6v12M10 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M37 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M45 12H54M45 12L54 6M45 12L54 18',
  'rel-many-many':
    'M2 12H11M11 12L2 6M11 12L2 18M11 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M37 12a4 4 0 1 0 8 0a4 4 0 1 0-8 0M45 12H54M45 12L54 6M45 12L54 18',
} as const;

export type IconName = keyof typeof ICON_PATHS;

// @MX:NOTE: [AUTO] 점선으로 그릴 두 번째 경로(비식별 관계 아이콘의 가운데 줄, K31). 끝이 둥글면 좁은 틈이 메워지므로 이 경로만 끝을 자른다
/** 아이콘 이름 → 점선 경로(d). 없으면 경로 하나뿐 */
export const ICON_DASHED_PATHS: Partial<Record<IconName, string>> = {
  'rel-one-many': 'M7 12H37',
  'rel-one-one-many': 'M7 12H41',
  'rel-one-one': 'M7 12H44',
  'rel-one-zero-one': 'M7 12H38',
  'rel-zero-one-many': 'M18 12H37',
  'rel-many-many': 'M19 12H37',
};
const DASH = '3.4 2.6';

/** 아이콘 이름 → 선 굵기(없으면 1.7). 굵기 고르기 아이콘은 값이 클수록 굵게 그린다(K33) */
const ICON_STROKE_WIDTHS: Partial<Record<IconName, number>> = {
  'width-1': 1.2,
  'width-2': 2.4,
  'width-4': 4.5,
};

/** 아이콘 하나(장식, 화면 읽기에서 숨김). 크기는 CSS(style.ts [data-erd-icon])가 정한다 */
export function icon(doc: Document, name: IconName): SVGSVGElement {
  const svg = doc.createElementNS(SVG, 'svg');
  // 관계 종류 아이콘은 양쪽 끝 기호가 읽히게 가로로 넓다(2026-12-22 사용자 결정, 폭은 style.ts)
  const wide = name.startsWith('rel-');
  svg.setAttribute('viewBox', wide ? '0 0 56 24' : '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('data-erd-icon', name);
  const path = doc.createElementNS(SVG, 'path');
  path.setAttribute('d', ICON_PATHS[name]);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', String(ICON_STROKE_WIDTHS[name] ?? (wide ? 2 : 1.7)));
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  const dashed = ICON_DASHED_PATHS[name];
  if (dashed !== undefined) {
    const line = path.cloneNode() as SVGPathElement;
    line.setAttribute('d', dashed);
    line.setAttribute('stroke-linecap', 'butt');
    line.setAttribute('stroke-dasharray', DASH);
    svg.appendChild(line);
  }
  return svg;
}
