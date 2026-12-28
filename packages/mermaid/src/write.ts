// serialize: 표준 모양 쓰기, 연결 테이블 접기, 글자 바꾸기, 메타데이터 (SPEC-MERMAID-001 design.md §5.4, §8.3, §9).
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import { normalizeOwnedChildColumnIds } from '@erd-js/core/model';
import type { Column, Relationship, Schema, Table } from '@erd-js/core/model';
import { free, MARKER } from './build.js';
import { formatNumber, META_VERSION } from './meta.js';
import { readMermaid } from './read.js';
import { isMany, LEFT_SYMBOLS, RIGHT_SYMBOLS } from './symbols.js';

// @MX:WARN: [AUTO] 예약어 목록(design.md §9.2.1, 닫힌 목록, 대소문자 무시). 이 낱말과 같은 엔티티 이름은 따옴표로, 속성 이름·타입은 앞에 `_`를 붙여 쓴다.
// @MX:REASON: Mermaid 어휘 분석기가 이 낱말을 키워드로 읽으면 엔티티가 문장으로, 속성이 키로 읽혀 serialize 고정점(REQ-MMD-010)이 깨진다.
// Mermaid 문법에 키워드가 늘면 이 목록을 늘려야 한다. 줄이는 일은 수동 점검 P-2 결과를 본 뒤의 후속 F-11이다.
const RESERVED = new Set(
  'erdiagram direction style classdef class subgraph end acctitle accdescr title default tb bt rl lr to optionally one only zero or many more pk fk uk u'.split(
    ' ',
  ),
);

/** 유니코드 공백 W(design.md §9.2.2) */
const W = /[\u{a0}\u{1680}\u{2000}-\u{200a}\u{202f}\u{205f}\u{3000}\u{feff}]/u;
/** 따옴표 없이 쓸 수 있는 엔티티 이름(맨 이름 꼴, §9.2.2 4단계). W와 예약어는 따로 뺀다 */
const BARE = /^[A-Za-z_\u0080-\u{10ffff}](?:-?[A-Za-z0-9_\u0080-\u{10ffff}])*$/u;
/** 허용 글자 N 밖(§9.2.4): U+00C0 이상에서 W와 U+2028·U+2029를 뺀 것과 영문자·숫자·`_-[]().,` */
const NOT_NAME =
  /[^A-Za-z0-9_\-[\]().,\u{c0}-\u{167f}\u{1681}-\u{1fff}\u{200b}-\u{2027}\u{202a}-\u{202e}\u{2030}-\u{205e}\u{2060}-\u{2fff}\u{3001}-\u{fefe}\u{ff00}-\u{10ffff}]/gu;
/** 타입 허용 글자 = N과 `~`(§9.2.5) */
const NOT_TYPE =
  /[^~A-Za-z0-9_\-[\]().,\u{c0}-\u{167f}\u{1681}-\u{1fff}\u{200b}-\u{2027}\u{202a}-\u{202e}\u{2030}-\u{205e}\u{2060}-\u{2fff}\u{3001}-\u{fefe}\u{ff00}-\u{10ffff}]/gu;
