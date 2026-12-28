// 캔버스 물건 상호작용의 순수 계산 (SPEC-CANVAS-001 design.md §4·§7.2, src/interaction/canvas-object.ts).
// 도구 이름, 물건 사각형, 누르기 판정, 손잡이·선 끝 손잡이, 손잡이 커서, 크기 바꾸기, 새 물건·새 선, 화면 읽기 이름을 함수 단위로 본다.
// 제어기 경로(canvas-move-resize·canvas-draw 등)가 닿지 않는 갈래도 여기서 본다(acceptance.md §3 새 파일 커버리지).
import { describe, expect, it } from 'vitest';
import {
  TOOLS,
  cleanLineStyle,
  describeCanvasObject,
  dragRect,
  handleAt,
  handleCursor,
  isTool,
  lineEndAt,
  lineEndHandles,
  lineOf,
  lineTargetObjectAt,
  newCanvasLine,
  newCanvasObject,
  objectAt,
  objectHandles,
  objectParticle,
  objectRect,
  resizedRect,
  textObjectHeight,
  visibleObjects,
  type HandleName,
  type LineHitContext,
} from '../../src/interaction/canvas-object.js';
import type {
  CanvasBoxObject,
  CanvasLineObject,
  CanvasObject,
  Schema,
} from '../../src/model/types.js';
import type { TargetBoxOf } from '../../src/render/canvas-geometry.js';
import { c0Objects, canvasFixture } from '../support/canvas-fixture.js';

/** 글자 폭 대역: 글자 하나 = 글 크기의 반 */
const textWidth = (s: string, size: number): number => s.length * size * 0.5;
const c0 = (id: string): CanvasObject => c0Objects().find((o) => o.id === id) as CanvasObject;
const note = (): CanvasBoxObject => c0('note_1') as CanvasBoxObject;
const shape1 = (): CanvasBoxObject => c0('shape_1') as CanvasBoxObject;
const line1 = (): CanvasLineObject => c0('line_1') as CanvasLineObject;
/** C0 shape_1 외곽만 아는 대상 함수 */
const shapeBox: TargetBoxOf = (id) =>
  id === 'shape_1' ? { x: 400, y: 60, w: 160, h: 100, shape: 'rect' } : null;
/** C0에 물건만 바꾼 문서 */
const withObjects = (objects: CanvasObject[]): Schema => ({
  ...canvasFixture(),
  canvasObjects: objects,
});
const freeLine = (extra: Partial<CanvasLineObject> = {}): CanvasLineObject => ({
  id: 'ln',
  kind: 'line',
  from: { x: 0, y: 0 },
  to: { x: 100, y: 50 },
  ...extra,
});

describe('도구 이름', () => {
  it('TOOLS는 여덟 도구이고 isTool은 그 이름만 받는다', () => {
    expect(TOOLS).toEqual([
      'select',
      'hand',
      'table',
      'relationship',
      'note',
      'shape',
      'text',
      'line',
    ]);
    expect(isTool('note')).toBe(true);
    expect(isTool('eraser')).toBe(false);
    expect(isTool(3)).toBe(false);
  });
});

