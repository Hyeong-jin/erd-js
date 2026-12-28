// AI의 편집 하나를 스키마에 적용한다: 이름 바꾸기 → 문장 합치기 → 파싱·검사 → 새 테이블 자리 잡기.
// 원래 스키마는 바꾸지 않는다. 오류가 있으면 아무것도 적용하지 않고, AI가 고칠 수 있게 이유를 글로 돌려준다.
import { layoutDocument } from '@erd-js/core/layout';
import { parseErd, serializeErd, validateSchema, type Schema } from '@erd-js/core/model';
import {
  editColumns,
  lineNames,
  mergeStatements,
  splitStatements,
  type ColumnEdit,
} from './statements.ts';
import type { AiChange } from './types.ts';

export interface DiagramEdit {
  readonly put: string;
  /** 테이블 안의 컬럼·인덱스 줄만 바꾸기 */
  readonly columns: readonly ColumnEdit[];
  readonly remove: readonly string[];
  /** 테이블 물리명 바꾸기. 자리·관계·꾸밈이 그대로 따라온다 */
  readonly rename: readonly { readonly table: string; readonly to: string }[];
}

export type EditOutcome =
  | { readonly ok: true; readonly schema: Schema; readonly notes: readonly string[] }
  | { readonly ok: false; readonly reason: string };

const isText = (value: unknown): value is string => typeof value === 'string';

/** 도구 입력(모델이 만든 값)을 검사한다. 모양이 다르면 null */
export function parseEdit(input: unknown): DiagramEdit | null {
  if (typeof input !== 'object' || input === null) return null;
  const { put = '', columns = [], remove = [], rename = [] } = input as Record<string, unknown>;
  if (
    !isText(put) ||
    !Array.isArray(columns) ||
    !Array.isArray(remove) ||
    !remove.every(isText) ||
    !Array.isArray(rename)
  ) {
    return null;
  }
  const renames: { table: string; to: string }[] = [];
  for (const entry of rename as unknown[]) {
    const { table, to } = (entry ?? {}) as Record<string, unknown>;
    if (!isText(table) || !isText(to)) return null;
    renames.push({ table, to });
  }
  const inside: ColumnEdit[] = [];
  for (const entry of columns as unknown[]) {
    const { table, put: lines = '', remove: gone = [] } = (entry ?? {}) as Record<string, unknown>;
    if (!isText(table) || !isText(lines) || !Array.isArray(gone) || !gone.every(isText))
      return null;
    inside.push({ table, put: unfence(lines), remove: gone });
  }
  return { put, columns: inside, remove, rename: renames };
}

