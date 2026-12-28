// 캔버스 물건 색과 대비 (SPEC-CANVAS-001 REQ-CAN-010, design.md §7.3, AC-CAN-010).
// 팔레트 이름 채움은 테마 팔레트의 바탕 값, hex 채움은 두 테마에서 같고, 채움 없는 메모는 yellow다.
// 글 색을 정하지 않은 물건은 글 색과 채움의 대비가 4.5:1 이상이다.
import { describe, expect, it } from 'vitest';
import { COLUMN_STYLE_COLORS } from '../../src/model/column-style.js';
import type { CanvasBoxObject, CanvasObject, Schema } from '../../src/model/types.js';
import { DARK_PALETTE, LIGHT_PALETTE } from '../../src/render/palette.js';
import {
  CANVAS_STRIDE,
  autoTextColor,
  canvasFillOf,
  canvasTextColor,
  createCanvasScene,
} from '../../src/render/render-data/canvas-objects.js';
import { contrastRatio, DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';

const note = (id: string, fill?: string): CanvasBoxObject => ({
  id,
  kind: 'note',
  x: 0,
  y: 0,
  w: 120,
  h: 60,
  text: id,
  ...(fill === undefined ? {} : { fill }),
});
const schemaOf = (objects: CanvasObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
  view: { names: 'logical', notation: 'ie' },
});

const notes = (): CanvasBoxObject[] => [
  ...COLUMN_STYLE_COLORS.map((name) => note(`n_${name}`, name)),
  note('n_hex', '#123456'),
  note('n_none'),
];

describe('AC-CAN-010 색과 대비', () => {
  for (const [name, theme, palette] of [
    ['밝은', LIGHT_THEME, LIGHT_PALETTE],
    ['어두운', DARK_THEME, DARK_PALETTE],
  ] as const) {
    it(`AC-CAN-010 ${name} 테마: 이름 채움 = 팔레트 바탕, 새 메모 = yellow, 글 대비 4.5:1 이상`, () => {
      const list = notes();
      const scene = createCanvasScene();
      scene.update(schemaOf(list), null, theme);
      expect(scene.frontCount).toBe(list.length);
      list.forEach((o, i) => {
        const at = i * CANVAS_STRIDE;
        const fill = [scene.front[at + 4], scene.front[at + 5], scene.front[at + 6]].map(
          (v) => v as number,
        );
        const want = canvasFillOf(o, theme) as readonly number[];
        want.forEach((v, j) => expect(fill[j]).toBeCloseTo(v, 5));
        const p = COLUMN_STYLE_COLORS.indexOf(o.fill as never);
        if (p >= 0) expect(want).toEqual(palette.fill[p]);
      });
      expect(canvasFillOf(note('x'), theme)).toEqual(
        palette.fill[COLUMN_STYLE_COLORS.indexOf('yellow')],
      );
      for (const o of list) {
        const text = canvasTextColor(o, theme);
        expect(contrastRatio(text, canvasFillOf(o, theme) as never)).toBeGreaterThanOrEqual(4.5);
        expect(scene.texts.find((t) => t.id === o.id)?.color).toEqual(text);
      }
    });
  }

  it('AC-CAN-010 (2) hex 채움은 두 테마에서 같다', () => {
    expect(canvasFillOf(note('h', '#123456'), LIGHT_THEME)).toEqual(
      canvasFillOf(note('h', '#123456'), DARK_THEME),
    );
  });

  it('글 색: 정한 값이 먼저, 글자 물건·채우지 않은 도형은 캔버스 글 색', () => {
    expect(canvasTextColor({ ...note('a', 'blue'), textColor: 'red' }, LIGHT_THEME)).toEqual(
      LIGHT_PALETTE.text[0],
    );
    const text: CanvasBoxObject = { id: 't', kind: 'text', x: 0, y: 0, w: 100 };
    expect(canvasTextColor(text, LIGHT_THEME)).toEqual(LIGHT_THEME.textLogical);
    const hollow: CanvasBoxObject = {
      id: 's',
      kind: 'shape',
      shape: 'rect',
      x: 0,
      y: 0,
      w: 100,
      h: 60,
    };
    expect(canvasFillOf(hollow, LIGHT_THEME)).toBeNull();
    expect(canvasTextColor(hollow, DARK_THEME)).toEqual(DARK_THEME.textLogical);
    expect(canvasTextColor({ ...hollow, fill: 'none' }, DARK_THEME)).toEqual(
      DARK_THEME.textLogical,
    );
    // 읽을 수 없는 색 값은 없는 것과 같다
    expect(canvasFillOf(note('bad', 'zzz'), LIGHT_THEME)).toEqual(
      canvasFillOf(note('x'), LIGHT_THEME),
    );
  });

  it('autoTextColor: 어떤 바탕이든 4.5:1 이상', () => {
    for (const bg of [
      [0, 0, 0],
      [1, 1, 1],
      [0.5, 0.5, 0.5],
      [0.2, 0.6, 0.9],
      [0.9, 0.1, 0.1],
    ] as const) {
      expect(contrastRatio(autoTextColor(bg), bg)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
