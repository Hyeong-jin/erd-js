// SPEC-CANVAS-001 내용 범위(bounds)에 캔버스 물건 넣기 (2026-12-09 사용자 보고: 처음 열기·화면 맞춤·미니맵이 테이블만 담아 물건이 잘림).
// 지금 탭에 보이는 물건(area와 view.subjectAreaId가 같은 것)만 넣는다. 메모·도형은 x, y, w, h, 글자는 x, y, w와 줄 나눔으로 정한 높이.
// 물건이 없는 문서는 예전과 같은 범위다.
import { describe, expect, it } from 'vitest';
import { objectRect } from '../../src/interaction/canvas-object.js';
import type { CanvasObject, Schema, Table } from '../../src/model/types.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import type { Rect } from '../../src/render/render-data/tables.js';

const table = (id: string, x: number, y: number): Table => ({
  id,
  physicalName: id,
  logicalName: id,
  columns: [
    {
      id: `${id}.id`,
      physicalName: 'id',
      logicalName: 'id',
      dataType: 'INT',
      nullable: false,
      primaryKey: true,
    },
  ],
  position: { x, y },
});

const schemaOf = (tables: Table[], objects?: CanvasObject[], area?: string): Schema => ({
  version: 1,
  tables,
  relationships: [],
  groups: [],
  subjectAreas: [
    { id: 'a1', name: 'A1', tableIds: tables.map((t) => t.id) },
    { id: 'a2', name: 'A2', tableIds: [] },
  ],
  ...(objects ? { canvasObjects: objects } : {}),
  view: { names: 'logical', notation: 'ie', ...(area ? { subjectAreaId: area } : {}) },
});

/** 테이블 사각형만의 합(예전 bounds와 같은 식) */
const tableUnion = (data: RenderData): Rect | null => {
  let r: Rect | null = null;
  for (let i = 0; i < data.tables.count; i++) r = union(r, data.tables.rect(i));
  return r;
};
function union(a: Rect | null, b: Rect): Rect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

const note: CanvasObject = {
  id: 'n1',
  kind: 'note',
  x: -500,
  y: -300,
  w: 200,
  h: 100,
  text: '메모',
};
const shape: CanvasObject = {
  id: 's1',
  kind: 'shape',
  shape: 'ellipse',
  x: 2000,
  y: 1500,
  w: 160,
  h: 100,
};
const text: CanvasObject = {
  id: 't1',
  kind: 'text',
  x: 900,
  y: 1800,
  w: 120,
  text: '아주 긴 글이라서 여러 줄로 나뉘는 글자 물건입니다 한 줄 더 한 줄 더',
};

describe('RenderData.bounds — 캔버스 물건 포함', () => {
  it('물건이 없는 문서: 테이블 사각형만의 합(예전과 같다)', () => {
    const data = createRenderData(schemaOf([table('a', 0, 0), table('b', 400, 200)]));
    expect(data.bounds()).toEqual(tableUnion(data));
  });

  it('테이블 밖 물건(메모·도형·여러 줄 글자)을 모두 담는다', () => {
    const data = createRenderData(schemaOf([table('a', 0, 0)], [note, shape, text]));
    let expected = tableUnion(data);
    for (const o of [note, shape, text]) expected = union(expected, objectRect(o, data.textWidth));
    expect(data.bounds()).toEqual(expected);
    // 글자 물건 높이는 줄 나눔으로 정해진다(한 줄보다 크다)
    expect(objectRect(text, data.textWidth).h).toBeGreaterThan(14 * 1.3 + 8);
    expect(expected).toMatchObject({ x: -500, y: -300 });
  });

  it('다른 탭의 물건은 넣지 않는다(지금 탭 a1: area a1만, "전체" 탭 물건과 a2 물건은 뺀다)', () => {
    const inA1: CanvasObject = { ...note, id: 'n_a1', area: 'a1', x: -800, y: -50 };
    const inA2: CanvasObject = { ...shape, id: 's_a2', area: 'a2', x: 5000 };
    const all: CanvasObject = { ...shape, id: 's_all', x: 3000, y: 3000 };
    const data = createRenderData(schemaOf([table('a', 0, 0)], [inA1, inA2, all], 'a1'));
    expect(data.bounds()).toEqual(union(tableUnion(data), objectRect(inA1, data.textWidth)));
  });

  it('"전체" 탭에서는 영역 물건을 넣지 않는다', () => {
    const inA1: CanvasObject = { ...note, id: 'n_a1', area: 'a1', x: -800 };
    const data = createRenderData(schemaOf([table('a', 0, 0)], [inA1]));
    expect(data.bounds()).toEqual(tableUnion(data));
  });

  it('물건만 있는 문서: 물건에 맞춘다(테이블이 없어도 null이 아니다)', () => {
    const data = createRenderData(schemaOf([], [note, text]));
    expect(data.bounds()).toEqual(
      union(objectRect(note, data.textWidth), objectRect(text, data.textWidth)),
    );
  });

  it('아무것도 없는 문서는 null', () => {
    expect(createRenderData(schemaOf([])).bounds()).toBeNull();
  });
});
