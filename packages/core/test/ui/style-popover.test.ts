// @vitest-environment happy-dom
// SPEC-STYLE-001 M3 꾸밈 팝업 (REQ-STY-014~016, design.md §7.2~§7.5, AC-STY-014·015·016 (1)(3)).
// 엔진 초점·선택·사각형은 시험 도구(kit)가 흉내 낸다(캔버스 호스트 1000×700, 겹침 층 기준 = 캔버스 왼쪽 위 (0, 0)).
// 명령은 kit의 execute 기록으로, 상태 표시는 aria-pressed로 본다. 실제 키보드(Enter·Space로 누름, 엔진 키 처리)는 e2e가 본다.
import { afterEach, describe, expect, it } from 'vitest';
import type { FocusValue } from '../../src/editor/types.js';
import type { ColumnStyle, Schema } from '../../src/model/types.js';
import { DARK_PALETTE, LIGHT_PALETTE } from '../../src/render/palette.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
/** T2 memo 줄 띠 R = (400, 56, 220, 24): 막대 왼쪽 = 400 + 220 + 23 = 643(연결 손잡이 띠 23), 막대 위 = 56(배율 1, s = 24) */
const ROW = { x: 400, y: 56, width: 220, height: 24 };
const styled = (styles: Record<string, ColumnStyle>): Schema => {
  const schema = s0Schema();
  for (const table of schema.tables) {
    for (const column of table.columns) {
      const style = styles[column.id];
      if (style) (column as { style?: ColumnStyle }).style = style;
    }
  }
  return schema;
};
const kit = (options: NonNullable<Parameters<typeof mountKit>[0]> = {}): Kit => {
  const k = mountKit(options);
  kits.push(k);
  k.elementRects.set('orders', { x: 400, y: 0, width: 220, height: 104 });
  k.elementRects.set('orders.memo', ROW);
  k.elementRects.set('orders.order_id', { ...ROW, y: 32 });
  k.cellRects.set('orders.memo|name', { x: 424, y: 56, width: 60, height: 24, virtual: false });
  k.cellRects.set('orders.memo|type', { x: 500, y: 56, width: 40, height: 24, virtual: false });
  k.cellRects.set('orders.order_id|name', { x: 424, y: 32, width: 60, height: 24, virtual: false });
  return k;
};
const cell = (id: string, field: FocusValue['field'] = 'name'): FocusValue => ({
  kind: 'column',
  id,
  level: 'cell',
  tableId: 'orders',
  field,
});
const settle = async (k: Kit): Promise<void> => {
  await k.frame();
  await k.frame();
};
const pop = (k: Kit): HTMLElement | null => k.root.querySelector('[data-erd-style-pop]');
const visible = (node: HTMLElement | null): boolean => node !== null && !node.hidden;
const flag = (k: Kit, name: string): HTMLButtonElement =>
  pop(k)?.querySelector(`button[data-erd-style-flag="${name}"]`) as HTMLButtonElement;
const group = (k: Kit, label: string): HTMLElement =>
  pop(k)?.querySelector(`[role="group"][aria-label="${label}"]`) as HTMLElement;
const swatch = (k: Kit, groupLabel: string, name: string): HTMLButtonElement =>
  group(k, groupLabel).querySelector(`button[data-erd-swatch="${name}"]`) as HTMLButtonElement;
const clear = (k: Kit): HTMLButtonElement =>
  pop(k)?.querySelector('button[data-erd-style-clear]') as HTMLButtonElement;
const executes = (k: Kit): unknown[] =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const active = (): string | null => document.activeElement?.getAttribute('aria-label') ?? null;
const px = (v: string | undefined): number => Number.parseFloat(v ?? '');

