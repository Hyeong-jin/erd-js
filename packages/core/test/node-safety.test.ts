import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  collectModuleGraph,
  DOM_GLOBALS,
  ENGINE_DOM_GLOBALS,
  scanTopLevelReferences,
} from './support/top-level-globals.js';

// AC-CORE-024 정적 검사: 진입점 소스에서 window, document, navigator를 모듈 최상위에서 참조하는 곳은 0곳이다.
// "모듈 최상위" = import할 때 바로 실행되는 코드. 함수 몸체, 화살표 함수, 메서드, 인스턴스 필드 초기값은
// 호출할 때 실행되므로 넣지 않는다. 타입 위치와 ambient 선언(declare)은 실행되지 않으므로 넣지 않는다.

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const srcDir = join(packageDir, 'src');
// 배치 워커 진입점(M7b T-063)은 어느 진입점도 import하지 않고 new URL로만 가리키는 별도 청크라 여기에 따로 넣는다
const ENTRY_FILES = [
  'index.ts',
  'model/index.ts',
  'yaml/index.ts',
  'layout/index.ts',
  'render/layout-worker-entry.ts',
  // SPEC-UI-001 M1: 내장 UI 진입점(./ui). 엔진 진입점이 import하지 않으므로 따로 넣는다(REQ-UI-002, REQ-UI-025)
  'ui/index.ts',
  // SPEC-DB-001 M1: 대응표 진입점(./dialects). M3 전에는 엔진 진입점이 import하지 않으므로 따로 넣는다(REQ-CORE-024)
  'dialects/index.ts',
  // SPEC-PLUGIN-001 M1: 플러그인 런타임 진입점(./plugins). 루트·/model·/ui가 import하지 않으므로 따로 넣는다(REQ-CORE-024).
  // M4부터 runtime.ts가 loader·checks·attach(→ context·clipboard)를 import하므로 이 진입점 하나로 모두 닿는다
  'plugins/index.ts',
  // PNG 만들기 진입점(./image): 내장 UI가 누를 때만 싣는다
  'image/index.ts',
].map((p) => join(srcDir, p));

function scan(text: string): string[] {
  return scanTopLevelReferences('sample.ts', text, DOM_GLOBALS).map((v) => `${v.line}:${v.name}`);
}

function listSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listSourceFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('AC-CORE-024 정적 검사 도구', () => {
  it('검사 대상 이름은 window, document, navigator 세 개다', () => {
    expect([...DOM_GLOBALS]).toEqual(['window', 'document', 'navigator']);
  });

  it.each([
    ['최상위 변수 초기값', 'const w = window;', ['1:window']],
    ['최상위 typeof 검사', "if (typeof navigator !== 'undefined') {}", ['1:navigator']],
    ['globalThis 속성 접근', 'const d = globalThis.document;', ['1:document']],
    ['정적 클래스 필드', 'class A {\n  static x = document;\n}', ['2:document']],
    ['정적 초기화 블록', 'class A {\n  static {\n    void window;\n  }\n}', ['3:window']],
    ['계산된 메서드 이름', 'class A {\n  [navigator.userAgent]() {}\n}', ['2:navigator']],
    ['함수 기본값을 바로 호출', '(function (d = document) { return d; })();', ['1:document']],
  ])('최상위 참조를 찾는다: %s', (_label, text, expected) => {
    expect(scan(text)).toEqual(expected);
  });

  it.each([
    ['함수 몸체', 'export function f() { return window.innerWidth; }'],
    ['화살표 함수', 'export const f = () => document.body;'],
    ['메서드와 인스턴스 필드', 'class A {\n  x = document;\n  m() { return navigator; }\n}'],
    ['다른 객체의 속성 이름', 'const o = { window: 1 };\nconst v = o.window;'],
    ['문자열과 주석', "// window\nconst s = 'document';"],
    ['타입 위치', 'type T = typeof window;\nlet n: Navigator | undefined;'],
    ['ambient 선언', 'declare const window: unknown;'],
  ])('실행 시점이 import가 아닌 곳은 세지 않는다: %s', (_label, text) => {
    expect(scan(text)).toEqual([]);
  });

  it('상대 경로 import를 따라 진입점의 모듈 그래프를 모은다 (.js 확장자 → .ts 소스)', () => {
    const graph = collectModuleGraph(ENTRY_FILES).map((p) => relative(srcDir, p));
    expect(graph).toEqual(expect.arrayContaining(['yaml/index.ts', 'clipboard/paste.ts']));
    expect(graph).toEqual(expect.arrayContaining(['layout/layout.ts', 'formats/erd/parse.ts']));
  });
});

