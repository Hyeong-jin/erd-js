// React 시험 페이지의 브라우저 쪽(SPEC-UI-001 M5, AC-UI-013). 서버 HTML(#app)을 StrictMode로 하이드레이션하고
// window.erdReact로 시험이 쓸 조작·관찰 함수를 연다. 같은 소스를 React 18·19로 따로 묶는다(site.ts).
import type { ErdEditor as Editor, Schema } from '@erd-js/core';
import { StrictMode, createRef, version } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { App, SCHEMAS } from './app.js';
import type { ReactPageApi } from './page-api.js';

// 엔진이 만드는 WebGL 컨텍스트를 모두 기억한다: 살아 있는 컨텍스트 = 잃지 않은 것(release는 loseContext로 내놓는다)
const contexts: (WebGLRenderingContext | WebGL2RenderingContext)[] = [];
const getContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (
  this: HTMLCanvasElement,
  ...args: Parameters<typeof getContext>
) {
  const context = getContext.apply(this, args) as RenderingContext | null;
  if (
    context &&
    (args[0] === 'webgl2' || args[0] === 'webgl') &&
    !contexts.includes(context as WebGL2RenderingContext)
  ) {
    contexts.push(context as WebGL2RenderingContext);
  }
  return context;
} as typeof getContext;

const container = document.getElementById('app') as HTMLElement;
const editorRef = createRef<Editor>();
const causes: string[] = [];
const recoverable: string[] = [];
let setSchemaState: ((schema: Schema) => void) | null = null;

const element = () => (
  <StrictMode>
    <App
      editorRef={editorRef}
      onChange={(event) => causes.push(event.cause)}
      exposeSetSchema={(set) => {
        setSchemaState = set;
      }}
    />
  </StrictMode>
);

let root: Root | null = hydrateRoot(container, element(), {
  onRecoverableError: (error) => recoverable.push(String(error)),
});

const api: ReactPageApi = {
  version,
  serverHtml: container.innerHTML,
  recoverableErrors: () => [...recoverable],
  stats: () => {
    const parts: Record<string, number> = {};
    for (const el of document.querySelectorAll<HTMLElement>('[data-erd-part]')) {
      const name = el.dataset.erdPart ?? '';
      parts[name] = (parts[name] ?? 0) + 1;
    }
    return {
      canvases: document.querySelectorAll('canvas').length,
      contexts: contexts.length,
      liveContexts: contexts.filter((c) => !c.isContextLost()).length,
      parts,
      hasEditor: editorRef.current !== null,
    };
  },
  setSchema: (name) => {
    if (!setSchemaState) throw new Error('app is not mounted');
    setSchemaState(SCHEMAS[name]);
  },
  causes: () => [...causes],
  clearCauses: () => {
    causes.length = 0;
  },
  zoom: () => editorRef.current?.getViewport().zoom ?? null,
  memberNameType: () => {
    const info = editorRef.current?.getHoverInfo('member.name');
    return info?.kind === 'column' ? info.dataType : null;
  },
  serializedMemberNameType: () => {
    const json = editorRef.current?.serialize('json');
    if (!json) return null;
    const schema = JSON.parse(json) as Schema;
    return (
      schema.tables.find((t) => t.id === 'member')?.columns.find((c) => c.id === 'member.name')
        ?.dataType ?? null
    );
  },
  undo: () => editorRef.current?.undo() ?? null,
  unmount: () => {
    root?.unmount();
    root = null;
  },
  mount: () => {
    if (root) throw new Error('already mounted');
    root = createRoot(container);
    root.render(element());
  },
};

window.erdReact = api;
