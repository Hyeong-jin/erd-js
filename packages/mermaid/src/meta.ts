// `%%` 메타데이터 읽기와 숫자 쓰기 (SPEC-MERMAID-001 design.md §8).
// 줄 모양만 읽는다. 대상(테이블·관계·컬럼)과 맞춰 보는 일은 build.ts가 한다(§6.1, §5.1, §8.2).
import type { ErdSyntaxIssue } from '@erd-js/core/model';
import type { MermaidIssueKind } from './symbols.js';

/** `rel` 줄의 컬럼 하나. `plus`는 `+"이름"`(어댑터가 지은 컬럼) */
export interface MetaColumn {
  readonly name: string;
  readonly plus: boolean;
}

interface MetaLine {
  readonly line: number;
  /** `erd-js:` 첫 글자의 열 */
  readonly column: number;
}

export interface RelMeta extends MetaLine {
  readonly n: number;
  readonly parent: string;
  readonly parentColumns: readonly MetaColumn[];
  readonly child: string;
  readonly childColumns: readonly MetaColumn[];
}

export interface PosMeta extends MetaLine {
  readonly table: string;
  readonly x: number;
  readonly y: number;
}

export interface JunctionMeta extends MetaLine {
  readonly n: number;
  readonly name: string;
}

export interface Metadata {
  readonly rels: RelMeta[];
  readonly pos: PosMeta[];
  readonly junctions: JunctionMeta[];
}

/** `%%`로 시작하는 본문 줄 하나(줄 번호는 1부터) */
export interface CommentLine {
  readonly text: string;
  readonly line: number;
}

// @MX:NOTE: [AUTO] 메타데이터 버전은 1이다. 숫자는 JS 기본 표기 String(n)으로 쓰고(지수 꼴 포함) 아래 문법으로 읽어 Number()로 되돌린다.
// Number(String(n)) === n이 모든 유한한 수에 성립하므로 위치가 정확히 돌아온다. -0만 0으로 돌아온다(손실 표, design.md §8.1).
export const META_VERSION = '1';
const NUM = '(-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?)';
const NAME = '"([^"]*)"';
const COLUMN = '[ \\t]*\\+?"[^"]*"[ \\t]*';
const COLUMNS = `(\\((?:${COLUMN},)*${COLUMN}\\))`;
const POS = new RegExp(`^[ \\t]+${NAME}[ \\t]+${NUM}[ \\t]+${NUM}[ \\t]*$`);
const JUNCTION = new RegExp(`^[ \\t]+([1-9][0-9]*)[ \\t]+${NAME}[ \\t]*$`);
const REL = new RegExp(
  `^[ \\t]+([1-9][0-9]*)[ \\t]+${NAME}[ \\t]*${COLUMNS}[ \\t]+${NAME}[ \\t]*${COLUMNS}[ \\t]*$`,
);
const HEAD = /^%%[ \t]*erd-js:([A-Za-z-]*)/;

/** 위치 숫자 쓰기(design.md §8.1). 무한·NaN은 쓰지 않으므로 부르는 쪽이 거른다 */
export const formatNumber = (n: number): string => String(n);

/** 메타데이터 줄을 모은다. 머리 줄(`erd-js:meta 1`) 뒤의 `erd-js:` 줄만 메타데이터다(design.md §8.2) */
export function readMetadata(comments: readonly CommentLine[], issues: ErdSyntaxIssue[]): Metadata {
  const meta: Metadata = { rels: [], pos: [], junctions: [] };
  let state: 'off' | 'on' | 'ignored' = 'off';
  const issue = (
    kind: MermaidIssueKind,
    at: MetaLine,
    message: string,
    ...detail: string[]
  ): void => {
    issues.push({
      line: at.line,
      column: at.column,
      message,
      drop: 'line',
      detail: [kind, ...detail],
    });
  };
  for (const { text, line } of comments) {
    const lead = text.length - text.trimStart().length;
    const head = HEAD.exec(text.slice(lead));
    if (head === null || state === 'ignored') continue;
    const kind = head[1] as string;
    const at = { line, column: lead + head[0].length - 'erd-js:'.length - kind.length + 1 };
    const args = text.slice(lead + head[0].length);
    if (kind === 'meta') {
      if (state === 'on') {
        issue('mermaid.meta-mismatch', at, 'Ignored a second metadata header line');
        continue;
      }
      const version = args.trim();
      if (version === META_VERSION && /^[ \t]/.test(args)) {
        state = 'on';
        continue;
      }
      // 버전이 1이 아니면 그 뒤 erd-js: 줄을 모두 무시한다
      state = 'ignored';
      const vcol = version === '' ? at.column : lead + head[0].length + args.indexOf(version) + 1;
      issue(
        'mermaid.meta-version',
        { line, column: vcol },
        `Unsupported metadata version; all erd-js metadata lines are ignored`,
        version,
      );
      continue;
    }
    if (state === 'off') continue;
    let m: RegExpExecArray | null;
    if (kind === 'pos' && (m = POS.exec(args)) !== null) {
      const x = Number(m[2]);
      const y = Number(m[3]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        meta.pos.push({ ...at, table: m[1] as string, x, y });
        continue;
      }
    } else if (kind === 'junction' && (m = JUNCTION.exec(args)) !== null) {
      meta.junctions.push({ ...at, n: Number(m[1]), name: m[2] as string });
      continue;
    } else if (kind === 'rel' && (m = REL.exec(args)) !== null) {
      meta.rels.push({
        ...at,
        n: Number(m[1]),
        parent: m[2] as string,
        parentColumns: columnList(m[3] as string),
        child: m[4] as string,
        childColumns: columnList(m[5] as string),
      });
      continue;
    }
    issue('mermaid.meta-syntax', at, 'Ignored a malformed or unknown erd-js metadata line');
  }
  return meta;
}

/** `("a", +"b")` → 컬럼 목록 */
function columnList(list: string): MetaColumn[] {
  return [...list.matchAll(/(\+?)"([^"]*)"/g)].map((m) => ({
    name: m[2] as string,
    plus: m[1] === '+',
  }));
}