describe('textObjectHeight·objectRect', () => {
  it('글자 물건 높이 = 줄 수(최소 1) × 글 크기 × 1.3 + 8', () => {
    // text_1: 24 px, 한 줄
    expect(textObjectHeight(c0('text_1') as CanvasBoxObject, textWidth)).toBeCloseTo(24 * 1.3 + 8);
    // 두 문단 = 두 줄, 글 크기 없으면 기본 14
    const two: CanvasBoxObject = { id: 't', kind: 'text', x: 0, y: 0, w: 200, text: 'a\nb' };
    expect(textObjectHeight(two, textWidth)).toBeCloseTo(2 * 14 * 1.3 + 8);
    // 빈 글도 한 줄
    const empty: CanvasBoxObject = { id: 't', kind: 'text', x: 0, y: 0, w: 200 };
    expect(textObjectHeight(empty, textWidth)).toBeCloseTo(14 * 1.3 + 8);
  });

  it('상자 물건은 미리보기 값을 먼저 쓰고, h가 없으면 최소 높이 24', () => {
    expect(objectRect(note(), textWidth)).toEqual({ x: 120, y: 80, w: 200, h: 120 });
    expect(objectRect(note(), textWidth, { x: 5, w: 300 })).toEqual({
      x: 5,
      y: 80,
      w: 300,
      h: 120,
    });
    const noH: CanvasBoxObject = { id: 's', kind: 'shape', shape: 'rect', x: 1, y: 2, w: 50 };
    expect(objectRect(noH, textWidth)).toEqual({ x: 1, y: 2, w: 50, h: 24 });
    const text = objectRect(c0('text_1'), textWidth, { w: 300 });
    expect(text).toMatchObject({ x: 40, y: 20, w: 300 });
    expect(text.h).toBeCloseTo(24 * 1.3 + 8);
  });

  it('선은 길의 경계 상자, 그리지 못하면 자유 끝의 점, 자유 끝도 없으면 0 크기', () => {
    expect(objectRect(freeLine(), textWidth)).toEqual({ x: 0, y: 0, w: 100, h: 50 });
    // 대상 외곽을 모르면 자유 끝 (400, 300)
    expect(objectRect(line1(), textWidth)).toEqual({ x: 400, y: 300, w: 0, h: 0 });
    const bothRefs = freeLine({ from: { ref: 'a' }, to: { ref: 'b' } });
    expect(objectRect(bothRefs, textWidth)).toEqual({ x: 0, y: 0, w: 0, h: 0 });
    // 붙은 끝은 shape_1 아래 변 위의 점
    const r = objectRect(line1(), textWidth, undefined, shapeBox);
    expect(r.y).toBeCloseTo(160);
    expect(r.y + r.h).toBeCloseTo(300);
  });
});

describe('lineOf', () => {
  it('자유 끝 둘은 그 두 점, 미리보기 끝을 먼저 쓴다', () => {
    expect(lineOf(freeLine())).toEqual({ x0: 0, y0: 0, x1: 100, y1: 50 });
    expect(lineOf(freeLine(), undefined, { to: { x: 10, y: 20 } })).toEqual({
      x0: 0,
      y0: 0,
      x1: 10,
      y1: 20,
    });
    expect(lineOf(freeLine(), undefined, { from: { x: -5, y: -6 } })).toEqual({
      x0: -5,
      y0: -6,
      x1: 100,
      y1: 50,
    });
  });

  it('붙은 끝은 다른 끝을 향한 대상 경계 점이고, 대상을 모르면 null', () => {
    expect(lineOf(line1())).toBeNull();
    const s = lineOf(line1(), shapeBox);
    expect(s).not.toBeNull();
    // shape_1 가운데 (480, 110)에서 (400, 300) 쪽 반직선은 아래 변(y = 160)에서 나간다
    expect(s?.y0).toBeCloseTo(160);
    expect(s?.x0).toBeCloseTo(480 - (80 * 50) / 190);
    expect({ x1: s?.x1, y1: s?.y1 }).toEqual({ x1: 400, y1: 300 });
  });
});

