import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/index.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { smallSchema } from '../support/render-schema.js';

// 테이블 색 고르기(속성 패널·메뉴)가 낸 updateTable 색이 그 즉시 캔버스 머리색 칸에 들어가는지 본다.
describe('테이블 색 → 머리색 칸', () => {
  it('색을 넣으면 그 테이블 머리색이 바뀌고, 지우면 테마 머리색으로 돌아간다', () => {
    const store = createStore(smallSchema);
    const rd = createRenderData(store.getSchema());
    syncStore(store, rd, () => {});
    const i = rd.tables.indexOf('member');
    const themed = rd.tables.color.array[i];
    store.execute({ type: 'updateTable', tableId: 'member', set: { color: '#C0453A' } });
    expect(rd.tables.color.array[i]).toBe(0xc0453a);
    store.execute({ type: 'updateTable', tableId: 'member', set: { color: undefined } });
    expect(rd.tables.color.array[i]).toBe(themed);
  });
});
