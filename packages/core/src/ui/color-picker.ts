// 테이블 색 고르기 (속성 패널·캔버스 메뉴가 함께 쓴다). 색 없음 + 견본 열 개 + 직접 고르기(숨긴 input type=color) 한 줄.
// 견본은 버튼(aria-label "색 #RRGGBB", aria-pressed)이고 Tab 자리는 하나(눌린 견본)이며 방향키·Home·End로 돈다.
// 고른 값은 onPick으로만 넘긴다('#RRGGBB' 또는 undefined = 지움). 명령은 부르는 쪽이 하나로 만든다(실행 취소 한 번).
import { el } from './dom.js';
import type { UiLabels } from './labels.js';

// @MX:NOTE: [AUTO] 견본 색은 머리 글자(밝음 #FFFFFF, 어두움 #F2F6FA) 위 4.5:1 이상, 어두운 테마 캔버스·본문 위 둘레 3:1 이상이다.
// 머리색은 테이블 둘레로도 그리므로(theme.ts table.header) 두 테마에서 함께 읽히는 좁은 밝기 띠 안에서 색상만 바꿨다.
// test/ui/color-picker.test.ts가 다시 계산한다. 차례: 빨강, 주황, 황토, 초록, 청록, 파랑, 남색, 보라, 분홍, 회청
/** 견본 색 열 개(대문자 #RRGGBB) */
export const COLOR_PRESETS = [
  '#C0453A',
  '#A8572A',
  '#8A6B12',
  '#3D7C2F',
  '#1E7B74',
  '#2D76A8',
  '#5868C4',
  '#8A58BE',
  '#B04680',
  '#64707E',
] as const;

/**
 * '#rgb'·'#rrggbb'(대소문자 무관, 앞뒤 공백 허용) → '#RRGGBB'. 아니면 null.
 * 캔버스(render/colors.ts parseHexColor)는 6자리만 읽으므로 3자리는 늘려 저장한다
 */
export function normalizeHex(text: string): string | null {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim());
  if (!match) return null;
  const digits = match[1] as string;
  const six = digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits;
  return `#${six.toUpperCase()}`;
}

export interface ColorSwatches {
  readonly node: HTMLElement;
  /** 지금 색을 표시한다. undefined = 색 없음, null = 여럿이 서로 달라 눌린 견본 없음 */
  show(color: string | undefined | null): void;
  /** Tab 자리 견본에 초점 */
  focus(): void;
}

/** 견본 한 줄을 만든다. disabled면 모두 끈다(읽기 전용) */
export function colorSwatches(
  doc: Document,
  L: UiLabels,
  onPick: (color: string | undefined) => void,
  disabled = false,
): ColorSwatches {
  const row = el(doc, 'div', {
    'data-erd-swatches': true,
    role: 'group',
    'aria-label': L.colorPalette,
  });
  const swatch = (name: string, label: string): HTMLButtonElement =>
    el(doc, 'button', {
      type: 'button',
      'data-erd-swatch': name,
      'aria-label': label,
      title: label,
      'aria-pressed': 'false',
      tabindex: -1,
      disabled,
    });
  const none = swatch('none', L.colorNone);
  none.addEventListener('click', () => onPick(undefined));
  const presets = COLOR_PRESETS.map((hex) => {
    const b = swatch(hex, `${L.color} ${hex}`);
    b.style.background = hex;
    b.addEventListener('click', () => onPick(hex));
    return b;
  });
  const custom = swatch('custom', L.colorCustom);
  // 직접 고르기: 보이지 않는 type=color 입력의 운영체제 색 고르기 창을 연다. 끌며 바뀌는 input은 두고 닫을 때의 change 하나만 넘긴다
  const picker = el(doc, 'input', {
    type: 'color',
    'data-erd-picker': true,
    tabindex: -1,
    'aria-hidden': 'true',
    disabled,
  });
  picker.addEventListener('change', () => {
    const hex = normalizeHex(picker.value);
    if (hex) onPick(hex);
  });
  custom.addEventListener('click', () => {
    const open = (picker as HTMLInputElement & { showPicker?: () => void }).showPicker;
    try {
      if (typeof open === 'function') open.call(picker);
      else picker.click();
    } catch {
      picker.click();
    }
  });
  const items: HTMLButtonElement[] = [none, ...presets, custom];
  row.append(...items, picker);
  const stop = roving(doc, row, items);

  return {
    node: row,
    show(color) {
      const hex = typeof color === 'string' ? normalizeHex(color) : null;
      const preset = presets.find((b) => b.dataset.erdSwatch === hex) ?? null;
      const pressed =
        color === undefined ? none : (preset ?? (typeof color === 'string' ? custom : null));
      for (const b of items) b.setAttribute('aria-pressed', b === pressed ? 'true' : 'false');
      if (hex) picker.value = hex.toLowerCase();
      if (!row.contains(doc.activeElement)) stop.set(pressed ?? none);
    },
    focus() {
      stop.get().focus();
    },
  };
}

/** 묶음 안 Tab 자리 하나(roving): 지금 자리와 자리 옮기기 */
export interface Roving {
  get(): HTMLButtonElement;
  set(to: HTMLButtonElement): void;
}

