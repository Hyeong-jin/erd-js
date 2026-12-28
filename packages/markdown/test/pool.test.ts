// 엔진 풀 상태 기계 시험 (SPEC-UI-001 M2, design.md §6.2 전이표, D-10, REQ-UI-015·016, 결정 O8).
// DOM 없이 가짜 드라이버(부착·분리·덮개 기록)와 손으로 돌리는 타이머로 전이와 상한 판정만 본다.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_ENGINES,
  DEFAULT_RESTORE_TIMEOUT_MS,
  createEnginePool,
  type PoolTimers,
} from '../src/pool.js';

interface Harness {
  readonly log: string[];
  /** attach가 false(WebGL2 미지원)를 돌려줄 블록 */
  readonly unsupported: Set<string>;
  /** attach 순간마다 잰 엔진 수(상한 초과 감시) */
  readonly countsAtAttach: number[];
  readonly timers: ManualTimers;
}

class ManualTimers implements PoolTimers {
  private next = 1;
  readonly pending = new Map<number, { fn: () => void; at: number }>();
  now = 0;
  set(fn: () => void, ms: number): unknown {
    const id = this.next++;
    this.pending.set(id, { fn, at: this.now + ms });
    return id;
  }
  clear(handle: unknown): void {
    this.pending.delete(handle as number);
  }
  advance(ms: number): void {
    this.now += ms;
    for (const [id, t] of [...this.pending]) {
      if (t.at <= this.now) {
        this.pending.delete(id);
        t.fn();
      }
    }
  }
}

function setup(maxEngines?: number, restoreTimeoutMs?: number) {
  const h: Harness = {
    log: [],
    unsupported: new Set(),
    countsAtAttach: [],
    timers: new ManualTimers(),
  };
  const pool = createEnginePool<string>({
    ...(maxEngines === undefined ? {} : { maxEngines }),
    ...(restoreTimeoutMs === undefined ? {} : { restoreTimeoutMs }),
    timers: h.timers,
    driver: {
      attach: (b) => {
        h.countsAtAttach.push(pool.engineCount());
        h.log.push(`attach ${b}`);
        return !h.unsupported.has(b);
      },
      detach: (b) => h.log.push(`detach ${b}`),
      cover: (b) => h.log.push(`cover ${b}`),
      uncover: (b) => h.log.push(`uncover ${b}`),
    },
  });
  return { pool, h };
}

/** 블록 이름 → 화면 가운데까지 거리 */
const by =
  (d: Record<string, number>) =>
  (b: string): number =>
    d[b] ?? 1e9;

describe('기본값', () => {
  it('동시 엔진 상한 6, 복원 대기 시간 상한 5초(design.md §6.2, §6.3)', () => {
    expect(DEFAULT_MAX_ENGINES).toBe(6);
    expect(DEFAULT_RESTORE_TIMEOUT_MS).toBe(5000);
  });
});

describe('pending → attached, 상한 순위 (REQ-UI-015)', () => {
  it('보이는 블록 8개, 기본 상한 6이면 화면 가운데에 가까운 6개만 엔진을 붙인다', () => {
    const { pool, h } = setup();
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    const d: Record<string, number> = { a: 70, b: 10, c: 60, d: 20, e: 80, f: 30, g: 50, h: 40 };
    for (const n of names) {
      pool.add(n);
      pool.setVisible(n, true);
    }
    expect(pool.rank(by(d))).toBe(false);
    expect(pool.engineCount()).toBe(6);
    expect(names.filter((n) => pool.state(n) === 'attached').sort()).toEqual(
      ['b', 'c', 'd', 'f', 'g', 'h'].sort(),
    );
    expect(pool.state('a')).toBe('pending');
    expect(pool.state('e')).toBe('pending');
    expect(h.log).toEqual(['attach b', 'attach d', 'attach f', 'attach h', 'attach g', 'attach c']);
  });

  it('보이지 않는 블록은 붙이지 않는다', () => {
    const { pool, h } = setup();
    pool.add('a');
    pool.rank(by({ a: 0 }));
    expect(pool.state('a')).toBe('pending');
    expect(h.log).toEqual([]);
  });

  it('maxAttach만큼만 붙이고 남은 부착이 있으면 true를 돌려준다(한 프레임에 하나, design.md §10)', () => {
    const { pool, h } = setup(3);
    for (const n of ['a', 'b', 'c']) {
      pool.add(n);
      pool.setVisible(n, true);
    }
    const d = by({ a: 1, b: 2, c: 3 });
    expect(pool.rank(d, 1)).toBe(true);
    expect(h.log).toEqual(['attach a']);
    expect(pool.rank(d, 1)).toBe(true);
    expect(pool.rank(d, 1)).toBe(false);
    expect(h.log).toEqual(['attach a', 'attach b', 'attach c']);
  });

  it('붙어 있는 블록이 상한 순위 밖으로 밀리면 떼고, 떼기를 모두 마친 뒤 붙인다(어느 순간에도 상한 이하)', () => {
    const { pool, h } = setup(2);
    for (const n of ['a', 'b', 'c', 'd']) {
      pool.add(n);
      pool.setVisible(n, true);
    }
    pool.rank(by({ a: 1, b: 2, c: 3, d: 4 }));
    h.log.length = 0;
    pool.rank(by({ a: 4, b: 3, c: 1, d: 2 }));
    expect(h.log).toEqual(['detach a', 'detach b', 'attach c', 'attach d']);
    expect(Math.max(...h.countsAtAttach)).toBeLessThan(2);
    expect(pool.engineCount()).toBe(2);
    expect(pool.state('a')).toBe('detached');
  });

  it('화면 밖으로 나간 붙은 블록은 떼고, 다시 보이고 상한 순위 안이면 새 엔진을 붙인다', () => {
    const { pool, h } = setup();
    pool.add('a');
    pool.setVisible('a', true);
    pool.rank(by({ a: 0 }));
    pool.setVisible('a', false);
    pool.rank(by({ a: 0 }));
    expect(pool.state('a')).toBe('detached');
    pool.setVisible('a', true);
    pool.rank(by({ a: 0 }));
    expect(pool.state('a')).toBe('attached');
    expect(h.log).toEqual(['attach a', 'detach a', 'attach a']);
  });
});

