// 엔티티·속성 → 테이블·컬럼, 관계 방향, 연결 테이블, FK 대응과 짓기, 위치 (SPEC-MERMAID-001 design.md §3.2~§3.4, §4.2, §5, §6, §8.2).
// FK 대응은 두 단계다: 1단계 = `%% erd-js:rel` 메타데이터(위상 순서), 2단계 = 남은 관계의 맞춤·짓기(관계 순서).
import {
  applyCreateRelationshipRule,
  normalizeOwnedChildColumnIds,
  sameColumnType,
} from '@erd-js/core/model';
import type {
  ChildCardinality,
  Column,
  ErdSyntaxIssue,
  ParentCardinality,
  Relationship,
  Schema,
  Table,
  UnknownFields,
} from '@erd-js/core/model';
import type { MetaColumn, RelMeta } from './meta.js';
import type { MermaidDocument, RelationshipDraft } from './read.js';
import { isMany } from './symbols.js';

/** 어댑터 표시 키: 지은 컬럼(`{ synthetic: true }`)과 연결 테이블(`{ junction: … }`)의 `extra` 키(design.md §5.2, DD11) */
export const MARKER = 'erd-js:mermaid';

/** 이어야 할 관계 하나(방향이 정해진 것). 다대다 줄은 연결 테이블로 가는 둘이 된다 */
interface Link {
  readonly parent: Table;
  readonly child: Table;
  readonly identifying: boolean;
  readonly parentCardinality: ParentCardinality;
  readonly childCardinality: ChildCardinality;
  readonly name: string | undefined;
  readonly draft: RelationshipDraft;
  /** 관계 문장 순번(1부터, 다대다 줄 포함) */
  readonly n: number;
  /** 자식이 연결 테이블이다. 규칙이 만든 컬럼에 지은 표시를 달지 않는다(design.md §6.3) */
  readonly junction: boolean;
}

/** 1단계 걸음 1을 통과한 `rel` 줄. 컬럼 자리마다 글에 적힌 컬럼(`+`가 아님) 또는 `+` 이름 */
interface RelLine {
  readonly meta: RelMeta;
  readonly link: Link;
  readonly parent: readonly Slot[];
  readonly child: readonly Slot[];
}

type Slot = { readonly column: Column } | { readonly key: string; readonly name: string };

export interface BuildResult {
  readonly schema: Schema;
  /** `mermaid.synthesized-column` 경고(관계마다 하나)와 메타데이터 맞춤 경고 */
  readonly issues: ErdSyntaxIssue[];
}