/** 모델이 ```erd 울타리째 넣어도 받는다 */
const unfence = (text: string): string => text.replace(/^\s*```\w*\s*$/gm, '');

const findingKeys = (schema: Schema): Map<string, string> =>
  new Map(validateSchema(schema).map((f) => [`${f.code} ${f.elementId}`, f.message]));

export function applyEdit(before: Schema, edit: DiagramEdit): EditOutcome {
  let source = before;
  for (const { table, to } of edit.rename) {
    if (!source.tables.some((t) => t.physicalName === table)) {
      return { ok: false, reason: `rename: unknown table "${table}"` };
    }
    if (source.tables.some((t) => t.physicalName === to)) {
      return { ok: false, reason: `rename: table "${to}" already exists` };
    }
    source = {
      ...source,
      tables: source.tables.map((t) => (t.physicalName === table ? { ...t, physicalName: to } : t)),
    };
  }
  const inside = editColumns(serializeErd(source), edit.columns);
  if (!inside.ok) return inside;
  const merged = mergeStatements(inside.text, unfence(edit.put), edit.remove);
  const lines = merged.text.split('\n');
  const tail = lines.indexOf('---');
  const { schema, errors } = parseErd(merged.text);
  // 꼬리 줄 오류는 지운 테이블·컬럼을 가리키던 줄이다. 파서가 그 줄만 버리므로 오류로 보지 않는다
  const wrong = errors.filter((e) => tail < 0 || e.line <= tail);
  if (wrong.length > 0) {
    const shown = wrong.slice(0, 20).map((e) => `- ${e.message}\n  > ${lines[e.line - 1] ?? ''}`);
    return { ok: false, reason: shown.join('\n') };
  }
  const known = findingKeys(before);
  const notes = [...findingKeys(schema)].filter(([key]) => !known.has(key)).map(([, m]) => m);
  notes.push(...inside.missing.map((name) => `nothing to remove: ${name}`));
  notes.push(...merged.missing.map((name) => `nothing to remove: ${name}`));
  return { ok: true, schema: layoutDocument(schema, { scope: 'pending' }).schema, notes };
}

/**
 * 이미 있는 것을 보지 않고 덮어쓰려 하면 그 이름들. 다이어그램의 일부만 보이므로, 짐작으로 쓴 글이 컬럼이나 구성원을 지우지 않게 막는다.
 * 새 컬럼을 더하기만 하는 것은 보지 않아도 된다
 */
export function unseenIn(schema: Schema, edit: DiagramEdit, seen: ReadonlySet<string>): string[] {
  const tables = new Map(schema.tables.map((t) => [`table ${t.physicalName}`, t]));
  const boxes = new Set([
    ...schema.groups.map((g) => `group ${g.id}`),
    ...schema.subjectAreas.map((a) => `area ${a.id}`),
  ]);
  const replaced = splitStatements(unfence(edit.put))
    .items.map((s) => s.key)
    .filter((key) => tables.has(key) || boxes.has(key));
  const inside = edit.columns
    .filter(({ table, put }) => {
      const names = new Set(tables.get(`table ${table}`)?.columns.map((c) => c.physicalName));
      return lineNames(put).some((name) => names.has(name));
    })
    .map(({ table }) => `table ${table}`);
  return [...new Set([...replaced, ...inside])].filter((key) => !seen.has(key));
}

const both = (logical: string | undefined, physical: string): string =>
  logical && logical !== physical ? `${logical} (${physical})` : physical;

/** 문장 이름 → 화면에 보일 이름과 요소 ID */
function names(schema: Schema): Map<string, { label: string; id: string }> {
  const out = new Map<string, { label: string; id: string }>();
  const tables = new Map(schema.tables.map((t) => [t.id, t]));
  for (const t of schema.tables) {
    out.set(`table ${t.physicalName}`, { label: both(t.logicalName, t.physicalName), id: t.id });
  }
  for (const r of schema.relationships) {
    const parent = tables.get(r.parentTableId);
    const child = tables.get(r.childTableId);
    if (!parent || !child) continue;
    const cols = (t: typeof parent, ids: readonly string[]): string =>
      ids.map((id) => t.columns.find((c) => c.id === id)?.physicalName ?? id).join(',');
    const key =
      `rel ${parent.physicalName}(${cols(parent, r.parentColumnIds)})` +
      `>${child.physicalName}(${cols(child, r.childColumnIds)})`;
    const label =
      `${parent.logicalName || parent.physicalName} → ` +
      `${child.logicalName || child.physicalName}`;
    out.set(key, { label, id: r.id });
  }
  for (const g of schema.groups) out.set(`group ${g.id}`, { label: g.name || g.id, id: g.id });
  for (const a of schema.subjectAreas) {
    out.set(`area ${a.id}`, { label: a.name || a.id, id: a.id });
  }
  return out;
}

/** 두 스키마의 차이. 지운 것이 맨 앞이다. 자리·보기 설정 차이는 넣지 않는다 */
export function changesBetween(before: Schema, after: Schema): AiChange[] {
  const old = new Map(splitStatements(serializeErd(before)).items.map((s) => [s.key, s.text]));
  const now = new Map(splitStatements(serializeErd(after)).items.map((s) => [s.key, s.text]));
  const oldNames = names(before);
  const newNames = names(after);
  const removed: AiChange[] = [];
  const added: AiChange[] = [];
  const changed: AiChange[] = [];
  for (const key of old.keys()) {
    if (!now.has(key)) removed.push({ kind: 'removed', label: oldNames.get(key)?.label ?? key });
  }
  for (const [key, text] of now) {
    const was = old.get(key);
    if (was === text) continue;
    const named = newNames.get(key);
    const change = {
      kind: was === undefined ? 'added' : 'changed',
      label: named?.label ?? key,
      ...(named ? { id: named.id } : {}),
    } as const;
    (was === undefined ? added : changed).push(change);
  }
  return [...removed, ...added, ...changed];
}

export interface AiTarget {
  /** 화면에 보일 이름 */
  readonly label: string;
  /** AI에 알려 줄 문장 이름 */
  readonly key: string;
}

/** 고른 요소 ID → 이름. 모르는 ID는 뺀다 */
export function targetsOf(schema: Schema, ids: readonly string[]): AiTarget[] {
  const byId = new Map<string, AiTarget>();
  for (const [key, { label, id }] of names(schema)) byId.set(id, { label, key });
  for (const t of schema.tables) {
    for (const c of t.columns) {
      if (byId.has(c.id)) continue;
      byId.set(c.id, {
        label: `${t.logicalName || t.physicalName}.${c.logicalName || c.physicalName}`,
        key: `column ${t.physicalName}.${c.physicalName}`,
      });
    }
  }
  for (const o of schema.canvasObjects ?? []) {
    byId.set(o.id, { label: o.id, key: `${o.kind} ${o.id}` });
  }
  return ids.flatMap((id) => byId.get(id) ?? []);
}