describe('컨텍스트 손실과 복원 대기 (REQ-UI-016, D-10)', () => {
  function attachedPool(maxEngines?: number) {
    const s = setup(maxEngines);
    for (const n of ['a', 'b']) {
      s.pool.add(n);
      s.pool.setVisible(n, true);
    }
    s.pool.rank(by({ a: 1, b: 2 }));
    s.h.log.length = 0;
    return s;
  }

  it('attached → 손실 알림 → restoring: 엔진을 떼지 않고 덮개를 건다. 복원 대기 블록도 엔진 수에 센다', () => {
    const { pool, h } = attachedPool();
    pool.contextLost('a');
    expect(pool.state('a')).toBe('restoring');
    expect(h.log).toEqual(['cover a']);
    expect(pool.engineCount()).toBe(2);
  });

  it('restoring → 복원 알림 → attached: 덮개를 걷고 대기 타이머를 지운다', () => {
    const { pool, h } = attachedPool();
    pool.contextLost('a');
    pool.contextRestored('a');
    expect(pool.state('a')).toBe('attached');
    expect(h.log).toEqual(['cover a', 'uncover a']);
    h.timers.advance(10_000);
    expect(pool.state('a')).toBe('attached');
  });

  it('restoring 블록이 화면 밖으로 나가면 떼고, 다시 보이면 새 엔진을 붙인다', () => {
    const { pool, h } = attachedPool();
    pool.contextLost('a');
    pool.setVisible('a', false);
    pool.rank(by({ a: 1, b: 2 }));
    expect(pool.state('a')).toBe('detached');
    expect(h.timers.pending.size).toBe(0);
    pool.setVisible('a', true);
    pool.rank(by({ a: 1, b: 2 }));
    expect(pool.state('a')).toBe('attached');
    expect(h.log).toEqual(['cover a', 'detach a', 'attach a']);
  });

  it('restoring 블록이 상한 순위 밖으로 밀리면 떼고 그 자리에 다른 블록이 붙는다(상한 계산에 들어간다)', () => {
    const { pool, h } = attachedPool(2);
    pool.add('c');
    pool.setVisible('c', true);
    pool.contextLost('a');
    pool.rank(by({ a: 9, b: 1, c: 2 }));
    expect(pool.state('a')).toBe('detached');
    expect(pool.state('c')).toBe('attached');
    expect(h.log).toEqual(['cover a', 'detach a', 'attach c']);
  });

  it('복원 대기 시간 상한을 넘으면 떼고(시간 초과 표시), 화면에 계속 있는 동안 다시 붙이지 않으며 그 자리를 차지한다', () => {
    const { pool, h } = attachedPool(2);
    pool.add('c');
    pool.setVisible('c', true);
    pool.contextLost('a');
    h.timers.advance(DEFAULT_RESTORE_TIMEOUT_MS - 1);
    expect(pool.state('a')).toBe('restoring');
    h.timers.advance(1);
    expect(pool.state('a')).toBe('detached');
    expect(pool.timedOut('a')).toBe(true);
    // 보이는 동안 순위를 다시 세워도 a는 붙지 않고, a 뒤 순위의 c도 앞으로 당겨 붙지 않는다
    pool.rank(by({ a: 1, b: 2, c: 3 }));
    expect(pool.state('a')).toBe('detached');
    expect(pool.state('c')).toBe('pending');
    expect(pool.engineCount()).toBe(1);
    // 화면 밖으로 나가면 표시를 지우고, 다시 들어오면 붙는다
    pool.setVisible('a', false);
    expect(pool.timedOut('a')).toBe(false);
    pool.rank(by({ a: 1, b: 2, c: 3 }));
    expect(pool.state('c')).toBe('attached');
    pool.setVisible('a', true);
    pool.rank(by({ a: 1, b: 2, c: 3 }));
    expect(pool.state('a')).toBe('attached');
    expect(pool.state('c')).toBe('detached');
    expect(h.log).toEqual(['cover a', 'detach a', 'attach c', 'detach c', 'attach a']);
  });

  it('복원 대기 시간 상한은 옵션으로 바꿀 수 있다', () => {
    const { pool, h } = setup(undefined, 200);
    pool.add('a');
    pool.setVisible('a', true);
    pool.rank(by({ a: 0 }));
    pool.contextLost('a');
    h.timers.advance(200);
    expect(pool.state('a')).toBe('detached');
  });

  it('붙어 있지 않은 블록의 손실 알림·복원 대기가 아닌 블록의 복원 알림은 무시한다', () => {
    const { pool, h } = attachedPool();
    pool.add('z');
    pool.contextLost('z');
    pool.contextRestored('b');
    pool.contextLost('a');
    pool.contextLost('a');
    expect(pool.state('z')).toBe('pending');
    expect(pool.state('b')).toBe('attached');
    expect(h.log).toEqual(['cover a']);
    expect(h.timers.pending.size).toBe(1);
  });
});

