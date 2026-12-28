import { describe, expect, expectTypeOf, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import { EDITOR_EVENT_NAMES, type EditorEventName } from '../../src/editor/events.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';
import type { EngineView, ViewPatch } from '../../src/editor/types.js';
import { readEngineApiNames } from '../support/api-closed-list.js';

// M7b T-062 공개 API 닫힌 목록 (scripts/ui-tables/engine-api.json, REQ-ENG-021, AC-ENG-021).
// createErd가 돌려주는 에디터 객체의 공개 메서드 이름과 알림 이름 타입을 닫힌 목록와 비교한다.
// createErd 자체와 SPEC-CORE-001에서 다시 내보낸 headless 함수는 비교 대상이 아니다.

const sorted = (xs: Iterable<string>): string[] => [...xs].sort();

/** AC-ENG-021이 적은 알림 이름 일곱 개 + SPEC-REL-001 M3 개정 A9의 두 개(contextmenu, connectrequest) + SPEC-UI-003 개정 E3(editrequest)·E10(themechange) */
const AC_EVENTS = [
  'selectionchange',
  'hover',
  'focuschange',
  'viewportchange',
  'change',
  'contextlost',
  'contextrestored',
  'contextmenu',
  'connectrequest',
  'editrequest',
  'themechange',
  'toolchange',
];

// 타입 수준 비교: 에디터 객체 타입의 키와 알림 이름 타입이 아래 목록과 정확히 같아야 컴파일된다(남는 것도 빠진 것도 없음).
type ExpectedMethod =
  | 'execute'
  | 'undo'
  | 'redo'
  | 'copySelection'
  | 'paste'
  | 'relayout'
  | 'setView'
  | 'getView'
  | 'setTheme'
  | 'getTheme'
  | 'getSelection'
  | 'clearSelection'
  | 'search'
  | 'focusElement'
  | 'fitAll'
  | 'fitSelection'
  | 'zoomBy'
  | 'getViewport'
  | 'setViewport'
  | 'listFormats'
  | 'load'
  | 'serialize'
  | 'getNameRect'
  | 'getCellRect'
  | 'getElementRect'
  | 'getHoverInfo'
  | 'drawOverview'
  | 'describeSelection'
  | 'getFocus'
  | 'setFocus'
  | 'on'
  | 'readFrame'
  | 'release'
  // SPEC-UI-003 개정 E11(REQ-ENG-021): 호스트 요소의 누름에서 컬럼 순서 끌기 시작
  | 'startColumnReorder'
  // SPEC-UI-005 개정 E1(REQ-ENG-021): 그린 내용의 월드 범위, 보기 여백 쓰기·읽기
  | 'getContentBounds'
  | 'setViewInsets'
  | 'getViewInsets'
  // SPEC-EDIT-001 개정 E1(REQ-ENG-021): 여러 명령을 기록 한 단계로 묶는 편집 묶음
  | 'beginTransaction'
  // SPEC-CANVAS-001 K17: 편집 도구 읽기·쓰기
  | 'getTool'
  | 'setTool';
type ExpectedEvent =
  | 'selectionchange'
  | 'hover'
  | 'focuschange'
  | 'viewportchange'
  | 'change'
  | 'contextlost'
  | 'contextrestored'
  // SPEC-REL-001 M3 개정 A9(REQ-ENG-021): 메뉴 요청·키보드 관계 만들기 목록 요청
  | 'contextmenu'
  | 'connectrequest'
  // SPEC-UI-003 개정 E3(REQ-ENG-021): 칸 편집·컬럼 추가 요청
  | 'editrequest'
  // SPEC-UI-003 개정 E10(REQ-ENG-021): 테마가 바뀜(내장 UI가 부품 테마를 다시 적는다)
  | 'themechange'
  // SPEC-CANVAS-001 K17: 편집 도구가 바뀜
  | 'toolchange';
type Exact<A, B> = [Exclude<A, B>, Exclude<B, A>] extends [never, never] ? true : false;
const methodsMatch: Exact<keyof ErdEditor, ExpectedMethod> = true;
const eventsMatch: Exact<EditorEventName, ExpectedEvent> = true;

const EXPECTED_METHODS: readonly ExpectedMethod[] = [
  'execute',
  'undo',
  'redo',
  'copySelection',
  'paste',
  'relayout',
  'setView',
  'getView',
  'setTheme',
  'getTheme',
  'getSelection',
  'clearSelection',
  'search',
  'focusElement',
  'fitAll',
  'fitSelection',
  'zoomBy',
  'getViewport',
  'setViewport',
  'listFormats',
  'load',
  'serialize',
  'getNameRect',
  'getCellRect',
  'getElementRect',
  'getHoverInfo',
  'drawOverview',
  'describeSelection',
  'getFocus',
  'setFocus',
  'on',
  'readFrame',
  'release',
  'startColumnReorder',
  'getContentBounds',
  'setViewInsets',
  'getViewInsets',
  'beginTransaction',
  'getTool',
  'setTool',
];

/** REQ-ENG-021 문장의 항목 → 그 항목을 맡는 §8.1 이름(항목마다 표의 행이 하나 이상 있어야 한다) */
const REQ_ITEMS: readonly (readonly [string, readonly string[]])[] = [
  ['running SPEC-CORE-001 commands', ['execute']],
  ['undo and redo', ['undo', 'redo']],
  // SPEC-EDIT-001 개정 E1: 여러 명령을 기록 한 단계로 묶는 손잡이
  [
    'grouping several commands into one undo step through an editing transaction',
    ['beginTransaction'],
  ],
  ['copying the selection and pasting text at a position', ['copySelection', 'paste']],
  ['re-layout of all or selected tables', ['relayout']],
  ['view settings get and set', ['getView', 'setView']],
  ['theme get and set', ['getTheme', 'setTheme']],
  ['selection get', ['getSelection']],
  // 2026-11-21 사용자 요청: 선택 해제(내장 UI가 그룹을 만든 뒤 쓴다)
  ['selection clear', ['clearSelection']],
  ['search by table or column name with navigation to a result', ['search', 'focusElement']],
  [
    'fit-all and fit-to-selection inside the view insets, zoom by a factor',
    ['fitAll', 'fitSelection', 'zoomBy'],
  ],
  ['viewport get and set', ['getViewport', 'setViewport']],
  // SPEC-UI-005 개정 E1: 보기 여백(화면 맞춤이 피하는 띠)과 그룹 상자를 넣은 내용 범위
  ['view insets get and set', ['getViewInsets', 'setViewInsets']],
  ['the world bounds of the drawn content including group boxes', ['getContentBounds']],
  ['listing formats and loading and serializing', ['listFormats', 'load', 'serialize']],
  ['screen rectangles of editable names', ['getNameRect']],
  // SPEC-UI-003 개정 E3: 칸 편집기·컬럼 추가 줄의 자리
  ['screen rectangles of cells and of tables and column rows', ['getCellRect', 'getElementRect']],
  ['hover information for columns and relationships', ['getHoverInfo']],
  ['overview drawing into a screen region', ['drawOverview']],
  ['a text description of the current selection', ['describeSelection']],
  ['keyboard focus get and set', ['getFocus', 'setFocus']],
  ['notifications', ['on']],
  ['frame readback', ['readFrame']],
  ['explicit release', ['release']],
  // SPEC-UI-003 개정 E11: 내장 UI 순서 손잡이 등 호스트 요소에서 시작하는 컬럼 순서 끌기
  [
    'starting the column reorder drag from a pointer press on a host element',
    ['startColumnReorder'],
  ],
  // SPEC-CANVAS-001 K17(R10): 편집 도구 읽기·바꾸기(SPEC-ENGINE-001 design.md §8.1 "편집 도구" 행)
  ['editing tool get and set', ['getTool', 'setTool']],
];

describe('닫힌 목록 engine-api.json', () => {
  it('함수와 알림 이름이 이 시험의 타입 목록과 같다', () => {
    const names = readEngineApiNames();
    expect(sorted(names.functions)).toEqual(sorted(EXPECTED_METHODS));
    expect(sorted(names.events)).toEqual(sorted(AC_EVENTS));
  });
});

describe('SPEC-LAYOUT-001 M8 relayout 대상(SPEC-ENGINE-001 0.8.11 §8.1)', () => {
  it("relayout은 'all'·'selection'·'overlaps' 셋을 받는다(타입)", () => {
    expectTypeOf<Parameters<ErdEditor['relayout']>[0]>().toEqualTypeOf<
      'all' | 'selection' | 'overlaps'
    >();
  });
});

describe('AC-ENG-021 공개 API 닫힌 목록', () => {
  it('createErd 에디터 객체의 공개 메서드 이름이 닫힌 목록의 함수 이름과 정확히 같다(남는 것 0, 빠진 것 0)', () => {
    const host = createFakeDomHost();
    const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
    const table = readEngineApiNames().functions;
    expect(sorted(Object.keys(editor))).toEqual(sorted(table));
    for (const name of table)
      expect(typeof (editor as unknown as Record<string, unknown>)[name]).toBe('function');
    editor.release();
  });

  it('WebGL2를 만들 수 없는 에디터도 같은 이름 목록이다', () => {
    const host = createFakeDomHost({ webgl2: false });
    const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
    expect(sorted(Object.keys(editor))).toEqual(sorted(readEngineApiNames().functions));
    editor.release();
  });

  it('알림 이름(런타임 목록·타입)이 닫힌 목록의 알림 이름과 정확히 같다', () => {
    expect(methodsMatch && eventsMatch).toBe(true);
    expect(sorted(EDITOR_EVENT_NAMES)).toEqual(sorted(readEngineApiNames().events));
    expect(sorted(EDITOR_EVENT_NAMES)).toEqual(sorted(AC_EVENTS));
  });

  it('REQ-ENG-021 목록의 항목마다 닫힌 목록의 행이 하나 이상 있다', () => {
    const table = new Set(readEngineApiNames().functions);
    const missing = REQ_ITEMS.flatMap(([item, names]) =>
      names.filter((n) => !table.has(n)).map((n) => `${item}: ${n}`),
    );
    expect(missing).toEqual([]);
    // 표의 모든 함수가 REQ 항목 하나에 속한다(표에만 있는 함수 0)
    const covered = new Set(REQ_ITEMS.flatMap(([, names]) => names));
    expect([...table].filter((n) => !covered.has(n))).toEqual([]);
  });
});

// T-081(design.md §8.1 보기 설정 행·§8.2, AC-ENG-021): setView 행의 키 목록에 tableShadow가 더해질 뿐 함수·알림 목록은 그대로다.
// 표의 setView({ ... }) 키가 getView() 결과의 키, 그리고 ViewPatch 타입의 키와 같다.
type ViewKey =
  | 'names'
  | 'visibleFields'
  | 'notation'
  | 'subjectAreaId'
  | 'tableShadow'
  | 'relationshipLabels'
  | 'relationshipSides';
const viewKeysMatch: [keyof EngineView, keyof ViewPatch] extends [ViewKey, ViewKey]
  ? [ViewKey, ViewKey] extends [keyof EngineView, keyof ViewPatch]
    ? true
    : false
  : false = true;

describe('AC-ENG-021 보기 설정 행', () => {
  it('setView로 바꿀 수 있는 키가 getView() 결과·ViewPatch 타입의 키와 같다', () => {
    const keys: ViewKey[] = [
      'names',
      'visibleFields',
      'notation',
      'subjectAreaId',
      'tableShadow',
      'relationshipLabels',
      'relationshipSides',
    ];
    const host = createFakeDomHost();
    const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
    expect(sorted(Object.keys(editor.getView()))).toEqual(sorted(keys));
    expect(viewKeysMatch).toBe(true);
    editor.release();
  });
});