/** 읽은 문장으로 스키마를 만든다. 같은 문서는 늘 같은 스키마(ID 포함)가 된다 */
export function buildSchema(doc: MermaidDocument): BuildResult {
  const tables: Table[] = [];
  const byId = new Map<string, Table>();
  /** FK 표시가 있던 컬럼(맞춤 후보). 컬럼 ID는 지은 컬럼과 겹칠 수 있어 객체로 기억한다 */
  const marked = new Set<Column>();
  const columnIds = new Set<string>();
  const issues: ErdSyntaxIssue[] = [];
  const mismatch = (at: { line: number; column: number }, message: string): void => {
    issues.push({
      line: at.line,
      column: at.column,
      message,
      drop: 'line',
      detail: ['mermaid.meta-mismatch'],
    });
  };

  // §3.2·§3.3·§3.4: 테이블 = 처음 나온 순서, 컬럼 ID = <테이블 ID>.<속성 이름>, 스키마 전체에서 겹치면 #2, #3…
  for (const e of doc.entities.values()) {
    const table: Table = {
      id: e.name,
      physicalName: e.name,
      ...(e.alias === undefined ? {} : { logicalName: e.alias }),
      columns: [],
    };
    for (const a of e.attributes) {
      const column: Column = {
        id: free(`${table.id}.${a.name}`, columnIds, '#'),
        physicalName: a.name,
        dataType: a.type,
        // DD9: `?`가 있으면 NULL 허용, 없으면 PK는 NOT NULL, 그 밖은 NULL 허용
        nullable: a.optional || !a.pk,
        primaryKey: a.pk,
        ...(a.uk ? { unique: true } : {}),
        ...(a.comment === undefined ? {} : { comment: a.comment }),
      };
      columnIds.add(column.id);
      table.columns.push(column);
      if (a.fk) marked.add(column);
    }
    tables.push(table);
    byId.set(table.id, table);
  }

  // §5.1 1단계: 연결 테이블 이름은 맞는 junction 줄의 이름, 없으면 <L>_<R>. 순번이 다대다 줄이 아니거나 두 번째 줄이면 어긋남
  const junctionNames = new Map<number, string>();
  for (const j of doc.meta.junctions) {
    const d = doc.relationships[j.n - 1];
    if (d === undefined || !isMany(d.leftCard) || !isMany(d.rightCard)) {
      mismatch(j, 'Junction metadata does not refer to a many-to-many statement');
    } else if (junctionNames.has(j.n) || j.name === '') {
      mismatch(j, 'Ignored a second or empty junction metadata line');
    } else junctionNames.set(j.n, j.name);
  }

  // §4.2 방향, §5.1 연결 테이블(모든 엔티티 뒤, 다대다 줄 순서)
  const links: Link[] = [];
  doc.relationships.forEach((d, i) => {
    const n = i + 1;
    const left = byId.get(d.left) as Table;
    const right = byId.get(d.right) as Table;
    if (isMany(d.leftCard) && isMany(d.rightCard)) {
      const name = free(junctionNames.get(n) ?? `${left.id}_${right.id}`, byId, '_');
      const marker: UnknownFields = {
        [MARKER]: {
          junction: { left: left.id, right: right.id, identifying: d.identifying, label: d.label },
        },
      };
      const junction: Table = { id: name, physicalName: name, columns: [], extra: marker };
      tables.push(junction);
      byId.set(name, junction);
      // L 하나에 J 줄은 R의 수만큼(childCardinality = cR), R → J는 cL. 두 관계는 늘 식별이고 이름이 없다
      const edge = {
        identifying: true,
        parentCardinality: 'one',
        name: undefined,
        draft: d,
        n,
        junction: true,
      } as const;
      links.push({ ...edge, parent: left, child: junction, childCardinality: d.rightCard });
      links.push({ ...edge, parent: right, child: junction, childCardinality: d.leftCard });
    } else {
      // 한쪽만 다수면 다수가 아닌 쪽이 부모(뒤집음). 둘 다 다수가 아니면 왼쪽이 부모. 부모 끝은 그래서 늘 one·zeroOrOne
      const flip = isMany(d.leftCard);
      links.push({
        parent: flip ? right : left,
        child: flip ? left : right,
        identifying: d.identifying,
        parentCardinality: (flip ? d.rightCard : d.leftCard) as ParentCardinality,
        childCardinality: flip ? d.leftCard : d.rightCard,
        name: d.label === '' ? undefined : d.label,
        draft: d,
        n,
        junction: false,
      });
    }
  });

  // §6 1단계: 맞는 rel 줄이 있는 관계를 먼저 되살린다. 결과는 링크 자리에 둔다
  const result = new Map<Link, Relationship>();
  restoreFromMetadata(links, doc.meta.rels, result, mismatch);

  // §6 2단계: 남은 관계를 관계 순서로 맞춤(6.2) → core 규칙(6.3). "이미 정해진 관계"(core 규칙의 문맥)는 1단계 전부와 앞서 이은 관계다
  const rest = links.filter((l) => !result.has(l));
  const done = links.filter((l) => result.has(l)).map((l) => result.get(l) as Relationship);
  const fixedChildColumns = new Set(
    done.flatMap((r) => r.childColumnIds.map((id) => scopedKey(r.childTableId, id))),
  );
  const childCount = new Map<string, number>();
  for (const l of rest) childCount.set(l.child.id, (childCount.get(l.child.id) ?? 0) + 1);
  for (const l of rest) {
    const r = connect(l, done, marked, childCount, fixedChildColumns, issues);
    done.push(r);
    result.set(l, r);
  }
  // §3.4 관계 ID = r<N>, 최종 관계 배열 순서(문장 순서)
  const relationships = links.map((l, i) => ({
    ...(result.get(l) as Relationship),
    id: `r${i + 1}`,
  }));

  // §8.2 pos: 그 이름의 테이블(연결 테이블 포함)에 위치. 같은 테이블의 두 번째 줄은 어긋남(처음 것이 이긴다)
  const placed = new Set<string>();
  for (const p of doc.meta.pos) {
    const table = byId.get(p.table);
    if (table === undefined || placed.has(p.table)) {
      mismatch(p, 'Position metadata names no table or repeats a table');
      continue;
    }
    placed.add(p.table);
    table.position = { x: p.x, y: p.y };
  }
  return {
    schema: { version: 1, tables, relationships, groups: [], subjectAreas: [] },
    issues,
  };
}

