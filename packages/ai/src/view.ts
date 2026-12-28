// AI에 보여 줄 다이어그램을 고른다. 토큰을 아끼려고 요청에 필요한 테이블만 자세히 보내고 나머지는 이름과 PK만 적는다.
// 자세히 보이지 않은 것을 AI가 짐작으로 덮어쓰지 못하게, 무엇을 보였는지(seen)도 함께 돌려준다.
import { serializeErd, type Schema, type Table } from '@erd-js/core/model';
import { splitStatements, type Statement } from './statements.ts';

/** 이보다 작은 다이어그램은 통째로 보낸다(글자 수). 고르는 이득보다 다시 읽는 비용이 크다 */
export const WHOLE_LIMIT = 4_000;
/** 마지막에 고친 테이블이 이보다 많으면(초안을 그린 직후) 그것만으로 대상을 정하지 않는다 */
const RECENT_LIMIT = 3;
/** 자세히 보내는 테이블·관계·그룹 글의 한도 */
export const DETAIL_LIMIT = 12_000;
/** 이름만 적는 목록의 한도: 대상이 있을 때, 없을 때 */
const OUTLINE_WITH_FOCUS = 2_000;
const OUTLINE_LIMIT = 6_000;

export interface DiagramView {
  readonly text: string;
  /** 글 전체를 보인 문장의 이름 */
  readonly seen: readonly string[];
}

const nameOf = (key: string): string => key.slice(key.indexOf(' ') + 1);
const isKind = (key: string, ...kinds: string[]): boolean =>
  kinds.some((kind) => key.startsWith(`${kind} `));

/** 한도 안에서 앞에서부터 담는다. 첫 항목은 커도 담는다(아주 큰 테이블 하나도 볼 수 있게) */
function fit<T>(items: readonly T[], limit: number, size: (item: T) => number): [T[], T[]] {
  const taken: T[] = [];
  const left: T[] = [];
  let used = 0;
  for (const item of items) {
    const next = used + size(item) + 1;
    if (next > limit && taken.length > 0) left.push(item);
    else {
      used = next;
      taken.push(item);
    }
  }
  return [taken, left];
}

/** 테이블 하나를 한 줄로: 이름, 논리명, PK(관계를 만들 때 필요하다) */
function outline(t: Table): string {
  const pk = t.columns.filter((c) => c.primaryKey).map((c) => `${c.physicalName} ${c.dataType}`);
  const name = t.logicalName && t.logicalName !== t.physicalName ? ` "${t.logicalName}"` : '';
  return `${t.physicalName}${name}(${pk.join(', ')})`;
}

/** 고른 요소가 가리키는 테이블 */
export function tablesOf(schema: Schema, ids: readonly string[]): Set<string> {
  const chosen = new Set(ids);
  const out = new Set<string>();
  for (const t of schema.tables) {
    if (
      chosen.has(t.id) ||
      (t.groupId !== undefined && chosen.has(t.groupId)) ||
      t.columns.some((c) => chosen.has(c.id))
    ) {
      out.add(t.physicalName);
    }
  }
  const names = new Map(schema.tables.map((t) => [t.id, t.physicalName]));
  for (const r of schema.relationships) {
    if (!chosen.has(r.id)) continue;
    for (const id of [r.parentTableId, r.childTableId]) {
      const name = names.get(id);
      if (name !== undefined) out.add(name);
    }
  }
  return out;
}

/** 요청에 이름이 나온 테이블 */
function mentioned(schema: Schema, request: string): string[] {
  const text = request.toLowerCase();
  // 영문 이름에 조사가 붙은 것(member에)도 찾는다
  const words = new Set([...(text.match(/[\p{L}\p{N}_]+/gu) ?? []), ...(text.match(/\w+/g) ?? [])]);
  return schema.tables
    .filter(
      (t) =>
        words.has(t.physicalName.toLowerCase()) ||
        // 한국어는 조사가 붙으므로 논리명은 들어 있기만 하면 된다. 한 글자 이름은 우연히 맞기 쉬워 뺀다
        ((t.logicalName?.length ?? 0) > 1 && text.includes((t.logicalName ?? '').toLowerCase())),
    )
    .map((t) => t.physicalName);
}

/**
 * 보낼 글을 만든다. 자세히 보일 테이블: 고른 것 → (없으면) 요청에 나온 것과 마지막에 고친 것.
 * recent = 마지막에 고친 요소 ID
 */
