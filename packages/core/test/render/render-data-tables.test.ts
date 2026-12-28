import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { createF32Field, createU32Field, isHidden } from '../../src/render/render-data/field.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createBoxData, packRgb, TABLE_FLAG_HAS_PK } from '../../src/render/render-data/tables.js';
import { deepDiff } from '../support/deep-diff.js';
import { benchSchemaWithPositions } from '../support/bench-schema.js';
import { smallSchema } from '../support/render-schema.js';

// T-009 테이블 렌더링 데이터 (design.md §2, REQ-ENG-002).
// 테이블별 고정 크기 레코드(위치, 크기, 헤더색, 상태 비트)를 필드별 Float32Array/Uint32Array에 두고 테이블 인덱스로 바로 접근한다.

describe('필드 (필드별 타입 배열)', () => {
  it('Float32·Uint32 필드는 인스턴스 수 × 성분 수 길이의 타입 배열이다', () => {
    const f = createF32Field(1, 4);
    const u = createU32Field(1, 4);
    expect(f.array).toBeInstanceOf(Float32Array);
    expect(u.array).toBeInstanceOf(Uint32Array);
    expect(f.array.length).toBe(4);
    expect(createF32Field(11, 3).array.length).toBe(33);
  });

  it('용량을 넘기면 두 배로 키우고 기존 값을 지키며, 전체 다시 올리기 표시를 켠다', () => {
    const f = createF32Field(1, 2);
    f.array[0] = 7;
    f.markClean();
    expect(f.reallocated).toBe(false);
    f.ensure(3);
    expect(f.capacity).toBe(4);
    expect(f.array[0]).toBe(7);
    expect(f.reallocated).toBe(true);
  });

  it('더러운 구간은 인스턴스 단위로 모으고 markClean으로 비운다', () => {
    const f = createF32Field(1, 8);
    f.markClean();
    f.markDirty(2, 3);
    f.markDirty(3, 5);
    expect(f.dirty.ranges()).toEqual([[2, 5]]);
    f.markClean();
    expect(f.dirty.empty).toBe(true);
  });
});

describe('상자 데이터 (테이블·그룹)', () => {
  it('ID로 인덱스를, 인덱스로 ID를 바로 찾는다', () => {
    const boxes = createBoxData();
    expect(boxes.add('a')).toBe(0);
    expect(boxes.add('b')).toBe(1);
    expect(boxes.indexOf('b')).toBe(1);
    expect(boxes.indexOf('zz')).toBe(-1);
    expect(boxes.idAt(0)).toBe('a');
    expect(boxes.count).toBe(2);
  });

  it('위치·크기는 Float32Array 필드 넷, 헤더색·상태 비트는 Uint32Array 필드 둘에 따로 쓴다', () => {
    const boxes = createBoxData();
    const i = boxes.add('a');
    boxes.write(i, { x: 10, y: 20, w: 200, h: 72 }, packRgb([1, 0, 0]), TABLE_FLAG_HAS_PK);
    expect(boxes.x.array).toBeInstanceOf(Float32Array);
    expect(boxes.color.array).toBeInstanceOf(Uint32Array);
    expect([boxes.x.array[i], boxes.y.array[i], boxes.w.array[i], boxes.h.array[i]]).toEqual([
      10, 20, 200, 72,
    ]);
    expect(boxes.color.array[i]).toBe(0xff0000);
    expect(boxes.flags.array[i]).toBe(TABLE_FLAG_HAS_PK);
    expect(boxes.rect(i)).toEqual({ x: 10, y: 20, w: 200, h: 72 });
  });

  it('위치만 바꾸면 그 테이블의 x·y 필드만 더러워진다', () => {
    const boxes = createBoxData();
    for (const id of ['a', 'b', 'c']) boxes.add(id);
    for (const f of [boxes.x, boxes.y, boxes.w, boxes.h, boxes.color, boxes.flags]) f.markClean();
    boxes.setPosition(1, 5, 6);
    expect(boxes.x.dirty.ranges()).toEqual([[1, 2]]);
    expect(boxes.y.dirty.ranges()).toEqual([[1, 2]]);
    for (const f of [boxes.w, boxes.h, boxes.color, boxes.flags]) expect(f.dirty.empty).toBe(true);
  });

  it('지운 칸은 숨김 비트를 켜고, 다음 추가가 그 칸을 다시 쓴다', () => {
    const boxes = createBoxData();
    boxes.add('a');
    boxes.add('b');
    expect(boxes.remove('a')).toBe(0);
    expect(isHidden(boxes.flags.array[0] as number)).toBe(true);
    expect(boxes.indexOf('a')).toBe(-1);
    expect(boxes.live).toBe(1);
    expect(boxes.add('c')).toBe(0);
    expect(boxes.count).toBe(2);
    expect(boxes.remove('nope')).toBe(-1);
  });
});

describe('모델 → 렌더링 데이터', () => {
  it('테이블마다 상자 하나: 위치, 크기(헤더 28 + 행 22 × 컬럼 수), 헤더색, PK 비트', () => {
    const rd = createRenderData(smallSchema);
    expect(rd.tables.live).toBe(3);
    const i = rd.tables.indexOf('member');
    expect(rd.tables.rect(i)).toMatchObject({ x: 0, y: 0, h: HEADER_HEIGHT + 2 * ROW_HEIGHT });
    expect(rd.tables.color.array[i]).toBe(0x2f5d8a); // 기본 헤더색 #2F5D8A
    expect(rd.tables.color.array[rd.tables.indexOf('orders')]).toBe(0xff0000);
    expect(rd.tables.flags.array[i]).toBe(TABLE_FLAG_HAS_PK);
    expect(rd.tables.flags.array[rd.tables.indexOf('nopos')]).toBe(0);
  });

  it('위치가 없는 테이블은 임시 격자 자리에 둔다(유한한 좌표)', () => {
    const rd = createRenderData(smallSchema);
    const r = rd.tables.rect(rd.tables.indexOf('nopos'));
    expect(Number.isFinite(r.x) && Number.isFinite(r.y)).toBe(true);
    expect(r.x > 400 || r.y > 100).toBe(true);
  });

  it('1만 개 벤치마크 데이터를 테이블 인덱스로 바로 읽는다', () => {
    const schema = benchSchemaWithPositions(10_000);
    const rd = createRenderData(schema);
    expect(rd.tables.count).toBe(10_000);
    const t = schema.tables[1234];
    const i = rd.tables.indexOf(t?.id ?? '');
    expect(rd.tables.x.array[i]).toBe(Math.fround(t?.position?.x ?? NaN));
  });

  it('모델 경계 상자를 돌려주고, 테이블이 없으면 null', () => {
    expect(createRenderData({ ...smallSchema, tables: [], relationships: [] }).bounds()).toBe(null);
    const b = createRenderData(smallSchema).bounds();
    expect(b?.x).toBe(0);
    expect(b?.y).toBe(0);
  });

  it('AC-ENG-002 후반: 렌더링 데이터를 지워도 모델 객체는 바뀌지 않는다(모델 깊은 비교 동일)', () => {
    const store = createStore(benchSchemaWithPositions(1_000));
    const model = store.getSchema();
    const snapshot = structuredClone(model) as Schema;
    const rd = createRenderData(model);
    rd.clear();
    expect(rd.tables.count).toBe(0);
    expect(rd.rows.count).toBe(0);
    expect(rd.edges.slots).toBe(0);
    expect(store.getSchema()).toBe(model);
    expect(deepDiff(model, snapshot)).toEqual([]);
  });
});
