import { describe, expect, it } from 'vitest';
import {
  allocateSpace,
  classifySpace,
  type SpaceInput,
} from '../../src/render/edges/side-space.js';

// T-077 옆면 공간과 통로 배정 (design.md §3.4 "옆면 공간과 통로 배정", D-17, AC-ENG-008 (4)).
// 줄기마다 통로 기준이 옆면 공간 하나를 정하고(부모 옆면 기준 → 부모의 나가는 쪽 옆면, 더 바깥 자식의 옆면 기준 → 그 자식의 같은 쪽 옆면),
// 공간마다 순번 열쇠(도킹 행 → 실선 먼저 → 부모 옆면 기준 먼저 → 상대 테이블 ID → 가장 작은 관계 ID)로 순번을 매긴다.
// need = 통로와 같은 쪽 끝마다 부모 끝 laneBase − d, 자식 끝 c − d의 최댓값(마주 보기는 laneBase), o(r) = max(o(r − 1) + 8, need(r)).

type R = { x: number; y: number; w: number; h: number };
const rect = (x: number, y: number, w = 100, h = 100): R => ({ x, y, w, h });

const input = (over: Partial<SpaceInput> & { id: string; p: R; c: R }): SpaceInput => ({
  parentTableId: 'P',
  childTableId: 'C',
  parentDock: 'P#P.id',
  parentRow: 0,
  childRow: 0,
  childMin: 24,
  dashed: false,
  laneBase: 33,
  ...over,
});

describe('옆면 공간 정하기(classifySpace)', () => {
  it('마주 보기: 부모의 나가는 쪽 옆면 공간, 기준 옆면 = 부모 옆면, need = laneBase(자식 끝은 틈 건너편)', () => {
    const e = classifySpace(input({ id: 'a', p: rect(0, 0), c: rect(300, 0), childMin: 37 }));
    expect(e.space).toBe('P|1');
    expect(e.refX).toBe(100);
    expect(e.need).toBe(33);
    expect(e.childRef).toBe(false);
    const left = classifySpace(input({ id: 'b', p: rect(500, 0), c: rect(0, 0) }));
    expect(left.space).toBe('P|-1');
    expect(left.refX).toBe(500);
  });

  it('자식이 더 바깥인 ㄷ자: 그 자식의 같은 쪽 옆면 공간, need = max(laneBase − d, c)(design.md §3.4 예: S)', () => {
    // 부모 옆면(왼쪽 끝 110)은 S 옆면(100)보다 10 안쪽, 왼쪽으로 돈다(왼쪽 10 < 오른쪽 50)
    const e = classifySpace(
      input({
        id: 'u',
        parentTableId: 'SP',
        childTableId: 'S',
        p: rect(110, -200, 140),
        c: rect(100, 0, 200),
        childRow: 2,
        childMin: 37,
        dashed: true,
      }),
    );
    expect(e.space).toBe('S|-1');
    expect(e.refX).toBe(100);
    expect(e.childRef).toBe(true);
    expect(e.row).toBe(2);
    expect(e.counterpart).toBe('SP');
    expect(e.need).toBe(Math.max(33 - 10, 37 - 0));
  });

  it('부모가 더 바깥이거나 같은 ㄷ자는 부모 옆면 공간, 자기 참조는 오른쪽 옆면 공간(need = max(laneBase, c))', () => {
    const loop = classifySpace(input({ id: 'u', p: rect(0, 0, 200), c: rect(50, 300, 100) }));
    expect(loop.space).toBe('P|1');
    expect(loop.refX).toBe(200);
    // 자식 옆면(150)은 기준 옆면(200)보다 50 안쪽: need = max(33, 24 − 50)
    expect(loop.need).toBe(33);
    const self = classifySpace(
      input({ id: 's', childTableId: 'P', p: rect(0, 0), c: rect(0, 0), childMin: 37 }),
    );
    expect(self.space).toBe('P|1');
    expect(self.need).toBe(37);
    expect(self.counterpart).toBe('P');
  });
});

