// 저장된 자리는 그대로 (SPEC-LAYOUT-001 AC-LAY-011 core 쪽, REQ-LAY-011, REQ-CORE-012).
// `erd layout` 쪽(출력이 입력과 바이트까지 같음)은 M5의 CLI 시험이 본다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseErd } from '../../src/formats/erd/parse.js';
import { serializeErd } from '../../src/formats/erd/serialize.js';
import { applyAutoLayout } from '../../src/layout/index.js';
import { createStore } from '../../src/model/index.js';
import type { ChangeEvent } from '../../src/model/index.js';

const TABLES = [
  'customer',
  'address',
  'category',
  'product',
  'orders',
  'order_item',
  'payment',
  'shipment',
];

/** t1-order 픽스처에 모든 테이블 `@pos`와 영역 소속 `@apos`를 붙인 사본(소수 자리 하나 섞음) */
function placedText(): string {
  const base = readFileSync(new URL('./fixtures/aspect/t1-order.erd', import.meta.url), 'utf8');
  const pos = TABLES.map(
    (id, i) => `@pos ${id} ${60 + 360 * (i % 4)} ${80 + 300 * Math.floor(i / 4)}`,
  );
  const apos = TABLES.map(
    (id, i) => `@apos order_area ${id} ${40 + 340 * (i % 3)} ${60.5 + 280 * Math.floor(i / 3)}`,
  );
  return `${base}${[...pos, ...apos].join('\n')}\n`;
}

describe('저장된 자리는 그대로 (AC-LAY-011)', () => {
  it('모든 자리가 있는 문서는 applyAutoLayout 뒤 직렬화가 같고 변경 이벤트·실행 취소가 0개다', () => {
    const { schema, errors } = parseErd(placedText());
    expect(errors).toEqual([]);
    expect(schema.subjectAreas[0]?.positions?.['address']).toEqual({ x: 380, y: 60.5 });
    const canonical = serializeErd(schema);
    const store = createStore(schema);
    const events: ChangeEvent[] = [];
    store.subscribe((event) => events.push(event));
    const outcome = applyAutoLayout(store);
    expect(outcome).toEqual({ applied: [], result: null });
    expect(serializeErd(store.getSchema())).toBe(canonical);
    expect(events).toEqual([]);
    expect(store.canUndo()).toBe(false);
  });
});
