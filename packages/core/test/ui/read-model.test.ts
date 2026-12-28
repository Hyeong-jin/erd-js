// @vitest-environment happy-dom
// 부품이 모델을 읽는 비용: 읽을 때마다 문서 전체를 글로 바꾸면 큰 다이어그램에서 편집 하나가 몇 초씩 걸린다.
import { afterEach, describe, expect, it } from 'vitest';
import { pluginHost } from '../../src/editor/plugin-host.js';
import { readModel } from '../../src/ui/model.js';
import { mountKit, type Kit } from './kit.js';

let k: Kit;
afterEach(() => k.destroy());

describe('readModel', () => {
  it('저장소의 스키마를 복사하지 않고 돌려준다', () => {
    k = mountKit();
    expect(readModel(k.editor)).toBe(pluginHost(k.editor)?.getSchema());
  });

  it('컬럼을 더하고 부품이 다시 그려져도 문서를 글로 바꾸지 않는다', async () => {
    k = mountKit();
    k.select(['orders']);
    await k.frame();
    k.calls.length = 0;
    const add = [...k.root.querySelectorAll('button')].find((b) =>
      (b.getAttribute('aria-label') ?? b.textContent).includes('컬럼 추가'),
    );
    add?.click();
    await k.frame();
    expect(readModel(k.editor).tables.find((t) => t.id === 'orders')?.columns).toHaveLength(4);
    expect(k.calls.filter((c) => c.name === 'serialize')).toEqual([]);
  });
});
