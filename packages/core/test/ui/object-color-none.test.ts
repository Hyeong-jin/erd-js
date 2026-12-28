// @vitest-environment happy-dom
// SPEC-CANVAS-001 K27(2026-12-09 사용자 결정): 물건 색 견본 줄의 빗금 견본. 메모 채움 '없음 (투명)'은 fill: none을 저장하고,
// 도형 채움은 값 없음(칠하지 않음)을 그대로 쓴다. 테두리·선 색은 '기본', 글 색은 '자동'(둘 다 값을 지운다)
import { afterEach, describe, expect, it } from 'vitest';
import type { CanvasObject, Schema } from '../../src/model/types.js';
import { LABELS as L } from '../../src/ui/labels.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const objects: CanvasObject[] = [
  { id: 'n1', kind: 'note', x: 0, y: 0, w: 160, h: 80, text: 'memo' },
  { id: 'n2', kind: 'note', x: 0, y: 100, w: 160, h: 80, fill: 'none' },
  { id: 's1', kind: 'shape', shape: 'rect', x: 200, y: 0, w: 120, h: 80, fill: 'blue' },
];
const schema = (): Schema => ({ ...s0Schema(), canvasObjects: objects });

async function open(id: string): Promise<Kit> {
  const k = mountKit({ schema: schema() });
  kits.push(k);
  k.select([id]);
  await k.frame();
  return k;
}
const row = (k: Kit, group: string): HTMLElement => {
  const found = k
    .part('inspector')
    .querySelector<HTMLElement>(`[data-erd-swatches][aria-label="${group}"]`);
  if (!found) throw new Error(`no swatches ${group}`);
  return found;
};
const noneOf = (k: Kit, group: string): HTMLButtonElement =>
  row(k, group).querySelector<HTMLButtonElement>('[data-erd-swatch="none"]') as HTMLButtonElement;
const lastSet = (k: Kit) => {
  const c = k.calls.filter((x) => x.name === 'execute' || x.name === 'tx.execute').at(-1);
  return (c?.args[0] as { set?: Record<string, unknown> } | undefined)?.set;
};

describe('K27 빗금 견본', () => {
  it('메모: 채움 빗금 견본은 "없음 (투명)"이고 누르면 fill: none. 값 없는 메모는 노랑 견본이 눌려 있다', async () => {
    const k = await open('n1');
    const none = noneOf(k, L.objectFill);
    expect(none.getAttribute('aria-label')).toBe('없음 (투명)');
    expect(
      row(k, L.objectFill).querySelector('[aria-pressed="true"]')?.getAttribute('data-erd-swatch'),
    ).toBe('yellow');
    none.click();
    expect(lastSet(k)).toEqual({ fill: 'none' });
  });

  it('투명 메모(fill: none)는 빗금 견본이 눌려 있고 색 칸에 none이 보인다', async () => {
    const k = await open('n2');
    expect(noneOf(k, L.objectFill).getAttribute('aria-pressed')).toBe('true');
    expect(
      k.part('inspector').querySelector<HTMLInputElement>('input[data-field="fill"]')?.value,
    ).toBe('none');
  });

  it('도형: 채움 빗금 견본을 누르면 값을 지운다(fill 없음 = 칠하지 않음)', async () => {
    const k = await open('s1');
    const none = noneOf(k, L.objectFill);
    expect(none.getAttribute('aria-label')).toBe('없음 (투명)');
    none.click();
    expect(lastSet(k)).toEqual({ fill: undefined });
  });
});

// K29(2026-12-10 사용자 결정, K27 다듬기): 글 색 줄은 빗금 없이 "기본 (자동)" 견본(실제로 쓸 글 색으로 칠함)이 첫 견본.
// 테두리 색 줄은 "기본"(테마 기본 테두리 색으로 칠함, 지움) 다음 빗금 "없음"(color: none, 테두리를 긋지 않음). 선 색 줄은 "기본"만
const defaultOf = (k: Kit, group: string): HTMLButtonElement | null =>
  row(k, group).querySelector<HTMLButtonElement>('[data-erd-swatch="default"]');
