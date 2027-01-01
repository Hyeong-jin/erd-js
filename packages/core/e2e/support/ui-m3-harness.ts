// SPEC-UI-001 M3 시험 페이지 조각. harness-entry.ts가 window.erdUiMap·window.erdUiParts에 건다.
//  - erdUiMap (AC-UI-003 동작 대응표): 같은 크기(1000×700)의 에디터 두 개. 왼쪽은 UI 쪽(ui 옵션 없이 만든 뒤 공개 API 메서드 전부에
//    감시를 걸고 mountUi로 기본 부품을 붙임), 오른쪽(x = 1040)은 API 쪽(내장 UI 없음). 시험이 직접 부르는 호출은 감시 기록에 넣지 않는다.
//  - erdUiParts (AC-UI-004~011·022~024): 기본 부품을 붙인 에디터 하나. 시험은 부품·캔버스만 조작하고, 이 조각으로는 초기 데이터를 넣고
//    결과를 읽는다(AC-UI-021 "초기 데이터 불러오기와 결과 읽기").
import {
  createErd,
  type EditorInternals,
  type ErdEditor,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { HoverInfo } from '../../src/editor/types.js';
import type { KeymapOverrides } from '../../src/interaction/shortcuts.js';
import { createFormatRegistry, type FormatAdapter } from '../../src/formats/registry.js';
import type { Schema } from '../../src/model/types.js';
import { createGLRecorder, type GLRecorder } from '../../src/render/instrumentation.js';
import { isHidden } from '../../src/render/render-data/field.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { mountUi, UI_LABELS, type UiHandle, type UiPartFactory } from '../../src/ui/index.js';
import { serializeJsonSchema } from '../../src/formats/json.js';
import { CMD_PLUGIN, DOMAIN_PLUGIN, domainSchema } from './plugin-harness.js';
import { yamlAdapter } from '../../src/yaml/index.js';
// SPEC-DB-001 M4(AC-DB-019): @erd-js/ddl 어댑터 다섯 개. core는 이 패키지에 의존하지 않으므로 시험 페이지만 소스 경로로 가져온다
// (tsconfig.json paths가 그 소스의 @erd-js/core/model·/dialects를 core 소스로 대응시킨다. bench-data 선례)
import * as ddlAdapters from '../../../ddl/src/index.js';
import { rel015Schema, rel017Schema, rel018Schema } from '../../test/support/rel-m3.js';
import { rel016RouteSchema, rel020Schema } from '../../test/support/rel-m4.js';
import { groupSchema } from '../../test/support/group-schema.js';
import { a0, a0Groups, a0Pair } from '../../test/support/area-schema.js';
import { canvasFixture } from '../../test/support/canvas-fixture.js';

const W = 1000;
const H = 700;

// ── 시험 데이터 ────────────────────────────────────────────────────────────────────────────

const col = (
  table: string,
  name: string,
  dataType: string,
  extra: Partial<Schema['tables'][number]['columns'][number]> = {},
): Schema['tables'][number]['columns'][number] => ({
  id: `${table}.${name}`,
  physicalName: name,
  dataType,
  nullable: false,
  primaryKey: false,
  ...extra,
});

/** design.md §3 기준 상태 S0 */
export function s0(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: '회원',
        position: { x: 0, y: 0 },
        columns: [
          col('member', 'member_id', 'INT', { primaryKey: true }),
          col('member', 'email', 'VARCHAR', { length: 255, comment: '로그인 이메일' }),
        ],
      },
      {
        id: 'orders',
        physicalName: 'orders',
        logicalName: '주문',
        position: { x: 400, y: 0 },
        columns: [
          col('orders', 'order_id', 'INT', { primaryKey: true }),
          col('orders', 'memo', 'VARCHAR', { length: 100, nullable: true, comment: '메모' }),
          col('orders', 'member_id', 'INT'),
        ],
      },
    ],
    relationships: [
      {
        id: 'r1',
        name: '주문자',
        parentTableId: 'member',
        parentColumnIds: ['member.member_id'],
        childTableId: 'orders',
        childColumnIds: ['orders.member_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [
      { id: 'sa1', name: 'sa1', tableIds: ['member'] },
      { id: 'sa2', name: 'sa2', tableIds: [] },
    ],
  };
}

const plainTable = (
  id: string,
  x: number,
  y: number,
  extra: Schema['tables'][number]['columns'] = [],
) => ({
  id,
  physicalName: id,
  position: { x, y },
  columns: [col(id, 'id', 'INT', { primaryKey: true }), ...extra],
});

