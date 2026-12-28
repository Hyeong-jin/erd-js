// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import * as web from '../src/web.js';

// AC-PLG2-021 CSS 접두어(SPEC-PLUGIN-002 plan.md §I "우리 플러그인 클래스 접두어 erd-p-domain-"). ui.style에 넘기는 글의 클래스 선택자와
// 패널·섹션이 만드는 요소의 class가 모두 erd-p-domain-로 시작한다. 색은 내장 토큰 CSS 변수(var(--erd-…))만 쓴다

/** ui 함수를 기록만 하는 가짜 web context */
function fakeContext() {
  const styles: string[] = [];
  const renders: ((el: HTMLElement) => void)[] = [];
  const context = {
    pluginId: '@erd-js/plugin-domain',
    locale: 'ko',
    logicalTypes: ['INTEGER', 'DECIMAL'],
    exports: {},
    schema: () => ({ tables: [{ columns: [{ id: 'c1', dataType: 'INTEGER', nullable: true }] }] }),
    find: () => ({ kind: 'column', column: { id: 'c1', dataType: 'INTEGER', nullable: true } }),
    data: {
      get: () => ({
        ok: true,
        readOnly: false,
        value: {
          domains: [
            { id: 'd1', name: 'n', physicalName: 'n', logicalType: 'INTEGER', nullable: true },
          ],
        },
      }),
      set: () => undefined,
    },
    execute: () => undefined,
    on: () => () => undefined,
    ui: {
      panel(def: { render(el: HTMLElement): unknown }) {
        renders.push((el) => def.render(el));
        return { focus: () => false };
      },
      section(def: { render(el: HTMLElement, t: { kind: string; id: string }): unknown }) {
        renders.push((el) => def.render(el, { kind: 'column', id: 'c1' }));
      },
      command: () => undefined,
      decorate: () => undefined,
      dialog: () => Promise.resolve('cancel'),
      toast: () => undefined,
      style: (css: string) => void styles.push(css),
    },
  };
  return { context, styles, renders };
}

describe('AC-PLG2-021 CSS 접두어', () => {
  it('ui.style 글의 클래스 선택자는 모두 .erd-p-domain-로 시작하고 색은 var(--erd-…)', () => {
    const { context, styles } = fakeContext();
    web.attach(context as unknown as Parameters<typeof web.attach>[0]);
    expect(styles).toHaveLength(1);
    const css = styles[0] as string;
    // 선언 블록({…})을 지우고 선택자만 본다
    const selectors = css.replace(/\{[^}]*\}/g, ' ');
    const classes = [...selectors.matchAll(/\.([a-zA-Z_-][\w-]*)/g)].map((m) => m[1]);
    expect(classes.length).toBeGreaterThan(0);
    for (const name of classes) expect(name).toMatch(/^erd-p-domain-/);
    const colors = [...css.matchAll(/color:([^;}]+)/g)].map((m) => m[1]?.trim());
    for (const value of colors) expect(value).toMatch(/^var\(--erd-[a-z-]+\)$/);
  });

  it('패널·섹션이 만든 요소의 class도 모두 erd-p-domain- 접두어', () => {
    const { context, renders } = fakeContext();
    web.attach(context as unknown as Parameters<typeof web.attach>[0]);
    const host = document.createElement('div');
    for (const render of renders) {
      const el = document.createElement('section');
      host.appendChild(el);
      render(el);
    }
    const names = [...host.querySelectorAll('[class]')].flatMap((n) => [...n.classList]);
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(name).toMatch(/^erd-p-domain-/);
  });
});