/** 칸 초점(기본 orders.memo 이름 칸)에 두고 "꾸밈" 단추로 연다. 선택은 select로 먼저 둔다 */
async function openFromButton(k: Kit, focus: FocusValue = cell('orders.memo')): Promise<void> {
  k.editor.setFocus(focus);
  await settle(k);
  k.root.querySelector<HTMLButtonElement>('button[data-erd-column-style]')?.click();
  expect(visible(pop(k))).toBe(true);
}
const modKey = (target: Element, name: string): KeyboardEvent => {
  const event = new KeyboardEvent('keydown', {
    key: name,
    ctrlKey: true,
    metaKey: true,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
};

describe('R12 팝업 안 키는 엔진으로 가지 않는다 (design.md §7.4)', () => {
  it('팝업은 캔버스 호스트(엔진 keydown 듣개가 달린 컨테이너) 밖의 겹침 층에 있어, 팝업 안 Mod+B·ArrowDown keydown이 호스트에 닿지 않는다', async () => {
    const k = kit();
    await openFromButton(k);
    expect(k.host.contains(pop(k))).toBe(false);
    let reached = 0;
    k.host.addEventListener('keydown', () => reached++);
    const focusBefore = k.editor.getFocus();
    const before = k.editor.serialize('json');
    modKey(flag(k, 'bold'), 'b');
    key(flag(k, 'bold'), 'ArrowDown');
    expect(reached).toBe(0);
    // (8) 팝업은 Mod+B를 처리하지 않는다(명령 없음, 모델·엔진 초점 그대로)
    expect(executes(k)).toEqual([]);
    expect(k.editor.serialize('json')).toBe(before);
    expect(k.editor.getFocus()).toEqual(focusBefore);
    expect(visible(pop(k))).toBe(true);
  });
});

describe('AC-STY-014 팝업 구성·명령 (REQ-STY-014)', () => {
  it('구성: role=dialog "꾸밈", 묶음 넷(글자 모양 B·I·U·S, 글자색 없음+8, 바탕색 없음+8, 꾸밈 지우기), 한국어 접근 이름', async () => {
    const k = kit();
    await openFromButton(k);
    const p = pop(k);
    expect(p?.getAttribute('role')).toBe('dialog');
    expect(p?.getAttribute('aria-label')).toBe(LABELS.columnStyle);
    expect(p?.hasAttribute('data-erd-pop')).toBe(true);
    expect(p?.hasAttribute('data-erd-panel')).toBe(true);
    const flags = [...group(k, LABELS.styleText).querySelectorAll('button')];
    expect(flags.map((b) => [b.textContent, b.getAttribute('aria-label')])).toEqual([
      ['B', LABELS.styleBold],
      ['I', LABELS.styleItalic],
      ['U', LABELS.styleUnderline],
      ['S', LABELS.styleStrike],
    ]);
    const names = ['none', 'red', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink', 'gray'];
    for (const label of [LABELS.styleColor, LABELS.fillColor]) {
      const row = [...group(k, label).querySelectorAll('button')];
      expect(row.map((b) => b.dataset.erdSwatch)).toEqual(names);
      expect(row.map((b) => b.getAttribute('aria-label'))).toEqual([
        LABELS.colorNone,
        LABELS.colorRed,
        LABELS.colorYellow,
        LABELS.colorGreen,
        LABELS.colorTeal,
        LABELS.colorBlue,
        LABELS.colorPurple,
        LABELS.colorPink,
        LABELS.colorGray,
      ]);
    }
    expect(clear(k).getAttribute('aria-label')).toBe(LABELS.styleClear);
    // 견본 색은 지금 테마의 팔레트 값(render/palette.ts), 칠은 CSSOM(style 속성 문자열 아님)
    expect(swatch(k, LABELS.styleColor, 'red').style.backgroundColor).toBe('rgb(185, 28, 28)');
    expect(swatch(k, LABELS.fillColor, 'yellow').style.backgroundColor).toBe('rgb(255, 251, 221)');
    expect(LIGHT_PALETTE.text[0]?.map((c) => Math.round(c * 255))).toEqual([185, 28, 28]);
  });

  it('(1) 대상 orders.memo 하나에서 "굵게": updateColumn 하나(style { bold: true }), 팝업 열린 채, "굵게" aria-pressed="true"', async () => {
    const k = kit();
    await openFromButton(k);
    expect(flag(k, 'bold').getAttribute('aria-pressed')).toBe('false');
    flag(k, 'bold').click();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { style: { bold: true } },
      },
    ]);
    expect(visible(pop(k))).toBe(true);
    expect(flag(k, 'bold').getAttribute('aria-pressed')).toBe('true');
  });

  it('(2) "파랑" 글자색 견본: updateColumn 하나, "파랑" aria-pressed="true"', async () => {
    const k = kit();
    await openFromButton(k);
    expect(swatch(k, LABELS.styleColor, 'none').getAttribute('aria-pressed')).toBe('true');
    swatch(k, LABELS.styleColor, 'blue').click();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { style: { color: 'blue' } },
      },
    ]);
    expect(swatch(k, LABELS.styleColor, 'blue').getAttribute('aria-pressed')).toBe('true');
    expect(swatch(k, LABELS.styleColor, 'none').getAttribute('aria-pressed')).toBe('false');
  });

  it('(3) "노랑" 바탕색 견본, 이어서 바탕색 "색 없음": fill yellow 뒤 fill 없음, 명령 둘', async () => {
    const k = kit();
    await openFromButton(k);
    swatch(k, LABELS.fillColor, 'yellow').click();
    expect(modelOf(k.editor).tables[1]?.columns[1]?.style).toEqual({ fill: 'yellow' });
    swatch(k, LABELS.fillColor, 'none').click();
    expect(executes(k)).toHaveLength(2);
    expect(modelOf(k.editor).tables[1]?.columns[1]?.style).toBeUndefined();
    // 대상이 이미 그 값이면 명령 없음(acceptance.md 경계 사례)
    swatch(k, LABELS.fillColor, 'none').click();
    expect(executes(k)).toHaveLength(2);
  });

  it('(4) "꾸밈 지우기": updateColumn 하나로 style 없음', async () => {
    const k = kit({ schema: styled({ 'orders.memo': { bold: true, fill: 'yellow' } }) });
    await openFromButton(k);
    clear(k).click();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { style: undefined },
      },
    ]);
    expect(modelOf(k.editor).tables[1]?.columns[1]?.style).toBeUndefined();
  });

  it('(5) memo(bold)·order_id(꾸밈 없음)를 고르고 열면 "굵게" mixed, 누르면 바뀌는 order_id만 updateColumn 하나, undo 한 번으로 원래대로', async () => {
    const k = kit({ schema: styled({ 'orders.memo': { bold: true } }) });
    const before = k.editor.serialize('json');
    k.select(['orders.memo', 'orders.order_id']);
    await openFromButton(k);
    expect(flag(k, 'bold').getAttribute('aria-pressed')).toBe('mixed');
    flag(k, 'bold').click();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.order_id',
        set: { style: { bold: true } },
      },
    ]);
    const cols = modelOf(k.editor).tables[1]?.columns;
    expect(cols?.[0]?.style).toEqual({ bold: true });
    expect(cols?.[1]?.style).toEqual({ bold: true });
    expect(flag(k, 'bold').getAttribute('aria-pressed')).toBe('true');
    k.editor.undo();
    expect(k.editor.serialize('json')).toBe(before);
  });

  it('(5) 같은 두 컬럼이 모두 꾸밈이 없으면 "굵게"는 batch 하나(안에 updateColumn 둘, 선택 차례)', async () => {
    const k = kit();
    k.select(['orders.memo', 'orders.order_id']);
    await openFromButton(k);
    flag(k, 'bold').click();
    expect(executes(k)).toEqual([
      {
        type: 'batch',
        commands: [
          {
            type: 'updateColumn',
            tableId: 'orders',
            columnId: 'orders.memo',
            set: { style: { bold: true } },
          },
          {
            type: 'updateColumn',
            tableId: 'orders',
            columnId: 'orders.order_id',
            set: { style: { bold: true } },
          },
        ],
      },
    ]);
  });

  it('(6) 두 컬럼 글자색이 red·blue면 글자색 견본은 아무것도 눌리지 않는다. 팔레트 밖 이름(orange)도 눌린 견본 없음', async () => {
    const k = kit({
      schema: styled({ 'orders.memo': { color: 'red' }, 'orders.order_id': { color: 'blue' } }),
    });
    k.select(['orders.memo', 'orders.order_id']);
    await openFromButton(k);
    const pressed = [...group(k, LABELS.styleColor).querySelectorAll('button')].filter(
      (b) => b.getAttribute('aria-pressed') === 'true',
    );
    expect(pressed).toEqual([]);
    const other = kit({ schema: styled({ 'orders.memo': { color: 'orange' } }) });
    await openFromButton(other);
    expect(
      [...group(other, LABELS.styleColor).querySelectorAll('button')].filter(
        (b) => b.getAttribute('aria-pressed') === 'true',
      ),
    ).toEqual([]);
  });

  it('(7) 실행이 ok: false면 팝업 안 role="alert"에 이유, 팝업 열린 채, 모델 그대로. 다음 성공 명령에서 이유를 숨긴다', async () => {
    const k = kit();
    const before = k.editor.serialize('json');
    await openFromButton(k);
    const execute = k.editor.execute;
    k.editor.execute = () => ({
      ok: false,
      reason: { code: 'INVALID_VALUE', message: 'rejected for test' },
    });
    flag(k, 'bold').click();
    const alert = pop(k)?.querySelector<HTMLElement>('[role="alert"]');
    expect(alert?.hidden).toBe(false);
    expect(alert?.textContent).toBe('rejected for test');
    expect(visible(pop(k))).toBe(true);
    expect(k.editor.serialize('json')).toBe(before);
    k.editor.execute = execute;
    flag(k, 'bold').click();
    expect(alert?.hidden).toBe(true);
  });

  it('열린 채 실행 취소하면 상태 표시가 바뀐 모델을 따르고, 열린 채 테마를 바꾸면 견본 색이 새 테마 값이다', async () => {
    const k = kit();
    await openFromButton(k);
    flag(k, 'bold').click();
    expect(flag(k, 'bold').getAttribute('aria-pressed')).toBe('true');
    k.editor.undo();
    await settle(k);
    expect(flag(k, 'bold').getAttribute('aria-pressed')).toBe('false');
    k.editor.setTheme('dark');
    k.emit('themechange', 'dark');
    const [r, g, b] = (DARK_PALETTE.text[4] ?? [0, 0, 0]).map((c) => Math.round(c * 255));
    expect(swatch(k, LABELS.styleColor, 'blue').style.backgroundColor).toBe(
      `rgb(${r}, ${g}, ${b})`,
    );
    expect(pop(k)?.dataset.erdTheme).toBe('dark');
  });
});

