// 문장(source.ts) → 스키마. 글에 없는 테이블·컬럼을 짓지 않는다: 다대다는 양쪽 끝이 여럿인 관계 하나, FK를 적지 않은 관계는 컬럼 쌍 없는 관계다.
// 원문의 어느 문장이 어느 요소가 되었는지(Reading)를 함께 돌려주어 쓰기(write.ts)가 바뀐 곳만 고친다.
import { ErdError, FOREIGN_KEY_MARK, sameColumnType } from '@erd-js/core/model';
import type {
  Column,
  FormatReadResult,
  Group,
  ParentCardinality,
  Relationship,
  Schema,
  Table,
} from '@erd-js/core/model';
import {
  lineColumns,
  parseSource,
  type Attribute,
  type RelationshipStatement,
  type Source,
  type SourceIssue,
  type StyleStatement,
  type Subgraph,
} from './source.js';
import { free, isErrorKind, isMany } from './symbols.js';

/** 글에 나온 엔티티 하나. subgraph ID와 같은 이름은 엔티티가 아니다(Mermaid도 그리지 않는다) */
export interface Entity {
  readonly name: string;
  readonly table: Table;
  /** 테이블 컬럼과 같은 순서의 속성(이름이 겹쳐 버린 것은 뺀다) */
  readonly attributes: readonly Attribute[];
  /** 바로 든 subgraph(먼저 닫힌 것이 갖는다) */
  readonly subgraph: Subgraph | null;
}

export interface Edge {
  readonly statement: RelationshipStatement;
  readonly relationship: Relationship;
  /** 오른쪽이 부모인가 */
  readonly flipped: boolean;
}

export interface Reading {
  readonly source: Source;
  readonly schema: Schema;
  readonly issues: readonly SourceIssue[];
  readonly entities: ReadonlyMap<string, Entity>;
  readonly edges: readonly Edge[];
  /** 그룹과 같은 순서의 subgraph */
  readonly subgraphs: readonly Subgraph[];
  /** 글이 선택 타입 `?`를 쓰는가. 쓰면 표시 없는 속성은 NOT NULL이다 */
  readonly marksOptional: boolean;
}

// @MX:NOTE: [AUTO] read는 erDiagram인 글에는 어떤 글이 와도 던지지 않는다. erDiagram이 아닐 때만 ErdError(INVALID_SCHEMA)를 던지고,
// 호스트는 이 던짐을 판별로 쓴다. 이슈 목록은 줄·열 순서다.
/** Mermaid 글을 읽어 스키마와 이슈 목록을 돌려준다 */
export function readMermaid(text: string): FormatReadResult {
  const reading = readSource(text);
  if (reading === null) {
    throw new ErdError(
      'INVALID_SCHEMA',
      'Not a Mermaid erDiagram: the first meaningful line does not start with erDiagram',
    );
  }
  const at = lineColumns(text);
  return {
    schema: reading.schema,
    errors: reading.issues.map((i) => ({
      ...at(i.at),
      message: i.message,
      drop: isErrorKind(i.kind) ? 'line' : 'element',
      detail: [i.kind, ...i.detail],
    })),
  };
}

/** 글을 읽는다. erDiagram이 아니면 null. 같은 글은 늘 같은 스키마(ID 포함)가 된다 */
export function readSource(text: string): Reading | null {
  const source = parseSource(text);
  return source === null ? null : build(source);
}

interface Draft {
  alias: string;
  readonly attributes: Attribute[];
  readonly classes: string[];
  readonly styles: string[];
  subgraph: Subgraph | null;
  /** 엔티티를 가진 subgraph가 닫힌 자리(먼저 닫힌 것이 이긴다) */
  closedAt: number;
}

