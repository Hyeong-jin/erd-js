// 기능 표면표 E2E 대응 검사 시험 (SPEC-UI-001 M6, REQ-UI-020, AC-UI-021). 실행: pnpm test:scripts (node --test)
// 작은 시험 파일 문자열로 규칙을 확인한다: 시험 제목의 [F-xx] 읽기, 시험 본문 자르기, 엔진 공개 API 직접 호출 찾기
// (초기 데이터 불러오기·결과 읽기 제외), 하네스 호출 허용 목록, 지역·import 도우미를 거친 간접 호출, 빈 항목 찾기.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import {
  ENGINE_MUTATORS,
  ENGINE_READS,
  HARNESS_ALLOWED,
  analyzeFile,
  checkCoverage,
  featureIdsOf,
  findTests,
  topLevelDeclarations,
  violationsIn,
} from './check-e2e-features.mjs';

describe('featureIdsOf — 시험 제목의 [F-xx] 표시', () => {
  it('제목에 붙은 항목 ID를 차례로 읽는다', () => {
    assert.deepEqual(featureIdsOf('AC-UI-004 [F-03][F-06] 툴바'), ['F-03', 'F-06']);
  });
  it('표시가 없으면 빈 목록', () => {
    assert.deepEqual(featureIdsOf('AC-UI-006 속성 패널'), []);
  });
});

describe('findTests — test( 호출의 제목과 본문', () => {
  const source = [
    "import { test } from './support/fixtures.js';",
    "test('첫 [F-01] 시험', async ({ harness: page }) => {",
    "  const s = '})'; // 문자열 안 괄호",
    '  await page.mouse.click(1, 2);',
    '});',
    'test(`둘째 ${"x"} [F-02]`, async () => {',
    '  if (true) { await go(); }',
    '});',
    "test.describe('묶음', () => {});",
  ].join('\n');
  const tests = findTests(source);
  it('제목과 줄 번호, 본문 끝까지 자른다(문자열 안 괄호는 세지 않는다)', () => {
    assert.equal(tests.length, 2);
    assert.equal(tests[0].title, '첫 [F-01] 시험');
    assert.equal(tests[0].line, 2);
    assert.match(tests[0].body, /page\.mouse\.click\(1, 2\)/);
    assert.doesNotMatch(tests[0].body, /둘째/);
    assert.match(tests[1].title, /\[F-02\]/);
    assert.match(tests[1].body, /await go\(\)/);
  });
});

describe('violationsIn — 엔진 공개 API 직접 호출(불러오기·읽기 제외)', () => {
  it('변경 함수 호출은 위반이다', () => {
    const v = violationsIn(
      'await page.evaluate(() => window.erdUiParts.editor().setViewport({ x: 0 }));',
    );
    assert.deepEqual(
      v.map((x) => x.call),
      ['.setViewport('],
    );
  });
  it('읽기 함수·구독·불러오기는 위반이 아니다', () => {
    const v = violationsIn(
      "editor.getSelection(); editor.serialize('json'); editor.on('change', f); editor.load({ format: 'erd', text });",
    );
    assert.deepEqual(v, []);
  });
  it('허용 목록 밖의 하네스 호출은 위반이다(시작 상태 맞추기 select)', () => {
    const v = violationsIn("await page.evaluate(() => window.erdUiParts.select('T2'));");
    assert.deepEqual(
      v.map((x) => x.call),
      ['window.erdUiParts.select('],
    );
  });
  it('허용 목록의 하네스 호출(mount·model·state·namePoint)은 위반이 아니다', () => {
    const v = violationsIn(
      'window.erdUiParts.mount(o); window.erdUiParts.model(); window.erdUiParts.state(); window.erdUiParts.namePoint(id);',
    );
    assert.deepEqual(v, []);
  });
  it('Playwright 조작(selectOption, fill, click)은 엔진 API가 아니다', () => {
    assert.deepEqual(
      violationsIn("await x.selectOption('a'); await x.fill('b'); await x.click();"),
      [],
    );
  });
  it('주석 안의 이름은 세지 않는다', () => {
    assert.deepEqual(
      violationsIn('// editor.setView( 는 쓰지 않는다\n/* undo( */ await x.click();'),
      [],
    );
  });
});

