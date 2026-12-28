// SPEC-UI-001 M5 — 서버 렌더링(REQ-UI-013 "renders a sized empty placeholder on the server", AC-UI-013 서버 HTML 조건).
// DOM이 없는 Node 환경에서 import하고 renderToString으로 그린다. 엔진(createErd)은 부르지 않아야 한다.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { makeSchema } from './fixtures.js';

const created = vi.hoisted(() => ({ count: 0 }));

vi.mock('@erd-js/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@erd-js/core')>();
  return {
    ...core,
    createErd: (...args: Parameters<typeof core.createErd>) => {
      created.count += 1;
      return core.createErd(...args);
    },
  };
});

describe('ErdEditor 서버 렌더링 (Node, DOM 없음)', () => {
  it('Node에는 window·document가 없다(시험 환경 확인)', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('import만으로 DOM에 닿지 않고 ErdEditor 함수를 내보낸다', async () => {
    const mod = await import('../src/index.js');
    expect(mod.ErdEditor).toBeDefined();
  });

  it('지정한 크기의 빈 div 하나만 그리고 엔진을 만들지 않는다', async () => {
    const { ErdEditor } = await import('../src/index.js');
    const html = renderToString(
      createElement(ErdEditor, { width: 800, height: 600, defaultSchema: makeSchema() }),
    );
    expect(html).toBe('<div style="width:800px;height:600px"></div>');
    expect(created.count).toBe(0);
  });

  it('문자열 크기·style·className도 그 div에만 적용한다(schema·ui·엔진 옵션은 HTML에 나오지 않는다)', async () => {
    const { ErdEditor } = await import('../src/index.js');
    const html = renderToString(
      createElement(ErdEditor, {
        width: '100%',
        height: '50vh',
        className: 'erd-host',
        style: { border: '1px solid red' },
        schema: makeSchema(),
        theme: 'dark',
        readOnly: true,
        ui: () => () => undefined,
      }),
    );
    expect(html).toBe(
      '<div class="erd-host" style="width:100%;height:50vh;border:1px solid red"></div>',
    );
    expect(created.count).toBe(0);
  });
});