function build(source: Source): Reading {
  const issues = [...source.issues];
  const drafts = new Map<string, Draft>();
  const subgraphs: Subgraph[] = [];
  const groupStyles = new Map<string, { classes: string[]; styles: string[] }>();
  const classDefs = new Map<string, string[]>();
  const mention = (name: string, subgraph: Subgraph | null): Draft => {
    let d = drafts.get(name);
    if (d === undefined) {
      d = {
        alias: '',
        attributes: [],
        classes: [],
        styles: [],
        subgraph: null,
        closedAt: Infinity,
      };
      drafts.set(name, d);
    }
    if (subgraph !== null && subgraph.end < d.closedAt) {
      d.subgraph = subgraph;
      d.closedAt = subgraph.end;
    }
    return d;
  };
  for (const s of source.statements) if (s.kind === 'subgraph') subgraphs.push(s);
  const groupNames = new Set(subgraphs.map((s) => s.ref.name));

  const kept: RelationshipStatement[] = [];
  for (const s of source.statements) {
    switch (s.kind) {
      case 'entity': {
        const d = mention(s.ref.name, s.parent);
        if (d.alias === '' && s.alias !== null) d.alias = s.alias.text;
        d.attributes.push(...s.attributes);
        d.classes.push(...s.classes);
        break;
      }
      case 'relationship': {
        mention(s.left.name, s.parent).classes.push(...s.leftClasses);
        mention(s.right.name, s.parent).classes.push(...s.rightClasses);
        const group = [s.left, s.right].find((r) => groupNames.has(r.name));
        if (group === undefined) kept.push(s);
        else
          issues.push({
            kind: 'mermaid.subgraph-relationship',
            at: s.start,
            message: 'A relationship to a subgraph is kept in the text but not drawn',
            detail: [group.name],
          });
        break;
      }
      case 'classDef':
        for (const { name } of s.ids)
          classDefs.set(name, [...(classDefs.get(name) ?? []), ...s.styles.map((x) => x.text)]);
        break;
      case 'class':
      case 'style':
        applyStyle(s, drafts, groupNames, groupStyles);
    }
  }

  // Mermaid처럼 꾸밈은 클래스 → 직접 준 style 순서로 덮고, 클래스가 없는 요소에만 default 클래스가 걸린다
  const css = (classes: readonly string[], styles: readonly string[], prop: string) => {
    const names = classes.length > 0 ? classes : ['default'];
    return [...names.flatMap((c) => classDefs.get(c) ?? []), ...styles].reduce<string | undefined>(
      (found, s) => {
        const m = /^([\w-]+)\s*:\s*(.*)$/.exec(s);
        return m?.[1]?.toLowerCase() === prop ? cssColor(m[2] as string) : found;
      },
      undefined,
    );
  };

  const groups: Group[] = [];
  const groupIds = new Map<Subgraph, string>();
  const takenGroups = new Set<string>();
  for (const g of subgraphs) {
    const id = free(g.ref.name, takenGroups, '@');
    takenGroups.add(id);
    groupIds.set(g, id);
    const look = groupStyles.get(g.ref.name) ?? { classes: [], styles: [] };
    // default 클래스는 엔티티에만 건다
    const color = look.classes.length + look.styles.length > 0;
    const stroke = color ? css(look.classes, look.styles, 'stroke') : undefined;
    const fill = color ? css(look.classes, look.styles, 'fill') : undefined;
    groups.push({
      id,
      name: g.title,
      ...(stroke === undefined ? {} : { color: stroke }),
      ...(fill === undefined ? {} : { fill }),
    });
  }

  const marksOptional = [...drafts.values()].some((d) => d.attributes.some((a) => a.optional));
  const entities = new Map<string, Entity>();
  const columnIds = new Set<string>();
  const marked = new Set<Column>();
  for (const [name, d] of drafts) {
    if (groupNames.has(name)) continue;
    const color = css(d.classes, d.styles, 'fill');
    const table: Table = {
      id: name,
      physicalName: name,
      ...(d.alias === '' ? {} : { logicalName: d.alias }),
      columns: [],
      ...(color === undefined ? {} : { color }),
      ...(d.subgraph === null ? {} : { groupId: groupIds.get(d.subgraph) as string }),
    };
    const attributes: Attribute[] = [];
    const names = new Set<string>();
    for (const a of d.attributes) {
      if (names.has(a.name)) {
        issues.push({
          kind: 'mermaid.duplicate-attribute',
          at: a.start,
          message: 'An attribute repeats a name of the same entity and is not drawn',
          detail: [name, a.name],
        });
        continue;
      }
      names.add(a.name);
      const primaryKey = a.star || a.keys.includes('PK');
      const column: Column = {
        id: free(`${name}.${a.name}`, columnIds, '#'),
        physicalName: a.name,
        dataType: a.type,
        nullable: a.optional || !(primaryKey || marksOptional),
        primaryKey,
        ...(a.keys.includes('UK') ? { unique: true } : {}),
        ...(a.comment === '' ? {} : { comment: a.comment }),
      };
      columnIds.add(column.id);
      if (a.keys.includes('FK')) marked.add(column);
      table.columns.push(column);
      attributes.push(a);
    }
    entities.set(name, { name, table, attributes, subgraph: d.subgraph });
  }

  const edges = connect(kept, entities, marked);
  // 관계와 잇지 못한 FK 표시도 그림과 글에서 지킨다
  const linked = new Set(edges.flatMap((e) => e.relationship.childColumnIds));
  for (const c of marked) if (!linked.has(c.id)) c.extra = { [FOREIGN_KEY_MARK]: true };
  return {
    source,
    schema: {
      version: 1,
      tables: [...entities.values()].map((e) => e.table),
      relationships: edges.map((e) => e.relationship),
      groups,
      subjectAreas: [],
    },
    issues: issues.sort((a, b) => a.at - b.at),
    entities,
    edges,
    subgraphs,
    marksOptional,
  };
}

