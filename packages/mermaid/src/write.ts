// 스키마 → Mermaid 글. 이전 글이 있으면 달라진 조각만 고치고 나머지(주석, 제목, direction, 꾸밈, 띄어쓰기, 문장 순서)는 한 글자도 바꾸지 않는다.
// 이전 글이 없으면 `erDiagram` 한 줄에서 시작해 같은 코드로 새 글을 만든다.
// 세 걸음으로 나눈다: 내용(테이블·컬럼·관계·그룹 제목) → 그룹 소속(문장 옮기기) → 색(style). 걸음마다 고친 글을 다시 읽어 그 자리에서 이어 간다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import { isMarkedForeignKey } from '@erd-js/core/model';
import type { Column, Group, Relationship, Schema, Table } from '@erd-js/core/model';
import {
  aliasName,
  attributeName,
  entityName,
  entityText,
  isBare,
  plainText,
  typeText,
} from './names.js';
import { readSource, type Edge, type Entity, type Reading } from './read.js';
import type {
  Attribute,
  EntityStatement,
  NameRef,
  RelationshipStatement,
  Span,
  Statement,
  StyleStatement,
  Subgraph,
} from './source.js';
import { free, isMany, LEFT, RIGHT } from './symbols.js';

// @MX:NOTE: [AUTO] 같은 스키마와 같은 이전 글은 늘 같은 바이트다. 바뀐 것이 없으면 이전 글을 그대로 돌려준다.
/** 스키마를 Mermaid erDiagram 글로 쓴다. `previous`는 고칠 이전 글(erDiagram이 아니면 무시) */
export function writeMermaid(schema: Schema, previous?: string): string {
  const reading =
    (previous === undefined ? null : readSource(previous)) ??
    (readSource('erDiagram\n') as Reading);
  const content = writeContent(reading, schema);
  const moved = writeMembership(content.text, schema, content);
  return writeColors(moved, schema, content);
}

/** 요소가 글에서 갖는 이름 */
interface Names {
  readonly tables: ReadonlyMap<Table, string>;
  /** 그룹 ID → subgraph ID */
  readonly groups: ReadonlyMap<string, string>;
}

// ── 고친 조각 모으기 ─────────────────────────────────────────────────────

class Edits {
  private readonly list: { start: number; end: number; text: string }[] = [];
  private readonly removed: Span[] = [];
  private readonly tail: string[] = [];
  constructor(readonly text: string) {}

  replace(at: Span, text: string): void {
    this.list.push({ start: at.start, end: at.end, text });
  }
  insert(at: number, text: string): void {
    this.list.push({ start: at, end: at, text });
  }
  /** 문장을 지운다. 그 줄에 다른 글이 없으면 줄째 지운다 */
  remove(at: Span): void {
    const span = lineOf(this.text, at) ?? at;
    this.removed.push(span);
    this.list.push({ ...span, text: '' });
  }

  /** 글 맨 끝(뒤 빈 줄 앞)에 줄들을 더한다. 지운 줄이 마지막 줄이어도 남는다 */
  append(lines: readonly string[]): void {
    this.tail.push(...lines);
  }

  apply(nl: string): string {
    const body = this.edited();
    if (this.tail.length === 0) return body;
    const end = body.trimEnd().length;
    return body.slice(0, end) + this.tail.map((l) => nl + l).join('') + body.slice(end);
  }

  private edited(): string {
    if (this.list.length === 0) return this.text;
    const gone = this.removed.sort((a, b) => a.start - b.start);
    // 지운 자리 안의 다른 고침은 버린다. 끝 자리에 끼워 넣은 것은 남는다
    const inside = (e: Span): boolean => {
      let lo = 0;
      let hi = gone.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if ((gone[mid] as Span).start <= e.start) lo = mid + 1;
        else hi = mid;
      }
      const g = gone[lo - 1];
      return g !== undefined && e.start < g.end && !(e.start === g.start && e.end === g.end);
    };
    const kept = this.list
      .map((e, i) => ({ ...e, i }))
      .filter((e) => !inside(e))
      .sort((a, b) => a.start - b.start || a.end - b.end || a.i - b.i);
    let out = '';
    let at = 0;
    for (const e of kept) {
      if (e.start < at) continue;
      out += this.text.slice(at, e.start) + e.text;
      at = e.end;
    }
    return out + this.text.slice(at);
  }
}