describe('AC-CORE-024 진입점 소스 정적 검사 (., /model, /yaml, /layout, 배치 워커)', () => {
  it('src의 모든 소스 파일이 진입점(네 서브패스와 배치 워커) 중 하나에서 닿는다 (검사에서 빠지는 파일이 없다)', () => {
    const graph = new Set(collectModuleGraph(ENTRY_FILES));
    const unreached = listSourceFiles(srcDir).filter((p) => !graph.has(p));
    expect(unreached.map((p) => relative(srcDir, p))).toEqual([]);
  });

  it('window, document, navigator를 모듈 최상위에서 참조하는 곳은 0곳이다', () => {
    const violations = collectModuleGraph(ENTRY_FILES).flatMap((file) =>
      scanTopLevelReferences(file, undefined, DOM_GLOBALS).map(
        (v) => `${relative(srcDir, file)}:${v.line}:${v.name}`,
      ),
    );
    expect(violations).toEqual([]);
  });
});

// AC-ENG-024 정적 검사(M7b T-063): 엔진 진입점(.)을 import할 때 window, document, navigator, Worker, FontFace, matchMedia를
// 모듈 최상위에서 참조하는 곳은 0곳이다. 위 AC-CORE-024 세 이름 검사는 그대로 두고 엔진 여섯 이름을 따로 본다.
// 배치 워커 진입점(별도 청크)은 엔진 진입점이 import하지 않고 new URL로 가리키므로 따로 검사 대상에 넣는다.
// SPEC-UI-001 M1: 내장 UI 진입점도 브라우저 전용 코드라 같은 여섯 이름으로 본다(Node에서 import해도 오류가 없어야 한다, REQ-UI-025)
const ENGINE_ENTRY_FILES = ['index.ts', 'render/layout-worker-entry.ts', 'ui/index.ts'].map((p) =>
  join(srcDir, p),
);

describe('AC-ENG-024 정적 검사 도구 (엔진 여섯 이름)', () => {
  it('검사 대상 이름은 window, document, navigator, Worker, FontFace, matchMedia 여섯 개다', () => {
    expect([...ENGINE_DOM_GLOBALS]).toEqual([
      'window',
      'document',
      'navigator',
      'Worker',
      'FontFace',
      'matchMedia',
    ]);
  });

  it.each([
    ['최상위 new Worker', "const w = new Worker('x.js');", ['1:Worker']],
    ['최상위 typeof FontFace', "const ok = typeof FontFace !== 'undefined';", ['1:FontFace']],
    [
      '최상위 matchMedia 호출',
      "const m = matchMedia('(prefers-reduced-motion: reduce)');",
      ['1:matchMedia'],
    ],
    ['globalThis.Worker', 'const W = globalThis.Worker;', ['1:Worker']],
  ])('최상위 참조를 찾는다: %s', (_label, text, expected) => {
    const found = scanTopLevelReferences('sample.ts', text, ENGINE_DOM_GLOBALS).map(
      (v) => `${v.line}:${v.name}`,
    );
    expect(found).toEqual(expected);
  });

  it('함수 몸체·다른 객체의 속성(win.matchMedia, win.Worker)은 세지 않는다', () => {
    const text =
      'export function f(win: { Worker?: unknown; matchMedia?: unknown }) {\n  return [win.Worker, win.matchMedia, new FontFace("a", "b")];\n}';
    expect(scanTopLevelReferences('sample.ts', text, ENGINE_DOM_GLOBALS)).toEqual([]);
  });
});

describe('AC-ENG-024 엔진 진입점 소스 정적 검사 (., 배치 워커 진입점)', () => {
  it('엔진 진입점의 모듈 그래프에 createErd와 배치 워커 클라이언트가 들어 있다', () => {
    const graph = collectModuleGraph(ENGINE_ENTRY_FILES).map((p) => relative(srcDir, p));
    expect(graph).toEqual(
      expect.arrayContaining([
        'editor/create-erd.ts',
        'render/layout-client.ts',
        'render/layout-worker.ts',
      ]),
    );
  });

  it('window, document, navigator, Worker, FontFace, matchMedia를 모듈 최상위에서 참조하는 곳은 0곳이다', () => {
    const violations = collectModuleGraph(ENGINE_ENTRY_FILES).flatMap((file) =>
      scanTopLevelReferences(file, undefined, ENGINE_DOM_GLOBALS).map(
        (v) => `${relative(srcDir, file)}:${v.line}:${v.name}`,
      ),
    );
    expect(violations).toEqual([]);
  });
});