/** `class`·`style`: 그 자리까지 나온 엔티티와 subgraph에만 걸린다(Mermaid와 같다) */
function applyStyle(
  s: StyleStatement,
  drafts: ReadonlyMap<string, Draft>,
  groupNames: ReadonlySet<string>,
  groupStyles: Map<string, { classes: string[]; styles: string[] }>,
): void {
  for (const { name } of s.ids) {
    let target: { classes: string[]; styles: string[] } | undefined = drafts.get(name);
    if (groupNames.has(name)) {
      target = groupStyles.get(name) ?? { classes: [], styles: [] };
      groupStyles.set(name, target);
    }
    target?.classes.push(...s.classes);
    target?.styles.push(...s.styles.map((x) => x.text));
  }
}

/** 관계 문장 → 관계. 여럿인 쪽이 자식이고, 한쪽만 여럿이 아니면 왼쪽이 부모다 */
function connect(
  statements: readonly RelationshipStatement[],
  entities: ReadonlyMap<string, Entity>,
  marked: ReadonlySet<Column>,
): Edge[] {
  const tables = new Set(entities.keys());
  const incoming = new Map<Table, number>();
  const oriented = statements.map((statement) => {
    const flipped = isMany(statement.leftCard) && !isMany(statement.rightCard);
    const left = (entities.get(statement.left.name) as Entity).table;
    const right = (entities.get(statement.right.name) as Entity).table;
    const [parent, child] = flipped ? [right, left] : [left, right];
    const parentCardinality: ParentCardinality = flipped ? statement.rightCard : statement.leftCard;
    if (!isMany(parentCardinality)) incoming.set(child, (incoming.get(child) ?? 0) + 1);
    return { statement, flipped, parent, child, parentCardinality };
  });
  // 같은 부모를 두 번 참조하는 관계는 FK도 따로다
  const used = new Map<Column, Set<Table>>();
  return oriented.map(({ statement, flipped, parent, child, parentCardinality }, i) => {
    const keys = isMany(parentCardinality) ? [] : parent.columns.filter((c) => c.primaryKey);
    const pairs = foreignKey(parent, child, keys, marked, used, incoming.get(child) === 1);
    for (const c of pairs) used.set(c, (used.get(c) ?? new Set()).add(parent));
    const relationship: Relationship = {
      id: free(`r${i + 1}`, tables, '#'),
      ...(statement.label === '' ? {} : { name: statement.label }),
      parentTableId: parent.id,
      parentColumnIds: pairs.length === 0 ? [] : keys.map((c) => c.id),
      childTableId: child.id,
      childColumnIds: pairs.map((c) => c.id),
      // 글에 적힌 컬럼이므로 관계가 만든 것이 아니다: 관계를 지워도 컬럼은 남는다
      ...(pairs.length === 0 ? {} : { ownedChildColumnIds: [] }),
      identifying: statement.identifying,
      parentCardinality,
      childCardinality: flipped ? statement.leftCard : statement.rightCard,
    };
    return { statement, relationship, flipped };
  });
}