/** 그 조각만 있는 줄(들)의 자리(줄바꿈까지). 같은 줄에 다른 글이 있으면 null */
function lineOf(text: string, at: Span): Span | null {
  let start = at.start;
  while (start > 0 && /[ \t]/.test(text[start - 1] as string)) start--;
  if (start > 0 && !/[\r\n]/.test(text[start - 1] as string)) return null;
  const tail = /[ \t;]*(?:\r\n|\n|\r|$)/y;
  tail.lastIndex = at.end;
  return tail.test(text) ? { start, end: tail.lastIndex } : null;
}

/** 그 자리가 든 줄의 들여쓰기 */
function indentAt(text: string, at: number): string {
  let start = at;
  while (start > 0 && !/[\r\n]/.test(text[start - 1] as string)) start--;
  return (/^[ \t]*/.exec(text.slice(start, at)) as RegExpExecArray)[0];
}

/** 글의 줄바꿈과 들여쓰기 한 칸(첫 문장에서 배운다) */
function styleOf(reading: Reading): { nl: string; unit: string } {
  const { text, statements } = reading.source;
  const first = statements.find(
    (s) =>
      lineOf(text, { start: s.start, end: s.start }) !== null || indentAt(text, s.start) !== '',
  );
  const unit = first === undefined ? '    ' : indentAt(text, first.start);
  return { nl: text.includes('\r\n') ? '\r\n' : '\n', unit: unit === '' ? '    ' : unit };
}

// ── 짝 찾기 ──────────────────────────────────────────────────────────

/**
 * 새 요소와 글의 요소를 짝짓는다. `tests`를 차례로 대 보고, 남은 수가 같으면 순서대로 짝짓는다(이름을 바꾼 것으로 본다).
 * 편집기의 ID는 글을 다시 읽을 때와 다를 수 있어(이름을 바꾼 테이블) ID만으로는 짝지을 수 없다
 */
function pair<A, B>(
  items: readonly A[],
  olds: readonly B[],
  keys: readonly (readonly [(a: A) => string, (b: B) => string])[],
  leftovers = true,
): Map<A, B> {
  const out = new Map<A, B>();
  const used = new Set<B>();
  for (const [keyA, keyB] of keys) {
    const pool = new Map<string, B[]>();
    for (const b of olds) {
      if (used.has(b)) continue;
      const k = keyB(b);
      const list = pool.get(k);
      if (list === undefined) pool.set(k, [b]);
      else list.push(b);
    }
    for (const list of pool.values()) list.reverse();
    for (const a of items) {
      if (out.has(a)) continue;
      const b = pool.get(keyA(a))?.pop();
      if (b === undefined) continue;
      out.set(a, b);
      used.add(b);
    }
  }
  const restA = items.filter((a) => !out.has(a));
  const restB = olds.filter((b) => !used.has(b));
  if (leftovers && restA.length === restB.length)
    restA.forEach((a, i) => out.set(a, restB[i] as B));
  return out;
}

const labelOf = (r: Relationship): string =>
  plainText(r.name || r.phrase?.parent || r.phrase?.child || '');

// ── 1. 내용 ──────────────────────────────────────────────────────────