export function viewDiagram(
  schema: Schema,
  selection: readonly string[],
  request: string,
  recent: readonly string[] = [],
): DiagramView {
  const body = (serializeErd(schema).split('\n---\n')[0] ?? '').trimEnd();
  const { head, items } = splitStatements(body);
  if (body.length <= WHOLE_LIMIT) return { text: body, seen: items.map((s) => s.key) };

  const focus = tablesOf(schema, selection);
  if (focus.size === 0) {
    const last = tablesOf(schema, recent);
    for (const name of [
      ...mentioned(schema, request),
      ...(last.size <= RECENT_LIMIT ? last : []),
    ]) {
      focus.add(name);
    }
  }
  const size = (s: Statement): number => s.text.length;
  const tables = items.filter((s) => isKind(s.key, 'table'));
  const rels = items.filter((s) => s.tables.length > 0);
  const boxes = items.filter((s) => isKind(s.key, 'group', 'area'));
  const [detail] = fit(
    tables.filter((s) => focus.has(nameOf(s.key))),
    DETAIL_LIMIT,
    size,
  );
  const shown = new Set(detail.map((s) => nameOf(s.key)));
  const touches = (s: Statement): boolean => s.tables.some((name) => shown.has(name));
  const [lines] = fit(
    [...rels.filter(touches), ...rels.filter((s) => !touches(s) && focus.size === 0)],
    DETAIL_LIMIT / 4,
    size,
  );
  const [frames, hiddenFrames] = fit(boxes, DETAIL_LIMIT / 8, size);

  // 이름 목록은 자세히 보인 것과 이어진 테이블부터 적는다
  const near = new Set(lines.flatMap((s) => s.tables));
  const others = schema.tables.filter((t) => !shown.has(t.physicalName));
  const [listed, unlisted] = fit(
    [
      ...others.filter((t) => focus.has(t.physicalName) || near.has(t.physicalName)),
      ...others.filter((t) => !focus.has(t.physicalName) && !near.has(t.physicalName)),
    ],
    focus.size > 0 ? OUTLINE_WITH_FOCUS : OUTLINE_LIMIT,
    (t) => outline(t).length,
  );
  const omitted = [
    unlisted.length > 0 ? `${unlisted.length} more tables` : '',
    rels.length > lines.length ? `${rels.length - lines.length} more rel lines` : '',
    hiddenFrames.length > 0 ? `${hiddenFrames.length} more groups/areas` : '',
  ].filter(Boolean);
  const text = [
    ...head,
    ...detail.map((s) => s.text),
    ...lines.map((s) => s.text),
    ...frames.map((s) => s.text),
    `// Partial view of ${schema.tables.length} tables. Only name(primary key) of the others:`,
    ...listed.map((t) => `// ${outline(t)}`),
    ...(omitted.length > 0 ? [`// Not shown: ${omitted.join(', ')}.`] : []),
  ].join('\n');
  return { text, seen: [...detail, ...lines, ...frames].map((s) => s.key) };
}

/** 읽기 도구: 이름이 맞는 문장의 글 전체. 없는 이름은 비슷한 이름을 찾아 준다 */
export function readStatements(schema: Schema, names: readonly string[]): DiagramView {
  const items = splitStatements(serializeErd(schema).split('\n---\n')[0] ?? '').items;
  const wanted = names.map((name) => name.trim().replace(/^table\s+/, '')).filter(Boolean);
  const exact = new Set(wanted);
  const found = items.filter((s) =>
    isKind(s.key, 'table') ? exact.has(nameOf(s.key)) : exact.has(s.key),
  );
  const [tables, over] = fit(found, DETAIL_LIMIT, (s) => s.text.length);
  const shown = new Set(tables.filter((s) => isKind(s.key, 'table')).map((s) => nameOf(s.key)));
  const [lines] = fit(
    items.filter((s) => s.tables.some((name) => shown.has(name))),
    DETAIL_LIMIT / 4,
    (s) => s.text.length,
  );
  const missing = wanted.filter(
    (name) => !found.some((s) => s.key === name || nameOf(s.key) === name),
  );
  const similar = missing.map((name) => {
    const text = name.toLowerCase();
    const [close] = fit(
      schema.tables.filter((t) =>
        `${t.physicalName} ${t.logicalName ?? ''}`.toLowerCase().includes(text),
      ),
      1_000,
      (t) => outline(t).length,
    );
    return `// No "${name}". Similar: ${close.length > 0 ? close.map(outline).join('; ') : 'none'}`;
  });
  return {
    text: [
      ...tables.map((s) => s.text),
      ...lines.map((s) => s.text),
      ...(over.length > 0
        ? [`// Too long, read separately: ${over.map((s) => s.key).join(', ')}`]
        : []),
      ...similar,
    ].join('\n'),
    seen: [...tables, ...lines].map((s) => s.key),
  };
}