describe('순번과 통로 거리(allocateSpace)', () => {
  it('design.md §3.4 예(IE): 마주 보기 줄기(행 0, 실선) o = 33, ㄷ자 줄기(행 2, need 37) o = max(33 + 8, 37) = 41', () => {
    const facing = classifySpace(
      input({
        id: 'f',
        parentTableId: 'S',
        parentDock: 'S#S.id',
        p: rect(100, 0, 200),
        c: rect(-200, 0),
      }),
    );
    const loop = classifySpace(
      input({
        id: 'u',
        parentTableId: 'SP',
        childTableId: 'S',
        parentDock: 'SP#SP.id',
        p: rect(110, -200, 140),
        c: rect(100, 0, 200),
        childRow: 2,
        childMin: 37,
        dashed: true,
      }),
    );
    expect(facing.space).toBe(loop.space);
    const lanes = allocateSpace([loop, facing]);
    expect(lanes.get(facing.slot)).toEqual({ slot: facing.slot, rank: 0, offset: 33 });
    expect(lanes.get(loop.slot)).toEqual({ slot: loop.slot, rank: 1, offset: 41 });
  });

  it('순번 열쇠: 도킹 행 → 실선 먼저 → 부모 옆면 기준 먼저 → 상대 테이블 ID → 가장 작은 관계 ID', () => {
    const P = rect(0, 0);
    const mk = (id: string, over: Partial<SpaceInput>): ReturnType<typeof classifySpace> =>
      classifySpace(input({ id, p: P, c: rect(300, 0), ...over }));
    const row1 = mk('a', { parentRow: 1, parentDock: 'P#P.b' });
    const dashed = mk('b', { dashed: true });
    const solidB = mk('c', { childTableId: 'B', parentDock: 'P#P.x' });
    const solidA = mk('d', { childTableId: 'A', parentDock: 'P#P.y' });
    const lanes = allocateSpace([row1, dashed, solidB, solidA]);
    const rankOf = (e: ReturnType<typeof classifySpace>): number => lanes.get(e.slot)?.rank ?? -1;
    // 행 0: 실선(상대 A, 상대 B) → 점선, 그다음 행 1
    expect([solidA, solidB, dashed, row1].map(rankOf)).toEqual([0, 1, 2, 3]);
    expect([solidA, solidB, dashed, row1].map((e) => lanes.get(e.slot)?.offset)).toEqual([
      33, 41, 49, 57,
    ]);
  });

  it('같은 행·같은 선 모양이면 부모 옆면 기준 줄기가 더 바깥 자식 기준 줄기보다 앞이고, 둘의 통로는 8 이상 떨어진다', () => {
    const parentRef = classifySpace(
      input({
        id: 'z',
        parentTableId: 'S',
        parentDock: 'S#S.id',
        p: rect(100, 0),
        c: rect(-200, 0),
      }),
    );
    const childRef = classifySpace(
      input({
        id: 'a',
        parentTableId: 'SP',
        childTableId: 'S',
        parentDock: 'SP#SP.id',
        p: rect(104, -200, 50),
        c: rect(100, 0),
        childRow: 0,
        childMin: 24,
      }),
    );
    expect(childRef.space).toBe(parentRef.space);
    const lanes = allocateSpace([childRef, parentRef]);
    expect(lanes.get(parentRef.slot)?.rank).toBe(0);
    expect(lanes.get(childRef.slot)?.rank).toBe(1);
    const gap = (lanes.get(childRef.slot)?.offset ?? 0) - (lanes.get(parentRef.slot)?.offset ?? 0);
    expect(gap).toBeGreaterThanOrEqual(8);
  });

  it('need가 큰 줄기 앞에서만 8보다 더 벌어진다: o(r) = max(o(r − 1) + 8, need(r))', () => {
    const P = rect(0, 0);
    const a = classifySpace(input({ id: 'a', p: P, c: rect(300, 0) }));
    // 자기 참조(행 1): need = max(33, c 60) = 60
    const self = classifySpace(
      input({
        id: 's',
        childTableId: 'P',
        parentDock: 'P#P.b',
        parentRow: 1,
        p: P,
        c: P,
        childMin: 60,
      }),
    );
    const lanes = allocateSpace([a, self]);
    expect(lanes.get(a.slot)?.offset).toBe(33);
    expect(lanes.get(self.slot)?.offset).toBe(60);
  });

  it('같은 줄기(같은 칸 열쇠)의 관계들은 한 자리를 쓰고 need는 그 최댓값이다', () => {
    const P = rect(0, 0);
    const a = classifySpace(input({ id: 'a', p: P, c: rect(300, 0) }));
    const self = classifySpace(input({ id: 's', childTableId: 'P', p: P, c: P, childMin: 45 }));
    expect(self.slot).toBe(a.slot);
    const lanes = allocateSpace([a, self]);
    expect(lanes.size).toBe(1);
    expect(lanes.get(a.slot)).toEqual({ slot: a.slot, rank: 0, offset: 45 });
  });

  it('위치 값이 열쇠에 없으므로 입력 순서가 달라도 같은 순번(이력 없음)', () => {
    const P = rect(0, 0);
    const es = ['x', 'y', 'z'].map((id, k) =>
      classifySpace(input({ id, p: P, c: rect(300, 0), parentRow: k, parentDock: `P#P.${id}` })),
    );
    const one = allocateSpace(es);
    const two = allocateSpace([...es].reverse());
    expect([...two.entries()].sort()).toEqual([...one.entries()].sort());
  });
});