/** AC-UI-007: 식별 A → B, 비식별 B → A, 비식별 필수 C → D */
function cycleSchema(): Schema {
  return {
    version: 1,
    tables: [
      plainTable('A', 0, 0, [
        col('A', 'b_id', 'INT', { nullable: true }),
        col('A', 'b_a_id', 'INT', { nullable: true }),
      ]),
      plainTable('B', 300, 0, [col('B', 'a_id', 'INT', { primaryKey: true })]),
      plainTable('C', 0, 250),
      plainTable('D', 300, 250, [col('D', 'c_id', 'INT')]),
    ],
    relationships: [
      {
        id: 'rAB',
        parentTableId: 'A',
        parentColumnIds: ['A.id'],
        childTableId: 'B',
        childColumnIds: ['B.a_id'],
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
      {
        id: 'rBA',
        parentTableId: 'B',
        parentColumnIds: ['B.id', 'B.a_id'],
        childTableId: 'A',
        childColumnIds: ['A.b_id', 'A.b_a_id'],
        identifying: false,
        parentCardinality: 'zeroOrOne',
        childCardinality: 'zeroOrMany',
      },
      {
        id: 'rCD',
        parentTableId: 'C',
        parentColumnIds: ['C.id'],
        childTableId: 'D',
        childColumnIds: ['D.c_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  };
}

/** AC-UI-008: 컬럼 3개짜리 테이블 하나 */
function threeColumnSchema(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'item',
        physicalName: 'item',
        logicalName: '상품',
        position: { x: 0, y: 0 },
        columns: [
          col('item', 'item_id', 'INT', { primaryKey: true, logicalName: '상품번호' }),
          col('item', 'name', 'VARCHAR', { logicalName: '이름' }),
          col('item', 'price', 'INT', { logicalName: '가격' }),
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/** AC-UI-022: 테이블 A~E, 주제 영역 sales = {A, B}, 관계 A → B */
function toolbarSchema(): Schema {
  return {
    version: 1,
    tables: ['A', 'B', 'C', 'D', 'E'].map((id, i) =>
      plainTable(
        id,
        (i % 3) * 260,
        Math.floor(i / 3) * 200,
        id === 'B' ? [col('B', 'a_id', 'INT')] : [],
      ),
    ),
    relationships: [
      {
        id: 'rAB',
        parentTableId: 'A',
        parentColumnIds: ['A.id'],
        childTableId: 'B',
        childColumnIds: ['B.a_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [{ id: 'sales', name: 'sales', tableIds: ['A', 'B'] }],
  };
}

/** AC-UI-023: 주제 영역 sales·ops, T(컬럼 2개 + R의 FK, sales 소속), P, R: P → T */
function inspectorSchema(): Schema {
  return {
    version: 1,
    tables: [
      plainTable('P', 0, 0),
      // T: 컬럼 2개(id, R이 소유한 FK p_id)
      plainTable('T', 320, 0, [col('T', 'p_id', 'INT')]),
    ],
    relationships: [
      {
        id: 'R',
        parentTableId: 'P',
        parentColumnIds: ['P.id'],
        childTableId: 'T',
        childColumnIds: ['T.p_id'],
        ownedChildColumnIds: ['T.p_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [
      { id: 'sales', name: 'sales', tableIds: ['T'] },
      { id: 'ops', name: 'ops', tableIds: [] },
    ],
  };
}

/** AC-UI-011: 화면 순서 첫 테이블 T(첫 컬럼 c1 설명 있음), T가 부모인 이름 있는 관계 r1(모델 순서 첫째) */
function tooltipSchema(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'T',
        physicalName: 't',
        logicalName: '티',
        position: { x: 0, y: 0 },
        columns: [
          col('T', 'c1', 'INT', { primaryKey: true, comment: '첫 컬럼 설명' }),
          col('T', 'c2', 'VARCHAR', { nullable: true }),
        ],
      },
      plainTable('U', 360, 0, [col('U', 't_c1', 'INT')]),
    ],
    relationships: [
      {
        id: 'r1',
        name: '소유',
        parentTableId: 'T',
        parentColumnIds: ['T.c1'],
        childTableId: 'U',
        childColumnIds: ['U.t_c1'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  };
}

/** AC-UI-024: 테이블 Ta, Tb */
function zoomSchema(): Schema {
  return {
    version: 1,
    tables: [plainTable('Ta', -300, -100), plainTable('Tb', 120, 40)],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/**
 * AC-UI-012 (Given): 화면 순서 T1, T2, T3. r1(T1 → T2, 비식별 필수, 이름 있음)이 T2가 관련된 유일한 관계다.
 * T2의 컬럼은 표시 순서로 k(PK), c2(INT), t1_id(r1의 FK)
 */
function a11ySchema(): Schema {
  return {
    version: 1,
    tables: [
      { ...plainTable('T1', -420, -120), logicalName: '회원' },
      {
        id: 'T2',
        physicalName: 'T2',
        logicalName: '주문',
        position: { x: -110, y: -120 },
        columns: [
          col('T2', 'k', 'INT', { primaryKey: true }),
          col('T2', 'c2', 'INT'),
          col('T2', 't1_id', 'INT'),
        ],
      },
      plainTable('T3', 200, -120),
    ],
    relationships: [
      {
        id: 'r1',
        name: '주문자',
        parentTableId: 'T1',
        parentColumnIds: ['T1.id'],
        childTableId: 'T2',
        childColumnIds: ['T2.t1_id'],
        identifying: false,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    ],
    groups: [],
    subjectAreas: [],
  };
}

/**
 * M6 기능 표면 시험(AC-UI-021, ui-features.spec.ts): 관계 없는 테이블 넷. A(0, 0)·B(260, 0)·C(0, 220)·D(260, 220).
 * 처음 화면 중심 (300, 100)에서 모두 툴바·속성 패널·미니맵에 가리지 않는 곳에 그려진다.
 * A의 PK는 a_id다(관계를 만들면 자식에 새 FK 컬럼이 생긴다. 자식에 같은 이름 컬럼 id가 있으면 그 컬럼을 쓴다)
 */
function featuresSchema(): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'A',
        physicalName: 'A',
        position: { x: 0, y: 0 },
        columns: [
          col('A', 'a_id', 'INT', { primaryKey: true }),
          col('A', 'name', 'VARCHAR', { length: 40, nullable: true }),
        ],
      },
      plainTable('B', 260, 0),
      plainTable('C', 0, 220, [col('C', 'memo', 'VARCHAR', { nullable: true })]),
      plainTable('D', 260, 220),
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

/** SPEC-DB-001 AC-DB-017: S0의 orders에 원문 타입 컬럼 flag(TINYINT(4))를 더한 모델 */
function dbSchema(): Schema {
  const schema = s0();
  const orders = schema.tables[1] as Schema['tables'][number];
  schema.tables[1] = {
    ...orders,
    columns: [...orders.columns, col('orders', 'flag', 'TINYINT(4)', { nullable: true })],
  };
  return schema;
}

/** SPEC-DB-001 AC-DB-017 (7): 대상이 다섯 밖의 값(mariadb)인 문서 */
function dbUnknownSchema(): Schema {
  return { ...s0(), target: 'mariadb' };
}

export type PartsSchema =
  | 'db'
  | 'dbUnknown'
  | 's0'
  | 'cycle'
  | 'three'
  | 'toolbar'
  | 'inspector'
  | 'tooltip'
  | 'zoom'
  | 'a11y'
  | 'features'
  | 'rel015'
  | 'rel017'
  | 'rel018'
  | 'rel016r'
  | 'rel020'
  | 'g0'
  | 'a0'
  | 'a0g'
  | 'a0p'
  | 'a0a1'
  | 'a0none'
  | 'c0'
  | 'bench';

const SCHEMAS: Record<Exclude<PartsSchema, 'bench'>, () => Schema> = {
  db: dbSchema,
  dbUnknown: dbUnknownSchema,
  s0,
  cycle: cycleSchema,
  three: threeColumnSchema,
  toolbar: toolbarSchema,
  inspector: inspectorSchema,
  tooltip: tooltipSchema,
  zoom: zoomSchema,
  a11y: a11ySchema,
  features: featuresSchema,
  // SPEC-REL-001 M3 장면(test/support/rel-m3.ts, 단위 시험과 같은 장면)
  rel015: rel015Schema,
  rel017: rel017Schema,
  rel018: rel018Schema,
  // SPEC-REL-001 M4 장면(test/support/rel-m4.ts)
  rel016r: rel016RouteSchema,
  rel020: rel020Schema,
  // SPEC-EDIT-001 그룹 스키마 G0(test/support/group-schema.ts, 단위 시험과 같은 장면)
  g0: groupSchema,
  // SPEC-AREA-001 A0·A0g·A0p(test/support/area-schema.ts, 단위 시험과 같은 장면)
  a0,
  a0g: a0Groups,
  a0p: a0Pair,
  // SPEC-AREA-001 M4: A0을 `@view area=a1`로 연 문서(AC-AREA-015 Given)
  a0a1: () => ({ ...a0(), view: { names: 'logical', notation: 'ie', subjectAreaId: 'a1' } }),
  // SPEC-AREA-001 M6 design.md:392: 영역이 없는 A0(AC-AREA-019 (3) "영역이 없는 문서"의 시작 상태를 불러오기로 만든다)
  a0none: () => ({ ...a0(), subjectAreas: [] }),
  // SPEC-CANVAS-001 C0(test/support/canvas-fixture.ts, 단위 시험과 같은 장면)
  c0: () => canvasFixture(),
};

/** AC-UI-005 시험용 더미 형식: JSON을 앞에 표시를 붙여 쓴다 */
const dummyAdapter: FormatAdapter = {
  name: 'dummy',
  parse: (text) => JSON.parse(text.replace(/^DUMMY\n/, '')) as Schema,
  serialize: (schema) => `DUMMY\n${JSON.stringify(schema)}`,
};

// ── 공통 읽기 ──────────────────────────────────────────────────────────────────────────────

/** 에디터 루트. fill이면 창 전체(100vw×100vh)를 채워 창 크기 변화를 따라간다(F-13) */
function makeRoot(left: number, fill = false): { root: HTMLDivElement; host: HTMLDivElement } {
  const root = document.createElement('div');
  root.style.cssText = fill
    ? 'position:fixed;left:0;top:0;width:100vw;height:100vh;overflow:hidden'
    : `position:fixed;left:${left}px;top:0;width:${W}px;height:${H}px;overflow:hidden`;
  const host = document.createElement('div');
  host.style.cssText = 'width:100%;height:100%';
  root.appendChild(host);
  document.body.appendChild(root);
  return { root, host };
}

/** 화면 상태(acceptance.md 공통 조건): 배율·중심(D4로 왼쪽 위에서 바꿈)·보기 설정·테마·선택·키보드 초점 */
export interface ViewState {
  readonly zoom: number;
  readonly cx: number;
  readonly cy: number;
  readonly view: ReturnType<ErdEditor['getView']>;
  readonly theme: string;
  readonly selection: string[];
  readonly focus: string | null;
}

function viewState(editor: ErdEditor): ViewState {
  const v = editor.getViewport();
  const focus = editor.getFocus();
  return {
    zoom: v.zoom,
    cx: v.x + W / 2 / v.zoom,
    cy: v.y + H / 2 / v.zoom,
    view: editor.getView(),
    theme: editor.getTheme(),
    selection: editor.getSelection(),
    focus: focus ? `${focus.kind}:${focus.id}:${focus.level}` : null,
  };
}

/** 이름 사각형 가운데의 페이지 좌표 */
function namePoint(
  editor: ErdEditor,
  host: HTMLElement,
  id: string,
): { x: number; y: number } | null {
  const r = editor.getNameRect(id);
  const box = (host.querySelector('canvas') ?? host).getBoundingClientRect();
  return r ? { x: box.left + r.x + r.width / 2, y: box.top + r.y + r.height / 2 } : null;
}

function rectOf(e: Element | null): { x: number; y: number; width: number; height: number } | null {
  if (!e) return null;
  const r = e.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/**
 * 관계선 위의 페이지 점(엔진 내부 hitTest로 찾는 결과 읽기). 화면 점을 훑어 부품에 가리지 않고 캔버스가 맨 위인 점만 모은다. 못 찾으면 null.
 * middle: 찾은 점 가운데 순서상 가운데 점(SPEC-REL-001 M3, 테이블 옆면의 연결 손잡이 자리를 피한다)
 */
function relationshipPagePoint(
  editor: ErdEditor,
  host: HTMLElement,
  internals: EditorInternals | null,
  id: string,
  pick: 'first' | 'middle',
): { x: number; y: number } | null {
  const canvas = host.querySelector('canvas');
  if (!internals || !canvas) return null;
  const v = editor.getViewport();
  const box = canvas.getBoundingClientRect();
  const found: { x: number; y: number }[] = [];
  for (let sy = 0; sy < H; sy += 1) {
    for (let sx = 0; sx < W; sx += 2) {
      const hit = internals.hitTest(v.x + sx / v.zoom, v.y + sy / v.zoom);
      if (hit?.kind === 'relationship' && hit.relationshipId === id) {
        const x = box.left + sx;
        const y = box.top + sy;
        if (document.elementFromPoint(x, y) !== canvas) continue;
        if (pick === 'first') return { x, y };
        found.push({ x, y });
      }
    }
  }
  return found[Math.floor(found.length / 2)] ?? null;
}

/** 모델의 모든 요소 ID */
function elementIds(editor: ErdEditor): string[] {
  const s = JSON.parse(editor.serialize('json')) as Schema;
  return [
    ...s.tables.flatMap((t) => [
      t.id,
      ...t.columns.map((c) => c.id),
      ...(t.indexes ?? []).map((i) => i.id),
    ]),
    ...s.relationships.map((r) => r.id),
    ...s.groups.map((g) => g.id),
    ...s.subjectAreas.map((a) => a.id),
  ];
}

/** 프레임 사각형 픽셀(RGBA). DPR 1이라 CSS px = 장치 px */
function crop(
  editor: ErdEditor,
  rect: { x: number; y: number; width: number; height: number },
): Uint8ClampedArray | null {
  const frame = editor.readFrame();
  if (!frame) return null;
  const out = new Uint8ClampedArray(rect.width * rect.height * 4);
  for (let row = 0; row < rect.height; row++) {
    const from = ((rect.y + row) * frame.width + rect.x) * 4;
    out.set(frame.data.subarray(from, from + rect.width * 4), row * rect.width * 4);
  }
  return out;
}

/** 같음 판정(SPEC-ENGINE-001 acceptance.md §0.1): 채널 차이 8/255 초과 픽셀 비율 */
function diffRatio(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let bad = 0;
  const n = a.length / 4;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 4; c++) {
      if (Math.abs((a[i * 4 + c] as number) - (b[i * 4 + c] as number)) > 8) {
        bad++;
        break;
      }
    }
  }
  return bad / n;
}

const clone = (args: unknown[]): unknown[] =>
  args.map((a) =>
    typeof a === 'function'
      ? '[function]'
      : // SPEC-UI-003 M5: startColumnReorder의 포인터 이벤트는 복제할 수 없어 기록에는 요약만 남긴다(U-62 감시는 호출 수만 본다)
        a instanceof Event
        ? { event: a.type, button: (a as PointerEvent).button }
        : structuredClone(a),
  );

// ── 동작 대응표(AC-UI-003): 에디터 두 개 ────────────────────────────────────────────────────

type Side = 'ui' | 'api';

interface MapState {
  ui: ErdEditor;
  api: ErdEditor;
  uiHost: HTMLElement;
  apiHost: HTMLElement;
  roots: HTMLElement[];
  handle: UiHandle;
  /** UI 쪽 에디터 내부(관계선 점 찾기 hitTest 읽기 전용, SPEC-REL-001 sync U-43~U-48 시작 상태) */
  uiInternals: EditorInternals | null;
  log: { name: string; args: unknown[] }[];
  direct: number;
  snapshots: Map<string, Uint8ClampedArray>;
  changes: Record<Side, number>;
}
let map: MapState | null = null;
/** plugins()가 붙인 런타임을 떼는 함수(SPEC-PLUGIN-002 M2) */
let mapPlugins: (() => void) | null = null;
const needMap = (): MapState => {
  if (!map) throw new Error('erdUiMap.mount first');
  return map;
};
/** 시험이 직접 부르는 호출: 감시 기록에 넣지 않는다 */
const direct = <T>(fn: () => T): T => {
  const m = needMap();
  m.direct++;
  try {
    return fn();
  } finally {
    m.direct--;
  }
};
const editorOf = (side: Side): ErdEditor => (side === 'ui' ? needMap().ui : needMap().api);
const hostOf = (side: Side): HTMLElement => (side === 'ui' ? needMap().uiHost : needMap().apiHost);
const call = (editor: ErdEditor, name: string, args: unknown[]): unknown =>
  (editor as unknown as Record<string, (...a: unknown[]) => unknown>)[name]?.(...args);

export const uiMapHarness = {
  /** S0으로 두 에디터를 만든다. 화면: 배율 1, 중심 (300, 100) */
  mount(): void {
    uiMapHarness.release();
    const a = makeRoot(0);
    const b = makeRoot(1040);
    const options = { schema: s0(), fonts: { webFonts: [] } };
    let uiInternals: EditorInternals | null = null;
    const ui = createErd(a.host, {
      ...options,
      onInternals: (value: EditorInternals) => {
        uiInternals = value;
      },
    } as InternalCreateErdOptions);
    const api = createErd(b.host, options);
    const state: MapState = {
      ui,
      api,
      uiHost: a.host,
      apiHost: b.host,
      roots: [a.root, b.root],
      handle: null as unknown as UiHandle,
      uiInternals,
      log: [],
      direct: 0,
      snapshots: new Map(),
      changes: { ui: 0, api: 0 },
    };
    map = state;
    // 감시: 공개 API 메서드 전부(release 제외). 시험의 직접 호출(direct)은 기록하지 않는다
    for (const name of Object.keys(ui)) {
      if (name === 'release') continue;
      const original = (ui as unknown as Record<string, (...x: unknown[]) => unknown>)[name] as (
        ...x: unknown[]
      ) => unknown;
      (ui as unknown as Record<string, unknown>)[name] = (...args: unknown[]) => {
        if (state.direct === 0) state.log.push({ name, args: clone(args) });
        return original.apply(ui, args);
      };
    }
    // SPEC-EDIT-001 M1: 편집 묶음 손잡이 호출도 기록한다. 손잡이 execute는 대응표 함수 execute로(U-24·U-57·U-76·U-77 다시 부르기),
    // commit·cancel은 tx.commit·tx.cancel로 남긴다
    const begin = ui.beginTransaction;
    ui.beginTransaction = () => {
      const t = begin();
      const log = (name: string, args: unknown[]) => {
        if (state.direct === 0) state.log.push({ name, args: clone(args) });
      };
      return {
        get open() {
          return t.open;
        },
        execute(command) {
          log('execute', [command]);
          return t.execute(command);
        },
        commit() {
          log('tx.commit', []);
          return t.commit();
        },
        cancel() {
          log('tx.cancel', []);
          return t.cancel();
        },
      };
    };
    direct(() => {
      for (const e of [ui, api]) e.setViewport({ x: 300 - W / 2, y: 100 - H / 2, zoom: 1 });
      ui.on('change', () => state.changes.ui++);
      api.on('change', () => state.changes.api++);
    });
    state.handle = mountUi(ui, { arrangement: 'floating' });
    // 시작 상태 맞춤(SPEC-UI-005 plan.md R3): UI 쪽 내장 툴바가 알린 보기 여백을 API 쪽에도 똑같이 준다.
    // 그래야 U-13 "화면 맞춤"의 두 쪽 화면 상태가 같은 여백으로 계산된다. 두 쪽 모두 이미 setViewport로 움직였으므로 다시 맞춤은 없다
    direct(() => api.setViewInsets(ui.getViewInsets()));
  },
  /** 감시 기록의 지금 위치(그 뒤의 호출만 본다) */
  mark: (): number => needMap().log.length,
  /** from 뒤에 기록된 호출 이름(차례대로). SPEC-REL-001 §15 행의 "변경 호출은 그 행의 호출 하나" 감시에 쓴다 */
  names: (from: number): string[] =>
    needMap()
      .log.slice(from)
      .map((c) => c.name),
  /** from 뒤에 기록된 name 호출의 인자 목록 */
  calls: (name: string, from: number): unknown[][] =>
    needMap()
      .log.slice(from)
      .filter((c) => c.name === name)
      .map((c) => c.args),
  /** API 쪽에서 기록된 name 호출을 같은 순서·인자로 부르고 마지막 반환값을 돌려준다 */
  replay(name: string, from: number): unknown {
    let last: unknown = undefined;
    for (const args of uiMapHarness.calls(name, from)) {
      last = direct(() => call(needMap().api, name, structuredClone(args)));
    }
    return last === undefined ? null : structuredClone(last);
  },
  /**
   * SPEC-EDIT-001 M1 U-76·U-77: from 뒤에 기록된 편집 묶음 호출(beginTransaction·execute·tx.commit·tx.cancel)을 API 쪽에서 같은 차례로
   * 부른다. 묶음이 열려 있으면 execute는 그 손잡이로 부른다. 다시 부른 호출 이름을 차례대로 돌려준다
   */
  replayTransaction(from: number): string[] {
    const api = needMap().api;
    const names: string[] = [];
    let open: ReturnType<ErdEditor['beginTransaction']> | null = null;
    direct(() => {
      for (const { name, args } of needMap().log.slice(from)) {
        if (name === 'beginTransaction') open = api.beginTransaction();
        else if (name === 'execute') {
          const command = structuredClone(args[0]) as Parameters<ErdEditor['execute']>[0];
          if (open?.open) open.execute(command);
          else api.execute(command);
        } else if (name === 'tx.commit') open?.commit();
        else if (name === 'tx.cancel') open?.cancel();
        else continue;
        names.push(name);
      }
    });
    return names;
  },
  /** 두 에디터(또는 한쪽)에 시작 상태를 공개 API로 맞춘다 */
  both(name: string, ...args: unknown[]): void {
    direct(() => {
      call(needMap().ui, name, structuredClone(args));
      call(needMap().api, name, structuredClone(args));
    });
  },
  on(side: Side, name: string, ...args: unknown[]): unknown {
    const r = direct(() => call(editorOf(side), name, args));
    return r === undefined ? null : structuredClone(r);
  },
  /** 화면 중심을 (cx, cy)로(D4) */
  center(cx: number, cy: number, zoom?: number): void {
    direct(() => {
      for (const e of [needMap().ui, needMap().api]) {
        const z = zoom ?? e.getViewport().zoom;
        e.setViewport({ x: cx - W / 2 / z, y: cy - H / 2 / z, zoom: z });
      }
    });
  },
  state: (side: Side): ViewState => direct(() => viewState(editorOf(side))),
  /** 두 캔버스 호스트의 CSS 크기 */
  hostSizes: (): number[][] =>
    [needMap().uiHost, needMap().apiHost].map((h) => [h.clientWidth, h.clientHeight]),
  /** 캔버스 호스트에 DOM 초점을 준다 */
  focusHost: (side: Side): void => hostOf(side).focus(),
  /**
   * SPEC-UI-003 M5 U-62: API 쪽 손잡이 흉내. 페이지 점 (x, y)에 24×24 시험 요소를 두고, 그 요소의 pointerdown 한 번이 API 쪽
   * startColumnReorder(columnId, 그 이벤트)를 부른다(design.md §9.1 "M5 행" — 같은 줄 옆 점의 누름 이벤트). 요소는 누름 뒤 지운다
   */
  apiHandle(columnId: string, x: number, y: number): void {
    const el = document.createElement('div');
    el.setAttribute('data-erd-test-handle', '');
    el.style.cssText = `position:fixed;left:${x - 12}px;top:${y - 12}px;width:24px;height:24px;z-index:10`;
    el.addEventListener(
      'pointerdown',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        direct(() => needMap().api.startColumnReorder(columnId, event));
        queueMicrotask(() => el.remove());
      },
      { once: true },
    );
    document.body.appendChild(el);
  },
  erd: (side: Side): string => direct(() => editorOf(side).serialize('erd')),
  ids: (side: Side): string[] => direct(() => elementIds(editorOf(side))),
  changes: (side: Side): number => needMap().changes[side],
  /** SPEC-EDIT-001 M1: 실행 취소 단계 수. 모두 되돌려 세고 다시 실행해 원래대로 둔다(열린 묶음이 있으면 먼저 기록된다) */
  undoDepth: (side: Side): number =>
    direct(() => {
      const e = editorOf(side);
      let n = 0;
      while (e.undo()) n++;
      for (let i = 0; i < n; i++) e.redo();
      return n;
    }),
  namePoint: (side: Side, id: string) => direct(() => namePoint(editorOf(side), hostOf(side), id)),
  /** UI 쪽 관계선 가운데 점(페이지 좌표). 캔버스 메뉴 행(U-43~U-48)의 "관계선 가운데 점을 오른쪽 클릭" 시작 상태에 쓴다 */
  relationshipPoint: (id: string) =>
    direct(() =>
      relationshipPagePoint(needMap().ui, needMap().uiHost, needMap().uiInternals, id, 'middle'),
    ),
  /**
   * 테이블 헤더(이름 줄 가운데 ± 14 CSS px, 헤더 높이 28) 안에서 부품에 가리지 않고 캔버스가 맨 위인 페이지 점.
   * 기본 부품(미니맵 등)이 테이블 일부를 덮을 때 포인터 시작 상태를 맞추는 데 쓴다
   */
  headerPoint(side: Side, tableId: string): { x: number; y: number } | null {
    const editor = editorOf(side);
    const canvas = hostOf(side).querySelector('canvas');
    const r = direct(() => editor.getNameRect(tableId));
    if (!r || !canvas) return null;
    const box = canvas.getBoundingClientRect();
    const cy = box.top + r.y + r.height / 2;
    for (let y = Math.ceil(cy - 14); y <= Math.floor(cy + 13); y++) {
      for (let x = Math.ceil(box.left + r.x); x <= Math.floor(box.left + r.x + r.width); x++) {
        if (document.elementFromPoint(x, y) === canvas) return { x, y };
      }
    }
    return null;
  },
  /** 프레임 사각형을 찍어 이름으로 보관한다. 읽을 수 없으면 false */
  snapshot(
    side: Side,
    key: string,
    rect: { x: number; y: number; width: number; height: number },
  ): boolean {
    const pixels = direct(() => crop(editorOf(side), rect));
    if (pixels) needMap().snapshots.set(key, pixels);
    return pixels !== null;
  },
  diff(a: string, b: string): number {
    const x = needMap().snapshots.get(a);
    const y = needMap().snapshots.get(b);
    if (!x || !y) throw new Error(`no snapshot ${a} ${b}`);
    return diffRatio(x, y);
  },
  /** 인라인 편집기 입력칸의 사각형(캔버스 왼쪽 위 기준 CSS px) */
  inputRect() {
    const input = needMap().handle.root.querySelector('[data-erd-part="inlineEditor"] input');
    const r = rectOf(input);
    const c = rectOf(needMap().uiHost.querySelector('canvas'));
    return r && c ? { x: r.x - c.x, y: r.y - c.y, width: r.width, height: r.height } : null;
  },
  liveText: (): string =>
    needMap().handle.root.querySelector('[aria-live="polite"]')?.textContent ?? '',
  tooltipText: (): string => {
    const tip = needMap().handle.root.querySelector<HTMLElement>('[data-erd-part="tooltip"]');
    return tip && !tip.hidden ? tip.innerText : '';
  },
  minimap() {
    const root = needMap().handle.root;
    return {
      frame: rectOf(root.querySelector('[data-erd-part="minimap"]')),
      indicator: rectOf(root.querySelector('[data-erd-indicator]')),
    };
  },
  /** S0에 테이블 product를 더한 스키마의 erd 텍스트(U-15의 X) */
  xText(): string {
    const schema = s0();
    schema.tables.push({
      id: 'product',
      physicalName: 'product',
      position: { x: 0, y: 300 },
      columns: [col('product', 'product_id', 'INT', { primaryKey: true })],
    });
    return createFormatRegistry().get('erd').serialize(schema);
  },
  /** §4.5 문구 규칙(줄 사이 LF). 시험이 API 쪽 getHoverInfo 반환값을 바꾸는 데 쓴다 */
  hoverText(info: HoverInfo): string {
    const lines =
      info.kind === 'column'
        ? [
            ...(info.comment ? [info.comment] : []),
            // SPEC-DB-001 design.md §6.3: 타입 줄 = displayType(대상 지정 안 함이면 dataType과 같다)
            info.displayType ?? info.dataType,
            info.nullable ? UI_LABELS.tooltipNull : UI_LABELS.tooltipNotNull,
          ]
        : [
            ...(info.name ? [info.name] : []),
            `${info.parentCardinality} : ${info.childCardinality}`,
            info.identifying ? UI_LABELS.tooltipIdentifying : UI_LABELS.tooltipNonIdentifying,
          ];
    return lines.join('\n');
  },
  /**
   * SPEC-PLUGIN-002 M2(U-114~U-116): UI 쪽 에디터에 web 단계 런타임으로 시험 플러그인 test.cmd(test/plugins/fixtures/web-cmd)를 붙인다.
   * 명령 rename이 툴바 "플러그인" 목록·테이블 캔버스 메뉴·가져오기·내보내기 메뉴에 생기고, 부르면 UI 쪽 execute(updateTable) 하나를 기록한다
   */
  async plugins(): Promise<void> {
    const m = needMap();
    const runtime = await createPluginRuntime({ web: true, plugins: [CMD_PLUGIN] });
    mapPlugins = direct(() => runtime.attach(m.ui));
  },
  /**
   * SPEC-PLUGIN-002 M5(U-110~U-113, design.md §11.3 D0): 두 에디터에 문서 D0을 불러오고, UI 쪽 에디터에만 web 단계 런타임으로
   * 도메인 플러그인(core+web, 소스 코드 등록)을 붙인다. API 쪽은 플러그인 없이 같은 명령을 다시 부른다
   */
  async domain(): Promise<void> {
    const m = needMap();
    // 모델 객체의 extra는 JSON 형식에서 요소 객체에 펼쳐 쓴다(object-codec) — 형식 어댑터로 글을 만든다
    const text = serializeJsonSchema(domainSchema());
    direct(() => {
      for (const e of [m.ui, m.api]) e.load({ format: 'json', text });
    });
    const runtime = await createPluginRuntime({ web: true, plugins: [DOMAIN_PLUGIN] });
    mapPlugins = direct(() => runtime.attach(m.ui));
  },
  release(): void {
    mapPlugins?.();
    mapPlugins = null;
    if (!map) return;
    const m = map;
    map = null;
    m.ui.release();
    m.api.release();
    for (const r of m.roots) r.remove();
  },
};

// ── 부품 시험(AC-UI-004~011·022~024): 에디터 하나 ────────────────────────────────────────────

interface PartsState {
  editor: ErdEditor;
  host: HTMLElement;
  root: HTMLElement;
  recorder: GLRecorder;
  changes: string[];
  contexts: number;
  internals: EditorInternals | null;
  /** 미니맵 부품이 마지막으로 부른 drawOverview의 인자와 반환값(관찰만, 호출을 더하지 않음) */
  overview: { region: unknown; fit: unknown; bounds: unknown } | null;
  /** SPEC-VIEW-001 M3: 미니맵 부품의 drawOverview 호출마다 넘긴 범위(둘째 인자, 없으면 null)의 차례 기록(AC-VIEW-004) */
  overviewCalls: unknown[];
  /** SPEC-REL-001 M3: contextmenu·connectrequest 알림 기록 */
  notices: { type: string; value: unknown }[];
  /** SPEC-UI-003 M5: 호스트 시험 부품(hostMenu)의 단추 누름 기록 */
  hostClicks: string[];
  /** SPEC-VIEW-001 M4: 붙인 내장 UI(떼고 다시 붙이기, AC-VIEW-013) */
  ui: UiHandle;
  /** SPEC-VIEW-001 M4: 같은 페이지의 둘째 에디터(AC-VIEW-014 (4)(라)) */
  second: { editor: ErdEditor; ui: UiHandle; root: HTMLElement } | null;
}
let parts: PartsState | null = null;
const needParts = (): PartsState => {
  if (!parts) throw new Error('erdUiParts.mount first');
  return parts;
};

/** 페이지의 WebGL 컨텍스트 생성 수(AC-UI-010): getContext('webgl2'|'webgl')가 새 컨텍스트를 돌려준 캔버스 수 */
const webglCanvases = new WeakSet<HTMLCanvasElement>();
let webglCount = 0;
const originalGetContext = HTMLCanvasElement.prototype.getContext;
HTMLCanvasElement.prototype.getContext = function (
  this: HTMLCanvasElement,
  type: string,
  ...rest: unknown[]
) {
  const ctx = (originalGetContext as (...a: unknown[]) => unknown).call(this, type, ...rest);
  if (ctx && (type === 'webgl2' || type === 'webgl') && !webglCanvases.has(this)) {
    webglCanvases.add(this);
    webglCount++;
  }
  return ctx;
} as typeof HTMLCanvasElement.prototype.getContext;

export const uiPartsHarness = {
  async mount(
    options: {
      schema?: PartsSchema;
      readOnly?: boolean;
      formats?: boolean;
      /** @erd-js/ddl 어댑터 다섯 개를 createErd 옵션 formats로 등록한다(AC-DB-019) */
      ddl?: boolean;
      /** 처음 화면 중심(월드). 기본 (300, 100) */
      center?: [number, number];
      /** 에디터 앞에 버튼 A, 뒤에 버튼 B를 둔다(AC-UI-012·024의 페이지 Given). 문서 순서 = 탭 순서 */
      pageButtons?: boolean;
      /**
       * mountUi 옵션(문구 바꾸기 등). page.evaluate 인자라 요소 값인 toolbarContainer(SPEC-UI-002)는 뺀다 — 넘길 수도 없고,
       * 넣어 두면 Playwright 인자 타입이 HTMLElement를 끝없이 펼쳐 TS2589가 난다
       */
      ui?: Omit<NonNullable<Parameters<typeof mountUi>[1]>, 'toolbarContainer' | 'wingTabs'>;
      /** 에디터 루트가 창 전체를 채운다(창 크기 변화 시험 F-13) */
      fill?: boolean;
      /** SPEC-UI-003 M5: createErd 옵션 theme(처음부터 어두운 에디터, AC-TED-021 (5)) */
      theme?: 'light' | 'dark';
      /**
       * SPEC-UI-003 M5: 가져오기·내보내기 메뉴를 호스트 시험 부품으로 바꾼다(메뉴 자리에 div[data-host-part]와 단추 "가져오기…"·"내보내기…",
       * 누르면 hostClicks에 기록). 생성 함수는 page.evaluate 인자로 넘길 수 없어 시험 페이지가 만든다(AC-TED-019 (15))
       */
      hostMenu?: boolean;
      /** SPEC-STYLE-001 M3: createErd 옵션 keymap(꾸밈 팝업 열기 동작 openColumnStyle에 키를 줌, AC-STY-015 (9)(10)) */
      keymap?: KeymapOverrides;
      /** SPEC-AREA-001 M2: 끌기 맞춤 안내선·붙이기(내부 createErd 옵션 snap). 끌기 양을 그대로 보는 시험(AC-AREA-006)이 끈다 */
      snap?: boolean;
    } = {},
  ): Promise<void> {
    uiPartsHarness.release();
    const { root, host } = makeRoot(0, options.fill === true);
    if (options.pageButtons) {
      const make = (name: string): HTMLButtonElement => {
        const b = document.createElement('button');
        b.type = 'button';
        b.id = `page-button-${name}`;
        b.textContent = `button ${name}`;
        b.style.cssText = `position:fixed;left:${W + 20}px;top:${name === 'A' ? 20 : 60}px`;
        return b;
      };
      document.body.insertBefore(make('A'), root);
      root.after(make('B'));
    }
    let schema: Schema;
    if (options.schema === 'bench') {
      const response = await fetch('schema-1000.json');
      schema = (await response.json()) as Schema;
    } else {
      schema = SCHEMAS[options.schema ?? 's0']();
    }
    const recorder = createGLRecorder({ maxFrames: 400 });
    const before = webglCount;
    let internals: EditorInternals | null = null;
    const editor = createErd(host, {
      schema,
      fonts: { webFonts: [] },
      readOnly: options.readOnly === true,
      ...(options.theme ? { theme: options.theme } : {}),
      ...(options.keymap ? { keymap: options.keymap } : {}),
      ...(options.snap === undefined ? {} : { snap: options.snap }),
      ...(options.formats ? { formats: [yamlAdapter, dummyAdapter] } : {}),
      ...(options.ddl ? { formats: Object.values(ddlAdapters) } : {}),
      instrumentation: recorder,
      onInternals: (value: EditorInternals) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    const [cx, cy] = options.center ?? [300, 100];
    editor.setViewport({ x: cx - W / 2, y: cy - H / 2, zoom: 1 });
    const state: PartsState = {
      editor,
      host,
      root,
      recorder,
      changes: [],
      contexts: 0,
      internals,
      overview: null,
      overviewCalls: [],
      notices: [],
      hostClicks: [],
      ui: null as unknown as UiHandle,
      second: null,
    };
    // 미니맵이 받은 맞춤 범위(D1)를 읽으려고 drawOverview를 감싼다(관찰만)
    const drawOverview = editor.drawOverview.bind(editor);
    editor.drawOverview = (rect, bounds) => {
      const fit = drawOverview(rect, bounds);
      state.overview = { region: rect, fit, bounds: bounds ?? null };
      state.overviewCalls.push(bounds ?? null);
      return fit;
    };
    const hostMenu: UiPartFactory = (slot) => {
      const box = slot.ownerDocument.createElement('div');
      box.dataset.hostPart = 'importExportMenu';
      for (const text of ['가져오기…', '내보내기…']) {
        const b = slot.ownerDocument.createElement('button');
        b.type = 'button';
        b.textContent = text;
        b.addEventListener('click', () => state.hostClicks.push(text));
        box.appendChild(b);
      }
      slot.appendChild(box);
      return () => box.remove();
    };
    // 시험의 기본 배치는 캔버스 위에 뜨는 것이다. 붙박이 배치(제품 기본값)는 docked.spec.ts가 본다
    state.ui = mountUi(editor, {
      arrangement: 'floating',
      ...options.ui,
      ...(options.hostMenu && { importExportMenu: hostMenu }),
    });
    editor.on('change', (e) => state.changes.push(e.cause));
    // SPEC-REL-001 M3: 메뉴·키보드 목록 요청 알림 기록(관찰만)
    editor.on('contextmenu', (value) => state.notices.push({ type: 'contextmenu', value }));
    editor.on('connectrequest', (value) => state.notices.push({ type: 'connectrequest', value }));
    state.contexts = webglCount - before;
    parts = state;
  },
  /** 미니맵이 마지막으로 등록한 영역(캔버스 기준 CSS px)과 엔진이 돌려준 월드 범위 */
  overview: () => needParts().overview,
  /** SPEC-VIEW-001 M3: 미니맵 drawOverview 호출마다 넘긴 범위의 차례 기록(관찰만) */
  overviewCalls: (): unknown[] => [...needParts().overviewCalls],
  /** 시작 상태 맞추기 전용(공개 API focusElement). 기능 표면 시험(F-xx)에서는 쓰지 않는다 */
  select: (id: string): boolean => needParts().editor.focusElement(id),
  /** 캔버스 호스트에 DOM 초점(엔진 API 아님) */
  focusHost: (): void => needParts().host.focus(),
  /**
   * 관계선 위의 페이지 점(엔진 내부 hitTest로 찾는 결과 읽기). 부모·자식 테이블 사이의 화면 점을 훑는다. 못 찾으면 null
   */
  relationshipPoint(
    id: string,
    pick: 'first' | 'middle' = 'first',
  ): { x: number; y: number } | null {
    const p = needParts();
    return relationshipPagePoint(p.editor, p.host, p.internals, id, pick);
  },
  editor: (): ErdEditor => needParts().editor,
  root: (): HTMLElement => needParts().root,
  host: (): HTMLElement => needParts().host,
  model: (): Schema => JSON.parse(needParts().editor.serialize('json')) as Schema,
  state: (): ViewState => viewState(needParts().editor),
  changes: (): string[] => [...needParts().changes],
  /** SPEC-AREA-001 M2: 실행 취소 단계 수 = 받은 change 알림 가운데 cause 'command'의 수(실행 취소 왕복으로 재지 않음) */
  commandSteps: (): number => needParts().changes.filter((c) => c === 'command').length,
  namePoint: (id: string) => namePoint(needParts().editor, needParts().host, id),
  elementRect: (id: string) => needParts().editor.getElementRect(id),
  nameRect: (id: string) => needParts().editor.getNameRect(id),
  // ── M6 기능 표면 시험(AC-UI-021) 결과 읽기: 좌표 바꾸기와 상호작용 상태. 모델·화면을 바꾸지 않는다 ──
  /** 월드 좌표 → 페이지 좌표(지금 화면 위치 기준) */
  worldPoint(x: number, y: number): { x: number; y: number } {
    const p = needParts();
    const v = p.editor.getViewport();
    const box = (p.host.querySelector('canvas') ?? p.host).getBoundingClientRect();
    return { x: box.left + (x - v.x) * v.zoom, y: box.top + (y - v.y) * v.zoom };
  },
  /** 그리는 테이블 사각형(렌더링 데이터)의 페이지 좌표. 없으면 null */
  tableRect(id: string): { left: number; top: number; right: number; bottom: number } | null {
    const data = needParts().internals?.renderData;
    const i = data ? data.tables.indexOf(id) : -1;
    if (!data || i < 0) return null;
    const r = data.tables.rect(i);
    const a = uiPartsHarness.worldPoint(r.x, r.y);
    const b = uiPartsHarness.worldPoint(r.x + r.w, r.y + r.h);
    return { left: a.x, top: a.y, right: b.x, bottom: b.y };
  },
  /** SPEC-EDIT-001 M2: 그리는 그룹 상자 사각형(렌더링 데이터)의 페이지 좌표. 없거나 숨었으면 null(결과 읽기) */
  groupRect(id: string): { left: number; top: number; right: number; bottom: number } | null {
    const data = needParts().internals?.renderData;
    const g = data ? data.groups.indexOf(id) : -1;
    if (!data || g < 0) return null;
    const r = data.groups.rect(g);
    if (r.w <= 0) return null;
    const a = uiPartsHarness.worldPoint(r.x, r.y);
    const b = uiPartsHarness.worldPoint(r.x + r.w, r.y + r.h);
    return { left: a.x, top: a.y, right: b.x, bottom: b.y };
  },
  /** SPEC-AREA-001 M3: 테이블의 "바깥 관계 N" 표시(렌더링 데이터)의 글과 페이지 사각형. 표시가 없으면 null(결과 읽기) */
  outsideMarker(
    id: string,
  ): { text: string; left: number; top: number; right: number; bottom: number } | null {
    const m = needParts().internals?.renderData.outsideMarker(id);
    if (!m) return null;
    const a = uiPartsHarness.worldPoint(m.rect.x, m.rect.y);
    const b = uiPartsHarness.worldPoint(m.rect.x + m.rect.w, m.rect.y + m.rect.h);
    return { text: m.text, left: a.x, top: a.y, right: b.x, bottom: b.y };
  },
  /** SPEC-AREA-001 M3: 테이블 글리프 구간 안의 한 역할 글자(빈 자리 제외, 차례대로). 표시 글자는 'label' 역할이다(결과 읽기) */
  glyphText(id: string, role: string): string {
    const data = needParts().internals?.renderData;
    const range = data?.glyphs.rangeOf(data.tables.indexOf(id));
    if (!data || !range) return '';
    let text = '';
    for (let k = range[0]; k < range[0] + range[1]; k++) {
      if (!data.glyphs.blankAt(k) && data.glyphs.roleAt(k) === role) text += data.glyphs.charAt(k);
    }
    return text;
  },
  /** SPEC-AREA-001 M3: 숨김이 아닌 선분이 하나라도 있는 관계 ID(렌더링 데이터, 결과 읽기) */
  drawnRelationships(): string[] {
    const data = needParts().internals?.renderData;
    if (!data) return [];
    const out: string[] = [];
    for (let s = 0; s < data.edges.slots; s++) {
      const id = data.edges.idAt(s);
      if (id === undefined) continue;
      for (let k = s * 5; k < s * 5 + 5; k++) {
        if (!isHidden(data.edges.style.array[k] as number)) {
          out.push(id);
          break;
        }
      }
    }
    return out.sort();
  },
  /** SPEC-UI-003 M5: 이 프레임 엔진 겹침 그림 사각형의 색(0~255)과 높이(월드). 순서 변경 표시선 판정(AC-TED-005 (18)) */
  overlayRects(): { rgb: [number, number, number]; h: number; w: number }[] {
    const ui = needParts().internals?.interaction;
    return (ui?.overlay(1) ?? []).map((r) => ({
      rgb: r.color.slice(0, 3).map((c) => Math.round(c * 255)) as [number, number, number],
      h: r.h,
      w: r.w,
    }));
  },
  /** 테이블 row번째 행(0부터) 가운데 높이에서 테이블 왼쪽 가장자리로부터 월드 dx 떨어진 페이지 점. 없으면 null */
  rowPoint(id: string, row: number, dx: number): { x: number; y: number } | null {
    const data = needParts().internals?.renderData;
    const i = data ? data.tables.indexOf(id) : -1;
    if (!data || i < 0) return null;
    const r = data.tables.rect(i);
    return uiPartsHarness.worldPoint(
      r.x + dx,
      r.y + HEADER_HEIGHT + row * ROW_HEIGHT + ROW_HEIGHT / 2,
    );
  },
  /** 드래그 중 정렬 보조선(상호작용 상태) */
  guides: (): unknown[] => [...(needParts().internals?.interaction.guides ?? [])],
  /** SPEC-REL-001 M3: 받은 contextmenu·connectrequest 알림(결과 읽기) */
  notices: (): { type: string; value: unknown }[] => [...needParts().notices],
  /** SPEC-UI-003 M5: 호스트 시험 부품(hostMenu)의 단추 누름 기록 */
  hostClicks: (): string[] => [...needParts().hostClicks],
  /** SPEC-REL-001 M3: 그릴 재연결 손잡이의 판정 사각형 가운데(페이지 좌표)와 크기(CSS px). 결과 읽기 */
  reconnectHandles(): { end: string; x: number; y: number; width: number; height: number }[] {
    const p = needParts();
    const v = p.editor.getViewport();
    return (p.internals?.interaction.reconnectHandles() ?? []).map((h) => {
      const c = uiPartsHarness.worldPoint(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
      return { end: h.end, x: c.x, y: c.y, width: h.rect.w * v.zoom, height: h.rect.h * v.zoom };
    });
  },
  /** SPEC-REL-001 M4: 그릴 통로 손잡이의 판정 사각형 가운데(페이지 좌표)와 크기(CSS px). 결과 읽기 */
  laneHandles(): { end: string; x: number; y: number; width: number; height: number }[] {
    const p = needParts();
    const v = p.editor.getViewport();
    return (p.internals?.interaction.laneHandles() ?? []).map((h) => {
      const c = uiPartsHarness.worldPoint(h.rect.x + h.rect.w / 2, h.rect.y + h.rect.h / 2);
      return { end: h.end, x: c.x, y: c.y, width: h.rect.w * v.zoom, height: h.rect.h * v.zoom };
    });
  },
  /** SPEC-REL-001 M3: 그릴 연결 손잡이 수(결과 읽기) */
  connectHandleCount: (): number => needParts().internals?.interaction.connectHandles().length ?? 0,
  /** 입력 상태(idle·dragging·panning·connecting·marquee …) */
  inputMode: (): string | null => needParts().internals?.interaction.state.mode ?? null,
  /** 마지막 프레임의 그려진 테이블 인스턴스 ID와 행 수(GL 계측 래퍼, 결과 읽기) */
  lastDrawn(): { ids: string[]; rows: number[] } {
    const last = needParts().recorder.frames.at(-1);
    return { ids: [...(last?.drawnTableIds ?? [])], rows: [...(last?.drawnRowCounts ?? [])] };
  },
  /** SPEC-EDIT-001 M6: 마지막 n 프레임의 그리기 호출 수와 파이프라인별 수(GL 계측 래퍼, 결과 읽기, AC-EDIT-024) */
  lastFrames(n: number): { drawCalls: number; byPipeline: Record<string, number> }[] {
    return needParts()
      .recorder.frames.slice(-n)
      .map((f) => ({ drawCalls: f.drawCalls, byPipeline: { ...f.drawCallsByPipeline } }));
  },
  /** 이 에디터를 만들 때 생긴 WebGL 컨텍스트 수 */
  contexts: (): number => needParts().contexts,
  /** 지금까지 페이지에서 생긴 WebGL 컨텍스트 수 */
  pageContexts: (): number => webglCount,
  inputRect() {
    const input = needParts().root.querySelector('[data-erd-part="inlineEditor"] input');
    const r = rectOf(input);
    const c = rectOf(needParts().host.querySelector('canvas'));
    return r && c ? { x: r.x - c.x, y: r.y - c.y, width: r.width, height: r.height } : null;
  },
  minimap() {
    const root = needParts().root;
    const el = root.querySelector<HTMLElement>('[data-erd-part="minimap"]');
    const frame = rectOf(el);
    return {
      // border: 틀 테두리 굵기(보기 카드 안에서는 0, 줄이 없으면 1 — SPEC-VIEW-001 design.md §3.2)
      frame: frame && el ? { ...frame, border: el.clientLeft } : null,
      indicator: rectOf(root.querySelector('[data-erd-indicator]')),
    };
  },
  /** 보기 카드·손잡이 막대 사각형(페이지 좌표)과 카드 표시(SPEC-VIEW-001 M4) */
  viewCard() {
    const root = needParts().root;
    const card = root.querySelector<HTMLElement>('[data-erd-view-card]');
    return {
      card: rectOf(card),
      grip: rectOf(root.querySelector('[data-erd-view-grip]')),
      row: rectOf(root.querySelector('[data-erd-part="zoomButtons"]')),
      folded: card?.hasAttribute('data-erd-folded') ?? false,
      display: card ? getComputedStyle(card).display : null,
    };
  },
  /** SPEC-VIEW-001 M4 AC-VIEW-013 (가): 내장 UI만 떼고 같은 에디터에 다시 붙인다 */
  remountUi(): void {
    const p = needParts();
    p.ui.destroy();
    p.ui = mountUi(p.editor, { arrangement: 'floating' });
  },
  /** SPEC-VIEW-001 M4 AC-VIEW-014 (4)(라): 같은 페이지에 둘째 에디터(내장 UI, 400×300, 오른쪽 아래)를 붙이고 그 루트를 돌려준다 */
  mountSecond(): HTMLElement {
    const p = needParts();
    const root = document.createElement('div');
    root.dataset.second = '';
    root.style.cssText =
      'position:fixed;left:860px;top:480px;width:400px;height:300px;overflow:hidden';
    const host = document.createElement('div');
    host.style.cssText = 'width:100%;height:100%';
    root.appendChild(host);
    document.body.appendChild(root);
    const editor = createErd(host, { schema: s0(), fonts: { webFonts: [] } });
    p.second = { editor, ui: mountUi(editor, { arrangement: 'floating' }), root };
    return root;
  },
  release(): void {
    if (!parts) return;
    const p = parts;
    parts = null;
    if (p.second) {
      p.second.editor.release();
      p.second.root.remove();
    }
    p.editor.release();
    p.root.remove();
    for (const b of document.querySelectorAll('[id^="page-button-"]')) b.remove();
  },
};