// @MX:WARN: [AUTO] §6.1 1단계는 관계 순서가 아니라 컬럼을 만드는 순서(위상 순서, Kahn 방식, 고를 수 있는 줄 중 n이 가장 작은 줄)로 적용한다.
// @MX:REASON: 관계 순서로 바꾸면 받은 키 사슬이 관계 순서와 거꾸로 놓인 글(plan-audit 3회차 반례 바)에서 부모 쪽 지은 키가 아직 없어
// 뿌리 키(int)로 지어지고 자식 쪽 지은 키 타입이 바뀐다. 고리 처리의 int 뿌리 키는 손으로 고친 메타데이터에서만 쓰는 결정적인 풀이다.
/** §6.1 1단계. 맞는 rel 줄을 위상 순서로 적용해 관계를 `result`에 둔다. 어긋난 줄의 관계는 2단계로 간다 */
function restoreFromMetadata(
  links: readonly Link[],
  rels: readonly RelMeta[],
  result: Map<Link, Relationship>,
  mismatch: (at: RelMeta, message: string) => void,
): void {
  // 걸음 1: 줄마다 모양 확인
  const accepted = new Map<number, RelLine>();
  for (const meta of rels) {
    const link = links.find((l) => l.n === meta.n && !l.junction);
    const problem =
      link === undefined
        ? 'no relationship statement has this number'
        : accepted.has(meta.n)
          ? 'a second line for the same relationship'
          : link.parent.id !== meta.parent || link.child.id !== meta.child
            ? 'the parent or child name differs from the relationship'
            : meta.parentColumns.length !== meta.childColumns.length ||
                repeats(meta.parentColumns) ||
                repeats(meta.childColumns)
              ? 'the column lists differ in length or repeat a name'
              : undefined;
    const parent =
      link === undefined || problem !== undefined ? null : slots(link.parent, meta.parentColumns);
    const child = parent === null ? null : slots((link as Link).child, meta.childColumns);
    if (problem !== undefined || parent === null || child === null) {
      mismatch(
        meta,
        `Ignored relationship metadata: ${problem ?? 'a column name does not match the written attributes'}`,
      );
      continue;
    }
    accepted.set(meta.n, { meta, link: link as Link, parent, child });
  }

  // 걸음 2: 자식 쪽 +"N"이 (자식 테이블, N)을 만든다. 부모 쪽 +"N"은 그 컬럼을 쓴다(만드는 줄이 없으면 뿌리 지은 키)
  const producers = new Map<string, RelLine[]>();
  for (const l of accepted.values())
    for (const s of l.child)
      if ('key' in s) producers.set(s.key, [...(producers.get(s.key) ?? []), l]);
  const created = new Map<string, Column>();
  const failed = new Set<RelLine>();
  const pending = [...accepted.values()].sort((a, b) => a.meta.n - b.meta.n);
  const waits = (l: RelLine): string[] =>
    l.parent.flatMap((s) =>
      'key' in s && !created.has(s.key) && producers.has(s.key) ? [s.key] : [],
    );
  const fail = (l: RelLine, message: string): void => {
    failed.add(l);
    // 고를 수 있는 줄은 이미 pending에서 빠졌다. indexOf가 -1이면 splice(-1)이 마지막 줄을 지우므로 막는다
    const i = pending.indexOf(l);
    if (i >= 0) pending.splice(i, 1);
    mismatch(l.meta, `Ignored relationship metadata: ${message}`);
  };

  // 걸음 3·4: 고를 수 있는 줄 중 n이 가장 작은 줄을 적용하고 되풀이한다
  while (pending.length > 0) {
    const ready = pending.find((l) => waits(l).length === 0);
    if (ready !== undefined) {
      pending.splice(pending.indexOf(ready), 1);
      if (!apply(ready, created, result))
        fail(ready, 'contradicting metadata for a synthesized column type');
      continue;
    }
    const orphaned = pending.filter((l) =>
      waits(l).some((k) => (producers.get(k) as RelLine[]).every((p) => failed.has(p))),
    );
    if (orphaned.length > 0) {
      for (const l of orphaned) fail(l, 'producer failed for a synthesized parent column');
      continue;
    }
    // 고리: n이 가장 작은 줄이 기다리는 부모 쪽 컬럼을 int 뿌리 키로 짓고 그 줄을 적용한다
    const l = pending[0] as RelLine;
    if (!apply(l, created, result)) {
      fail(l, 'contradicting metadata for a synthesized column type');
      continue;
    }
    pending.shift();
    mismatch(l.meta, 'Resolved cyclic metadata with an int root key');
  }
}

