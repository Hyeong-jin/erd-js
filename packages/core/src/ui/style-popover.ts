// 꾸밈 팝업 (SPEC-STYLE-001 REQ-STY-014·015, design.md §7.2~§7.5). 인라인 편집기 부품 안의 팝업이다(새 부품 이름 없음).
// 묶음 넷: 글자 모양(B·I·U·S, aria-pressed true·false·mixed), 글자색(없음 + 팔레트 여덟), 바탕색(같은 모양), 꾸밈 지우기.
// 대상 컬럼과 명령은 엔진 단축키와 같은 함수(interaction/column-style.ts)로 정한다 — 대상 규칙을 UI에 따로 두지 않는다(plan.md §G).
// 누름 하나 = 명령 하나(바뀌는 컬럼이 하나면 updateColumn, 여럿이면 batch, 없으면 명령 없음). 명령 뒤에도 열어 두고 상태를 다시 읽는다.
import type { ErdEditor } from '../editor/types.js';
import {
  columnStyleTargets,
  styleCommand,
  toggleStyle,
  type StyleFlag,
  type StyleTarget,
} from '../interaction/column-style.js';
import { COLUMN_STYLE_COLORS } from '../model/column-style.js';
import type { Command } from '../model/commands/types.js';
import type { Rgb } from '../render/colors.js';
import { DARK_PALETTE, LIGHT_PALETTE } from '../render/palette.js';
import { applyTheme, type UiBus } from './bus.js';
import { nameSwatches, roving, type NameSwatches, type Roving } from './color-picker.js';
import { button, el, placeAt } from './dom.js';
import { showKey } from './keys.js';
import type { UiLabels } from './labels.js';
import { readModel } from './model.js';

/** 글자 모양 단추: 꾸밈, 보이는 글자(ASCII), 문구 키 */
const FLAGS: readonly (readonly [StyleFlag, string, keyof UiLabels])[] = [
  ['bold', 'B', 'styleBold'],
  ['italic', 'I', 'styleItalic'],
  ['underline', 'U', 'styleUnderline'],
  ['strike', 'S', 'styleStrike'],
];

/** 글자 모양 단추의 단축키 동작 */
const FLAG_ACTIONS = {
  bold: 'toggleBold',
  italic: 'toggleItalic',
  underline: 'toggleUnderline',
  strike: 'toggleStrike',
} as const;

/** 팔레트 이름의 문구 키(COLUMN_STYLE_COLORS 차례: colorRed … colorGray) */
const colorLabel = (name: string): keyof UiLabels =>
  `color${name[0]?.toUpperCase()}${name.slice(1)}` as keyof UiLabels;

