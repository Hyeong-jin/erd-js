// @vitest-environment happy-dom
// 테이블 색 고르기: 속성 패널(견본·직접 고르기·색 없음·색 코드 칸)과 캔버스 메뉴(선택한 테이블 여럿을 명령 하나로).
// 한 번 고르면 명령 하나(실행 취소 한 번)다. 견본 색은 머리 글자·어두운 테마 둘레 대비를 지킨다.
import { afterEach, describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import type { Rgb } from '../../src/render/colors.js';
import { COLOR_PRESETS, normalizeHex } from '../../src/ui/color-picker.js';
import { LABELS } from '../../src/ui/labels.js';
import { key, modelOf, mountKit, s0Schema, typeInto, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const executes = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0] as { type: string });
const colorOf = (k: Kit, id: string) => modelOf(k.editor).tables.find((t) => t.id === id)?.color;
async function selectNow(k: Kit, ids: string[]): Promise<void> {
  k.select(ids);
  await k.frame();
}
const swatchIn = (scope: HTMLElement, name: string): HTMLButtonElement => {
  const found = scope.querySelector<HTMLButtonElement>(`button[data-erd-swatch="${name}"]`);
  if (!found) throw new Error(`no swatch ${name}`);
  return found;
};
const customInput = (scope: HTMLElement): HTMLInputElement => {
  const found = scope.querySelector<HTMLInputElement>('input[type="color"]');
  if (!found) throw new Error('no color input');
  return found;
};
const hexField = (k: Kit): HTMLInputElement => {
  const found = k.part('inspector').querySelector<HTMLInputElement>('[data-field="color"]');
  if (!found) throw new Error('no color field');
  return found;
};

