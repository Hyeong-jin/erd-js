// @vitest-environment happy-dom
// SPEC-CANVAS-001 K33(2026-12-10 사용자 결정): 속성 패널 선 섹션·테두리 섹션의 선택 상자를 늘 펼친 아이콘 단추 줄(라디오 묶음)로 바꾼다.
// 누름 하나로 고르고(명령 하나, 이미 고른 것은 명령 없음), 지금 값은 아이콘 눌림으로 보인다. ←·→는 옮기며 고르고 Home·End는 처음·끝
import { afterEach, describe, expect, it } from 'vitest';
import type { CanvasObject, Schema } from '../../src/model/types.js';
import { mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const objects: CanvasObject[] = [
  { id: 'l1', kind: 'line', from: { x: 0, y: 0 }, to: { x: 100, y: 0 } },
  { id: 's1', kind: 'shape', x: 200, y: 0, w: 120, h: 80 },
  { id: 'n1', kind: 'note', x: 0, y: 200, w: 160, h: 80, dashed: true },
];
const schema = (): Schema => ({ ...s0Schema(), canvasObjects: objects });

async function open(id: string) {
  const k = mountKit({ schema: schema() });
  kits.push(k);
  k.select([id]);
  await k.frame();
  const panel = k.part('inspector');
  const group = (field: string): HTMLElement =>
    panel.querySelector<HTMLElement>(
      `[data-erd-field="${field}"] [role="radiogroup"]`,
    ) as HTMLElement;
  const radios = (field: string): HTMLButtonElement[] => [
    ...(group(field)?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? []),
  ];
  const checked = (field: string): (string | null)[] =>
    radios(field).map((b) => b.getAttribute('aria-checked'));
  return { k, panel, group, radios, checked };
}
const executes = (k: Kit) => k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0]);
const key = (target: Element, name: string): void => {
  target.dispatchEvent(
    new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }),
  );
};

describe('선 섹션 — 아이콘 단추 줄', () => {
  it('화살촉·모양·굵기에 선택 상자가 없고, 줄마다 라디오 묶음(이름 = 칸 이름)', async () => {
    const { panel, group, radios } = await open('l1');
    for (const f of ['arrow', 'route', 'borderWidth', 'dashed']) {
      expect(panel.querySelector(`[data-erd-field="${f}"] select`)).toBeNull();
      expect(group(f)).not.toBeNull();
    }
    expect(group('arrow').getAttribute('aria-label')).toBe('화살촉');
    expect(radios('arrow').map((b) => b.getAttribute('aria-label'))).toEqual([
      '없음',
      '시작 쪽',
      '끝 쪽',
      '양쪽',
    ]);
    expect(radios('route').map((b) => b.getAttribute('aria-label'))).toEqual([
      '직선',
      '꺾은선',
      '곡선',
    ]);
    expect(radios('borderWidth').map((b) => b.getAttribute('aria-label'))).toEqual([
      '굵기 1',
      '굵기 2',
      '굵기 4',
    ]);
    expect(radios('dashed').map((b) => b.getAttribute('aria-label'))).toEqual(['실선', '점선']);
    for (const b of radios('arrow')) {
      expect(b.title).toBe(b.getAttribute('aria-label'));
      expect(b.querySelector('svg[data-erd-icon]')).not.toBeNull();
    }
  });

  it('화살촉 줄은 넷, 지금 값(기본 끝 쪽)이 aria-checked=true이고 Tab 자리 하나', async () => {
    const { radios, checked } = await open('l1');
    expect(radios('arrow')).toHaveLength(4);
    expect(checked('arrow')).toEqual(['false', 'false', 'true', 'false']);
    expect(radios('arrow').map((b) => b.tabIndex)).toEqual([-1, -1, 0, -1]);
    expect(checked('route')).toEqual(['true', 'false', 'false']);
    expect(checked('borderWidth')).toEqual(['true', 'false', 'false']);
    expect(checked('dashed')).toEqual(['true', 'false']);
  });

  it('양쪽 누름 = 명령 하나(arrow: both), 이미 고른 것 누름은 명령 없음', async () => {
    const { k, radios, checked } = await open('l1');
    const before = executes(k).length;
    radios('arrow')[3]?.click();
    expect(executes(k).slice(before)).toEqual([
      { type: 'updateCanvasObject', objectId: 'l1', set: { arrow: 'both' } },
    ]);
    expect(checked('arrow')).toEqual(['false', 'false', 'false', 'true']);
    radios('arrow')[3]?.click();
    expect(executes(k)).toHaveLength(before + 1);
    // 끝 쪽(기본)으로 돌아가면 값을 지운다(예전 선택 상자와 같은 명령)
    radios('arrow')[2]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { arrow: undefined },
    });
  });

  it('→는 옮기며 고른다(명령 하나), Home·End도 고른다', async () => {
    const { k, radios, checked } = await open('l1');
    const arrow = radios('arrow');
    arrow[2]?.focus();
    key(arrow[2] as HTMLElement, 'ArrowRight');
    expect(document.activeElement).toBe(arrow[3]);
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { arrow: 'both' },
    });
    expect(checked('arrow')).toEqual(['false', 'false', 'false', 'true']);
    key(arrow[3] as HTMLElement, 'Home');
    expect(document.activeElement).toBe(arrow[0]);
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { arrow: 'none' },
    });
    key(arrow[0] as HTMLElement, 'ArrowLeft');
    expect(document.activeElement).toBe(arrow[3]);
    const route = radios('route');
    route[0]?.focus();
    key(route[0] as HTMLElement, 'End');
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { route: 'curve' },
    });
  });

  it('굵기 2 누름 = borderWidth 2, 굵기 아이콘은 값이 클수록 굵다', async () => {
    const { k, radios } = await open('l1');
    radios('borderWidth')[1]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { borderWidth: 2 },
    });
    const widths = radios('borderWidth').map((b) =>
      Number(b.querySelector('svg path')?.getAttribute('stroke-width')),
    );
    expect(widths[0]).toBeLessThan(widths[1] as number);
    expect(widths[1]).toBeLessThan(widths[2] as number);
  });

  it('점선 줄: 점선 누름 = dashed: true, 실선 누름 = dashed 지움', async () => {
    const { k, radios } = await open('l1');
    radios('dashed')[1]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { dashed: true },
    });
    radios('dashed')[0]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'l1',
      set: { dashed: undefined },
    });
  });
});

