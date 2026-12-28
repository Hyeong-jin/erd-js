// 내장 부품 색 토큰 (design-direction.md §3 chrome·focus 토큰). style.ts가 CSS 변수로 쓰고 다시 내보낸다.
// SPEC-PLUGIN-002 design.md §3: 플러그인 web context의 tokens(CSS 변수 이름 목록)도 이 표에서 만든다. 스타일 글(UI_STYLE_TEXT)을
// 끌어오지 않도록 표만 따로 둔다(@erd-js/core/plugins 번들 크기).
/** 내장 부품 색 토큰(밝은·어두운). 키는 CSS 변수 --erd-<키> */
export const UI_TOKENS = {
  light: {
    bg: '#FFFFFF',
    border: '#DDE3E9',
    text: '#3B4856',
    active: '#E3ECF5',
    focus: '#1F5FBF',
    warn: '#A6582A',
    'ui-row-selected': '#FFEDD5',
    'ui-row-cursor': '#FFF7ED',
    'ui-cell-ring': '#1F5FBF',
    'ui-minimap-lens': '#2F74D9',
    'ui-minimap-grip': '#7A8693',
    'ui-minimap-veil': 'rgba(255,255,255,.35)',
    'ui-card-shadow': '0 2px 8px rgba(16,24,40,.12)',
  },
  dark: {
    bg: '#1A2027',
    border: '#2C353F',
    text: '#D5DDE5',
    active: '#26313D',
    focus: '#7DB2F0',
    warn: '#E0925C',
    'ui-row-selected': '#4E3C30',
    'ui-row-cursor': '#38312E',
    'ui-cell-ring': '#7DB2F0',
    'ui-minimap-lens': '#5C9DED',
    'ui-minimap-grip': '#717D8B',
    'ui-minimap-veil': 'rgba(26,32,39,.35)',
    'ui-card-shadow': '0 2px 8px rgba(0,0,0,.45)',
  },
} as const;
