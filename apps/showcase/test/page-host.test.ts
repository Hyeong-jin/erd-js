import { describe, expect, it, vi } from 'vitest';
import { createPageHost } from '../src/page-host';
import type { PageContext, PageModule } from '../src/page';

const context = (lang: 'en' | 'ko' = 'en'): PageContext => ({
  lang,
  t: (key) => `${lang}:${key}`,
  navigate: () => undefined,
});

/** 마운트·정리 호출 순서를 기록하는 시험용 페이지 */
const recordingPage = (name: string, log: string[]): PageModule => ({
  mount(container, ctx) {
    log.push(`mount ${name} ${ctx.lang}`);
    const p = document.createElement('p');
    p.textContent = name;
    container.append(p);
    return () => log.push(`cleanup ${name}`);
  },
});

describe('createPageHost (page module contract)', () => {
  it('mounts the loaded page into the container', async () => {
    const container = document.createElement('main');
    const log: string[] = [];
    const host = createPageHost(container, () => context());
    await host.show(async () => recordingPage('a', log));
    expect(log).toEqual(['mount a en']);
    expect(container.textContent).toBe('a');
  });

  it('always runs the previous cleanup and empties the container before mounting the next page', async () => {
    const container = document.createElement('main');
    const log: string[] = [];
    const host = createPageHost(container, () => context());
    await host.show(async () => recordingPage('a', log));
    await host.show(async () => recordingPage('b', log));
    expect(log).toEqual(['mount a en', 'cleanup a', 'mount b en']);
    expect(container.textContent).toBe('b');
  });

  it('remount() cleans up and mounts the same page again with a fresh context', async () => {
    const container = document.createElement('main');
    const log: string[] = [];
    let lang: 'en' | 'ko' = 'en';
    const host = createPageHost(container, () => context(lang));
    await host.show(async () => recordingPage('a', log));
    lang = 'ko';
    host.remount();
    expect(log).toEqual(['mount a en', 'cleanup a', 'mount a ko']);
    expect(container.textContent).toBe('a');
  });

  it('remount() before any page is shown does nothing', () => {
    const container = document.createElement('main');
    const host = createPageHost(container, () => context());
    expect(() => host.remount()).not.toThrow();
  });

  it('a slower, superseded load never mounts', async () => {
    const container = document.createElement('main');
    const log: string[] = [];
    const host = createPageHost(container, () => context());
    let releaseSlow: (page: PageModule) => void = () => undefined;
    const slow = host.show(
      () =>
        new Promise<PageModule>((resolve) => {
          releaseSlow = resolve;
        }),
    );
    await host.show(async () => recordingPage('fast', log));
    releaseSlow(recordingPage('slow', log));
    await slow;
    expect(log).toEqual(['mount fast en']);
    expect(container.textContent).toBe('fast');
  });

  it('a throwing cleanup does not block the next page', async () => {
    const container = document.createElement('main');
    const log: string[] = [];
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const host = createPageHost(container, () => context());
    await host.show(async () => ({
      mount: () => () => {
        throw new Error('boom');
      },
    }));
    await host.show(async () => recordingPage('b', log));
    expect(log).toEqual(['mount b en']);
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });

  it('dispose() runs the current cleanup once and ignores later loads', async () => {
    const container = document.createElement('main');
    const log: string[] = [];
    const host = createPageHost(container, () => context());
    await host.show(async () => recordingPage('a', log));
    host.dispose();
    host.dispose();
    await host.show(async () => recordingPage('b', log));
    host.remount();
    expect(log).toEqual(['mount a en', 'cleanup a']);
    expect(container.childElementCount).toBe(0);
  });
});