function writeContent(reading: Reading, schema: Schema): Names & { text: string } {
  const { text, statements } = reading.source;
  const edits = new Edits(text);
  const { nl, unit } = styleOf(reading);

  // 그룹 ↔ subgraph
  const groups = pair(
    schema.groups,
    reading.subgraphs.map((s, i) => ({ s, group: reading.schema.groups[i] as Group })),
    [
      [(g) => g.id, (o) => o.group.id],
      [(g) => aliasName(g.name), (o) => o.group.name],
    ],
  );
  const groupNames = new Map<string, string>();
  const taken = new Set<string>();
  for (const [g, o] of groups) {
    groupNames.set(g.id, o.s.ref.name);
    taken.add(o.s.ref.name);
  }

  // 테이블 ↔ 엔티티. 글에 그대로 있는 이름은 바꾸지 않는다
  const olds = [...reading.entities.values()];
  const tableNames = new Map<Table, string>();
  for (const t of schema.tables) {
    const raw = reading.entities.has(t.physicalName) ? t.physicalName : entityName(t.physicalName);
    const name = free(raw, taken, '_');
    taken.add(name);
    tableNames.set(t, name);
  }
  const nameOf = (t: Table): string => tableNames.get(t) as string;
  const matched = pair(schema.tables, olds, [
    [nameOf, (e) => e.name],
    [(t) => t.id, (e) => e.table.id],
  ]);
  for (const g of schema.groups) {
    if (groupNames.has(g.id)) continue;
    const id = free(isBare(g.id) ? g.id : 'group', taken, '_');
    taken.add(id);
    groupNames.set(g.id, id);
  }

  // 이름이 바뀐 엔티티와 없어진 이름
  const renamed = new Map<string, string>();
  const gone = new Set(olds.map((e) => e.name));
  for (const [t, e] of matched) {
    gone.delete(e.name);
    if (nameOf(t) !== e.name) renamed.set(e.name, nameOf(t));
  }
  const keptGroups = new Set([...groups.values()].map((o) => o.s));
  for (const s of reading.subgraphs) if (!keptGroups.has(s)) gone.add(s.ref.name);
  for (const s of keptGroups) gone.delete(s.ref.name);

  const byId = new Map(schema.tables.map((t) => [t.id, t]));
  const edges = matchEdges(reading, schema, byId, tableNames, renamed);

  // 문장마다 남길지 정하고, 남는 엔티티의 언급 수를 센다
  const drop = new Set<Statement>();
  const edgeOf = new Map(reading.edges.map((e) => [e.statement, e]));
  const mentions = new Map<string, number>();
  const count = (name: string): void => void mentions.set(name, (mentions.get(name) ?? 0) + 1);
  for (const s of statements) {
    if (s.kind === 'entity') {
      if (gone.has(s.ref.name)) drop.add(s);
      else count(s.ref.name);
    } else if (s.kind === 'relationship') {
      const edge = edgeOf.get(s);
      const lost =
        edge === undefined ? gone.has(s.left.name) || gone.has(s.right.name) : !edges.has(edge);
      if (lost) drop.add(s);
      else if (edge === undefined) [s.left, s.right].forEach((r) => count(r.name));
      else {
        // 끝이 옮겨졌으면 새 끝이 언급된다
        const now = edges.get(edge) as EdgeText;
        for (const end of [now.left, now.right]) {
          const e = matched.get(end);
          if (e !== undefined) count(e.name);
        }
      }
    }
  }
  /** 지운 관계에서만 나오던 엔티티는 그 자리에 이름만 남긴다 */
  const orphans = (s: RelationshipStatement): string[] =>
    [...new Set([s.left.name, s.right.name])].filter((n) => {
      if (gone.has(n) || !reading.entities.has(n) || mentions.has(n)) return false;
      count(n);
      return true;
    });

  const rename = (ref: NameRef): void => {
    const to = renamed.get(ref.name);
    if (to !== undefined) edits.replace(ref, entityText(to));
  };
  for (const s of statements) {
    if (drop.has(s)) {
      const left = s.kind === 'relationship' ? orphans(s) : [];
      const now = left.map((n) => entityText(renamed.get(n) ?? n));
      if (now.length === 0) edits.remove(s);
      else edits.replace(s, now.join(nl + indentAt(text, s.start)));
      continue;
    }
    switch (s.kind) {
      case 'entity':
        rename(s.ref);
        break;
      case 'relationship': {
        const edge = edgeOf.get(s);
        if (edge === undefined) [s.left, s.right].forEach(rename);
        else editEdge(edits, s, edges.get(edge) as EdgeText, nameOf);
        break;
      }
      case 'style':
      case 'class':
        editIds(edits, s, gone, renamed);
        break;
      case 'subgraph':
        if (gone.has(s.ref.name) && !keptGroups.has(s)) {
          edits.remove(s.headAt);
          if (s.endAt !== null) edits.remove(s.endAt);
        }
    }
  }
  for (const [g, o] of groups) {
    const title = aliasName(g.name);
    if (g.name === o.group.name || title === aliasName(o.group.name) || title.trim() === '')
      continue;
    if (o.s.titleAt !== null) edits.replace(o.s.titleAt, `"${title}"`);
    else edits.insert(o.s.headAt.end, ` ["${title}"]`);
  }

  // 남은 테이블의 별칭과 컬럼
  const fkNow = foreignKeys(schema);
  const fresh: string[] = [];
  const inGroup = new Map<string, string[]>();
  const statementsOf = new Map<string, EntityStatement[]>();
  const firstMention = new Map<string, Statement>();
  for (const s of statements) {
    if (s.kind !== 'entity' && s.kind !== 'relationship') continue;
    for (const r of s.kind === 'entity' ? [s.ref] : [s.left, s.right]) {
      const home = reading.entities.get(r.name)?.subgraph ?? null;
      if (!firstMention.has(r.name) && s.parent === home) firstMention.set(r.name, s);
    }
    if (s.kind !== 'entity') continue;
    const list = statementsOf.get(s.ref.name);
    if (list === undefined) statementsOf.set(s.ref.name, [s]);
    else list.push(s);
  }
  const attributeText = (c: Column, name: string): string => {
    const keys = [c.primaryKey && 'PK', fkNow.has(c) && 'FK', c.unique === true && 'UK'].filter(
      Boolean,
    );
    const comment = plainText(c.comment ?? '');
    return (
      `${typeText(c)}${reading.marksOptional && c.nullable ? '?' : ''} ${name}` +
      (keys.length > 0 ? ` ${keys.join(', ')}` : '') +
      (comment === '' ? '' : ` "${comment}"`)
    );
  };
  const declaration = (t: Table, attributes: readonly string[], indent: string): string => {
    const alias = aliasName(t.logicalName ?? '');
    const head = `${entityText(nameOf(t))}${alias === '' ? '' : `["${alias}"]`}`;
    if (attributes.length === 0) return head;
    const inner = attributes.map((a) => indent + unit + a);
    return [`${head} {`, ...inner, `${indent}}`].join(nl);
  };
  for (const t of schema.tables) {
    const entity = matched.get(t);
    if (entity === undefined) {
      const names = writtenNames(t, []);
      const group = t.groupId === undefined ? undefined : groupNames.get(t.groupId);
      const indent = group === undefined ? unit : unit + unit;
      const body = declaration(
        t,
        t.columns.map((c) => attributeText(c, names.get(c) as string)),
        indent,
      );
      if (group === undefined) fresh.push(unit + body);
      else inGroup.set(group, [...(inGroup.get(group) ?? []), indent + body]);
      continue;
    }
    editEntity(t, entity);
  }

  function editEntity(t: Table, entity: Entity): void {
    const own = statementsOf.get(entity.name) ?? [];
    const alias = aliasName(t.logicalName ?? '');
    const oldAlias = entity.table.logicalName ?? '';
    const aliasChanged = (t.logicalName ?? '') !== oldAlias && alias !== aliasName(oldAlias);

    const names = writtenNames(t, entity.attributes);
    const old = entity.table.columns.map((column, i) => ({
      column,
      attribute: entity.attributes[i] as Attribute,
    }));
    // 편집기의 컬럼 ID는 처음 읽은 이름을 담고 있다(이름을 바꾼 컬럼의 두 번째 단서)
    const columns = pair(t.columns, old, [
      [(c) => names.get(c) as string, (o) => o.attribute.name],
      [(c) => c.id, (o) => o.column.id],
      [(c) => c.id.slice(c.id.lastIndexOf('.') + 1), (o) => o.attribute.name],
    ]);
    const survivors = t.columns.filter((c) => columns.has(c));
    const kept = new Set(survivors.map((c) => columns.get(c)?.attribute));
    const slots = entity.attributes.filter((a) => kept.has(a));
    for (const a of entity.attributes) if (!kept.has(a)) edits.remove(a);
    // 순서대로 남은 자리에 새 순서의 글을 넣는다. 자리가 같고 값이 같으면 원문 그대로다
    survivors.forEach((c, i) => {
      const slot = slots[i] as Attribute;
      const from = columns.get(c) as (typeof old)[number];
      const now = editAttribute(c, from, names.get(c) as string);
      if (now !== text.slice(slot.start, slot.end)) edits.replace(slot, now);
    });
    // 새 컬럼은 앞 컬럼 자리 뒤에, 앞 컬럼이 없으면 첫 자리 앞에 넣는다
    const added: string[] = [];
    const before: string[] = [];
    let last: Attribute | undefined;
    let next = 0;
    for (const c of t.columns) {
      if (columns.has(c)) {
        last = slots[next++];
        continue;
      }
      const line = attributeText(c, names.get(c) as string);
      if (slots.length === 0) added.push(line);
      else if (last === undefined) before.push(line);
      else edits.insert(last.end, nl + attributeIndent(last) + line);
    }
    if (before.length > 0) {
      const first = slots[0] as Attribute;
      edits.insert(first.start, before.map((l) => l + nl + attributeIndent(first)).join(''));
    }

    const aliased = own.find((s) => s.alias !== null && s.alias.text === oldAlias) ?? own[0];
    const open = own.find((s) => s.block !== null) ?? own[0];
    if (aliased === undefined || open === undefined) {
      // 관계에만 나온 엔티티: 처음 나온 문장 앞에 선언을 더한다
      if (!aliasChanged && added.length === 0) return;
      const at = firstMention.get(entity.name) as Statement;
      const indent = indentAt(text, at.start);
      edits.insert(at.start, declaration(t, added, indent) + nl + indent);
      return;
    }
    if (aliasChanged) {
      if (alias === '')
        for (const s of own) {
          if (s.alias !== null) edits.replace({ start: s.ref.end, end: s.alias.end }, '');
        }
      else if (aliased.alias !== null) edits.replace(aliased.alias, `["${alias}"]`);
      else edits.insert(aliased.ref.end, `["${alias}"]`);
    }
    if (added.length > 0) {
      const indent = indentAt(text, open.start);
      const inner = added.map((a) => nl + indent + unit + a).join('');
      const closed = `{${inner}${nl}${indent}}`;
      if (open.block === null) edits.insert(open.headEnd, ` ${closed}`);
      else if (/^\{\s*\}$/.test(text.slice(open.block.start, open.block.end)))
        edits.replace(open.block, closed);
      else edits.insert(open.block.start + 1, inner);
    }
  }

  function attributeIndent(a: Attribute): string {
    const indent = indentAt(text, a.start);
    const alone = text.slice(a.start - indent.length, a.start) === indent;
    const first = a.start - indent.length;
    return alone && (first === 0 || /[\r\n]/.test(text[first - 1] as string))
      ? indent
      : indent + unit;
  }

  function editAttribute(
    c: Column,
    from: { column: Column; attribute: Attribute },
    name: string,
  ): string {
    const { attribute: a, column: o } = from;
    const slice = (s: Span): string => text.slice(s.start, s.end);
    const optional = c.nullable === o.nullable ? a.optional : reading.marksOptional && c.nullable;
    const sameType = c.dataType === o.dataType && typeText(c) === typeText(o);
    const type =
      sameType && optional === a.optional
        ? slice(a.typeAt)
        : `${sameType ? slice(a.typeAt).replace(/\?$/, '') : typeText(c)}${optional ? '?' : ''}`;
    const star = a.star && c.primaryKey;
    const quoted = text[a.nameAt.start] === '`';
    const bare = `${star ? '*' : ''}${name}`;
    const nameText =
      name === a.name && star === a.star ? slice(a.nameAt) : quoted ? `\`${bare}\`` : bare;
    const keys = [
      ...(c.primaryKey && (!star || a.keys.includes('PK')) ? ['PK'] : []),
      ...(fkNow.has(c) ? ['FK'] : []),
      ...(c.unique === true ? ['UK'] : []),
    ];
    const sameKeys = keys.length === new Set(a.keys).size && keys.every((k) => a.keys.includes(k));
    const comment = plainText(c.comment ?? '');
    const sameComment = (c.comment ?? '') === a.comment || comment === plainText(a.comment);
    if (type === slice(a.typeAt) && nameText === slice(a.nameAt) && sameKeys && sameComment)
      return slice(a);
    let out = type + text.slice(a.typeAt.end, a.nameAt.start) + nameText;
    if (sameKeys && a.keysAt !== null) out += text.slice(a.nameAt.end, a.keysAt.end);
    else if (keys.length > 0) out += ` ${keys.join(', ')}`;
    if (sameComment && a.commentAt !== null)
      out += text.slice((a.keysAt ?? a.nameAt).end, a.commentAt.end);
    else if (comment !== '') out += ` "${comment}"`;
    return out;
  }

  // 새 그룹, 새 테이블, 새 관계는 글 끝에 붙인다
  for (const [g, o] of groups) {
    const lines = inGroup.get(groupNames.get(g.id) as string);
    if (lines === undefined || o.s.endAt === null) continue;
    const indent = indentAt(text, o.s.endAt.start);
    edits.insert(
      lineOf(text, o.s.endAt)?.start ?? o.s.endAt.start,
      lines.map((l) => indent + l.slice(unit.length) + nl).join(''),
    );
  }
  for (const g of schema.groups) {
    if (groups.has(g)) continue;
    const id = groupNames.get(g.id) as string;
    const title = aliasName(g.name);
    fresh.push(
      `${unit}subgraph ${id}${title.trim() === '' || title === id ? '' : ` ["${title}"]`}`,
      ...(inGroup.get(id) ?? []),
      `${unit}end`,
    );
  }
  const matchedRelationships = new Set([...edges.values()].map((e) => e.relationship));
  for (const r of schema.relationships) {
    const parent = byId.get(r.parentTableId);
    const child = byId.get(r.childTableId);
    // 부모나 자식 테이블이 없는 관계는 쓰지 않는다
    if (matchedRelationships.has(r) || parent === undefined || child === undefined) continue;
    fresh.push(
      `${unit}${entityText(nameOf(parent))} ${symbolOf(r, false)} ${entityText(nameOf(child))} : "${labelOf(r)}"`,
    );
  }
  edits.append(fresh);
  return { text: edits.apply(nl), tables: tableNames, groups: groupNames };
}

