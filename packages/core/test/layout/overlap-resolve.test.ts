// SPEC-LAYOUT-001 AC-LAY-029 겹침 풀이 엔진 성질 (REQ-LAY-029, design.md §11).
// 사례 열하나를 밀어내기·빼내기로 풀고, 차례를 섞은 사본과 정수가 아닌 크기 사본도 푼다. 판정은 test/support/overlap-oracle.ts.
import { describe, expect, it } from 'vitest';
import { overlappingTables, resolveOverlaps } from '../../src/layout/overlap.js';
import type { OverlapMode, OverlapResult } from '../../src/layout/overlap.js';
import {
  judge,
  movableOverlaps,
  randomScene,
  shuffled,
  toInput,
  type Scene,
  type SceneObstacle,
  type SceneTable,
} from '../support/overlap-oracle.js';

const MODES: OverlapMode[] = ['push', 'extract'];

/** 풀고 판정한다: (i)~(iv)·(vi)·(viii), (v) 두 번 같음, (vii) 섞은 사본 같음 */
function solveChecked(scene: Scene, mode: OverlapMode, seed = 7, label = ''): OverlapResult {
  const result = resolveOverlaps(toInput(scene, mode));
  expect(judge(scene, toInput(scene, mode), result), `${label} ${mode} 판정`).toEqual([]);
  // (v) 같은 입력 두 번
  const again = resolveOverlaps(toInput(scene, mode));
  expect(Array.from(again.positions), `${label} ${mode} 두 번`).toEqual(
    Array.from(result.positions),
  );
  // (vii) 표·물건·그룹 차례를 섞은 사본: 표마다 같은 자리
  const s = shuffled(scene, seed);
  const other = resolveOverlaps(toInput(s.scene, mode, s.order));
  s.tableAt.forEach((orig, k) => {
    expect(
      [other.positions[2 * k], other.positions[2 * k + 1]],
      `${label} ${mode} 섞은 사본 표 ${orig}`,
    ).toEqual([result.positions[2 * orig], result.positions[2 * orig + 1]]);
  });
  return result;
}

/** 정수가 아닌 크기(예: 너비 151.37)를 섞은 사본 */
function fractional(scene: Scene): Scene {
  return {
    ...scene,
    tables: scene.tables.map((t, i) => (i % 2 === 0 ? { ...t, w: t.w + 0.37, h: t.h + 0.61 } : t)),
  };
}

const at = (r: OverlapResult, i: number): [number, number] => [
  r.positions[2 * i] as number,
  r.positions[2 * i + 1] as number,
];