/**
 * 부모 키마다 자식의 `FK` 표시 속성을 찾는다: 이름이 `<부모>_<부모 키>`나 부모 키와 같거나 부모 키로 끝나고(대소문자·밑줄 무시) 타입이 같은 것.
 * 키도, 표시 속성도, 그 자식으로 오는 관계도 하나뿐이면 이름이 달라도 된다. 하나라도 못 찾으면 빈 목록(컬럼 쌍 없는 관계)
 */
function foreignKey(
  parent: Table,
  child: Table,
  keys: readonly Column[],
  marked: ReadonlySet<Column>,
  used: ReadonlyMap<Column, ReadonlySet<Table>>,
  only: boolean,
): Column[] {
  const candidates = child.columns.filter((c) => marked.has(c));
  const plain = (s: string): string => s.toLowerCase().replaceAll('_', '');
  const single = (list: readonly Column[]): Column | undefined =>
    list.length === 1 ? list[0] : undefined;
  const out: Column[] = [];
  for (const key of keys) {
    const pool = candidates.filter(
      (c) => !out.includes(c) && c !== key && !used.get(c)?.has(parent) && sameColumnType(c, key),
    );
    const named = (name: string): Column | undefined =>
      pool.find((c) => plain(c.physicalName) === plain(name));
    const hit =
      named(parent.physicalName + key.physicalName) ??
      named(key.physicalName) ??
      // `carRegistrationNumber`처럼 부모 키 이름으로 끝나는 것이 하나뿐일 때. `id` 같은 짧은 이름은 남의 키일 수 있다
      single(
        pool.filter(
          (c) =>
            plain(c.physicalName).endsWith(plain(key.physicalName)) &&
            plain(key.physicalName).length > 4,
        ),
      ) ??
      (only && keys.length === 1 && candidates.length === 1 ? pool[0] : undefined);
    if (hit === undefined) return [];
    out.push(hit);
  }
  return out;
}

/** 자주 쓰는 CSS 색 이름. 그 밖의 이름과 함수 꼴은 그림에 나타내지 않고 글에 그대로 둔다 */
const NAMED: Readonly<Record<string, string>> = {
  black: '#000000',
  white: '#ffffff',
  red: '#ff0000',
  green: '#008000',
  blue: '#0000ff',
  yellow: '#ffff00',
  orange: '#ffa500',
  purple: '#800080',
  pink: '#ffc0cb',
  gray: '#808080',
  grey: '#808080',
  lightblue: '#add8e6',
  lightgreen: '#90ee90',
  lightyellow: '#ffffe0',
  lightgray: '#d3d3d3',
  lightgrey: '#d3d3d3',
};

/** CSS 색 → `#rrggbb`. 모르는 색과 none·transparent는 undefined */
function cssColor(value: string): string | undefined {
  const v = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short !== null)
    return `#${short
      .slice(1)
      .map((c) => c + c)
      .join('')}`;
  return /^#[0-9a-f]{6}$/.test(v) ? v : Object.hasOwn(NAMED, v) ? NAMED[v] : undefined;
}