describe('도형 모양·글자 크기 — 같은 아이콘 단추 줄(K33 덧붙임)', () => {
  it('도형 모양: 선택 상자 없이 다섯(막대 도형 고르기와 같은 아이콘), 타원 누름 = shape: ellipse, 사각형 누름 = 지움', async () => {
    const { k, panel, radios, checked } = await open('s1');
    expect(panel.querySelector('[data-erd-field="shape"] select')).toBeNull();
    expect(radios('shape').map((b) => b.getAttribute('aria-label'))).toEqual([
      '사각형',
      '둥근 사각형',
      '타원',
      '마름모',
      '원통',
    ]);
    expect(
      radios('shape').map((b) => b.querySelector('svg')?.getAttribute('data-erd-icon')),
    ).toEqual(['shape-rect', 'shape-rounded', 'shape-ellipse', 'shape-diamond', 'shape-cylinder']);
    expect(checked('shape')).toEqual(['true', 'false', 'false', 'false', 'false']);
    radios('shape')[2]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 's1',
      set: { shape: 'ellipse' },
    });
    radios('shape')[0]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 's1',
      set: { shape: undefined },
    });
  });

  it('글자 크기: 여섯, "가"가 단계마다 커지고, 24 누름 = fontSize 24, 지금 값 누름은 명령 없음', async () => {
    const { k, panel, radios, checked } = await open('n1');
    expect(panel.querySelector('[data-erd-field="fontSize"] select')).toBeNull();
    const sizes = radios('fontSize');
    expect(sizes).toHaveLength(6);
    expect(sizes.map((b) => b.getAttribute('aria-label'))).toEqual([
      '글자 크기 12',
      '글자 크기 14',
      '글자 크기 16',
      '글자 크기 20',
      '글자 크기 24',
      '글자 크기 32',
    ]);
    const px = sizes.map((b) => {
      expect(b.textContent).toBe('가');
      return parseFloat(b.querySelector<HTMLElement>('span')?.style.fontSize ?? '0');
    });
    for (let i = 1; i < px.length; i++) expect(px[i]).toBeGreaterThan(px[i - 1] as number);
    const current = checked('fontSize').indexOf('true');
    expect(current).toBeGreaterThanOrEqual(0);
    const before = executes(k).length;
    sizes[current]?.click();
    expect(executes(k)).toHaveLength(before);
    sizes[4]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 'n1',
      set: { fontSize: 24 },
    });
  });

  it('물건 패널에 남은 선택 상자는 층(앞·뒤)뿐이다', async () => {
    for (const id of ['l1', 's1', 'n1']) {
      const { panel } = await open(id);
      expect(
        [...panel.querySelectorAll('select')].map((s) => s.getAttribute('data-field')),
      ).toEqual(['layer']);
    }
  });
});

describe('테두리 섹션 — 같은 아이콘 단추 줄', () => {
  it('도형 테두리 굵기: 1·2·4(기본 1 눌림), 4 누름 = borderWidth 4, 1 누름 = 지움', async () => {
    const { k, panel, radios, checked } = await open('s1');
    expect(panel.querySelector('[data-erd-field="borderWidth"] select')).toBeNull();
    expect(radios('borderWidth').map((b) => b.getAttribute('aria-label'))).toEqual([
      '테두리 굵기 1',
      '테두리 굵기 2',
      '테두리 굵기 4',
    ]);
    expect(checked('borderWidth')).toEqual(['true', 'false', 'false']);
    radios('borderWidth')[2]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 's1',
      set: { borderWidth: 4 },
    });
    radios('borderWidth')[0]?.click();
    expect(executes(k).at(-1)).toEqual({
      type: 'updateCanvasObject',
      objectId: 's1',
      set: { borderWidth: undefined },
    });
  });

  it('메모 테두리 굵기는 없음·1·2·4(기본 없음), 점선 줄은 지금 점선이 눌림', async () => {
    const { radios, checked } = await open('n1');
    expect(radios('borderWidth').map((b) => b.getAttribute('aria-label'))).toEqual([
      '테두리 없음',
      '테두리 굵기 1',
      '테두리 굵기 2',
      '테두리 굵기 4',
    ]);
    expect(checked('borderWidth')).toEqual(['true', 'false', 'false', 'false']);
    expect(checked('dashed')).toEqual(['false', 'true']);
  });
});