/** 컬럼 → 글에 적을 이름. 글에 그대로 있는 이름(백틱 이름 등)은 바꾸지 않는다 */
function writtenNames(t: Table, attributes: readonly Attribute[]): Map<Column, string> {
  const present = new Set(attributes.map((a) => a.name));
  const taken = new Set<string>();
  return new Map(
    t.columns.map((c) => {
      const raw = present.has(c.physicalName) ? c.physicalName : attributeName(c.physicalName);
      const name = free(raw, taken, '_');
      taken.add(name);
      return [c, name];
    }),
  );
}

/** FK 표시를 쓸 컬럼: 관계의 자식 컬럼과, 글쓴이가 관계와 따로 표시한 컬럼 */
function foreignKeys(schema: Schema): Set<Column> {
  const tables = new Map(schema.tables.map((t) => [t.id, t]));
  const out = new Set(schema.tables.flatMap((t) => t.columns.filter(isMarkedForeignKey)));
  for (const r of schema.relationships) {
    if (r.childColumnIds.length === 0) continue;
    const ids = new Set(r.childColumnIds);
    for (const c of tables.get(r.childTableId)?.columns ?? []) if (ids.has(c.id)) out.add(c);
  }
  return out;
}

/** `style`·`class`의 이름 목록에서 없어진 이름을 빼고 바뀐 이름을 고친다. 남는 이름이 없으면 문장을 지운다 */
function editIds(
  edits: Edits,
  s: StyleStatement,
  gone: ReadonlySet<string>,
  renamed: ReadonlyMap<string, string>,
): void {
  if (!s.ids.some((r) => gone.has(r.name) || renamed.has(r.name))) return;
  // 이 자리에는 따옴표 이름을 쓸 수 없다. 색은 뒤 걸음(writeColors)이 다시 붙인다
  const names = s.ids.flatMap((r) => {
    const now = renamed.get(r.name) ?? r.name;
    return gone.has(r.name) || (renamed.has(r.name) && !isBare(now)) ? [] : [now];
  });
  if (names.length === 0) edits.remove(s);
  else {
    const first = s.ids[0] as NameRef;
    const last = s.ids.at(-1) as NameRef;
    edits.replace({ start: first.start, end: last.end }, names.join(','));
  }
}

