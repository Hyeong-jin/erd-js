import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/store.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import {
  createStacking,
  depthOfRank,
  depthStep,
  effectiveDepthBits,
  rankLimit,
} from '../../src/render/stacking.js';
import { syncStore } from '../../src/render/store-sync.js';
import { LAYER, LAYER_GROUP_ID, layeringSchema } from '../support/layering-schema.js';

// T-086(RED)·T-087 쌓기 순위 상태 (design.md §3.7, D-24, REQ-ENG-001·013, acceptance.md AC-ENG-013 쌓기 순서).
// 순위는 엔진 상태다: 처음 = 모델 순서, 올리기(상대 순서 유지, 이미 맨 위면 변화 없음), 새로 들어온 테이블은 맨 위,
// 지운 테이블 순위는 버림, 남은 테이블은 교체·불러오기 뒤에도 유지. 깊이 d(r) = 1 − (r + 1) × 2^−(B−1), 상한 L = 2^(B−1) − 2.

/** 칸 번호를 쌓기 순서(아래 → 위)로 */
const orderOf = (s: ReturnType<typeof createStacking>, slots: readonly number[]): number[] =>
  [...slots].sort((a, b) => s.rankOf(a) - s.rankOf(b));

describe('깊이 식과 깊이 비트(B_eff)', () => {
  it('B_eff = min(DEPTH_BITS, 24). 16 미만(0 포함)은 미지원(null)', () => {
    expect(effectiveDepthBits(32)).toBe(24);
    expect(effectiveDepthBits(24)).toBe(24);
    expect(effectiveDepthBits(16)).toBe(16);
    expect(effectiveDepthBits(15)).toBeNull();
    expect(effectiveDepthBits(8)).toBeNull();
    expect(effectiveDepthBits(0)).toBeNull();
  });

  it('d(r) = 1 − (r + 1) × 2^−(B−1), 상한 L = 2^(B−1) − 2', () => {
    expect(depthStep(24)).toBe(2 ** -23);
    expect(depthStep(16)).toBe(2 ** -15);
    expect(depthOfRank(0, 24)).toBe(1 - 2 ** -23);
    expect(depthOfRank(9, 16)).toBe(1 - 10 * 2 ** -15);
    expect(rankLimit(24)).toBe(8_388_606);
    expect(rankLimit(16)).toBe(32_766);
    // 상한 순위의 깊이도 0보다 크다(지움 값 1.0과도, 0과도 겹치지 않음)
    expect(depthOfRank(rankLimit(16), 16)).toBeGreaterThan(0);
  });

  it('B = 32는 24로 계산해 d(0)…d(63)이 float32로 서로 다르다. B = 16, 24에서도 이웃 순위가 갈린다', () => {
    for (const bits of [16, 24, 32]) {
      const b = effectiveDepthBits(bits) as number;
      const seen = new Set<number>();
      for (let r = 0; r < 64; r++) seen.add(Math.fround(depthOfRank(r, b)));
      expect(seen.size, `bits ${bits}`).toBe(64);
      // float32로 정확히 나타난다(정수 × 2의 거듭제곱)
      expect(Math.fround(depthOfRank(63, b))).toBe(depthOfRank(63, b));
    }
    // 잘못 쓴 B = 32(자르지 않음)는 1 근처 float32 간격보다 작아 모두 1이 된다 — 자르는 까닭
    expect(Math.fround(1 - 2 ** -31)).toBe(1);
  });
});