describe('ENGINE_MUTATORS / ENGINE_READS / HARNESS_ALLOWED — 분류', () => {
  // SPEC-UI-005 개정 E1·E5: 함수 37개(getContentBounds·getViewInsets는 읽기, setViewInsets는 변경)
  // SPEC-EDIT-001 REQ-EDIT-017: beginTransaction(변경)을 더해 38개
  // SPEC-CANVAS-001 REQ-CAN-016: setTool(변경)·getTool(읽기)을 더해 40개
  it('엔진 공개 함수 40개를 변경과 읽기·구독·불러오기로 겹치지 않게 빠짐없이 나눈다', () => {
    assert.equal(ENGINE_MUTATORS.length + ENGINE_READS.length, 40);
    assert.equal(new Set([...ENGINE_MUTATORS, ...ENGINE_READS]).size, 40);
    for (const name of [
      'execute',
      'focusElement',
      'setViewport',
      'setFocus',
      'undo',
      'paste',
      'setViewInsets',
    ]) {
      assert.ok(ENGINE_MUTATORS.includes(name), name);
    }
    for (const name of [
      'serialize',
      'getSelection',
      'getFocus',
      'on',
      'load',
      'readFrame',
      'getContentBounds',
      'getViewInsets',
    ]) {
      assert.ok(ENGINE_READS.includes(name), name);
    }
  });
  it('하네스 허용 목록에는 시작 상태 맞추기(select)와 해제(release)가 없다', () => {
    assert.equal(HARNESS_ALLOWED.erdUiParts.select, undefined);
    assert.equal(HARNESS_ALLOWED.erdUiParts.release, undefined);
    assert.equal(HARNESS_ALLOWED.erdUiParts.mount, 'load');
  });
  // SPEC-VIEW-001 M6: "AC-VIEW-010 [F-48] 네 변 붙기"가 보기 카드·손잡이 막대 DOM 사각형을 읽는다(design.md §9.2 판정 2 그대로)
  it('보기 카드 사각형 읽기(viewCard)는 읽기이고, 시작 상태를 바꾸는 remountUi·mountSecond는 허용 목록에 없다', () => {
    assert.equal(HARNESS_ALLOWED.erdUiParts.viewCard, 'read');
    assert.equal(HARNESS_ALLOWED.erdUiParts.remountUi, undefined);
    assert.equal(HARNESS_ALLOWED.erdUiParts.mountSecond, undefined);
  });
  // SPEC-PLUGIN-002 M1: 플러그인 화면 자리 하네스(window.erdPlugins)는 불러오기 하나와 읽기만 허용한다
  it('erdPlugins 허용 목록은 mount(불러오기)와 읽기뿐이고 release는 없다', () => {
    assert.equal(HARNESS_ALLOWED.erdPlugins.mount, 'load');
    assert.equal(HARNESS_ALLOWED.erdPlugins.failures, 'read');
    assert.equal(HARNESS_ALLOWED.erdPlugins.warnings, 'read');
    assert.equal(HARNESS_ALLOWED.erdPlugins.release, undefined);
    assert.equal(HARNESS_ALLOWED.erdPlugins.folderLoad, 'load');
    assert.deepEqual(violationsIn('await page.evaluate(() => window.erdPlugins.mount({}));'), []);
    assert.deepEqual(
      violationsIn('await page.evaluate(() => window.erdPlugins.release());').map((v) => v.call),
      ['window.erdPlugins.release('],
    );
  });
});

