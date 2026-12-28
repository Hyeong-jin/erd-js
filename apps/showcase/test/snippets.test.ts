// 코드 조각이 실제 데모 코드와 같은 공개 API를 부르는지 확인한다 (REQ-SITE-016, AC-SITE-014).
// 데모 함수의 소스(Function.prototype.toString)와 조각 글을 나란히 놓고 비교한다.
import { describe, expect, it } from 'vitest';
import { LANGS } from '../src/i18n/i18n';
import { ENGINE_DEMOS } from '../src/demos/engine-demos';
import { HOME_DEMO } from '../src/demos/home-demo';
import { UI_DEMOS } from '../src/demos/ui-demos';
import { FORMAT_DEMOS } from '../src/demos/format-demos';
import { DDL_DEMOS } from '../src/demos/ddl-demos';
import { REACT_DEMOS } from '../src/demos/react-demos';
import { MARKDOWN_DEMOS } from '../src/demos/markdown-demos';
import { TABLE_EDITING_DEMOS } from '../src/demos/table-editing-demos';
import { AI_COMMAND_DEMOS } from '../src/demos/ai-command-demos';
import { COLUMN_STYLE_DEMOS } from '../src/demos/column-style-demos';
import { TOOLBAR_SEARCH_DEMOS } from '../src/demos/toolbar-search-demos';
import { FIT_VIEW_DEMOS } from '../src/demos/fit-view-demos';
import { UI_OPTIONS_DEMOS } from '../src/demos/ui-options-demos';
import { RELATIONSHIP_DEMOS } from '../src/demos/relationships-demos';
import { MERMAID_DEMOS } from '../src/demos/mermaid-demos';
import { THEME_DEMOS } from '../src/demos/theme-demos';
import { PLUGINS_DEMOS } from '../src/demos/plugins-demos';
import type { Demo } from '../src/demos/demo';

/** 이름 앞머리를 붙여 데모 묶음을 펼친다 */
const prefixed = (prefix: string, demos: Record<string, Demo>): Record<string, Demo> =>
  Object.fromEntries(Object.entries(demos).map(([k, v]) => [`${prefix}.${k}`, v]));

const ALL: Record<string, Demo> = {
  home: HOME_DEMO,
  // SPEC-SITE-003 새 기능 페이지의 데모(REQ-DOC-014, AC-DOC-014 (1))
  ...prefixed('tableEditing', TABLE_EDITING_DEMOS),
  ...prefixed('columnStyle', COLUMN_STYLE_DEMOS),
  ...prefixed('toolbarSearch', TOOLBAR_SEARCH_DEMOS),
  ...prefixed('fitView', FIT_VIEW_DEMOS),
  ...prefixed('uiOptions', UI_OPTIONS_DEMOS),
  ...prefixed('relationships', RELATIONSHIP_DEMOS),
  ...prefixed('mermaid', MERMAID_DEMOS),
  // SPEC-PLUGIN-002 M6: 플러그인 페이지
  ...prefixed('plugins', PLUGINS_DEMOS),
  ...prefixed('aiCommand', AI_COMMAND_DEMOS),
  // M4 F-06: 다이어그램 편집기가 색 계획을 따르는 공용 데모(엔진 API 테마 블록에 조각)
  ...prefixed('theme', THEME_DEMOS),
  ...Object.fromEntries(Object.entries(ENGINE_DEMOS).map(([k, v]) => [`engine.${k}`, v])),
  ...Object.fromEntries(Object.entries(UI_DEMOS).map(([k, v]) => [`ui.${k}`, v])),
  ...Object.fromEntries(Object.entries(FORMAT_DEMOS).map(([k, v]) => [`formats.${k}`, v])),
  ...Object.fromEntries(Object.entries(DDL_DEMOS).map(([k, v]) => [`ddl.${k}`, v])),
  ...Object.fromEntries(Object.entries(REACT_DEMOS).map(([k, v]) => [`react.${k}`, v])),
  ...Object.fromEntries(Object.entries(MARKDOWN_DEMOS).map(([k, v]) => [`markdown.${k}`, v])),
};

/**
 * 변환기가 바꾼 모양을 원래 글로 되돌린다: 따옴표·공백, 그리고 vitest가 import 이름을 바꾼 꼴
 * `(0,__vite_ssr_import_0__.createErd)(` → `createErd(`
 */
