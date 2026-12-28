// 자동 배치 되풀이 정리(2026-12-23 사용자 결정): 나아질 때만 옮기고, 그룹·물건을 지키고, 같은 도면에서는 늘 같은 답이다.
import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/types.js';
import { refineLayout, type RefineOptions } from '../../src/render/refine.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { m4Rel, m4Schema, m4Table } from '../support/rel-m4.js';

const none: RefineOptions = { blocked: [], frames: [], pause: () => Promise.resolve(true) };
const refine = (s: Schema, options: Partial<RefineOptions> = {}) =>
  refineLayout(createRenderData(s), s, { ...none, ...options });
const moved = (s: Schema, moves: Map<string, { x: number; y: number }>): Schema => ({
  ...s,
  tables: s.tables.map((t) => ({
    ...t,
    position: moves.get(t.id) ?? t.position,
  })) as Schema['tables'],
});

/** 부모 둘과 자식 둘의 줄이 서로 뒤바뀌어 선이 엇갈린다 */
const crossed = () =>
  m4Schema(
    [m4Table('A', 0, 0), m4Table('B', 0, 300), m4Table('A2', 500, 300), m4Table('B2', 500, 0)],
    [m4Rel('r1', 'A', 'A2'), m4Rel('r2', 'B', 'B2')],
  );

describe('자동 배치 되풀이 정리', () => {
  it('엇갈린 선을 풀고, 되풀이하면 더 옮길 것이 없어 멈춘다. 같은 도면이면 늘 같은 답이다', async () => {
    let s = crossed();
    const first = await refine(s);
    expect(first?.size).toBeGreaterThan(0);
    expect(await refine(crossed())).toEqual(first);
    let presses = 0;
    for (;;) {
      const moves = await refine(s);
      if (!moves?.size) break;
      s = moved(s, moves);
      expect(++presses).toBeLessThan(10);
    }
    // 두 관계가 저마다 옆 테이블과 이어져 엇갈릴 것이 없다: 테이블도 겹치지 않는다
    const data = createRenderData(s);
    const rects = s.tables.map((t) => data.tables.rect(data.tables.indexOf(t.id)));
    rects.forEach((a, i) =>
      rects.slice(0, i).forEach((b) => {
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart).toBe(true);
      }),
    );
  });

  it('도면이 바뀌면 그만두고, 뒤에 깔린 도형 안의 테이블은 옮기지 않는다', async () => {
    const s = crossed();
    let calls = 0;
    const slow = performance.now.bind(performance);
    let t = 0;
    performance.now = () => (t += 100);
    try {
      expect(await refine(s, { pause: () => Promise.resolve(++calls < 2) })).toBeNull();
    } finally {
      performance.now = slow;
    }
    expect(calls).toBe(2);
    const all = { x: -1000, y: -1000, w: 5000, h: 5000 };
    expect((await refine(s, { frames: [all] }))?.size).toBe(0);
    // 앞쪽 물건이 둘레를 모두 덮으면 놓을 자리가 없다
    expect((await refine(s, { blocked: [all] }))?.size).toBe(0);
  });

  it('그룹 소속이 아닌 테이블을 그룹 상자 안에 놓지 않는다', async () => {
    const base = crossed();
    const s: Schema = {
      ...base,
      groups: [{ id: 'g', name: 'G' }] as unknown as Schema['groups'],
      tables: base.tables.map((t) => (t.id.startsWith('B') ? t : { ...t, groupId: 'g' })),
    };
    const next = moved(s, (await refine(s)) ?? new Map());
    const data = createRenderData(next);
    const g = data.groups.rect(data.groups.indexOf('g'));
    for (const id of ['B', 'B2']) {
      const b = data.tables.rect(data.tables.indexOf(id));
      const apart = b.x + b.w <= g.x || g.x + g.w <= b.x || b.y + b.h <= g.y || g.y + g.h <= b.y;
      expect(apart, id).toBe(true);
    }
  });
});
