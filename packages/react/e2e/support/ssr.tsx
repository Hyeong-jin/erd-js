// React 시험 페이지의 서버 렌더(SPEC-UI-001 M5, AC-UI-013 "서버에서 ErdEditor를 렌더링"). site.ts가 버전별로 Node용으로 묶어 부른다.
// react-dom/server.browser를 쓴다(18·19 모두 있고, Node 내장 모듈 없이 묶인다).
import { renderToString } from 'react-dom/server.browser';
import { App } from './app.js';

export function renderApp(): string {
  return renderToString(<App />);
}