const normalize = (code: string): string =>
  code
    .replace(/\(0,\s*__vite_ssr_import_\d+__\.(\w+)\)/g, '$1')
    .replace(/__vite_ssr_import_\d+__\.(\w+)/g, '$1')
    .replace(/"/g, "'")
    .replace(/\s+/g, ' ');
const snippetsOf = ({ snippet }: Demo): string[] =>
  typeof snippet === 'function' ? LANGS.map((lang) => snippet(lang)) : [snippet];
/** 객체에 대고 부르는 메서드 이름 */
const methods = (code: string): Set<string> =>
  new Set([...code.matchAll(/\.(\w+)\(/g)].map((m) => m[1] as string));

const PUBLIC_ENTRIES = new Set([
  '@erd-js/core',
  '@erd-js/core/model',
  '@erd-js/core/ui',
  '@erd-js/core/yaml',
  '@erd-js/core/dialects',
  '@erd-js/ddl',
  '@erd-js/react',
  '@erd-js/markdown',
  '@erd-js/markdown/markdown-it',
  '@erd-js/mermaid',
  // 플러그인 페이지(SPEC-PLUGIN-002 M6): core의 /plugins 진입점과 도메인 플러그인의 배포 파일(exports 없이 dist/를 배포)
  '@erd-js/core/plugins',
  '@erd-js/plugin-domain/dist/core.mjs',
  '@erd-js/plugin-domain/dist/web.mjs',
  '@erd-js/plugin-domain/dist/erd-plugin.json',
  // AI 명령창 3단계: 브라우저 쪽과 서버 쪽
  '@erd-js/ai/web',
  '@erd-js/ai/server',
  '@erd-js/ai/openai',
  // 연동 페이지가 보여 주는 peer 라이브러리
  'react',
  'markdown-it',
]);
const INTERNAL_NAMES = /layoutWorker|onInternals|Internal|__ERD|__erd|instrumentation/;

describe('code snippets match the running demo code', () => {
  for (const [name, demo] of Object.entries(ALL)) {
    const source = normalize(demo.run.toString());

    it(`${name}: every key call appears in the demo code and in the snippet`, () => {
      expect(demo.keyCalls.length).toBeGreaterThan(0);
      for (const call of demo.keyCalls) {
        expect(source, `demo code lacks ${call}`).toContain(call);
        for (const snippet of snippetsOf(demo)) {
          expect(normalize(snippet), `snippet lacks ${call}`).toContain(call);
        }
      }
    });

    it(`${name}: the demo calls no method the snippet does not show`, () => {
      for (const snippet of snippetsOf(demo)) {
        const shown = methods(normalize(snippet));
        for (const method of methods(source)) {
          expect(shown.has(method), `snippet hides .${method}()`).toBe(true);
        }
      }
    });

    it(`${name}: the snippet imports public entry points only`, () => {
      for (const snippet of snippetsOf(demo)) {
        for (const [, entry] of snippet.matchAll(/from '([^']+)'/g)) {
          expect(PUBLIC_ENTRIES.has(entry as string), entry).toBe(true);
        }
        expect(snippet).not.toMatch(INTERNAL_NAMES);
      }
    });
  }

  // JSX 속성은 변환 뒤 객체 속성(`schema: …`)이 되어 keyCalls로 맞출 수 없다. 제어·비제어를 가르는 속성만 따로 맞춘다
  it('the React snippets pass the same schema prop as the running component', () => {
    const controlled = normalize(REACT_DEMOS.controlled.run.toString());
    expect(controlled).toContain('schema: state.schema');
    expect(controlled).not.toContain('defaultSchema');
    expect(REACT_DEMOS.controlled.snippet).toContain('schema={state.schema}');
    expect(REACT_DEMOS.controlled.snippet).not.toContain('defaultSchema');

    const uncontrolled = normalize(REACT_DEMOS.uncontrolled.run.toString());
    expect(uncontrolled).toContain('defaultSchema: initial');
    expect(uncontrolled).not.toMatch(/\bschema:/);
    expect(REACT_DEMOS.uncontrolled.snippet).toContain('defaultSchema={initial}');
  });

  // 알림 조각이 보이는 테마 바꾸기도 데모 run 안에 있어야 조각 맞춤 시험이 그것을 잰다(REQ-DOC-014)
  it('the table-editing theme switch runs inside the demo and the snippet shows it', () => {
    const source = normalize(TABLE_EDITING_DEMOS.events.run.toString());
    for (const call of ['editor.getTheme()', 'editor.setTheme(']) {
      expect(source, `demo code lacks ${call}`).toContain(call);
      expect(normalize(TABLE_EDITING_DEMOS.events.snippet), `snippet lacks ${call}`).toContain(
        call,
      );
    }
  });

  // 페이지 정리가 부르는 release도 데모 run 안에 있어야 위 맞춤 시험이 조각에 보이는지 잰다(REQ-DOC-014).
  // 페이지가 정리에서 이 run을 부르는지는 test/mermaid-demo.test.ts (5)와 test/docs-pages.test.ts가 잰다
  it('the Mermaid demo releases the engine and the snippet shows it', () => {
    expect(MERMAID_DEMOS.release.keyCalls).toContain('editor.release()');
  });

  // M4 F-10: 나머지 새 기능 페이지도 정리의 release를 조각으로 보인다(쪽마다 같은 꼴, REQ-DOC-014)
  it('the other feature-page demos release the engine and the snippets show it (M4 F-10)', () => {
    const demos: Record<string, Record<string, Demo>> = {
      fitView: FIT_VIEW_DEMOS,
      uiOptions: UI_OPTIONS_DEMOS,
    };
    for (const [name, group] of Object.entries(demos)) {
      expect(group.release?.keyCalls, name).toEqual(['editor.release()']);
    }
  });

  it('the home snippet shows English labels only for the English site', () => {
    const snippet = HOME_DEMO.snippet as (lang: 'en' | 'ko') => string;
    expect(snippet('en')).toContain('labels');
    expect(snippet('ko')).not.toContain('labels');
  });
});