/** 걸음 1의 컬럼 이름 확인: `+`가 없으면 글에 적힌 컬럼, `+`면 같은 이름의 글에 적힌 컬럼이 없음. 어긋나면 null */
function slots(table: Table, names: readonly MetaColumn[]): Slot[] | null {
  const out: Slot[] = [];
  for (const { name, plus } of names) {
    const column = table.columns.find((c) => c.physicalName === name);
    if (plus === (column !== undefined)) return null;
    out.push(column === undefined ? { key: scopedKey(table.id, name), name } : { column });
  }
  return out;
}

const repeats = (names: readonly MetaColumn[]): boolean =>
  new Set(names.map((c) => c.name)).size !== names.length;

// @MX:WARN: [AUTO] §6.1 자식 쪽 + 컬럼은 core 규칙(applyCreateRelationshipRule)이 새 소유 컬럼에 주는 값을 따라 만든다(타입 복사, NULL·PK, 식별이면
// 마지막 PK 바로 뒤, 아니면 끝). 이어 쓸 때는 core가 연결한 컬럼에 하는 바꾸기(식별이면 PK·NOT NULL, 자리 그대로)를 따른다(plan-audit 5회차 N11).
// @MX:REASON: 첫 읽기(core 규칙)와 다시 읽기(이 함수)가 같은 컬럼을 내야 serialize 고정점(REQ-MMD-010)과 다이아몬드 통합(AC-MMD-012 (다))이 선다.
// core 규칙이 새 컬럼 값이나 연결 컬럼 바꾸기를 바꾸면 이 함수도 같이 고쳐야 한다.
/** rel 줄 하나를 적용한다. 지은 컬럼 타입이 모순이면 아무것도 바꾸지 않고 false. 아직 없는 부모 쪽 + 컬럼은 뿌리 키로 짓는다 */
function apply(l: RelLine, created: Map<string, Column>, result: Map<Link, Relationship>): boolean {
  const { link } = l;
  const { parent, child, identifying, parentCardinality } = link;
  // 뿌리 지은 키(아직 없으면 §6.4 모양 int)
  const root = { dataType: 'int' };
  const parentColumns = l.parent.map((s) =>
    'column' in s ? s.column : (created.get(s.key) ?? root),
  );
  // 모순 확인을 먼저 한다: 이미 지은 같은 이름 컬럼은 짝 부모 컬럼과 타입이 같을 때만 이어 쓴다
  const contradicts = l.child.some(
    (s, i) =>
      'key' in s &&
      created.has(s.key) &&
      !sameColumnType(created.get(s.key) as Column, parentColumns[i] as Column),
  );
  if (contradicts) return false;
  l.parent.forEach((s, i) => {
    if ('key' in s && !created.has(s.key)) {
      const column = synthesizeKey(parent, s.name);
      created.set(s.key, column);
      parentColumns[i] = column;
    }
  });
  const owned: string[] = [];
  let continued = false;
  const childColumnIds = l.child.map((s, i) => {
    if ('column' in s) return s.column.id;
    const existing = created.get(s.key);
    if (existing !== undefined) {
      continued = true;
      if (identifying) {
        existing.primaryKey = true;
        existing.nullable = false;
      }
      return existing.id;
    }
    const p = parentColumns[i] as Column;
    const column: Column = {
      id: free(`${child.id}.${s.name}`, new Set(child.columns.map((c) => c.id)), '#'),
      ...(p.logicalName === undefined ? {} : { logicalName: p.logicalName }),
      physicalName: s.name,
      dataType: p.dataType,
      ...(p.length === undefined ? {} : { length: p.length }),
      ...(p.precision === undefined ? {} : { precision: p.precision }),
      ...(p.scale === undefined ? {} : { scale: p.scale }),
      ...(p.physicalTypes === undefined ? {} : { physicalTypes: { ...p.physicalTypes } }),
      nullable: !(identifying || parentCardinality === 'one'),
      primaryKey: identifying,
      extra: synthetic(),
    };
    child.columns.splice(identifying ? keyEnd(child.columns) : child.columns.length, 0, column);
    created.set(s.key, column);
    owned.push(column.id);
    return column.id;
  });
  result.set(
    link,
    normalizeOwnedChildColumnIds({
      id: '',
      ...(link.name === undefined ? {} : { name: link.name }),
      parentTableId: parent.id,
      parentColumnIds: parentColumns.map((c) => (c as Column).id),
      childTableId: child.id,
      childColumnIds,
      // 이 줄이 지은 자식 쪽 + 컬럼. 지은 것도 이어 쓴 +도 없으면 키 없음
      ...(owned.length > 0 || continued ? { ownedChildColumnIds: owned } : {}),
      identifying,
      parentCardinality,
      childCardinality: link.childCardinality,
    }),
  );
  return true;
}

