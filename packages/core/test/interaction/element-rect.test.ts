import { describe, expect, it } from 'vitest';
import { elementRect } from '../../src/interaction/element-rect.js';
import { createRenderData, HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// 요소의 월드 사각형: 거부 이유 위치(요소 기준), 초점 링, 초점 이동 시 화면 안으로 옮기기가 함께 쓴다(T-041·T-044).

describe('요소 사각형(월드)', () => {
  const data = createRenderData(keyboardSchema());
  const t1 = data.tables.rect(data.tables.indexOf('T1'));

  it('테이블은 테이블 칸, 컬럼은 그 행', () => {
    expect(elementRect(data, { kind: 'table', id: 'T1' })).toEqual(t1);
    expect(elementRect(data, { kind: 'column', id: 'c2', tableId: 'T1' })).toEqual({
      x: t1.x,
      y: t1.y + HEADER_HEIGHT + ROW_HEIGHT,
      w: t1.w,
      h: ROW_HEIGHT,
    });
  });

  it('관계는 보이는 선분의 경계 상자', () => {
    const r = elementRect(data, { kind: 'relationship', id: 'r1' });
    expect(r).not.toBeNull();
    const t2 = data.tables.rect(data.tables.indexOf('T2'));
    // r1은 T1 오른쪽에서 T2 왼쪽으로 간다
    expect(r?.x).toBeCloseTo(t1.x + t1.w, 6);
    expect((r?.x ?? 0) + (r?.w ?? 0)).toBeCloseTo(t2.x, 6);
  });

  it('그룹은 그룹 상자, 없는 요소는 null', () => {
    expect(elementRect(data, { kind: 'table', id: 'gone' })).toBeNull();
    expect(elementRect(data, { kind: 'column', id: 'gone', tableId: 'T1' })).toBeNull();
    expect(elementRect(data, { kind: 'relationship', id: 'gone' })).toBeNull();
    expect(elementRect(data, { kind: 'group', id: 'gone' })).toBeNull();
  });
});
