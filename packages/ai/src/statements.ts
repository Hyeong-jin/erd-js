// .erd 글을 문장 단위로 나누고 합친다. AI는 바꿀 문장만 쓰고, 나머지 문장과 꼬리 줄(자리·꾸밈·확장 정보)은 그대로 남는다.
// 문서 쪽 글은 늘 serializeErd가 쓴 표준 모양이다. AI가 쓴 글의 문법은 합친 뒤 core 파서가 본다.

export interface Statement {
  /** 같은 것을 가리키는 이름: `table member`, `rel member(id)>post(author_id)`, `group users` */
  readonly key: string;
  readonly text: string;
  /** 관계의 두 테이블(부모, 자식) */
  readonly tables: readonly string[];
}

export interface Statements {
  readonly head: readonly string[];
  readonly items: readonly Statement[];
  readonly tail: readonly string[];
}

const NAME = '(`[^`]+`|[\\p{L}\\p{N}_]+)';
const TABLE = new RegExp(`^table\\s+${NAME}`, 'u');
const REL = new RegExp(`^rel\\s+${NAME}\\s*\\(([^)]*)\\)\\s*\\S+\\s*${NAME}\\s*\\(([^)]*)\\)`, 'u');
const OTHER = new RegExp(`^(group|area|note|shape|text|line)\\s+${NAME}`, 'u');
/** 문장 순서(erd-syntax.txt Lines) */
const ORDER = ['table', 'rel', 'group', 'area'];

const plain = (name: string): string => name.replace(/^`|`$/g, '');
const columns = (list: string): string =>
  list
    .split(',')
    .map((c) => plain(c.trim()))
    .join(',');

function relationship(line: string): Statement | null {
  const m = REL.exec(line);
  if (!m) return null;
  const parent = plain(m[1] ?? '');
  const child = plain(m[3] ?? '');
  return {
    key: `rel ${parent}(${columns(m[2] ?? '')})>${child}(${columns(m[4] ?? '')})`,
    text: line,
    tables: [parent, child],
  };
}

export function splitStatements(text: string): Statements {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const cut = lines.findIndex((line) => line.trim() === '---');
  const body = cut < 0 ? lines : lines.slice(0, cut);
  const tail = cut < 0 ? [] : lines.slice(cut + 1).filter((line) => line.trim() !== '');
  const head: string[] = [];
  const items: Statement[] = [];
  for (let i = 0; i < body.length; i += 1) {
    const line = (body[i] ?? '').trim();
    if (line === '' || line.startsWith('//')) continue;
    if (/^(erd\s+\d+$|@)/.test(line)) {
      head.push(line);
      continue;
    }
    const table = TABLE.exec(line);
    if (table) {
      const start = i;
      while (i < body.length - 1 && (body[i] ?? '').trim() !== '}') i += 1;
      const block = body.slice(start, i + 1).join('\n');
      items.push({ key: `table ${plain(table[1] ?? '')}`, text: block, tables: [] });
      continue;
    }
    const other = OTHER.exec(line);
    items.push(
      relationship(line) ?? {
        key: other ? `${other[1]} ${plain(other[2] ?? '')}` : line,
        text: line,
        tables: [],
      },
    );
  }
  return { head, items, tail };
}

export function joinStatements({ head, items, tail }: Statements): string {
  const rank = (s: Statement): number => {
    const at = ORDER.indexOf(s.key.split(' ')[0] ?? '');
    return at < 0 ? ORDER.length : at;
  };
  const sorted = [...items].sort((a, b) => rank(a) - rank(b));
  const lines = [...head, ...sorted.map((s) => s.text)];
  if (tail.length > 0) lines.push('---', ...tail);
  return `${lines.join('\n')}\n`;
}

/** AI가 쓴 지울 것의 이름을 문장 이름으로: `orders`·`table orders`·관계 줄 전체를 받는다 */
function removalKey(raw: string): string {
  const text = raw.trim();
  const table = TABLE.exec(text);
  if (table) return `table ${plain(table[1] ?? '')}`;
  const other = OTHER.exec(text);
  if (other) return `${other[1]} ${plain(other[2] ?? '')}`;
  return relationship(text)?.key ?? (text.startsWith('rel ') ? text : `table ${plain(text)}`);
}