describe('AC-STY-015 키보드·닫힘·편집 요청으로 열기 (REQ-STY-015)', () => {
  it('(1)(2) 열린 직후 초점 "굵게". Tab: 글자색 → 바탕색 → 꾸밈 지우기 → 굵게(돌아옴), Shift+Tab: 꾸밈 지우기', async () => {
    const k = kit();
    await openFromButton(k);
    expect(active()).toBe(LABELS.styleBold);
    const seen: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      const event = key(document.activeElement as HTMLElement, 'Tab');
      expect(event.defaultPrevented).toBe(true);
      seen.push(
        document.activeElement?.closest('[role="group"]')?.getAttribute('aria-label') ?? active(),
      );
    }
    expect(seen).toEqual([
      LABELS.styleColor,
      LABELS.fillColor,
      LABELS.styleClear,
      LABELS.styleText,
    ]);
    expect(active()).toBe(LABELS.styleBold);
    key(document.activeElement as HTMLElement, 'Tab', { shiftKey: true });
    expect(active()).toBe(LABELS.styleClear);
  });

  it('(3) 묶음 1에서 → 네 번: 기울임 → 밑줄 → 취소선 → 취소선(끝에서 멈춤). Home·End, ←', async () => {
    const k = kit();
    await openFromButton(k);
    const seen: (string | null)[] = [];
    for (let i = 0; i < 4; i++) {
      key(document.activeElement as HTMLElement, 'ArrowRight');
      seen.push(active());
    }
    expect(seen).toEqual([
      LABELS.styleItalic,
      LABELS.styleUnderline,
      LABELS.styleStrike,
      LABELS.styleStrike,
    ]);
    key(document.activeElement as HTMLElement, 'Home');
    expect(active()).toBe(LABELS.styleBold);
    key(document.activeElement as HTMLElement, 'ArrowLeft');
    expect(active()).toBe(LABELS.styleBold);
    key(document.activeElement as HTMLElement, 'End');
    expect(active()).toBe(LABELS.styleStrike);
    // 묶음마다 탭 정지 하나(roving): 옮긴 단추만 tabindex 0
    expect(
      [...group(k, LABELS.styleText).querySelectorAll('button')].map((b) =>
        b.getAttribute('tabindex'),
      ),
    ).toEqual(['-1', '-1', '-1', '0']);
  });

  it('(4) 글자색 묶음에서 End → "회색"에 초점, 누름 → 글자색 gray 명령 하나', async () => {
    const k = kit();
    await openFromButton(k);
    key(document.activeElement as HTMLElement, 'Tab');
    key(document.activeElement as HTMLElement, 'End');
    expect(active()).toBe(LABELS.colorGray);
    // Enter·Space의 누름은 브라우저 단추 기본 동작(e2e가 실제 키로 본다). happy-dom에서는 click으로 같은 누름
    (document.activeElement as HTMLButtonElement).click();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { style: { color: 'gray' } },
      },
    ]);
  });

  it('(5) Escape: 팝업 숨음, DOM 초점 캔버스 호스트, "꾸밈" 단추 aria-expanded="false"', async () => {
    const k = kit();
    await openFromButton(k);
    const event = key(document.activeElement as HTMLElement, 'Escape');
    expect(event.defaultPrevented).toBe(true);
    expect(visible(pop(k))).toBe(false);
    expect(document.activeElement).toBe(k.host);
    expect(
      k.root.querySelector('button[data-erd-column-style]')?.getAttribute('aria-expanded'),
    ).toBe('false');
  });

  it('(6) 다시 연 뒤 캔버스 빈 곳 누름(문서 캡처 단계 pointerdown)이면 숨고, 초점은 옮기지 않는다. 팝업 안 누름은 닫지 않는다', async () => {
    const k = kit();
    await openFromButton(k);
    flag(k, 'italic').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(visible(pop(k))).toBe(true);
    k.host.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(visible(pop(k))).toBe(false);
    expect(document.activeElement).not.toBe(k.host);
  });

  it('(7) 다시 연 뒤 selectionchange(다른 컬럼을 고름)·focuschange면 숨는다', async () => {
    const k = kit();
    await openFromButton(k);
    k.select(['orders.order_id']);
    expect(visible(pop(k))).toBe(false);
    await openFromButton(k);
    k.editor.setFocus(cell('orders.order_id'));
    expect(visible(pop(k))).toBe(false);
  });

  it('(9) editrequest columnStyle(orders.memo): 줄 띠 오른쪽 끝 + 16, 줄 아래 + 4에 열리고 초점 "굵게"', async () => {
    const k = kit();
    k.editor.setFocus(cell('orders.memo', 'type'));
    await settle(k);
    k.emit('editrequest', {
      type: 'columnStyle',
      tableId: 'orders',
      columnId: 'orders.memo',
      source: 'keyboard',
    });
    expect(visible(pop(k))).toBe(true);
    expect(px(pop(k)?.style.left)).toBe(ROW.x + ROW.width + 16);
    expect(px(pop(k)?.style.top)).toBe(ROW.y + ROW.height + 4);
    expect(active()).toBe(LABELS.styleBold);
    expect(
      k.root.querySelector('button[data-erd-column-style]')?.getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('"꾸밈" 단추로 열면 단추 아래 4 px, 단추 왼쪽 끝 기준(막대 왼쪽 643, 위 56 + 24 + 4)', async () => {
    const k = kit();
    await openFromButton(k);
    expect(px(pop(k)?.style.left)).toBe(ROW.x + ROW.width + 23);
    expect(px(pop(k)?.style.top)).toBe(ROW.y + 24 + 4);
  });

  it('모델이 바뀌어 대상 컬럼이 사라지면 닫힌다', async () => {
    const k = kit();
    await openFromButton(k);
    k.editor.execute({ type: 'removeColumn', tableId: 'orders', columnId: 'orders.memo' });
    await settle(k);
    expect(visible(pop(k))).toBe(false);
  });
});

describe('AC-STY-016 읽기 전용 (REQ-STY-016, 내장 UI 몫)', () => {
  it('(1)(3) 읽기 전용: 칸 초점에도 막대·"꾸밈" 단추가 없고, editrequest columnStyle에도 팝업이 없다', async () => {
    const k = kit({ readOnly: true, schema: styled({ 'orders.memo': { bold: true } }) });
    k.editor.setFocus(cell('orders.memo'));
    await settle(k);
    expect(k.root.querySelector('[data-erd-column-tools]')).toBeNull();
    expect(k.root.querySelector('button[data-erd-column-style]')).toBeNull();
    k.emit('editrequest', {
      type: 'columnStyle',
      tableId: 'orders',
      columnId: 'orders.memo',
      source: 'keyboard',
    });
    expect(visible(pop(k))).toBe(false);
    expect(executes(k)).toEqual([]);
  });

  it('inlineEditor: false면 팝업도 없다(새 부품 이름 없음 — 인라인 편집기 부품 안)', async () => {
    const k = kit({ ui: { inlineEditor: false } });
    k.editor.setFocus(cell('orders.memo'));
    await settle(k);
    k.emit('editrequest', {
      type: 'columnStyle',
      tableId: 'orders',
      columnId: 'orders.memo',
      source: 'keyboard',
    });
    expect(pop(k)).toBeNull();
  });
});
