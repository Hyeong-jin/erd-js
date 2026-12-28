// React (REQ-SITE-009, AC-SITE-009): @erd-js/react의 ErdEditor를 제어 모드와 비제어 모드로 나란히 보인다.
// 데모 칸마다 React 루트를 하나씩 만들고 정리 함수에서 내린다. ErdEditor는 내려갈 때 엔진을 해제한다(살아 있는 엔진은 이 페이지에 두 개).
// React는 이 페이지 안에서만 쓴다. 사이트 뼈대(라우터·레이아웃)는 React에 기대지 않는다.
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createDemoBlock } from '../components/demo-block';
import { createPageHead } from '../components/page-head';
import { REACT_DEMOS, type ReactDemoProps } from '../demos/react-demos';
import { loadSampleSchema } from '../demos/sample-schema';
import type { PageModule } from '../page';

const reactPage: PageModule = {
  mount(container, { t, lang }) {
    const props: ReactDemoProps = { initial: loadSampleSchema(lang), t };
    const scope = createViewerScope();
    const snippet = (code: string) =>
      createCodeSnippet({ code, caption: 'TSX', language: 'tsx', t, scope });
    const controlledHost = document.createElement('div');
    const uncontrolledHost = document.createElement('div');

    const hint = document.createElement('p');
    hint.className = 'demo-hint react-hint';
    hint.textContent = t('react.hint');

    const grid = document.createElement('div');
    grid.className = 'react-grid';
    grid.append(
      createDemoBlock({
        id: 'react-controlled',
        title: t('react.controlled.title'),
        description: t('react.controlled.description'),
        body: [controlledHost],
        snippet: snippet(REACT_DEMOS.controlled.snippet),
      }),
      createDemoBlock({
        id: 'react-uncontrolled',
        title: t('react.uncontrolled.title'),
        description: t('react.uncontrolled.description'),
        body: [uncontrolledHost],
        snippet: snippet(REACT_DEMOS.uncontrolled.snippet),
      }),
    );

    container.append(
      createPageHead({
        title: t('page.react.title'),
        description: t('page.react.description'),
      }),
      hint,
      grid,
    );

    const roots = [createRoot(controlledHost), createRoot(uncontrolledHost)] as const;
    // 마운트를 동기로 끝낸다: 정리 함수가 언제 불려도 그릴 일이 남아 있지 않다(page.ts 계약)
    flushSync(() => {
      roots[0].render(createElement(REACT_DEMOS.controlled.run, props));
      roots[1].render(createElement(REACT_DEMOS.uncontrolled.run, props));
    });
    return () => {
      scope.destroyAll();
      for (const root of roots) root.unmount();
    };
  },
};

export default reactPage;