describe('쌓기 순위 상태(순수 계산)', () => {
  const placed = (n: number) => {
    const s = createStacking();
    for (let k = 0; k < n; k++) s.place(k);
    s.takeChanges();
    return s;
  };

  it('처음 순위는 넣은 순서(모델 순서) 0, 1, 2…이고 카운터는 마지막 순위다', () => {
    const s = placed(4);
    expect([0, 1, 2, 3].map((k) => s.rankOf(k))).toEqual([0, 1, 2, 3]);
    expect(s.counter).toBe(3);
  });

  it('하나를 올리면 순위 = ++c이고 바뀐 칸은 그 칸 하나다', () => {
    const s = placed(4);
    expect(s.raise([1])).toBe(true);
    expect(s.rankOf(1)).toBe(4);
    expect(s.takeChanges()).toEqual({ full: false, slots: [1] });
    expect(orderOf(s, [0, 1, 2, 3])).toEqual([0, 2, 3, 1]);
  });

  it('여럿을 올리면 서로의 순서(지금 순위)를 지킨다', () => {
    const s = placed(5);
    expect(s.raise([3, 0, 2])).toBe(true);
    expect(orderOf(s, [0, 1, 2, 3, 4])).toEqual([1, 4, 0, 2, 3]);
    expect(s.takeChanges().slots).toEqual([0, 2, 3]);
  });

  it('이미 맨 위 자리들을 같은 순서로 차지하면 바뀌지 않는다(바뀐 칸 0)', () => {
    const s = placed(4);
    expect(s.raise([3])).toBe(false);
    expect(s.raise([2, 3])).toBe(false);
    expect(s.raise([0, 1, 2, 3])).toBe(false); // Mod+A: 모든 테이블을 지금 순서대로
    expect(s.takeChanges()).toEqual({ full: false, slots: [] });
    expect(s.counter).toBe(3);
  });

  it('새로 들어온 테이블은 맨 위, 지운 테이블 순위는 버린다(칸을 다시 써도 옛 순위가 없다)', () => {
    const s = placed(3);
    s.drop(1);
    expect(s.rankOf(1)).toBe(-1);
    s.place(1);
    expect(s.rankOf(1)).toBe(3);
    expect(orderOf(s, [0, 1, 2])).toEqual([0, 2, 1]);
    // 지운 칸은 맨 위 판정에서 빠진다
    s.drop(1);
    expect(s.raise([2])).toBe(false);
  });

  it('상한을 넘게 되면 올리기 전에 순서를 지킨 채 0…n−1로 압축하고 전체 다시 올림을 표시한다', () => {
    const s = createStacking({ limit: 5 });
    for (let k = 0; k < 4; k++) s.place(k);
    s.takeChanges();
    s.raise([0]); // c = 4
    s.raise([1]); // c = 5 = L
    expect(s.counter).toBe(5);
    s.takeChanges();
    s.raise([2]); // c가 L을 넘게 되므로 압축 뒤 올림
    expect(orderOf(s, [0, 1, 2, 3])).toEqual([3, 0, 1, 2]);
    expect(Math.max(...[0, 1, 2, 3].map((k) => s.rankOf(k)))).toBeLessThanOrEqual(5);
    expect(s.takeChanges().full).toBe(true);
  });

  it('상한을 낮추면(깊이 비트 16) 넘는 순위를 압축한다', () => {
    const s = placed(3);
    s.raise([0]);
    s.raise([1]);
    s.takeChanges();
    s.setLimit(3);
    expect(Math.max(s.rankOf(0), s.rankOf(1), s.rankOf(2))).toBeLessThanOrEqual(3);
    expect(orderOf(s, [0, 1, 2])).toEqual([2, 0, 1]);
    expect(s.takeChanges().full).toBe(true);
  });
});