// ── 관계 ─────────────────────────────────────────────────────────────

/** 문장이 되어야 할 관계의 모양(왼쪽·오른쪽 차례) */
interface EdgeText {
  readonly relationship: Relationship;
  readonly left: Table;
  readonly right: Table;
  readonly flipped: boolean;
}

/** `flipped`면 자식을 왼쪽에 쓴 기호 */
const symbolOf = (r: Relationship, flipped: boolean): string => {
  const [left, right] = flipped
    ? [r.childCardinality, r.parentCardinality]
    : [r.parentCardinality, r.childCardinality];
  return `${LEFT[left]}${r.identifying ? '--' : '..'}${RIGHT[right]}`;
};

function matchEdges(
  reading: Reading,
  schema: Schema,
  byId: ReadonlyMap<string, Table>,
  names: ReadonlyMap<Table, string>,
  renamed: ReadonlyMap<string, string>,
): Map<Edge, EdgeText> {
  const known = schema.relationships.filter(
    (r) => byId.has(r.parentTableId) && byId.has(r.childTableId),
  );
  const nameOf = (id: string): string => names.get(byId.get(id) as Table) as string;
  const oldName = (id: string): string => renamed.get(id) ?? id;
  const ends = (r: Relationship, name: (id: string) => string): string =>
    [name(r.parentTableId), name(r.childTableId)].sort().join('\n');
  const whole = (r: Relationship, name: (id: string) => string): string =>
    [
      name(r.parentTableId),
      name(r.childTableId),
      r.parentCardinality,
      r.childCardinality,
      r.identifying,
      labelOf(r),
    ].join('\n');
  const matched = pair(known, reading.edges, [
    [(r) => whole(r, nameOf), (e) => whole(e.relationship, oldName)],
    [
      (r) => ends(r, nameOf) + labelOf(r),
      (e) => ends(e.relationship, oldName) + labelOf(e.relationship),
    ],
    [(r) => ends(r, nameOf), (e) => ends(e.relationship, oldName)],
  ]);
  const out = new Map<Edge, EdgeText>();
  for (const [relationship, edge] of matched) {
    // 원문의 좌우를 지킨다. 다만 다시 읽을 때 부모와 자식이 바뀌는 모양이면 부모를 왼쪽에 쓴다
    const flipped =
      edge.flipped &&
      isMany(relationship.childCardinality) &&
      !isMany(relationship.parentCardinality);
    const parent = byId.get(relationship.parentTableId) as Table;
    const child = byId.get(relationship.childTableId) as Table;
    out.set(edge, {
      relationship,
      flipped,
      left: flipped ? child : parent,
      right: flipped ? parent : child,
    });
  }
  return out;
}