/**
 * 단추 묶음의 방향키 돌기(Tab 자리는 하나). wrap이면 →·↓ 다음, ←·↑ 앞, 끝에서 반대쪽으로 돈다(견본 줄).
 * 아니면 ←·→만 쓰고 끝에서 멈춘다(꾸밈 팝업의 글자 모양 묶음, SPEC-STYLE-001 design.md §7.4). Home·End는 처음·끝
 */
export function roving(
  doc: Document,
  row: HTMLElement,
  items: readonly HTMLButtonElement[],
  wrap = true,
): Roving {
  let stop = items[0] as HTMLButtonElement;
  const set = (to: HTMLButtonElement): void => {
    stop = to;
    for (const b of items) b.setAttribute('tabindex', b === to ? '0' : '-1');
  };
  set(stop);
  row.addEventListener('keydown', (event) => {
    const at = items.indexOf(doc.activeElement as HTMLButtonElement);
    if (at < 0) return;
    const n = items.length;
    const k = event.key;
    const step =
      k === 'ArrowRight' || (wrap && k === 'ArrowDown')
        ? 1
        : k === 'ArrowLeft' || (wrap && k === 'ArrowUp')
          ? -1
          : 0;
    const to =
      k === 'Home'
        ? 0
        : k === 'End'
          ? n - 1
          : step === 0
            ? -1
            : wrap
              ? (at + step + n) % n
              : Math.min(n - 1, Math.max(0, at + step));
    if (to < 0) return;
    event.preventDefault();
    set(items[to] as HTMLButtonElement);
    stop.focus();
  });
  return { get: () => stop, set };
}

export interface NameSwatches {
  readonly node: HTMLElement;
  /** 지금 이름을 표시한다. undefined = 없음, null = 여럿이 서로 달라 눌린 견본 없음. 모르는 이름도 눌린 견본 없음 */
  show(name: string | undefined | null): void;
  /** 견본 색(이름 차례, CSS 색). CSSOM으로 칠한다 */
  paint(colors: readonly string[]): void;
  /** "기본" 견본(있을 때)을 실제로 쓸 색(CSS 색)으로 칠한다 */
  paintDefault(color: string): void;
  readonly roving: Roving;
}

/** 견본 줄 앞쪽 견본 고르기(SPEC-CANVAS-001 K27·K29) */
export interface SwatchHead {
  /** 빗금 견본이 고르는 값(기본 undefined = 지움). 메모 채움·테두리 색은 'none'(칠하지 않음) */
  readonly noneValue?: string | undefined;
  /** 빗금 견본을 두지 않는다(글 색·선 색 줄) */
  readonly noNone?: boolean;
  /** 맨 앞 "기본" 견본의 이름. 있으면 값 없음(undefined)이 이 견본이고, 누르면 지운다 */
  readonly defaultLabel?: string | undefined;
}

/**
 * 이름 팔레트 견본 줄(SPEC-STYLE-001 꾸밈 팝업의 글자색·바탕색, design.md §7.2): "없음" + 이름마다 견본 하나. 방향키 규칙은 colorSwatches와 같다.
 * 고른 이름은 onPick으로만 넘긴다(undefined = 지움)
 */
export function nameSwatches(
  doc: Document,
  groupLabel: string,
  noneLabel: string,
  entries: readonly (readonly [string, string])[],
  onPick: (name: string | undefined) => void,
  head: SwatchHead = {},
): NameSwatches {
  const row = el(doc, 'div', {
    'data-erd-swatches': true,
    role: 'group',
    'aria-label': groupLabel,
  });
  const lead: (readonly [string, string])[] = [];
  if (head.defaultLabel !== undefined) lead.push(['default', head.defaultLabel]);
  if (!head.noNone) lead.push(['none', noneLabel]);
  const items = [...lead, ...entries].map(([name, label]) => {
    const b = el(doc, 'button', {
      type: 'button',
      'data-erd-swatch': name,
      'aria-label': label,
      title: label,
      'aria-pressed': 'false',
    });
    b.addEventListener('click', () =>
      onPick(name === 'default' ? undefined : name === 'none' ? head.noneValue : name),
    );
    return b;
  });
  row.append(...items);
  const stop = roving(doc, row, items);
  const unset = head.defaultLabel !== undefined ? 'default' : 'none';
  return {
    node: row,
    show(name) {
      const key = name === undefined ? unset : name;
      const pressed = items.find((b) => b.dataset.erdSwatch === key) ?? null;
      for (const b of items) b.setAttribute('aria-pressed', b === pressed ? 'true' : 'false');
      if (!row.contains(doc.activeElement)) stop.set(pressed ?? (items[0] as HTMLButtonElement));
    },
    paint(colors) {
      colors.forEach(
        (c, i) => ((items[i + lead.length] as HTMLButtonElement).style.backgroundColor = c),
      );
    },
    paintDefault(color) {
      const d = items.find((b) => b.dataset.erdSwatch === 'default');
      if (d) d.style.backgroundColor = color;
    },
    roving: stop,
  };
}
