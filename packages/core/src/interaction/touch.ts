// 터치 동작 (SPEC-ENGINE-001 T-036, design.md §6.2, REQ-ENG-012).
// 포인터 이벤트(pointerType 'touch')만 본다. 한 손가락: 화면 이동. 두 손가락: 두 점 사이 거리 비율로 확대(가운데 기준)와
// 가운데 이동. 세 손가락 이상, 길게 누르기, 두 번 누르기 같은 그 밖의 터치는 아무것도 하지 않는다(모델을 바꾸지 않는다).
// 순수 계산이다. 손가락이 늘거나 줄면 기준을 다시 잡아 화면이 튀지 않게 한다.

export type TouchOp =
  | { readonly type: 'pan'; readonly dx: number; readonly dy: number }
  /** 앞 가운데에서 (dx, dy)만큼 옮긴 뒤 새 가운데 (cx, cy) 기준으로 factor배 확대 */
  | {
      readonly type: 'zoom';
      readonly factor: number;
      readonly cx: number;
      readonly cy: number;
      readonly dx: number;
      readonly dy: number;
    };

export interface TouchTracker {
  /** 화면에 닿아 있는 손가락 수 */
  readonly active: number;
  down(id: number, x: number, y: number): void;
  /** 손가락 하나가 움직였다. 할 동작이 없으면 null */
  move(id: number, x: number, y: number): TouchOp | null;
  up(id: number): void;
  cancel(): void;
}

export function createTouchTracker(): TouchTracker {
  const points = new Map<number, { x: number; y: number }>();

  const pair = (): [{ x: number; y: number }, { x: number; y: number }] => {
    const [a, b] = [...points.values()];
    return [a as { x: number; y: number }, b as { x: number; y: number }];
  };

  return {
    get active() {
      return points.size;
    },
    down(id, x, y) {
      points.set(id, { x, y });
    },
    move(id, x, y) {
      const prev = points.get(id);
      if (!prev) return null;
      if (prev.x === x && prev.y === y) return null;
      if (points.size === 1) {
        points.set(id, { x, y });
        return { type: 'pan', dx: x - prev.x, dy: y - prev.y };
      }
      if (points.size !== 2) {
        points.set(id, { x, y });
        return null;
      }
      const [a0, b0] = pair();
      const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
      const m0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
      points.set(id, { x, y });
      const [a1, b1] = pair();
      const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
      const m1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
      return {
        type: 'zoom',
        factor: d0 > 0 && d1 > 0 ? d1 / d0 : 1,
        cx: m1.x,
        cy: m1.y,
        dx: m1.x - m0.x,
        dy: m1.y - m0.y,
      };
    },
    up(id) {
      points.delete(id);
    },
    cancel() {
      points.clear();
    },
  };
}