describe('AC-LAY-029 겹침 풀이 엔진', () => {
  it('(1) 같은 자리 표 20개', () => {
    for (const mode of MODES) {
      // 밀어내기: 0번이 고정 덩어리, 나머지 19개가 밀린다. 빼내기: 모두 움직일 수 있다(첫 표만 남음)
      const scene: Scene = {
        tables: Array.from({ length: 20 }, (_, i) => ({
          x: 500,
          y: 400,
          w: 151,
          h: 90,
          movable: mode === 'extract' || i > 0,
        })),
      };
      const r = solveChecked(scene, mode);
      solveChecked(fractional(scene), mode);
      expect(r.moved.length).toBe(19);
    }
  });

  it('(2) 일렬로 늘어선 사슬(연쇄 밀어내기)', () => {
    // 빼내기: 서로 겹친 사슬. 밀어내기: 고정 표가 첫 표와 겹치고 나머지는 10 px 간격(겹침 없음)으로 이어짐
    const extract: Scene = {
      tables: Array.from({ length: 8 }, (_, i) => ({
        x: 100 * i,
        y: 200,
        w: 150,
        h: 80,
        movable: true,
      })),
    };
    solveChecked(extract, 'extract');
    solveChecked(fractional(extract), 'extract');
    const push: Scene = {
      tables: [
        { x: 0, y: 200, w: 200, h: 80, movable: false },
        ...Array.from({ length: 7 }, (_, i) => ({
          x: 160 + 160 * i,
          y: 200,
          w: 150,
          h: 80,
          movable: true,
        })),
      ],
    };
    const r = solveChecked(push, 'push');
    solveChecked(fractional(push), 'push');
    expect(r.moved).toContain(1);
  });

  it('(3) 소속이 모두 움직일 수 있는 그룹은 상자째 같은 거리만큼 옮겨진다', () => {
    for (const mode of MODES) {
      const scene: Scene = {
        tables: [
          { x: 300, y: 300, w: 200, h: 120, movable: false },
          { x: 260, y: 250, w: 120, h: 80, movable: true, group: 0 },
          { x: 420, y: 260, w: 120, h: 80, movable: true, group: 0 },
          { x: 300, y: 380, w: 120, h: 80, movable: true, group: 0 },
        ],
        groups: [{}],
      };
      const r = solveChecked(scene, mode);
      solveChecked(fractional(scene), mode);
      const d = (i: number) => {
        const t = scene.tables[i] as SceneTable;
        return [at(r, i)[0] - t.x, at(r, i)[1] - t.y];
      };
      expect(d(1)).not.toEqual([0, 0]);
      expect(d(2)).toEqual(d(1));
      expect(d(3)).toEqual(d(1));
    }
  });

  it('(4) 소속 일부만 움직이는 그룹 옆에 소속 아닌 표', () => {
    for (const mode of MODES) {
      const scene: Scene = {
        tables: [
          { x: 0, y: 100, w: 150, h: 90, movable: false, group: 0 },
          { x: 200, y: 100, w: 150, h: 90, movable: true, group: 0 },
          { x: 330, y: 130, w: 150, h: 90, movable: mode === 'extract' },
          { x: 900, y: 600, w: 150, h: 90, movable: true },
        ],
        groups: [{}],
      };
      solveChecked(scene, mode);
      solveChecked(fractional(scene), mode);
    }
  });

  it('(5) 앞 층 메모가 표 위에 걸치면 표가 비킨다', () => {
    for (const mode of MODES) {
      const scene: Scene = {
        tables: [
          { x: 0, y: 0, w: 150, h: 90, movable: false },
          { x: 160, y: 0, w: 150, h: 90, movable: true },
        ],
        obstacles: [{ x: 200, y: 40, w: 120, h: 80 }],
      };
      const r = solveChecked(scene, mode);
      solveChecked(fractional(scene), mode);
      expect(r.moved).toEqual([1]);
    }
  });

  it('(6) 뒤 층 도형이 표를 통째로 감싸면 그 도형 때문에 옮겨지지 않는다', () => {
    const scene: Scene = {
      tables: [
        { x: 230, y: 120, w: 100, h: 60, movable: false },
        { x: 100, y: 100, w: 90, h: 90, movable: true },
      ],
      obstacles: [{ x: 50, y: 50, w: 400, h: 300, back: true }],
    };
    for (const mode of MODES) {
      const r = solveChecked(scene, mode);
      expect(at(r, 1)).toEqual([100, 100]);
      expect(r.moved).toEqual([]);
    }
  });

  it('(7) 장애물로 꽉 찬 범위: 아는 모든 사각형의 경계 상자 오른쪽 바깥에 원래 y로', () => {
    const obstacles: SceneObstacle[] = [];
    for (let row = 0; row < 15; row++) {
      for (let col = 0; col < 15; col++) {
        obstacles.push({ x: col * 110, y: row * 110, w: 100, h: 100 });
      }
    }
    for (const mode of MODES) {
      // 밀어내기는 고정 덩어리 곁만 보므로 고정 표를 움직일 표 자리에 둔다. 빼내기는 고정 표를 멀리 둔다
      const fixed =
        mode === 'push'
          ? { x: 770, y: 775, w: 60, h: 60, movable: false }
          : { x: 2000, y: 2000, w: 60, h: 60, movable: false };
      const scene: Scene = {
        tables: [fixed, { x: 770, y: 775, w: 150, h: 80, movable: true }],
        obstacles,
      };
      const r = solveChecked(scene, mode);
      // 아는 사각형의 오른쪽 끝: 밀어내기는 장애물 14 × 110 + 100, 빼내기는 고정 표 2000 + 60
      const right = mode === 'push' ? 14 * 110 + 100 : 2060;
      expect(at(r, 1)).toEqual([right + 40, 775]);
    }
  });

  it('(8) 무작위 사례 200개(시드 고정, 표 2~60개, 물건 0~5개, 그룹 0~3개)', () => {
    for (let seed = 1; seed <= 200; seed++) {
      for (const mode of MODES) {
        const scene = randomScene(seed, mode);
        solveChecked(scene, mode, seed, `시드 ${seed}`);
        solveChecked(fractional(scene), mode, seed + 1000, `시드 ${seed} 소수 크기`);
      }
    }
  });

  it('(9) 혼자 놓을 자리가 없는 그룹 소속: 그룹 G가 통째로(고정 둘 포함) 같은 거리만큼 옮겨진다', () => {
    for (const mode of MODES) {
      const scene: Scene = {
        tables: [
          { x: 0, y: 100, w: 150, h: 90, movable: false, group: 0 },
          { x: 700, y: 100, w: 150, h: 90, movable: false, group: 0 },
          { x: 340, y: 120, w: 150, h: 90, movable: true, group: 0 },
          // 소속 아닌 표 X가 G 상자 안에 있다: 소속을 어디로 옮겨도 G 상자가 X를 덮는다
          { x: 360, y: 140, w: 120, h: 60, movable: false },
          { x: 2000, y: 1500, w: 100, h: 60, movable: true },
        ],
        groups: [{}],
      };
      const r = solveChecked(scene, mode);
      expect(r.wholeGroups).toEqual([0]);
      const d = (i: number) => {
        const t = scene.tables[i] as SceneTable;
        return [at(r, i)[0] - t.x, at(r, i)[1] - t.y];
      };
      expect(d(0)).not.toEqual([0, 0]);
      expect(d(1)).toEqual(d(0));
      expect(d(2)).toEqual(d(0));
      expect(at(r, 3)).toEqual([360, 140]);
      expect(at(r, 4)).toEqual([2000, 1500]);
    }
  });

  it('(9b) 소속끼리 겹치는 그룹의 통째 옮김: 소속끼리 먼저 간격 40으로 푼 뒤, 그 상대 자리 그대로 같은 거리만큼 옮긴다', () => {
    // (9)의 움직이는 소속을 고정 소속 0과 겹치게 둔 혼합 그룹(SPEC-LAYOUT-001 sync 검토 B, design.md §11.1 예외)
    const members: SceneTable[] = [
      { x: 0, y: 100, w: 150, h: 90, movable: false, group: 0 },
      { x: 700, y: 100, w: 150, h: 90, movable: false, group: 0 },
      { x: 40, y: 120, w: 150, h: 90, movable: true, group: 0 },
    ];
    // 소속끼리만 빼내기로 푼 자리(고정 소속은 그대로): 통째 옮김 전 상대 자리의 기준
    const inner = resolveOverlaps(toInput({ tables: members.map((t) => ({ ...t })) }, 'extract'));
    expect(inner.moved).toEqual([2]);
    const innerAt = (i: number) => at(inner, i);
    const [a0, a2] = [innerAt(0), innerAt(2)];
    // 간격 40: 두 상자가 x 또는 y 방향으로 40 이상 떨어진다
    const apart = (p: [number, number], q: [number, number], s: SceneTable, t: SceneTable) =>
      Math.max(q[0] - (p[0] + s.w), p[0] - (q[0] + t.w), q[1] - (p[1] + s.h), p[1] - (q[1] + t.h));
    expect(
      apart(a0, a2, members[0] as SceneTable, members[2] as SceneTable),
    ).toBeGreaterThanOrEqual(40);

    for (const mode of MODES) {
      const scene: Scene = {
        tables: [
          ...members,
          { x: 360, y: 140, w: 120, h: 60, movable: false },
          { x: 2000, y: 1500, w: 100, h: 60, movable: true },
        ],
        groups: [{}],
      };
      const r = solveChecked(scene, mode);
      expect(r.wholeGroups, mode).toEqual([0]);
      // 소속 셋 모두 "소속끼리 푼 자리"에서 같은 거리 D만큼 옮겨졌다
      const fromInner = (i: number) => [at(r, i)[0] - innerAt(i)[0], at(r, i)[1] - innerAt(i)[1]];
      const D = fromInner(0);
      expect(D, mode).not.toEqual([0, 0]);
      expect(fromInner(1), mode).toEqual(D);
      expect(fromInner(2), mode).toEqual(D);
      // 그래서 움직이는 소속만 원래 자리에서 더 멀리 옮겨졌고, 소속끼리는 여전히 간격 40 이상이다
      expect([at(r, 2)[0] - 40, at(r, 2)[1] - 120], mode).not.toEqual(D);
      expect(apart(at(r, 0), at(r, 2), members[0] as SceneTable, members[2] as SceneTable)).toBe(
        apart(a0, a2, members[0] as SceneTable, members[2] as SceneTable),
      );
      // 소속 아닌 표는 그대로
      expect(at(r, 3), mode).toEqual([360, 140]);
      expect(at(r, 4), mode).toEqual([2000, 1500]);

      // 다시 실행: 옮긴 결과에서 겹친 표를 다시 골라 풀면 아무것도 옮기지 않는다
      const next = toInput(scene, mode);
      const again = resolveOverlaps({
        ...next,
        positions: r.positions,
        movable: overlappingTables(r.positions, next.width, next.height, next.group, next),
      });
      expect(again.moved, mode).toEqual([]);
      expect(Array.from(again.positions), mode).toEqual(Array.from(r.positions));
    }
  });

  it('(10) 빼내기: 겹친 쌍 옆 30 px에 처리 전 단위 C가 있으면 옮긴 표는 C와 간격 ≥ 40이고 C는 그대로', () => {
    const scene: Scene = {
      tables: [
        // B(먼저 처리되어 제자리), A(옮겨짐), C(아무것과도 겹치지 않음, A 오른쪽 30 px)
        { x: 100, y: 100, w: 150, h: 90, movable: true },
        { x: 120, y: 110, w: 150, h: 90, movable: true },
        { x: 300, y: 110, w: 150, h: 90, movable: true },
      ],
    };
    const r = solveChecked(scene, 'extract');
    expect(at(r, 0)).toEqual([100, 100]);
    expect(at(r, 2)).toEqual([300, 110]);
    expect(r.moved).toEqual([1]);
  });

  it('(11) 밀어내기: 밀린 표의 후보 자리 옆 30 px의 선택 밖 표 D와 간격 ≥ 40', () => {
    const scene: Scene = {
      tables: [
        { x: 100, y: 100, w: 200, h: 100, movable: false },
        { x: 250, y: 120, w: 150, h: 90, movable: true },
        // 밀린 표의 오른쪽 후보(x = 340, 끝 490) 옆 30 px
        { x: 520, y: 120, w: 150, h: 90, movable: true },
      ],
    };
    const r = solveChecked(scene, 'push');
    expect(r.moved).toContain(1);
  });

  it('(12) 빼내기: 한 그룹 안 줄줄이 겹침(A~B, B~C)과 그룹 없는 겹친 쌍을 한 번에 푼다(AC-LAY-031)', () => {
    // 쇼핑몰 예시 실제 자리·크기(그룹 넷). 겹친 표만 움직일 수 있다(편집기 Shift+O·erd layout --fix-overlaps와 같은 고름).
    // 그룹 3(쿠폰)은 소속 셋이 줄줄이 겹치고, 둘레 표 때문에 소속 하나만 옮길 유효 후보가 없어 그룹 통째 옮김으로 간다
    const raw: [number, number, number, number, number][] = [
      [470, 700, 218, 150, 0],
      [701, 700, 216, 150, 0],
      [470, 429, 227, 102, 1],
      [711, 396, 225, 174, 1],
      [928, 418, 208, 126, 1],
      [112, 48, 228, 174, 2],
      [121, 466, 208, 150, 2],
      [207, 288, 218, 150, 2],
      [16, 288, 218, 150, 2],
      [470, 48, 400, 222, 3],
      [725, 81, 238, 150, 3],
      [959, 103, 223, 102, 3],
      // 그룹 없는 겹친 쌍
      [1600, 900, 150, 90, -1],
      [1700, 920, 150, 90, -1],
    ];
    const base = toInput(
      { tables: raw.map(([x, y, w, h, group]) => ({ x, y, w, h, group, movable: true })) },
      'extract',
    );
    const pick = overlappingTables(base.positions, base.width, base.height, base.group);
    const tables: SceneTable[] = raw.map(([x, y, w, h, group], i) => ({
      x,
      y,
      w,
      h,
      movable: pick[i] === 1,
      ...(group >= 0 ? { group } : {}),
    }));
    expect(tables.filter((t) => t.movable).length).toBe(9);
    const scene: Scene = { tables, groups: [{}, {}, {}, {}] };
    const first = solveChecked(scene, 'extract');
    expect(movableOverlaps(scene, first.positions, () => true)).toEqual([]);
    // 두 번째 실행: 겹친 표를 다시 골라 풀면 아무것도 옮기지 않는다
    const next = toInput(scene, 'extract');
    const again = resolveOverlaps({
      ...next,
      positions: first.positions,
      movable: overlappingTables(first.positions, next.width, next.height, next.group, next),
    });
    expect(again.moved).toEqual([]);
  });

  it('(vi) 단계 수를 센다(사례 (1) 빼내기)', () => {
    const scene: Scene = {
      tables: Array.from({ length: 20 }, () => ({ x: 0, y: 0, w: 100, h: 50, movable: true })),
    };
    const r = resolveOverlaps(toInput(scene, 'extract'));
    expect(r.steps).toBeGreaterThan(0);
    expect(r.units).toBe(20);
  });
});