function editEdge(
  edits: Edits,
  s: RelationshipStatement,
  now: EdgeText,
  nameOf: (t: Table) => string,
): void {
  const r = now.relationship;
  for (const [ref, table] of [
    [s.left, now.left],
    [s.right, now.right],
  ] as const) {
    if (ref.name !== nameOf(table)) edits.replace(ref, entityText(nameOf(table)));
  }
  const [left, right] = now.flipped
    ? [r.childCardinality, r.parentCardinality]
    : [r.parentCardinality, r.childCardinality];
  if (left !== s.leftCard || right !== s.rightCard || r.identifying !== s.identifying)
    edits.replace(
      s.symbolAt,
      ` ${symbolOf(r, now.flipped)} `.slice(
        /\s/.test(edits.text[s.symbolAt.start - 1] as string) ? 1 : 0,
        /\s/.test(edits.text[s.symbolAt.end] as string) ? -1 : undefined,
      ),
    );
  const label = labelOf(r);
  if (label !== plainText(s.label)) edits.replace(s.labelAt, `"${label}"`);
}

// ── 2. 그룹 소속 ─────────────────────────────────────────────────────

/**
 * 테이블이 든 subgraph가 바뀌었으면 문장을 옮긴다. Mermaid는 엔티티가 처음 닫히는 subgraph에 나오기만 하면 그 안에 넣으므로,
 * 선언뿐 아니라 그 엔티티가 나오는 관계 문장도 밖으로 옮겨야 한다
 */