describe('WebGL2 미지원 블록 (결정 O8)', () => {
  it('부착이 미지원으로 끝나면 unsupported가 되고 상한 계산에서 빠져 다음 순위 블록이 같은 순위 갱신에서 붙는다', () => {
    const { pool, h } = setup(2);
    h.unsupported.add('a');
    for (const n of ['a', 'b', 'c']) {
      pool.add(n);
      pool.setVisible(n, true);
    }
    pool.rank(by({ a: 1, b: 2, c: 3 }));
    expect(pool.state('a')).toBe('unsupported');
    expect(pool.state('b')).toBe('attached');
    expect(pool.state('c')).toBe('attached');
    expect(pool.engineCount()).toBe(2);
    // 다시 순위를 세워도 다시 시도하지 않는다. 손실 알림도 오지 않는다고 보고 무시한다
    pool.rank(by({ a: 1, b: 2, c: 3 }));
    pool.contextLost('a');
    expect(h.log).toEqual(['attach a', 'attach b', 'attach c']);
    expect(pool.state('a')).toBe('unsupported');
  });

  it('maxAttach 한도 안에서 미지원 블록도 부착 시도 하나로 센다', () => {
    const { pool, h } = setup(2);
    h.unsupported.add('a');
    for (const n of ['a', 'b']) {
      pool.add(n);
      pool.setVisible(n, true);
    }
    expect(pool.rank(by({ a: 1, b: 2 }), 1)).toBe(true);
    expect(pool.rank(by({ a: 1, b: 2 }), 1)).toBe(false);
    expect(h.log).toEqual(['attach a', 'attach b']);
  });
});

describe('정리', () => {
  it('delete는 블록의 대기 타이머를 지우고 이후 알림을 무시한다. dispose는 모든 타이머를 지운다', () => {
    const { pool, h } = setup();
    for (const n of ['a', 'b']) {
      pool.add(n);
      pool.setVisible(n, true);
    }
    pool.rank(by({ a: 1, b: 2 }));
    pool.contextLost('a');
    pool.contextLost('b');
    pool.delete('a');
    expect(pool.state('a')).toBeUndefined();
    expect(h.timers.pending.size).toBe(1);
    pool.dispose();
    expect(h.timers.pending.size).toBe(0);
    pool.add('a');
    pool.setVisible('a', true);
    expect(pool.rank(by({ a: 1 }))).toBe(false);
    expect(pool.state('a')).toBeUndefined();
  });

  it('같은 블록을 두 번 더해도 하나로 다루고, 모르는 블록은 상태가 없다', () => {
    const { pool } = setup();
    pool.add('a');
    pool.add('a');
    pool.setVisible('a', true);
    pool.setVisible('zz', true);
    pool.rank(by({ a: 1 }));
    expect(pool.engineCount()).toBe(1);
    expect(pool.state('zz')).toBeUndefined();
    expect(pool.timedOut('zz')).toBe(false);
  });
});