const FIRST = /^[A-Za-z_\u{c0}-\u{10ffff}]/u;
// 아래 넷은 제어 글자를 바꾸는 규칙이라 정규식에 제어 글자 범위가 든다(design.md §9.2.2·§9.2.3·§9.2.6·§9.2.7)
// eslint-disable-next-line no-control-regex -- 설명·라벨의 제어 글자는 빈칸(§9.2.6)
const CONTROL = /[\u0000-\u001f\u007f]/g;
// eslint-disable-next-line no-control-regex -- 엔티티 이름에서 따옴표 안에 올 수 없는 글자(§9.2.2 1단계)
const NOT_QUOTABLE = /["%\\\u0000-\u001f\u007f\u0085\u{2028}\u{2029}]/gu;
// eslint-disable-next-line no-control-regex -- 별칭에서 바꿀 글자(§9.2.3)
const NOT_ALIAS = /["%\\[\]\u0000-\u001f\u007f]/g;
// eslint-disable-next-line no-control-regex -- 지은 컬럼 이름을 메타데이터 따옴표 안에 쓸 때 바꿀 글자(§9.2.7)
const NOT_META = /["\u0000-\u001f\u007f]/g;

const reserved = (s: string): boolean => RESERVED.has(s.toLowerCase());
const invert = (table: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(Object.entries(table).map(([k, v]) => [v, k]));
/** 카디널리티 → 왼쪽 끝 기호(부모 끝 one `||`·zeroOrOne `|o`, 다대다 줄의 다수 끝 `}o`·`}|`) */
const LEFT = invert(LEFT_SYMBOLS);
/** 카디널리티 → 오른쪽 끝 기호(자식 끝) */
const RIGHT = invert(RIGHT_SYMBOLS);

/** 접을 수 있는 연결 테이블 하나(design.md §5.4 조건 1·2·3·5를 만족) */
interface Junction {
  readonly table: Table;
  readonly a: Relationship;
  readonly b: Relationship;
  readonly identifying: boolean;
  readonly label: string;
}

/** 쓰기 준비: 바꾼 이름(§9.2), FK로 쓰이는 컬럼 */
interface Plan {
  readonly byId: ReadonlyMap<string, Table>;
  /** 테이블 → §9.2.2 1~3단계로 바꾼 이름(따옴표 없음) */
  readonly tableNames: ReadonlyMap<Table, string>;
  /** 글에 적힌 컬럼 → §9.2.4로 바꾼 이름. 지은 컬럼은 메타데이터용 이름 */
  readonly columnNames: ReadonlyMap<Column, string>;
  readonly fk: ReadonlySet<Column>;
}

// @MX:NOTE: [AUTO] 같은 스키마는 늘 같은 바이트다. serialize(read(serialize(S))) === serialize(S)는 design.md §9.1 고정점 대상 (가)·(나)에 건다.
/** 스키마를 Mermaid erDiagram 글로 쓴다(design.md §9.1) */
export function writeMermaid(schema: Schema): string {
  const plan = prepare(schema);
  const collapsed = new Map<Table, Junction>();
  for (const t of schema.tables) {
    const j = junctionOf(t, schema, plan.byId);
    if (j !== null) collapsed.set(t, j);
  }
  // 조건 4: 접은 글을 다시 읽어 연결 테이블과 두 관계가 같게 돌아올 때만 접는다. 어긋난 것을 풀면 다른 것의 문맥이 바뀌므로 다시 확인한다
  for (;;) {
    const text = emit(schema, plan, collapsed);
    if (collapsed.size === 0) return text;
    const back = readMermaid(text).schema;
    const failing = [...collapsed.values()].filter((j) => !rebuilt(j, back, plan));
    if (failing.length === 0) return text;
    for (const j of failing) collapsed.delete(j.table);
  }
}

function prepare(schema: Schema): Plan {
  const byId = new Map<string, Table>();
  const tableNames = new Map<Table, string>();
  const columnNames = new Map<Column, string>();
  const taken = new Set<string>();
  for (const t of schema.tables) {
    if (!byId.has(t.id)) byId.set(t.id, t);
    // §9.2.2 1~3단계: 따옴표 안에 올 수 없는 글자를 `_`로, 빈 이름은 `_`, 앞선 테이블과 같으면 `_2`…
    const name = free(t.physicalName.replace(NOT_QUOTABLE, '_') || '_', taken, '_');
    taken.add(name);
    tableNames.set(t, name);
    const names = new Set<string>();
    for (const c of t.columns) {
      if (synthetic(c)) {
        columnNames.set(c, c.physicalName.replace(NOT_META, '_'));
        continue;
      }
      const n = free(rewrite(c.physicalName, NOT_NAME) || '_', names, '_');
      names.add(n);
      columnNames.set(c, n);
    }
  }
  const fk = new Set<Column>();
  for (const r of schema.relationships) {
    const child = byId.get(r.childTableId);
    for (const id of r.childColumnIds) {
      const c = child?.columns.find((x) => x.id === id);
      if (c !== undefined) fk.add(c);
    }
  }
  return { byId, tableNames, columnNames, fk };
}

/** 본문과 메타데이터 덩어리를 쓴다. `collapsed`의 연결 테이블은 다대다 한 줄로 접는다 */
function emit(schema: Schema, plan: Plan, collapsed: ReadonlyMap<Table, Junction>): string {
  const out = ['erDiagram'];
  const name = (t: Table): string => plan.tableNames.get(t) as string;
  for (const t of schema.tables) {
    if (collapsed.has(t)) continue;
    const alias =
      t.logicalName === undefined || t.logicalName === ''
        ? ''
        : `["${t.logicalName.replace(NOT_ALIAS, '_')}"]`;
    const attributes = t.columns.filter((c) => !synthetic(c));
    const head = `    ${entity(name(t))}${alias}`;
    if (attributes.length === 0) {
      out.push(head);
      continue;
    }
    out.push(`${head} {`);
    for (const c of attributes) {
      const keys = [c.primaryKey && 'PK', plan.fk.has(c) && 'FK', c.unique === true && 'UK'].filter(
        Boolean,
      );
      out.push(
        `        ${typeText(c)} ${plan.columnNames.get(c) as string}${keys.length > 0 ? ' ' + keys.join(', ') : ''}${
          c.comment === undefined || c.comment === '' ? '' : ` "${safeText(c.comment)}"`
        }`,
      );
    }
    out.push('    }');
  }

  const byA = new Map<Relationship, Junction>();
  const skip = new Set<Relationship>();
  for (const j of collapsed.values()) {
    byA.set(j.a, j);
    skip.add(j.b);
  }
  const rels: string[] = [];
  const junctions: string[] = [];
  let n = 0;
  for (const r of schema.relationships) {
    const parent = plan.byId.get(r.parentTableId);
    const child = plan.byId.get(r.childTableId);
    // 부모나 자식 테이블이 없는 관계는 쓰지 않는다(손실 표)
    if (parent === undefined || child === undefined || skip.has(r)) continue;
    n++;
    const j = byA.get(r);
    if (j !== undefined) {
      // 다대다 줄: left <B 자식 끝><rel><A 자식 끝> right, 라벨은 표시의 원래 라벨
      const marker = (j.table.extra?.[MARKER] as { junction: { left: string; right: string } })
        .junction;
      out.push(
        `    ${entity(name(plan.byId.get(marker.left) as Table))} ${LEFT[j.b.childCardinality] as string}${
          j.identifying ? '--' : '..'
        }${RIGHT[j.a.childCardinality] as string} ${entity(name(plan.byId.get(marker.right) as Table))} : "${safeText(j.label)}"`,
      );
      junctions.push(`junction ${n} "${name(j.table)}"`);
      continue;
    }
    out.push(
      `    ${entity(name(parent))} ${LEFT[r.parentCardinality] as string}${r.identifying ? '--' : '..'}${
        RIGHT[r.childCardinality] as string
      } ${entity(name(child))} : "${safeText(labelOf(r))}"`,
    );
    const columns = (t: Table, ids: readonly string[]): string[] | null => {
      const list = ids.map((id) => t.columns.find((c) => c.id === id));
      return list.every((c) => c !== undefined)
        ? list.map((c) => `${synthetic(c) ? '+' : ''}"${plan.columnNames.get(c) as string}"`)
        : null;
    };
    const p = columns(parent, r.parentColumnIds);
    const c = columns(child, r.childColumnIds);
    // 모든 컬럼 ID가 실제로 있는 관계만. 지은 컬럼은 +"이름"으로 적어 다시 읽을 때 짝을 못 박는다(design.md §6.6)
    if (p !== null && c !== null && p.length > 0 && p.length === c.length) {
      rels.push(`rel ${n} "${name(parent)}"(${p.join(', ')}) "${name(child)}"(${c.join(', ')})`);
    }
  }

  // §8.3 메타데이터 덩어리: 머리 → 위치 → 관계 → 연결 테이블
  const meta = [
    ...schema.tables.flatMap((t) =>
      t.position !== undefined && Number.isFinite(t.position.x) && Number.isFinite(t.position.y)
        ? [`pos "${name(t)}" ${formatNumber(t.position.x)} ${formatNumber(t.position.y)}`]
        : [],
    ),
    ...rels,
    ...junctions,
  ];
  if (meta.length > 0)
    out.push(...[`meta ${META_VERSION}`, ...meta].map((l) => `    %% erd-js:${l}`));
  return out.join('\n') + '\n';
}

// @MX:WARN: [AUTO] 연결 테이블 접기 조건(design.md §5.4). 조건 1·2·3·5는 여기서, 조건 4(다시 지을 값과 같음)는 접은 글을 실제로 다시 읽어 rebuilt가 본다.
// @MX:REASON: 조건이 어긋나면 다대다가 일반 엔티티와 관계 둘로 풀리고 표시만 잃는다. 조건 4의 문맥(1단계로 정해지는 관계, 앞선 접힌 쌍)이
// 다시 읽을 때와 같아야 하므로 다시 읽기를 그대로 돌려 비교한다. 손으로 바꾼 값이 조용히 버려지지 않게 하는 유일한 관문이다.
/** 조건 1·2·3·5. 맞으면 A·B를 담아 돌려준다 */
function junctionOf(t: Table, schema: Schema, byId: ReadonlyMap<string, Table>): Junction | null {
  const marker = t.extra?.[MARKER] as { junction?: Record<string, unknown> } | undefined;
  const j = marker?.junction;
  if (
    typeof j !== 'object' ||
    j === null ||
    typeof j.left !== 'string' ||
    typeof j.right !== 'string' ||
    !byId.has(j.left) ||
    !byId.has(j.right) ||
    typeof j.identifying !== 'boolean' ||
    typeof j.label !== 'string'
  )
    return null;
  // 조건 3: 테이블 속성(위치는 있어도 된다), extra는 표시 키 하나
  if (
    [t.logicalName, t.comment, t.indexes, t.color, t.collapsed, t.groupId].some(
      (v) => v !== undefined,
    ) ||
    Object.keys(t.extra as object).length !== 1
  )
    return null;
  // 조건 1: T를 자식으로 하는 관계가 정확히 둘, 부모가 left·right(자기 다대다면 배열 순서), T를 부모로 하는 관계 없음
  const into = schema.relationships.filter((r) => r.childTableId === t.id);
  if (into.length !== 2 || schema.relationships.some((r) => r.parentTableId === t.id)) return null;
  const [x, y] = into as [Relationship, Relationship];
  const a = x.parentTableId === j.left ? x : y;
  const b = a === x ? y : x;
  if (a.parentTableId !== j.left || b.parentTableId !== j.right) return null;
  // 조건 2: 두 관계는 식별, 부모 끝 one, 자식 끝 다수, 그 밖의 키 없음
  for (const r of [a, b]) {
    if (
      !r.identifying ||
      r.parentCardinality !== 'one' ||
      !isMany(r.childCardinality) ||
      [r.name, r.onDelete, r.onUpdate, r.constraintName, r.phrase, r.route, r.extra].some(
        (v) => v !== undefined,
      )
    )
      return null;
  }
  return { table: t, a, b, identifying: j.identifying, label: j.label };
}

/** 조건 4: 다시 읽은 연결 테이블의 컬럼과 두 관계의 컬럼 짝·소유 목록(정규형)이 T·A·B와 같은가 */
function rebuilt(j: Junction, back: Schema, plan: Plan): boolean {
  const id = plan.tableNames.get(j.table) as string;
  const t = back.tables.find((x) => x.id === id);
  const [a, b] = back.relationships.filter((r) => r.childTableId === id);
  if (t === undefined || a === undefined || b === undefined) return false;
  // 다시 읽은 연결 테이블 ID는 바꾼 이름이다. 비교는 T의 ID로 한다(design.md §5.4 "빈 연결 테이블의 ID·이름은 T의 것")
  const map = (cid: string): string =>
    cid.startsWith(`${id}.`) ? j.table.id + cid.slice(id.length) : cid;
  return (
    same(
      // 컬럼 꾸밈은 Mermaid에 쓰지 않으므로(버림) 비교에서 뺀다: 꾸밈 때문에 접기가 깨지지 않게(SPEC-STYLE-001 DS18)
      j.table.columns.map((c) => ({ ...c, style: undefined })),
      t.columns.map((c) => ({ ...c, id: map(c.id) })),
    ) &&
    [
      [j.a, a],
      [j.b, b],
    ].every(
      ([o, r]) =>
        same(o?.parentColumnIds, r?.parentColumnIds) &&
        same(o?.childColumnIds, r?.childColumnIds.map(map)) &&
        // 정규화 뒤 비교: 전부 소유를 명시한 목록과 키 없음이 같다(.erd를 거친 스키마, plan-audit 2회차 N3)
        same(
          normalizeOwnedChildColumnIds(o as Relationship).ownedChildColumnIds,
          r?.ownedChildColumnIds?.map(map),
        ),
    )
  );
}

/** 키 순서와 상관없는 깊은 비교(값이 undefined인 키는 없는 것으로 본다) */
function same(x: unknown, y: unknown): boolean {
  if (x === y) return true;
  if (typeof x !== 'object' || typeof y !== 'object' || x === null || y === null) return false;
  if (Array.isArray(x) !== Array.isArray(y)) return false;
  const o = x as Record<string, unknown>;
  const p = y as Record<string, unknown>;
  const keys = (v: Record<string, unknown>): string[] =>
    Object.keys(v).filter((k) => v[k] !== undefined);
  return keys(o).length === keys(p).length && keys(o).every((k) => same(o[k], p[k]));
}

/** 지은 컬럼인가(DD11 표시) */
function synthetic(c: Column): boolean {
  const m = c.extra?.[MARKER] as { synthetic?: unknown } | undefined;
  return m?.synthetic === true;
}

/** §9.2.2 4단계: 맨 이름 꼴이고 W·예약어가 아니면 그대로, 아니면 따옴표 */
const entity = (name: string): string =>
  BARE.test(name) && !W.test(name) && !reserved(name) ? name : `"${name}"`;

/** §9.2.4·§9.2.5 1~3단계: 허용 밖 글자를 `_`로, 첫 글자가 영문자·`_`·U+00C0 이상이 아니면 앞에 `_`, 예약어면 앞에 `_` */
function rewrite(raw: string, bad: RegExp): string {
  let s = raw.replace(bad, '_');
  if (s !== '' && !FIRST.test(s)) s = '_' + s;
  return reserved(s) ? '_' + s : s;
}

/** §9.2.5 타입 글자. `(`가 없으면 길이, 아니면 정밀도(·소수 자릿수)를 붙인다 */
function typeText(c: Column): string {
  const args = c.dataType.includes('(')
    ? ''
    : c.length !== undefined
      ? `(${c.length})`
      : c.precision !== undefined
        ? `(${c.precision}${c.scale === undefined ? '' : `,${c.scale}`})`
        : '';
  return rewrite(c.dataType + args, NOT_TYPE) || 'unknown';
}

// 최상위 이름은 core의 단축 속성 이름(`text`, `label` 등)과 겹치지 않게 짓는다. 겹치면 소비자 번들에서 esbuild가 core 쪽 이름을 바꿔
// `{ text }`가 `{ text: text2 }`로 풀리고 0바이트 증가 검사 (다)가 core 글자 변화로 본다
/** §9.2.6 설명·라벨: `"`는 `'`, 제어 글자는 빈칸 하나 */
const safeText = (s: string): string => s.replace(/"/g, "'").replace(CONTROL, ' ');

/** DD2 라벨: name → phrase.parent → phrase.child → 빈 글. 빈 값은 건너뛴다 */
const labelOf = (r: Relationship): string => r.name || r.phrase?.parent || r.phrase?.child || '';