function writeMembership(text: string, schema: Schema, names: Names): string {
  const reading = readSource(text) as Reading;
  const target = new Map<string, Subgraph | null>();
  const byName = new Map(reading.subgraphs.map((s) => [s.ref.name, s]));
  const moving = new Set<string>();
  for (const [t, name] of names.tables) {
    const id = t.groupId === undefined ? undefined : names.groups.get(t.groupId);
    const want = (id === undefined ? undefined : byName.get(id)) ?? null;
    target.set(name, want);
    if ((reading.entities.get(name)?.subgraph ?? null)?.ref.name !== want?.ref.name)
      moving.add(name);
  }
  if (moving.size === 0 || schema.tables.length === 0) return text;

  const edits = new Edits(text);
  const { nl, unit } = styleOf(reading);
  const buckets = new Map<Subgraph | null, string[]>();
  const put = (to: Subgraph | null, s: string): void =>
    void buckets.set(to, [...(buckets.get(to) ?? []), s]);
  const slice = (s: Span): string => text.slice(s.start, s.end);
  const declared = new Set<string>();
  /** 제 subgraph 안에서 (옮긴 뒤에도) 나오는 엔티티 */
  const mentioned = new Set<string>();
  const stays = (name: string, s: Statement): void => {
    if (s.parent === (reading.entities.get(name)?.subgraph ?? null)) mentioned.add(name);
  };
  const loosened = new Set<string>();
  const late: string[] = [];
  for (const s of reading.source.statements) {
    if (s.kind === 'entity') {
      const name = s.ref.name;
      if (!moving.has(name)) stays(name, s);
      else if (s.parent !== target.get(name)) {
        edits.remove(s);
        put(target.get(name) ?? null, slice(s));
        declared.add(name);
      } else declared.add(name);
    } else if (s.kind === 'relationship') {
      const ends = [s.left.name, s.right.name];
      const wrong =
        s.parent !== null && ends.some((n) => moving.has(n) && target.get(n) !== s.parent);
      if (wrong) {
        edits.remove(s);
        put(null, slice(s));
        for (const n of ends) if (!moving.has(n)) loosened.add(n);
      } else for (const n of ends) stays(n, s);
    } else if (
      (s.kind === 'style' || s.kind === 'class') &&
      s.ids.some((r) => moving.has(r.name))
    ) {
      // 꾸밈은 앞서 나온 요소에만 걸리므로 옮긴 선언보다 뒤에 있어야 한다
      edits.remove(s);
      late.push(slice(s));
    }
  }
  for (const name of moving) {
    const to = target.get(name) ?? null;
    if (to !== null && !declared.has(name)) put(to, entityText(name));
  }
  // 옮긴 관계에서만 나오던 이웃은 제자리에 이름을 남긴다
  for (const name of loosened) {
    const home = reading.entities.get(name)?.subgraph ?? null;
    if (home !== null && !mentioned.has(name)) put(home, entityText(name));
  }
  for (const [to, list] of buckets) {
    if (to?.endAt == null) continue;
    const at = lineOf(text, to.endAt)?.start ?? to.endAt.start;
    const indent = indentAt(text, to.endAt.start) + unit;
    edits.insert(at, list.map((s) => reindent(s, indent, nl) + nl).join(''));
  }
  edits.append([...(buckets.get(null) ?? []), ...late].map((s) => reindent(s, unit, nl)));
  return edits.apply(nl);
}

