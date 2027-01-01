// @vitest-environment happy-dom
// 붙박이 배치(2027-01-01 사용자 결정, 기본값): 오른쪽 패널은 단추로만 여닫고, 탭은 속성·테이블 목록·호스트 탭이다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { addWingTab, showWingTab } from '../../src/ui/index.js';
import { LABELS } from '../../src/ui/labels.js';
import { a0 } from '../support/area-schema.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const wing = (k: Kit) => k.root.querySelector<HTMLElement>('[data-erd-wing]') as HTMLElement;
const toggle = (k: Kit) =>
  k.part('toolbar').querySelector<HTMLElement>(`[aria-label="${LABELS.wing}"]`) as HTMLElement;
const tabs = (k: Kit) => [...wing(k).querySelectorAll('[role="tab"]')].map((t) => t.textContent);

describe('오른쪽 패널', () => {
  it('닫힌 채 시작하고 선택이 바뀌어도 그대로다. 단추가 여닫으며 aria-expanded를 맞춘다', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    expect(wing(k).hidden).toBe(true);
    toggle(k).click();
    expect([wing(k).hidden, toggle(k).getAttribute('aria-expanded')]).toEqual([false, 'true']);
    k.select([]);
    await k.frame();
    expect(wing(k).hidden).toBe(false);
    toggle(k).click();
    expect([wing(k).hidden, toggle(k).getAttribute('aria-expanded')]).toEqual([true, 'false']);
  });

  it('addWingTab: 탭과 툴바 단추를 더하고, 단추는 그 탭을 여닫는다. 떼면 둘 다 사라지고 속성 탭으로 돌아간다', () => {
    const k = kit();
    const content = document.createElement('div');
    const onShow = vi.fn();
    const remove = addWingTab(k.editor, { id: 'ai', title: 'AI', icon: 'spark', content, onShow });
    const button = [...k.part('toolbar').querySelectorAll('button')].find(
      (b) => b.textContent === 'AI',
    );
    expect(tabs(k)).toEqual([LABELS.wingProps, LABELS.wingTables, 'AI']);
    button?.click();
    expect([wing(k).hidden, content.hidden, onShow.mock.calls.length]).toEqual([false, false, 1]);
    button?.click();
    expect(wing(k).hidden).toBe(true);
    remove?.();
    expect(tabs(k)).toEqual([LABELS.wingProps, LABELS.wingTables]);
    expect(button?.isConnected).toBe(false);
    expect(showWingTab(k.editor, 'ai')).toBe(false);
    expect(wing(k).dataset.erdWing).toBe('props');
  });

  it('띄운 배치에는 패널이 없어 addWingTab은 null, showWingTab은 false다', () => {
    const k = kit({ ui: { arrangement: 'floating' } });
    const content = document.createElement('div');
    expect(addWingTab(k.editor, { id: 'ai', title: 'AI', content })).toBeNull();
    expect(showWingTab(k.editor, 'props')).toBe(false);
  });

  it('주제 영역 탭의 테이블 목록은 영역 안과 밖으로 나뉘고, 밖의 것을 골라 넣으면 명령 하나로 영역에 든다', async () => {
    const k = kit({ schema: a0() });
    const model = () => JSON.parse(k.editor.serialize('json')) as ReturnType<typeof a0>;
    const area = model().subjectAreas[0];
    if (!area) throw new Error('no area');
    k.editor.setView({ subjectAreaId: area.id });
    showWingTab(k.editor, 'tables');
    await k.frame();
    const outside = wing(k).querySelector<HTMLElement>('[data-erd-side="out"] [data-erd-row]');
    expect(wing(k).querySelector('[data-erd-side="in"]')).not.toBeNull();
    outside?.querySelector<HTMLElement>('[data-erd-box]')?.click();
    await k.frame();
    const before = k.calls.filter((c) => c.name === 'execute').length;
    const put = [...wing(k).querySelectorAll('button')].find((b) =>
      b.textContent?.includes(LABELS.listPut),
    );
    put?.click();
    expect(k.calls.filter((c) => c.name === 'execute')).toHaveLength(before + 1);
    expect(model().subjectAreas[0]?.tableIds).toHaveLength(area.tableIds.length + 1);
  });
});