// @MX:WARN: [AUTO] applyCreateRelationshipRule의 문맥 모양(앞서 이은 관계, parentTableId)에 기댄다. `.erd` 자식 컬럼 생략 줄과 같은 모양이다
// (formats/erd/parse.ts:1145-1157). core 규칙이 바뀌면 지은 컬럼 이름(<부모>_<PK>, _2)·NULL·식별 PK가 함께 바뀐다.
// @MX:REASON: REQ-MMD-007·008은 규칙을 다시 구현하지 않고 core 공개 함수를 그대로 쓰기로 했다(DD3·DD12, plan.md §G). 문맥을 빼면 같은 부모를
// 두 번 참조하는 관계가 한 컬럼에 붙고(판정 1a), 받은 키 이름·다이아몬드 통합(뿌리 키)이 `.erd`와 달라진다.
/** 관계 하나를 잇는다: 부모 키(없으면 id를 짓고), FK 표시 속성 맞춤, core 규칙 */
function connect(
  l: Link,
  done: readonly Relationship[],
  marked: ReadonlySet<Column>,
  childCount: ReadonlyMap<string, number>,
  fixedChildColumns: ReadonlySet<string>,
  issues: ErdSyntaxIssue[],
): Relationship {
  const { parent, child } = l;
  const made: string[] = [];
  let keys = parent.columns.filter((c) => c.primaryKey);
  if (keys.length === 0) {
    const id = synthesizeKey(
      parent,
      free('id', new Set(parent.columns.map((c) => c.physicalName)), '_'),
    );
    keys = [id];
    made.push(id.physicalName);
  }
  const choices = matchChildColumns(l, keys, done, marked, childCount, fixedChildColumns);
  const result = applyCreateRelationshipRule({
    parentColumns: keys,
    child,
    selfReference: parent === child,
    parentTableName: parent.physicalName,
    parentTableLogicalName: parent.logicalName,
    identifying: l.identifying,
    parentCardinality: l.parentCardinality,
    context: { relationships: done, parentTableId: parent.id },
    // 하나라도 골랐으면 선택을 넘긴다(못 고른 자리는 null = 새 소유 컬럼). 하나도 못 골랐으면 규칙 전체
    ...(choices.some((c) => c !== null) ? { choices } : {}),
  });
  if (!l.junction) {
    for (const id of result.ownedChildColumnIds) {
      const column = child.columns.find((c) => c.id === id) as Column;
      column.extra = synthetic();
      made.push(column.physicalName);
    }
  }
  if (made.length > 0) {
    issues.push({
      line: l.draft.line,
      column: l.draft.column,
      message: 'Synthesized key columns so that the relationship has a column pair',
      drop: 'none',
      detail: ['mermaid.synthesized-column', ...made],
    });
  }
  // §6.3: read가 내는 모든 관계의 ownedChildColumnIds는 정규형이다(전부 소유면 키 없음)
  return normalizeOwnedChildColumnIds({
    id: '',
    ...(l.name === undefined ? {} : { name: l.name }),
    parentTableId: parent.id,
    parentColumnIds: keys.map((c) => c.id),
    childTableId: child.id,
    childColumnIds: result.childColumnIds,
    ownedChildColumnIds: result.ownedChildColumnIds,
    identifying: l.identifying,
    parentCardinality: l.parentCardinality,
    childCardinality: l.childCardinality,
  });
}