/** 문장을 새 들여쓰기로 옮긴다. 뒤 줄은 마지막 줄(닫는 중괄호)의 들여쓰기를 기준으로 함께 민다 */
function reindent(statement: string, indent: string, nl: string): string {
  const lines = statement.split(/\r\n|\n|\r/);
  const base = (/^[ \t]*/.exec(lines.at(-1) as string) as RegExpExecArray)[0];
  return lines
    .map((l, i) => indent + (i > 0 && l.startsWith(base) ? l.slice(base.length) : l.trimStart()))
    .join(nl);
}

// ── 3. 색 ────────────────────────────────────────────────────────────

interface Paint {
  readonly name: string;
  readonly prop: 'fill' | 'stroke';
  readonly want: string | undefined;
}

/** 테이블 색은 `fill`, 그룹의 바탕색과 테두리색은 `fill`·`stroke`다 */
function writeColors(text: string, schema: Schema, names: Names): string {
  const paints: Paint[] = [
    ...schema.tables.map((t): Paint => ({
      name: names.tables.get(t) as string,
      prop: 'fill',
      want: t.color,
    })),
    ...schema.groups.flatMap((g): Paint[] => {
      const name = names.groups.get(g.id) as string;
      return [
        { name, prop: 'fill', want: g.fill },
        { name, prop: 'stroke', want: g.color },
      ];
    }),
  ];
  const wrong = (reading: Reading): Paint[] => {
    const have = new Map<string, string | undefined>();
    for (const e of reading.entities.values()) have.set(`${e.name}\nfill`, e.table.color);
    reading.schema.groups.forEach((g, i) => {
      const { name } = (reading.subgraphs[i] as Subgraph).ref;
      have.set(`${name}\nfill`, g.fill);
      have.set(`${name}\nstroke`, g.color);
    });
    return paints.filter(
      (p) => p.want?.toLowerCase() !== have.get(`${p.name}\n${p.prop}`)?.toLowerCase(),
    );
  };

  // 그 요소 하나에만 건 style 문장이 있으면 거기서 고치고, 다시 읽어 남은 것만 새 문장으로 덮는다
  let reading = readSource(text) as Reading;
  let left = wrong(reading);
  if (left.length === 0) return text;
  const edits = new Edits(text);
  const todo = new Map(left.map((p) => [`${p.name}\n${p.prop}`, p]));
  for (const s of reading.source.statements) {
    if (s.kind !== 'style' || s.ids.length !== 1) continue;
    const { name } = s.ids[0] as NameRef;
    const hits = s.styles.flatMap((x) => {
      const prop = x.text.split(':')[0]?.trim().toLowerCase();
      const paint = todo.get(`${name}\n${prop ?? ''}`);
      return paint === undefined ? [] : [{ x, paint }];
    });
    if (hits.length === 0) continue;
    const kept = s.styles.flatMap((x) => {
      const hit = hits.find((h) => h.x === x);
      if (hit === undefined) return [x.text];
      return hit.paint.want === undefined ? [] : [`${hit.paint.prop}:${hit.paint.want}`];
    });
    if (kept.length === 0) edits.remove(s);
    else {
      const first = s.styles[0] as Span;
      edits.replace({ start: first.start, end: (s.styles.at(-1) as Span).end }, kept.join(','));
    }
  }
  const { nl, unit } = styleOf(reading);
  const next = edits.apply(nl);
  reading = readSource(next) as Reading;
  left = wrong(reading);
  if (left.length === 0) return next;

  const byName = new Map<string, string[]>();
  for (const p of left)
    byName.set(p.name, [...(byName.get(p.name) ?? []), `${p.prop}:${p.want ?? 'none'}`]);
  const lines: string[] = [];
  for (const [name, styles] of byName) {
    if (isBare(name)) lines.push(`${unit}style ${name} ${styles.join(',')}`);
    else if (reading.entities.has(name)) {
      // style에는 따옴표 이름을 쓸 수 없어 클래스로 건다
      const cls = `c_${styles.join('_').replace(/[^\w]/g, '')}`;
      lines.push(`${unit}classDef ${cls} ${styles.join(',')}`, `${unit}"${name}":::${cls}`);
    }
  }
  const tail = new Edits(next);
  tail.append(lines);
  return tail.apply(nl);
}