describe('렌더링 데이터와 저장소 변경(외부 교체·실행 취소)', () => {
  const setup = (schema = layeringSchema()) => {
    const store = createStore(schema);
    const data = createRenderData(store.getSchema());
    syncStore(store, data, () => undefined);
    const rank = (id: string) => data.stacking.rankOf(data.tables.indexOf(id));
    const above = (a: string, b: string) => rank(a) > rank(b);
    return { store, data, rank, above };
  };

  it('처음 순위는 모델 순서다(뒤 테이블이 위)', () => {
    const { store, rank } = setup();
    const ids = store.getSchema().tables.map((t) => t.id);
    expect(ids.map(rank)).toEqual(ids.map((_, k) => k));
  });

  it('raiseTables는 상대 순서를 지켜 올리고, 이미 맨 위면 바뀐 칸 0', () => {
    const { data, above } = setup();
    expect(above(LAYER.U, LAYER.L)).toBe(true);
    expect(data.raiseTables([LAYER.L])).toBe(true);
    expect(above(LAYER.L, LAYER.U)).toBe(true);
    data.stacking.takeChanges();
    expect(data.raiseTables([LAYER.L])).toBe(false);
    expect(data.stacking.takeChanges().slots).toEqual([]);
    // 그룹 G의 테이블(Q·P)을 함께 올리면 P가 여전히 Q 위이고 둘 다 R 위
    expect(data.raiseTables([LAYER.P, LAYER.Q])).toBe(true);
    expect(above(LAYER.P, LAYER.Q)).toBe(true);
    expect(above(LAYER.Q, LAYER.R)).toBe(true);
  });

  it('삭제의 실행 취소로 되살아난 테이블은 옛 순위가 아니라 맨 위다', () => {
    const { store, data, above } = setup();
    // L을 맨 아래로 두려고 다른 테이블을 모두 올리지 않아도, 처음에 U가 L 위다
    expect(store.execute({ type: 'removeTable', tableId: LAYER.L }).ok).toBe(true);
    expect(data.tables.indexOf(LAYER.L)).toBe(-1);
    expect(store.undo()).not.toBeNull();
    expect(above(LAYER.L, LAYER.U)).toBe(true);
    expect(above(LAYER.L, LAYER.R)).toBe(true);
  });

  it('새 테이블(추가 명령)은 맨 위다', () => {
    const { store, rank } = setup();
    expect(
      store.execute({
        type: 'addTable',
        table: { id: 'n1', physicalName: 'n1', position: { x: 0, y: 0 }, columns: [] },
      }).ok,
    ).toBe(true);
    const all = store.getSchema().tables.map((t) => rank(t.id));
    expect(rank('n1')).toBe(Math.max(...all));
  });

  it('외부 교체 뒤 남은 테이블(같은 ID)은 순위를 지키고, 새 ID는 모델 순서대로 맨 위다', () => {
    const { store, data, rank, above } = setup();
    data.raiseTables([LAYER.L]);
    const schema = store.getSchema();
    const fresh = [
      { id: 'x1', physicalName: 'x1', position: { x: 0, y: 900 }, columns: [] },
      { id: 'x2', physicalName: 'x2', position: { x: 0, y: 950 }, columns: [] },
    ];
    store.setSchema({ ...schema, tables: [...schema.tables, ...fresh] });
    expect(above(LAYER.L, LAYER.U)).toBe(true);
    expect(rank('x2')).toBeGreaterThan(rank('x1'));
    expect(rank('x1')).toBeGreaterThan(rank(LAYER.L));
  });

  it('ID가 모두 새것인 모델을 불러오면 쌓기 순서가 모델 순서와 같다', () => {
    const { store, rank } = setup();
    const next = layeringSchema({ lOnTop: true });
    const renamed = {
      ...next,
      tables: next.tables.map((table) => {
        const { groupId, ...t } = table;
        void groupId;
        return {
          ...t,
          id: `${t.id}_2`,
          columns: t.columns.map((c) => ({ ...c, id: `${c.id}_2` })),
        };
      }),
      relationships: [],
      groups: [],
    };
    store.setSchema(renamed);
    const ids = renamed.tables.map((t) => t.id);
    const ranks = ids.map(rank);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
  });

  it('그룹 소속을 알 수 있다(그룹 선택이 그 그룹 테이블을 올릴 때 쓰는 입력)', () => {
    const { store } = setup();
    const members = store
      .getSchema()
      .tables.filter((t) => t.groupId === LAYER_GROUP_ID)
      .map((t) => t.id);
    expect(members).toEqual([LAYER.Q, LAYER.P]);
  });
});