describe('visibleObjects·objectAt·lineTargetObjectAt', () => {
  it('지금 탭에 보이는 물건만 배열 차례로', () => {
    expect(visibleObjects(canvasFixture(), null).map((o) => o.id)).toEqual([
      'note_1',
      'shape_1',
      'line_1',
    ]);
    expect(visibleObjects(canvasFixture(), 'sales').map((o) => o.id)).toEqual(['text_1']);
    const none: Schema = { ...canvasFixture() };
    delete none.canvasObjects;
    expect(visibleObjects(none, null)).toEqual([]);
  });

  it('층별로 판정하고 맞지 않으면 null', () => {
    const s = canvasFixture();
    expect(objectAt(s, null, 'front', 200, 140, textWidth)?.id).toBe('note_1');
    expect(objectAt(s, null, 'back', 200, 140, textWidth)).toBeNull();
    expect(objectAt(s, null, 'back', 480, 110, textWidth)?.id).toBe('shape_1');
    expect(objectAt(s, null, 'front', 480, 110, textWidth)).toBeNull();
    // 다른 탭의 물건은 보지 않는다
    expect(objectAt(s, 'sales', 'front', 200, 140, textWidth)).toBeNull();
  });

  it('타원·마름모는 모양 안만 맞는다', () => {
    const ellipse: CanvasBoxObject = {
      id: 'e',
      kind: 'shape',
      shape: 'ellipse',
      x: 0,
      y: 0,
      w: 100,
      h: 100,
    };
    const diamond: CanvasBoxObject = { ...ellipse, id: 'd', shape: 'diamond', x: 200 };
    const s = withObjects([ellipse, diamond]);
    expect(objectAt(s, null, 'back', 5, 5, textWidth)).toBeNull();
    expect(objectAt(s, null, 'back', 50, 50, textWidth)?.id).toBe('e');
    expect(objectAt(s, null, 'back', 215, 15, textWidth)).toBeNull();
    expect(objectAt(s, null, 'back', 250, 50, textWidth)?.id).toBe('d');
  });

  it('올린 물건은 앞 층 맨 위로 보고 뒤 층에서는 뺀다', () => {
    const a: CanvasBoxObject = { id: 'a', kind: 'note', x: 0, y: 0, w: 100, h: 100 };
    const b: CanvasBoxObject = { id: 'b', kind: 'note', x: 50, y: 50, w: 100, h: 100 };
    const back: CanvasBoxObject = {
      id: 'bk',
      kind: 'shape',
      shape: 'rect',
      x: 0,
      y: 0,
      w: 200,
      h: 200,
    };
    const s = withObjects([a, b, back]);
    expect(objectAt(s, null, 'front', 75, 75, textWidth)?.id).toBe('b');
    expect(objectAt(s, null, 'front', 75, 75, textWidth, 'a')?.id).toBe('a');
    // 올린 물건이 그 점에 없으면 보통 차례
    expect(objectAt(s, null, 'front', 140, 140, textWidth, 'a')?.id).toBe('b');
    expect(objectAt(s, null, 'back', 190, 190, textWidth)?.id).toBe('bk');
    expect(objectAt(s, null, 'back', 190, 190, textWidth, 'bk')).toBeNull();
    expect(objectAt(s, null, 'front', 190, 190, textWidth, 'bk')?.id).toBe('bk');
  });

  it('선은 누르기 값을 줄 때만, 길에서 6 CSS px 안이면 맞는다', () => {
    const ln = freeLine({ to: { x: 100, y: 0 } });
    const s = withObjects([ln]);
    const ctx: LineHitContext = { boxOf: () => null, zoom: 1 };
    expect(objectAt(s, null, 'front', 50, 3, textWidth)).toBeNull();
    expect(objectAt(s, null, 'front', 50, 3, textWidth, null, ctx)?.id).toBe('ln');
    expect(objectAt(s, null, 'front', 50, 10, textWidth, null, ctx)).toBeNull();
    // 배율 2면 월드 3 px까지
    expect(objectAt(s, null, 'front', 50, 4, textWidth, null, { ...ctx, zoom: 2 })).toBeNull();
    // 대상을 모르는 선은 맞지 않는다
    const s2 = withObjects([line1()]);
    expect(objectAt(s2, null, 'front', 400, 299, textWidth, null, ctx)).toBeNull();
  });

  it('선 끝 대상은 메모·도형만(앞 층 → 뒤 층), 글자는 아니다', () => {
    const s = canvasFixture();
    expect(lineTargetObjectAt(s, null, 200, 140, textWidth)?.id).toBe('note_1');
    expect(lineTargetObjectAt(s, null, 480, 110, textWidth)?.id).toBe('shape_1');
    expect(lineTargetObjectAt(s, 'sales', 100, 30, textWidth)).toBeNull();
    expect(lineTargetObjectAt(s, null, -500, -500, textWidth)).toBeNull();
  });
});