const kinds = (k: Kit, group: string): string[] =>
  [...row(k, group).querySelectorAll<HTMLElement>('[data-erd-swatch]')].map(
    (b) => b.dataset.erdSwatch as string,
  );

describe('K29 기본 견본과 테두리 없음', () => {
  it('글 색 줄: 빗금이 없고 첫 견본이 "기본 (자동)"이며 실제 글 색으로 칠한다. 누르면 값을 지운다', async () => {
    const k = await open('s1');
    expect(kinds(k, L.styleColor)).not.toContain('none');
    expect(kinds(k, L.styleColor)[0]).toBe('default');
    const d = defaultOf(k, L.styleColor) as HTMLButtonElement;
    expect(d.getAttribute('aria-label')).toBe(L.objectTextColorAuto);
    expect(d.getAttribute('aria-pressed')).toBe('true');
    // 파랑 바탕 도형의 자동 글 색 = 팔레트 파랑의 글 값(빈 칠이 아니다)
    expect(d.style.backgroundColor).not.toBe('');
    // 이미 값이 없으면 같은 값이라 명령이 없다. 빨강을 고른 뒤 기본을 누르면 지운다
    row(k, L.styleColor).querySelector<HTMLButtonElement>('[data-erd-swatch="red"]')?.click();
    expect(lastSet(k)).toEqual({ textColor: 'red' });
    await k.frame();
    (defaultOf(k, L.styleColor) as HTMLButtonElement).click();
    expect(lastSet(k)).toEqual({ textColor: undefined });
  });

  it('테두리 색 줄: "기본"(지움) 다음 빗금 "없음"(color: none). 굵기 값은 건드리지 않는다', async () => {
    const k = await open('s1');
    expect(kinds(k, L.borderColor).slice(0, 2)).toEqual(['default', 'none']);
    expect(defaultOf(k, L.borderColor)?.getAttribute('aria-label')).toBe(L.objectColorDefault);
    expect(defaultOf(k, L.borderColor)?.getAttribute('aria-pressed')).toBe('true');
    expect(defaultOf(k, L.borderColor)?.style.backgroundColor).not.toBe('');
    const none = noneOf(k, L.borderColor);
    expect(none.getAttribute('aria-label')).toBe(L.objectBorderColorNone);
    none.click();
    expect(lastSet(k)).toEqual({ color: 'none' });
    defaultOf(k, L.borderColor)?.click();
    expect(lastSet(k)).toEqual({ color: undefined });
  });

  it('테두리 색 none인 물건은 빗금 견본이 눌려 있다', async () => {
    const k = mountKit({
      schema: { ...s0Schema(), canvasObjects: [{ ...objects[2], color: 'none' } as CanvasObject] },
    });
    kits.push(k);
    k.select(['s1']);
    await k.frame();
    expect(noneOf(k, L.borderColor).getAttribute('aria-pressed')).toBe('true');
    expect(defaultOf(k, L.borderColor)?.getAttribute('aria-pressed')).toBe('false');
  });

  it('기본 견본은 빗금이 아니라 오른쪽 아래 점 표시를 단다', () => {
    expect(UI_STYLE_TEXT).toMatch(
      /button\[data-erd-swatch="default"\]::after\{content:"";[^}]*border-radius:50%/,
    );
    expect(UI_STYLE_TEXT).not.toMatch(/data-erd-swatch="default"\][^{]*\{[^}]*linear-gradient/);
  });

  it('선 색 줄: "기본"과 팔레트만(없음 없음)', async () => {
    const k = mountKit({
      schema: {
        ...s0Schema(),
        canvasObjects: [
          { id: 'l1', kind: 'line', from: { x: 0, y: 0 }, to: { x: 100, y: 0 } } as CanvasObject,
        ],
      },
    });
    kits.push(k);
    k.select(['l1']);
    await k.frame();
    expect(kinds(k, L.lineColor)).not.toContain('none');
    expect(kinds(k, L.lineColor)[0]).toBe('default');
  });
});