/** 그룹·주제 영역의 테이블 목록에서 하나를 뺀다 */
const withoutMember = (item: Statement, table: string): Statement =>
  /^(group|area) /.test(item.key)
    ? {
        ...item,
        text: item.text.replace(/\{([^{}]*)\}\s*$/, (_, list: string) => {
          const rest = list
            .split(',')
            .map((name) => name.trim())
            .filter((name) => name !== '' && plain(name) !== table);
          return rest.length > 0 ? `{ ${rest.join(', ')} }` : '{ }';
        }),
      }
    : item;

/** 문서에 넣을 것·지울 것을 합친다. missing = 지우려 했지만 없던 것 */
export function mergeStatements(
  text: string,
  put: string,
  remove: readonly string[],
): { readonly text: string; readonly missing: readonly string[] } {
  const doc = splitStatements(text);
  let items = [...doc.items];
  const missing: string[] = [];
  for (const raw of remove) {
    const key = removalKey(raw);
    if (!items.some((item) => item.key === key)) {
      missing.push(raw);
      continue;
    }
    items = items.filter((item) => item.key !== key);
    if (!key.startsWith('table ')) continue;
    const table = key.slice('table '.length);
    items = items
      .filter((item) => !item.tables.includes(table))
      .map((item) => withoutMember(item, table));
  }
  for (const item of splitStatements(put).items) {
    const at = items.findIndex((existing) => existing.key === item.key);
    if (at < 0) items.push(item);
    else items[at] = item;
  }
  return { text: joinStatements({ ...doc, items }), missing };
}

export interface ColumnEdit {
  readonly table: string;
  readonly put: string;
  readonly remove: readonly string[];
}

const INDEX_LINE = new RegExp(`^(?:unique\\s+)?index\\s+${NAME}`, 'u');
const COLUMN_LINE = new RegExp(`^${NAME}`, 'u');
/** 테이블 안 한 줄의 이름. 인덱스와 컬럼은 이름이 같아도 다른 것이다 */
function lineKey(line: string): { name: string; index: boolean } {
  const index = INDEX_LINE.exec(line.trim());
  const name = (index ?? COLUMN_LINE.exec(line.trim()))?.[1] ?? line.trim();
  return { name: plain(name), index: index !== null };
}
const contentLines = (text: string): string[] =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('//'));

/** 컬럼 줄들의 이름(인덱스는 뺀다) */
export const lineNames = (put: string): string[] =>
  contentLines(put)
    .map(lineKey)
    .filter((k) => !k.index)
    .map((k) => k.name);

/** 테이블 안의 줄만 더하고 바꾸고 지운다. 나머지 줄과 순서는 그대로다 */
export function editColumns(
  text: string,
  edits: readonly ColumnEdit[],
):
  | { readonly ok: true; readonly text: string; readonly missing: readonly string[] }
  | { readonly ok: false; readonly reason: string } {
  if (edits.length === 0) return { ok: true, text, missing: [] };
  const doc = splitStatements(text);
  const items = [...doc.items];
  const missing: string[] = [];
  for (const edit of edits) {
    const name = plain(edit.table.trim().replace(/^table\s+/, ''));
    const at = items.findIndex((item) => item.key === `table ${name}`);
    const item = items[at];
    if (!item) return { ok: false, reason: `columns: unknown table "${name}"` };
    const block = item.text.split('\n');
    let lines = block.slice(1, -1);
    for (const raw of edit.remove) {
      const gone = plain(raw.trim().replace(/^index\s+/, ''));
      const rest = lines.filter((line) => lineKey(line).name !== gone);
      if (rest.length === lines.length) missing.push(`${name}.${gone}`);
      lines = rest;
    }
    for (const line of contentLines(edit.put)) {
      const key = lineKey(line);
      const same = lines.findIndex((l) => {
        const k = lineKey(l);
        return k.name === key.name && k.index === key.index;
      });
      const firstIndex = lines.findIndex((l) => lineKey(l).index);
      if (same >= 0) lines[same] = `  ${line}`;
      else if (key.index || firstIndex < 0) lines.push(`  ${line}`);
      else lines.splice(firstIndex, 0, `  ${line}`);
    }
    items[at] = { ...item, text: [block[0], ...lines, block.at(-1)].join('\n') };
  }
  return { ok: true, text: joinStatements({ ...doc, items }), missing };
}
