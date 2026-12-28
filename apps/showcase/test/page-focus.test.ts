// 페이지를 옮긴 뒤 초점 자리: 새 페이지의 제목(h1). 제목이 없으면 본문(main). 화면 낭독기가 새 페이지 이름부터 읽는다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { focusHashTarget, focusPageStart } from '../src/page-focus';

const mainWith = (html: string): HTMLElement => {
  const main = document.createElement('main');
  main.tabIndex = -1;
  main.innerHTML = html;
  document.body.append(main);
  return main;
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('focus after a page change', () => {
  it('focuses the first h1 of the page and makes it programmatically focusable', () => {
    const main = mainWith('<header><h1>Engine API</h1></header><h2>Other</h2><h1>Second</h1>');
    const target = focusPageStart(main);
    const h1 = main.querySelector('h1') as HTMLElement;
    expect(target).toBe(h1);
    expect(document.activeElement).toBe(h1);
    expect(h1.getAttribute('tabindex')).toBe('-1');
  });

  it('keeps an existing tabindex on the heading', () => {
    const main = mainWith('<h1 tabindex="0">Title</h1>');
    focusPageStart(main);
    expect(main.querySelector('h1')?.getAttribute('tabindex')).toBe('0');
  });

  it('falls back to the main region when the page has no h1', () => {
    const main = mainWith('<p>Loading</p>');
    expect(focusPageStart(main)).toBe(main);
    expect(document.activeElement).toBe(main);
  });
});

describe('an address that names a part of the page', () => {
  it('scrolls to that part and focuses it', () => {
    const main = mainWith('<h1>Guide</h1><section id="groups"><h2>Groups</h2></section>');
    const section = main.querySelector('section') as HTMLElement;
    const scroll = vi.spyOn(section, 'scrollIntoView').mockImplementation(() => undefined);
    expect(focusHashTarget(main, '#groups')).toBe(section);
    expect(scroll).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(section);
  });

  it('does nothing without a hash or without such a part', () => {
    const main = mainWith('<h1>Playground</h1>');
    expect(focusHashTarget(main, '')).toBeNull();
    expect(focusHashTarget(main, '#')).toBeNull();
    expect(focusHashTarget(main, '#style')).toBeNull();
    expect(document.activeElement).toBe(document.body);
  });
});