describe('topLevelDeclarations — 지역 도우미 본문', () => {
  const source = [
    'const frames = (page: Page, n = 3) =>',
    '  page.evaluate(async (count) => { for (;;) break; }, n);',
    '/** 시작 상태 전용 선택 */',
    'async function startSelect(page: Page, id: string): Promise<void> {',
    '  await page.evaluate((x) => window.erdUiParts.select(x), id);',
    '}',
    'export function plain(): { a: number } {',
    '  return { a: 1 };',
    '}',
  ].join('\n');
  it('const 화살표 함수와 function 선언의 이름·본문을 찾는다', () => {
    const decls = topLevelDeclarations(source);
    assert.deepEqual([...decls.keys()], ['frames', 'startSelect', 'plain']);
    assert.match(decls.get('startSelect'), /erdUiParts\.select/);
    assert.doesNotMatch(decls.get('frames'), /startSelect/);
  });
});

describe('analyzeFile — 도우미를 거친 간접 호출', () => {
  const root = mkdtempSync(join(tmpdir(), 'erd-e2e-features-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'support'));
  writeFileSync(
    join(root, 'support', 'helpers.ts'),
    'export async function reset(page: Page): Promise<void> {\n  await page.evaluate(() => window.erdUiParts.editor().fitAll());\n}\nexport const read = (page: Page) => page.evaluate(() => window.erdUiParts.model());\n',
  );
  const file = join(root, 'a.spec.ts');
  writeFileSync(
    file,
    [
      "import { read, reset } from './support/helpers.js';",
      'async function startSelect(page: Page, id: string): Promise<void> {',
      '  await page.evaluate((x) => window.erdUiParts.select(x), id);',
      '}',
      'const viaHelper = (page: Page) => startSelect(page, "T");',
      "test('간접 [F-01]', async ({ harness: page }) => {",
      '  await viaHelper(page);',
      '});',
      "test('import 도우미 [F-02]', async ({ harness: page }) => {",
      '  await reset(page);',
      '  await read(page);',
      '});',
      "test('깨끗함 [F-03]', async ({ harness: page }) => {",
      '  await read(page);',
      '  await page.mouse.click(1, 1);',
      '});',
      "test('표시 없음', async ({ harness: page }) => {",
      '  await startSelect(page, "T");',
      '});',
    ].join('\n'),
  );
  const result = analyzeFile(file);
  it('[F-xx]를 단 시험만 판정하고, 도우미 사슬을 따라가 위반을 찾는다', () => {
    const byTitle = Object.fromEntries(result.tests.map((t) => [t.title, t]));
    assert.deepEqual(Object.keys(byTitle), [
      '간접 [F-01]',
      'import 도우미 [F-02]',
      '깨끗함 [F-03]',
    ]);
    assert.deepEqual(
      byTitle['간접 [F-01]'].violations.map((v) => v.via),
      ['viaHelper → startSelect'],
    );
    assert.deepEqual(
      byTitle['import 도우미 [F-02]'].violations.map((v) => [v.via, v.call]),
      [['reset', '.fitAll(']],
    );
    assert.deepEqual(byTitle['깨끗함 [F-03]'].violations, []);
  });
});

describe('checkCoverage — 빈 항목과 모르는 항목', () => {
  const rows = [{ id: 'F-01' }, { id: 'F-02' }, { id: 'F-03' }];
  it('대응 시험이 없는 항목과 표에 없는 ID를 찾는다', () => {
    const tests = [
      { file: 'a.spec.ts', line: 1, title: 'x [F-01]', ids: ['F-01'], violations: [] },
      { file: 'a.spec.ts', line: 9, title: 'y [F-09]', ids: ['F-09'], violations: [] },
    ];
    const r = checkCoverage(rows, tests);
    assert.deepEqual(r.uncovered, ['F-02', 'F-03']);
    assert.deepEqual(r.unknown, ['F-09']);
    assert.deepEqual(r.byId['F-01'], ['a.spec.ts:1']);
  });
});