const css = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v * 255)).join(', ')})`;

/** 꾸밈 묶음 넷. 팝업과 속성 패널이 함께 쓴다 */
export interface StyleControls {
  readonly flagGroup: HTMLElement;
  readonly flags: readonly HTMLButtonElement[];
  /** 글자 모양 묶음의 탭 자리 */
  readonly flagStop: Roving;
  readonly text: NameSwatches;
  readonly fill: NameSwatches;
  readonly clear: HTMLButtonElement;
  /** 명령이 거절된 이유 */
  readonly alert: HTMLElement;
  /** 눌림과 견본 색을 지금 모델·테마에 맞춘다. 대상이 없으면 false */
  refresh(): boolean;
}

/** 꾸밈 단추와 견본을 만든다. 누름 하나 = targets가 준 컬럼 모두에 명령 하나 */
export function styleControls(
  doc: Document,
  editor: ErdEditor,
  L: UiLabels,
  targets: () => readonly StyleTarget[] | null,
): StyleControls {
  const alert = el(doc, 'div', { role: 'alert', hidden: true });
  const run = (make: (t: readonly StyleTarget[]) => Command | null): void => {
    const t = targets();
    const command = t && make(t);
    if (!command) return;
    const result = editor.execute(command);
    alert.hidden = result.ok;
    if (!result.ok) alert.textContent = result.reason.message;
    refresh();
  };
  /** 글자색·바탕색: 대상 모두에 그 이름(undefined = 지움). 이미 그 값인 컬럼은 빼고, 빈 문자열은 명령의 정규형이 지운다 */
  const setColor = (key: 'color' | 'fill', name: string | undefined) =>
    run((t) =>
      styleCommand(
        t
          .filter((x) => x.column.style?.[key] !== name)
          .map((x) => [x, { ...x.column.style, [key]: name ?? '' }] as const),
      ),
    );

  const refresh = (): boolean => {
    const t = targets();
    if (!t) return false;
    flags.forEach((b, i) => {
      const flag = (FLAGS[i] as (typeof FLAGS)[number])[0];
      const on = t.filter((x) => x.column.style?.[flag] === true).length;
      b.setAttribute('aria-pressed', on === t.length ? 'true' : on === 0 ? 'false' : 'mixed');
    });
    /** 대상 모두 같은 값이면 그 값(없으면 undefined), 섞이면 null */
    const same = (key: 'color' | 'fill'): string | undefined | null => {
      const values = new Set(t.map((x) => x.column.style?.[key]));
      return values.size === 1 ? [...values][0] : null;
    };
    text.show(same('color'));
    fill.show(same('fill'));
    const palette = editor.getTheme() === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
    text.paint(palette.text.map(css));
    fill.paint(palette.fill.map(css));
    return true;
  };

  const flagGroup = el(doc, 'div', { role: 'group', 'aria-label': L.styleText });
  const flags = FLAGS.map(([flag, glyph, label]) => {
    const b = el(
      doc,
      'button',
      { type: 'button', 'data-erd-style-flag': flag, 'aria-label': L[label], title: L[label] },
      glyph,
    );
    showKey(b, editor, FLAG_ACTIONS[flag]);
    b.addEventListener('click', () => run((t) => toggleStyle(t, flag)));
    return b;
  });
  flagGroup.append(...flags);
  const flagStop = roving(doc, flagGroup, flags, false);
  const entries = COLUMN_STYLE_COLORS.map((name) => [name, L[colorLabel(name)]] as const);
  const text = nameSwatches(doc, L.styleColor, L.colorNone, entries, (name) =>
    setColor('color', name),
  );
  const fill = nameSwatches(doc, L.fillColor, L.colorNone, entries, (name) =>
    setColor('fill', name),
  );
  const clear = button(
    doc,
    L.styleClear,
    () =>
      run((t) =>
        styleCommand(t.filter((x) => x.column.style !== undefined).map((x) => [x, undefined])),
      ),
    { 'data-erd-style-clear': true },
  );
  return { flagGroup, flags, flagStop, text, fill, clear, alert, refresh };
}

export interface StylePopover {
  readonly node: HTMLElement;
  /** 열림을 aria-expanded로 알리는 단추(컬럼 도구 막대의 "꾸밈" 단추). 없으면 null */
  expander: HTMLElement | null;
  isOpen(): boolean;
  /** 겹침 층 좌표 (x, y)에 연다(placeAt으로 층 안에 맞춤). 대상 컬럼이 없으면 열지 않고 false */
  open(x: number, y: number): boolean;
  /** 닫는다. focusCanvas면 DOM 초점을 캔버스 호스트로(Escape만) */
  close(focusCanvas: boolean): void;
  /** 열려 있으면 상태 표시·견본 색·테마를 다시 읽는다. 대상이 없어졌으면 닫는다 */
  refresh(): void;
  dispose(): void;
}

// @MX:NOTE: [AUTO] 키보드 차례(design.md §7.4): 열면 초점은 "굵게". Tab·Shift+Tab은 묶음 넷(글자 모양 → 글자색 → 바탕색 → 꾸밈 지우기)을
// 돌고 팝업 밖으로 나가지 않는다. 묶음마다 탭 정지 하나(roving): 글자 모양은 ←·→(끝에서 멈춤)·Home·End, 견본은 방향키(돎)·Home·End.
// Enter·Space는 단추 기본 동작이다. 팝업은 캔버스 호스트 밖의 겹침 층에 있어 팝업 안 keydown(Mod+B·방향키)이 엔진 컨테이너에 닿지 않는다(R12).
// 닫힘 사유별 초점(design.md §7.5): Escape만 캔버스 호스트로 옮긴다. 바깥 누름(문서 캡처 단계 pointerdown)은 누른 곳이 초점을 갖고,
// "꾸밈" 단추 다시 누름·엔진 selectionchange·focuschange·대상 사라짐·부품이 그려지지 않음은 초점을 옮기지 않는다
/** 꾸밈 팝업을 만든다(닫힌 채). layer는 놓을 겹침 층 안 요소(인라인 편집기 부품) */
export function stylePopover(
  doc: Document,
  editor: ErdEditor,
  bus: UiBus,
  layer: HTMLElement,
): StylePopover {
  const L = bus.labels;
  const node = el(doc, 'div', {
    'data-erd-style-pop': true,
    'data-erd-pop': true,
    'data-erd-panel': true,
    role: 'dialog',
    'aria-label': L.columnStyle,
    hidden: true,
  });

  /** 지금 꾸밈 대상(design.md §6.1). 없으면 null */
  const targets = (): readonly StyleTarget[] | null =>
    columnStyleTargets(
      readModel(editor),
      editor.getFocus(),
      editor.getSelection().map((id) => ({ id })),
    )?.targets ?? null;

  const controls = styleControls(doc, editor, L, targets);
  const { flagGroup, text, fill, clear, alert } = controls;
  node.append(flagGroup, text.node, fill.node, clear, alert);

  const groups = [flagGroup, text.node, fill.node, clear];
  node.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      api.close(true);
    } else if (event.key === 'Tab') {
      event.preventDefault();
      const stops = [controls.flagStop.get(), text.roving.get(), fill.roving.get(), clear];
      const at = groups.findIndex((g) => g.contains(doc.activeElement));
      stops[(at + (event.shiftKey ? 3 : 1)) % 4]?.focus();
    }
  });

  const onPointerDown = (event: Event): void => {
    const target = event.target as Node | null;
    if (!node.hidden && target && !node.contains(target) && !api.expander?.contains(target)) {
      api.close(false);
    }
  };
  doc.addEventListener('pointerdown', onPointerDown, true);
  const onTheme = (): void => api.refresh();
  bus.themeListeners.add(onTheme);

  const api: StylePopover = {
    node,
    expander: null,
    isOpen: () => !node.hidden,
    open(x, y) {
      if (!targets()) return false;
      alert.hidden = true;
      node.hidden = false;
      api.refresh();
      placeAt(node, layer, null, x, y);
      api.expander?.setAttribute('aria-expanded', 'true');
      controls.flagStop.set(controls.flags[0] as HTMLButtonElement);
      controls.flags[0]?.focus();
      return true;
    },
    close(focusCanvas) {
      if (node.hidden) return;
      node.hidden = true;
      api.expander?.setAttribute('aria-expanded', 'false');
      if (focusCanvas) bus.canvasHost?.focus();
    },
    refresh() {
      if (node.hidden) return;
      if (!controls.refresh()) {
        api.close(false);
        return;
      }
      applyTheme(node, editor);
    },
    dispose() {
      doc.removeEventListener('pointerdown', onPointerDown, true);
      bus.themeListeners.delete(onTheme);
      node.remove();
    },
  };
  return api;
}