describe('손잡이', () => {
  it('상자 물건은 여덟, 글자는 왼쪽·오른쪽 둘, 잠긴 물건과 선은 없다', () => {
    const r = { x: 0, y: 0, w: 100, h: 60 };
    const handles = objectHandles(note(), r, 2);
    expect(handles.map((h) => h.handle)).toEqual(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']);
    // 8 CSS px ÷ 배율 2 = 월드 4, 가운데가 모서리·변 가운데
    expect(handles[0]?.rect).toEqual({ x: -2, y: -2, w: 4, h: 4 });
    expect(handles[4]?.rect).toEqual({ x: 98, y: 58, w: 4, h: 4 });
    expect(handles[1]?.rect).toEqual({ x: 48, y: -2, w: 4, h: 4 });
    expect(objectHandles(c0('text_1'), r, 1).map((h) => h.handle)).toEqual(['w', 'e']);
    expect(objectHandles({ ...note(), locked: true }, r, 1)).toEqual([]);
    expect(objectHandles(line1(), r, 1)).toEqual([]);
  });

  it('handleAt은 손잡이 둘레 2 CSS px까지 본다', () => {
    const r = { x: 0, y: 0, w: 100, h: 60 };
    expect(handleAt(note(), r, 1, 0, 0)).toBe('nw');
    expect(handleAt(note(), r, 1, 105, 60)).toBe('se');
    expect(handleAt(note(), r, 1, 107, 60)).toBeNull();
    expect(handleAt(note(), r, 1, 50, 30)).toBeNull();
  });

  it('선 끝 손잡이는 두 끝점 가운데 8 CSS px 네모, 잠긴 선은 없다', () => {
    const seg = { x0: 0, y0: 0, x1: 100, y1: 50 };
    expect(lineEndHandles(freeLine(), seg, 2)).toEqual([
      { end: 'from', rect: { x: -2, y: -2, w: 4, h: 4 } },
      { end: 'to', rect: { x: 98, y: 48, w: 4, h: 4 } },
    ]);
    expect(lineEndHandles(freeLine({ locked: true }), seg, 1)).toEqual([]);
  });

  it('lineEndAt은 끝 손잡이 둘레 2 CSS px까지 맞고 그 밖은 null', () => {
    const seg = { x0: 0, y0: 0, x1: 100, y1: 50 };
    expect(lineEndAt(freeLine(), seg, 1, 0, 0)).toBe('from');
    expect(lineEndAt(freeLine(), seg, 1, -6, 0)).toBe('from');
    expect(lineEndAt(freeLine(), seg, 1, 105, 50)).toBe('to');
    expect(lineEndAt(freeLine(), seg, 1, 107, 50)).toBeNull();
    expect(lineEndAt(freeLine(), seg, 1, 50, 25)).toBeNull();
    // 배율 2면 손잡이 월드 4, 넉넉함 월드 1: 끝점에서 3까지
    expect(lineEndAt(freeLine(), seg, 2, 103, 50)).toBe('to');
    expect(lineEndAt(freeLine(), seg, 2, 104, 50)).toBeNull();
    expect(lineEndAt(freeLine({ locked: true }), seg, 1, 0, 0)).toBeNull();
  });

  it('handleCursor는 여덟 손잡이를 네 커서로 나눈다', () => {
    const cursors: Record<HandleName, string> = {
      n: 'ns-resize',
      s: 'ns-resize',
      e: 'ew-resize',
      w: 'ew-resize',
      nw: 'nwse-resize',
      se: 'nwse-resize',
      ne: 'nesw-resize',
      sw: 'nesw-resize',
    };
    for (const [h, cursor] of Object.entries(cursors)) {
      expect(handleCursor(h as HandleName)).toBe(cursor);
    }
  });
});

describe('크기 바꾸기·끌어 만든 사각형', () => {
  const start = { x: 0, y: 0, w: 100, h: 100 };
  it('반대쪽 변은 고정, 최소 40 × 24', () => {
    expect(resizedRect(start, 'nw', 10, 20)).toEqual({ x: 10, y: 20, w: 90, h: 80 });
    expect(resizedRect(start, 'se', 10, 20)).toEqual({ x: 0, y: 0, w: 110, h: 120 });
    expect(resizedRect(start, 'w', 90, 0)).toEqual({ x: 60, y: 0, w: 40, h: 100 });
    expect(resizedRect(start, 'n', 0, 90)).toEqual({ x: 0, y: 76, w: 100, h: 24 });
    expect(resizedRect(start, 'e', -90, 5)).toEqual({ x: 0, y: 0, w: 40, h: 100 });
    expect(resizedRect(start, 's', 7, -90)).toEqual({ x: 0, y: 0, w: 100, h: 24 });
  });

  it('dragRect는 방향과 상관없이 정규화하고 최소 크기를 둔다', () => {
    expect(dragRect({ x: 100, y: 80 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, w: 90, h: 60 });
    expect(dragRect({ x: 0, y: 0 }, { x: 5, y: 5 })).toEqual({ x: 0, y: 0, w: 40, h: 24 });
  });
});

describe('새 물건·새 선', () => {
  const r = { x: 1, y: 2, w: 30, h: 40 };
  it('newCanvasObject는 기본값 키를 두지 않는다(글자는 h 없음, 도형은 shape 있음)', () => {
    expect(newCanvasObject('note', 'n', r, null)).toEqual({
      id: 'n',
      kind: 'note',
      x: 1,
      y: 2,
      w: 30,
      h: 40,
    });
    expect(newCanvasObject('text', 't', r, 'sales')).toEqual({
      id: 't',
      kind: 'text',
      x: 1,
      y: 2,
      w: 30,
      area: 'sales',
    });
    expect(newCanvasObject('shape', 's', r, null)).toMatchObject({ shape: 'rect', h: 40 });
    expect(newCanvasObject('shape', 's', r, null, 'ellipse')).toMatchObject({ shape: 'ellipse' });
  });

  it('cleanLineStyle은 모르는 값과 거짓 점선을 뺀다', () => {
    expect(cleanLineStyle({ route: 'curve', arrow: 'both', dashed: true })).toEqual({
      route: 'curve',
      arrow: 'both',
      dashed: true,
    });
    expect(
      cleanLineStyle({ route: 'zigzag', arrow: 'tail', dashed: false } as unknown as Parameters<
        typeof cleanLineStyle
      >[0]),
    ).toEqual({});
  });

  it('newCanvasLine은 기본값(직선·끝 화살촉·실선)과 같으면 키를 두지 않는다', () => {
    const from = { ref: 'note_1' };
    const to = { x: 5, y: 6 };
    expect(newCanvasLine('ln', from, to, null)).toEqual({ id: 'ln', kind: 'line', from, to });
    expect(
      newCanvasLine('ln', from, to, null, { route: 'straight', arrow: 'end', dashed: false }),
    ).toEqual({ id: 'ln', kind: 'line', from, to });
    expect(
      newCanvasLine('ln', from, to, 'sales', { route: 'elbow', arrow: 'none', dashed: true }),
    ).toEqual({
      id: 'ln',
      kind: 'line',
      from,
      to,
      area: 'sales',
      dashed: true,
      arrow: 'none',
      route: 'elbow',
    });
  });
});

describe('화면 읽기 이름(design.md §7.2)', () => {
  it('objectParticle은 받침에 맞는 조사를 고른다', () => {
    expect(objectParticle('메모')).toBe('를');
    expect(objectParticle('도형')).toBe('을');
    expect(objectParticle('글자')).toBe('를');
    expect(objectParticle('선')).toBe('을');
    expect(objectParticle('line')).toBe('를');
  });

  it('상자 물건은 "<종류>: <첫 줄 앞 40자>", 빈 글은 "(빈 글)", 잠기면 ", 잠김"', () => {
    expect(describeCanvasObject(note())).toBe('메모: 할 일');
    expect(describeCanvasObject(shape1())).toBe('도형 원통: 주문 DB');
    expect(describeCanvasObject(c0('text_1'))).toBe('글자: 1단계 — 주문 받기');
    const { text: _unused, ...noText } = note();
    expect(_unused).toBeDefined();
    expect(describeCanvasObject(noText)).toBe('메모: (빈 글)');
    expect(describeCanvasObject({ ...note(), text: '\n둘째 줄' })).toBe('메모: (빈 글)');
    expect(describeCanvasObject({ ...shape1(), locked: true })).toBe('도형 원통: 주문 DB, 잠김');
    const long = '가'.repeat(45);
    expect(describeCanvasObject({ ...note(), text: long })).toBe(`메모: ${'가'.repeat(40)}`);
  });

  it('도형 모양 이름 다섯, shape가 없으면 사각형', () => {
    const names = {
      rect: '사각형',
      rounded: '둥근 사각형',
      ellipse: '타원',
      diamond: '마름모',
      cylinder: '원통',
    } as const;
    for (const [shape, word] of Object.entries(names)) {
      expect(describeCanvasObject({ ...shape1(), shape: shape as keyof typeof names })).toBe(
        `도형 ${word}: 주문 DB`,
      );
    }
    const { shape: _shape, ...bare } = shape1();
    expect(_shape).toBe('cylinder');
    expect(describeCanvasObject(bare)).toBe('도형 사각형: 주문 DB');
  });

  it('선은 "선: <시작> → <끝>", 붙은 끝은 nameOf 이름(없으면 ID), 자유 끝은 "점"', () => {
    expect(describeCanvasObject(line1(), (ref) => `[${ref}]`)).toBe('선: [shape_1] → 점');
    expect(describeCanvasObject(line1())).toBe('선: shape_1 → 점');
    expect(describeCanvasObject(freeLine({ locked: true }))).toBe('선: 점 → 점, 잠김');
  });
});