/** 테이블 셋(member·orders·item) */
function threeTables(): Schema {
  const s = s0Schema();
  s.tables.push({
    id: 'item',
    physicalName: 'item',
    position: { x: 800, y: 0 },
    color: '#123456',
    columns: [
      { id: 'item.id', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
    ],
  });
  return s;
}

describe('색 코드 정리 normalizeHex', () => {
  it('#rgb·#rrggbb를 대문자 #RRGGBB로 바꾸고 다른 글자는 null이다', () => {
    expect(normalizeHex('#abc')).toBe('#AABBCC');
    expect(normalizeHex(' #a1B2c3 ')).toBe('#A1B2C3');
    for (const bad of ['', 'red', 'abc', '#abcd', '#ggg', '#12345', '#1234567'])
      expect(normalizeHex(bad), bad).toBeNull();
  });
});

describe('견본 색 대비', () => {
  const channel = (c: number): number => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lum = ([r, g, b]: Rgb): number =>
    0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const hex = (v: string): Rgb => {
    const n = Number.parseInt(v.slice(1), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  };
  const ratio = (a: Rgb, b: Rgb): number => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
    return (hi + 0.05) / (lo + 0.05);
  };
  it('견본은 열 개, 머리 글자(두 테마) 4.5:1 이상, 어두운 테마 캔버스·본문 위 둘레 3:1 이상이다', () => {
    expect(COLOR_PRESETS).toHaveLength(10);
    expect(new Set(COLOR_PRESETS).size).toBe(10);
    for (const c of COLOR_PRESETS) {
      expect(normalizeHex(c), c).toBe(c);
      for (const theme of [LIGHT_THEME, DARK_THEME])
        expect(ratio(hex(c), theme.tableHeaderText), c).toBeGreaterThanOrEqual(4.5);
      expect(ratio(hex(c), DARK_THEME.canvasBg), c).toBeGreaterThanOrEqual(3);
      expect(ratio(hex(c), DARK_THEME.tableBody), c).toBeGreaterThanOrEqual(3);
      expect(ratio(hex(c), LIGHT_THEME.canvasBg), c).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('속성 패널 색 고르기', () => {
  it('견본 열 개·색 없음·직접 고르기가 있고 모두 한국어 aria-label이다', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const panel = k.part('inspector');
    const group = panel.querySelector<HTMLElement>('[data-erd-swatches]');
    expect(group?.getAttribute('role')).toBe('group');
    expect(group?.getAttribute('aria-label')).toBe(LABELS.colorPalette);
    for (const c of COLOR_PRESETS)
      expect(swatchIn(panel, c).getAttribute('aria-label')).toBe(`${LABELS.color} ${c}`);
    expect(swatchIn(panel, 'none').getAttribute('aria-label')).toBe(LABELS.colorNone);
    expect(swatchIn(panel, 'custom').getAttribute('aria-label')).toBe(LABELS.colorCustom);
    // 색이 없으면 "색 없음"이 눌려 있다
    expect(swatchIn(panel, 'none').getAttribute('aria-pressed')).toBe('true');
  });

  it('견본을 누르면 명령 하나로 그 색을 넣고, 실행 취소 한 번으로 돌아간다', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const pick = COLOR_PRESETS[2];
    const before = executes(k).length;
    swatchIn(k.part('inspector'), pick).click();
    expect(executes(k).slice(before)).toEqual([
      { type: 'updateTable', tableId: 'member', set: { color: pick } },
    ]);
    expect(colorOf(k, 'member')).toBe(pick);
    await k.frame();
    expect(swatchIn(k.part('inspector'), pick).getAttribute('aria-pressed')).toBe('true');
    expect(swatchIn(k.part('inspector'), 'none').getAttribute('aria-pressed')).toBe('false');
    expect(hexField(k).value).toBe(pick);
    k.editor.undo();
    expect(colorOf(k, 'member')).toBeUndefined();
  });

  it('색 없음을 누르면 색을 지운다(명령 하나)', async () => {
    const schema = s0Schema();
    (schema.tables[0] as { color?: string }).color = '#C0453A';
    const k = kit({ schema });
    await selectNow(k, ['member']);
    const before = executes(k).length;
    swatchIn(k.part('inspector'), 'none').click();
    expect(executes(k).slice(before)).toHaveLength(1);
    expect(colorOf(k, 'member')).toBeUndefined();
  });

  it('직접 고르기 입력(type=color)의 change가 그 색을 명령 하나로 넣는다(input 이벤트는 명령을 만들지 않는다)', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const input = customInput(k.part('inspector'));
    const before = executes(k).length;
    input.value = '#12ab34';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(executes(k).length).toBe(before);
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(executes(k).slice(before)).toHaveLength(1);
    expect(colorOf(k, 'member')).toBe('#12AB34');
  });

  it('색 코드 칸: #rgb는 #RRGGBB로 넣고, 틀린 글자는 명령 없이 오류를 보인다', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const input = hexField(k);
    input.focus();
    typeInto(input, '#abc');
    key(input, 'Enter');
    expect(colorOf(k, 'member')).toBe('#AABBCC');
    const before = executes(k).length;
    typeInto(input, 'blue');
    key(input, 'Enter');
    expect(executes(k).length).toBe(before);
    expect(colorOf(k, 'member')).toBe('#AABBCC');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(k.part('inspector').textContent).toContain(LABELS.colorInvalid);
    // 비우면 지운다
    typeInto(input, '');
    key(input, 'Enter');
    expect(colorOf(k, 'member')).toBeUndefined();
    expect(input.getAttribute('aria-invalid')).toBeNull();
  });

  it('방향키로 견본 사이를 옮기고 Tab 자리는 하나다(눌린 견본)', async () => {
    const k = kit();
    await selectNow(k, ['member']);
    const panel = k.part('inspector');
    const none = swatchIn(panel, 'none');
    const tabbable = [...panel.querySelectorAll<HTMLElement>('[data-erd-swatch]')].filter(
      (b) => b.getAttribute('tabindex') !== '-1',
    );
    expect(tabbable).toEqual([none]);
    none.focus();
    key(none, 'ArrowRight');
    expect(document.activeElement).toBe(swatchIn(panel, COLOR_PRESETS[0]));
    key(document.activeElement as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(none);
    key(none, 'End');
    expect(document.activeElement).toBe(swatchIn(panel, 'custom'));
  });

  it('읽기 전용이면 견본이 꺼져 있다', async () => {
    const k = kit({ readOnly: true });
    await selectNow(k, ['member']);
    expect(swatchIn(k.part('inspector'), COLOR_PRESETS[0]).disabled).toBe(true);
    expect(swatchIn(k.part('inspector'), 'none').disabled).toBe(true);
  });
});

describe('캔버스 메뉴 색 바꾸기', () => {
  const menu = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-menu]');
  const pop = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-color-pop]');
  const menuItem = (k: Kit, label: string): HTMLButtonElement => {
    const found = [
      ...(menu(k)?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []),
    ].find((b) => b.textContent === label);
    if (!found) throw new Error(`no menu item ${label}`);
    return found;
  };
  const openMenu = (k: Kit, id: string) =>
    k.emit('contextmenu', { id, x: 120, y: 80, source: 'pointer' });

  it('테이블 셋을 고르고 색 바꾸기 → 견본 하나: 명령 하나로 셋 다 칠하고, 실행 취소 한 번으로 셋 다 돌아간다', () => {
    const k = kit({ schema: threeTables() });
    k.select(['member', 'orders', 'item']);
    openMenu(k, 'orders');
    menuItem(k, LABELS.setColor).click();
    expect(menu(k)?.hidden).toBe(true);
    expect(pop(k)?.hidden).toBe(false);
    expect(pop(k)?.getAttribute('role')).toBe('dialog');
    expect(pop(k)?.contains(document.activeElement)).toBe(true);
    const pick = COLOR_PRESETS[5];
    const before = executes(k).length;
    swatchIn(pop(k) as HTMLElement, pick).click();
    const sent = executes(k).slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.type).toBe('batch');
    for (const id of ['member', 'orders', 'item']) expect(colorOf(k, id), id).toBe(pick);
    expect(pop(k)?.hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
    expect(k.editor.undo()).toBe(true);
    expect(colorOf(k, 'member')).toBeUndefined();
    expect(colorOf(k, 'orders')).toBeUndefined();
    expect(colorOf(k, 'item')).toBe('#123456');
  });

  it('선택 밖 테이블을 누르면 그 테이블 하나만 칠한다. 색 없음은 지운다', () => {
    const k = kit({ schema: threeTables() });
    k.select(['member', 'orders']);
    openMenu(k, 'item');
    menuItem(k, LABELS.setColor).click();
    const before = executes(k).length;
    swatchIn(pop(k) as HTMLElement, 'none').click();
    expect(executes(k).slice(before)).toEqual([
      { type: 'updateTable', tableId: 'item', set: { color: undefined } },
    ]);
    expect(colorOf(k, 'item')).toBeUndefined();
  });

  it('직접 고르기 change도 명령 하나다. Escape는 견본 창을 닫고 캔버스로 돌아간다', () => {
    const k = kit({ schema: threeTables() });
    k.select(['member', 'orders']);
    openMenu(k, 'member');
    menuItem(k, LABELS.setColor).click();
    const input = customInput(pop(k) as HTMLElement);
    input.value = '#00ff00';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(colorOf(k, 'member')).toBe('#00FF00');
    expect(colorOf(k, 'orders')).toBe('#00FF00');
    openMenu(k, 'member');
    menuItem(k, LABELS.setColor).click();
    key(document.activeElement as HTMLElement, 'Escape');
    expect(pop(k)?.hidden).toBe(true);
    expect(document.activeElement).toBe(k.host);
  });

  it('그룹 메뉴: 테두리색·바탕색 견본은 updateGroup 하나, 견본 창 이름은 그 색 이름이다', () => {
    const k = kit({ schema: { ...threeTables(), groups: [{ id: 'g1', name: '영역' }] } });
    k.select(['g1']);
    openMenu(k, 'g1');
    menuItem(k, LABELS.setFillColor).click();
    expect(pop(k)?.getAttribute('aria-label')).toBe(LABELS.fillColor);
    const pick = COLOR_PRESETS[2];
    const before = executes(k).length;
    swatchIn(pop(k) as HTMLElement, pick).click();
    expect(executes(k).slice(before)).toEqual([
      { type: 'updateGroup', groupId: 'g1', set: { fill: pick } },
    ]);
    openMenu(k, 'g1');
    menuItem(k, LABELS.setBorderColor).click();
    expect(pop(k)?.getAttribute('aria-label')).toBe(LABELS.borderColor);
    swatchIn(pop(k) as HTMLElement, pick).click();
    const group = JSON.parse(k.editor.serialize('json')).groups[0];
    expect(group).toMatchObject({ color: pick, fill: pick });
  });

  it('그룹 메뉴의 제목 바꾸기는 인라인 편집기를 연다', () => {
    const k = kit({ schema: { ...threeTables(), groups: [{ id: 'g1', name: '영역' }] } });
    k.nameRects.set('g1', { x: 20, y: 10, width: 60, height: 14 });
    k.select(['g1']);
    openMenu(k, 'g1');
    menuItem(k, LABELS.renameGroup).click();
    const input = k.part('inlineEditor').querySelector('input');
    expect(input?.value).toBe('영역');
    expect(document.activeElement).toBe(input);
  });
});

describe('문구', () => {
  it('새 문구는 한국어로 있다(영어 표는 showcase ui-labels 시험이 키를 맞춘다)', () => {
    for (const name of [
      'colorPalette',
      'colorNone',
      'colorCustom',
      'colorInvalid',
      'setColor',
      'groupTitle',
      'borderColor',
      'fillColor',
      'renameGroup',
      'setBorderColor',
      'setFillColor',
    ] as const) {
      expect(LABELS[name], name).toMatch(/[가-힣]/);
    }
  });
});