/**
 * §6.2 FK 표시 속성 맞춤. 부모 키 컬럼마다 자식에서 고른 컬럼 ID, 못 고르면 null.
 * 후보 제외는 core 사전 검사(precheckChildColumns, 비공개)의 repeat·type·self·childKey와 규칙 함수의 판정 1a를 공개 함수만으로 지킨다
 */
function matchChildColumns(
  l: Link,
  keys: readonly Column[],
  done: readonly Relationship[],
  marked: ReadonlySet<Column>,
  childCount: ReadonlyMap<string, number>,
  fixedChildColumns: ReadonlySet<string>,
): (string | null)[] {
  const { parent, child } = l;
  const candidates = child.columns.filter((c) => marked.has(c));
  // 판정 1a: 같은 부모 테이블에서 오는 이미 정해진 관계가 자식 컬럼으로 쓰는 컬럼은 고르지 않는다
  const sameParent = new Set(
    done
      .filter((r) => r.parentTableId === parent.id && r.childTableId === child.id)
      .flatMap((r) => r.childColumnIds),
  );
  const picked = new Set<Column>();
  const allowed = (c: Column, p: Column): boolean =>
    !picked.has(c) && // repeat
    sameColumnType(c, p) && // type
    c !== p && // self
    (l.identifying || !c.primaryKey) && // childKey
    !sameParent.has(c.id);
  // 규칙 3: 부모 키 하나, 자식의 FK 표시 속성 하나(1단계 관계의 자식 컬럼이 아님), 2단계에서 그 자식 테이블을 자식으로 하는 관계가 이것 하나뿐
  const only = candidates[0];
  const single =
    keys.length === 1 &&
    candidates.length === 1 &&
    !fixedChildColumns.has(scopedKey(child.id, (only as Column).id)) &&
    childCount.get(child.id) === 1;
  const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
  return keys.map((p) => {
    const pool = candidates.filter((c) => allowed(c, p));
    const hit =
      pool.find((c) => same(c.physicalName, p.physicalName)) ?? // 규칙 1
      pool.find((c) => same(c.physicalName, `${parent.physicalName}_${p.physicalName}`)) ?? // 규칙 2
      (single ? pool[0] : undefined); // 규칙 3
    if (hit === undefined) return null;
    picked.add(hit);
    return hit.id;
  });
}

/** §6.4 맨 앞에 지은 키(int, PK, NOT NULL, 지은 표시)를 짓는다. 2단계는 `id`(겹치면 id_2…), 1단계는 줄에 적힌 이름 */
function synthesizeKey(table: Table, name: string): Column {
  const column: Column = {
    id: free(`${table.id}.${name}`, new Set(table.columns.map((c) => c.id)), '#'),
    physicalName: name,
    dataType: 'int',
    nullable: false,
    primaryKey: true,
    extra: synthetic(),
  };
  table.columns.unshift(column);
  return column;
}

/** 지은 컬럼 표시(DD11). 컬럼마다 새 객체 */
const synthetic = (): UnknownFields => ({ [MARKER]: { synthetic: true } });

/**
 * 테이블 범위 키(컬럼 ID·이름은 테이블 안에서만 유일하다). 이름을 `key`로 두면 소비자 번들에서 esbuild가 core 안쪽 `key`를 `key2`로 바꿔
 * `{ key }`가 `{ key: key2 }`로 풀리고 0바이트 증가 검사 (다)가 core 글자 변화로 본다
 */
const scopedKey = (tableId: string, name: string): string => `${tableId}\u0000${name}`;

/** 마지막 PK 컬럼 바로 뒤 위치(PK가 없으면 맨 앞, core 규칙과 같음) */
function keyEnd(columns: readonly Column[]): number {
  let end = 0;
  columns.forEach((c, i) => {
    if (c.primaryKey) end = i + 1;
  });
  return end;
}

/** 비어 있는 값: `base`, 아니면 처음 비는 `<base><sep>2`, `<base><sep>3`… (core freeName·freeId와 같은 꼴) */
export function free(base: string, taken: { has(key: string): boolean }, sep: string): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}${sep}${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
