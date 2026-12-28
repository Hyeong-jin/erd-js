// DDL 토큰 분리기와 문 나누기 (SPEC-DB-001 design.md §8.1 1·2단계). 외부 SQL 파서 없이 손으로 쓴다(결정 11).
// 입력은 신뢰할 수 없는 텍스트다: 글자를 한 번씩만 앞으로 읽고(정규식 되짚기 없음), 토큰마다 시작·끝 위치와 줄·열(1부터)을 남긴다.
import type { DatabaseId } from '@erd-js/core/model';

/** word = 따옴표 없는 낱말, quoted = 따옴표 식별자(값은 이스케이프를 푼 이름), string = 문자열(값은 푼 글자), bad = 닫히지 않은 구간 */
export type TokenKind = 'word' | 'quoted' | 'string' | 'number' | 'symbol' | 'bad';

export interface Token {
  readonly kind: TokenKind;
  readonly value: string;
  /** 소스 안 시작·끝 위치(끝은 포함하지 않음). 원래 글자는 source.slice(start, end) */
  readonly start: number;
  readonly end: number;
  readonly line: number;
  readonly column: number;
}

const WORD_START = /[\p{L}_@#]/u;
const WORD_PART = /[\p{L}\p{N}_$#@]/u;
const DIGIT = /[0-9]/;

// @MX:NOTE: [AUTO] DB별 따옴표(design.md §7.3, research.md §12): `"`는 MySQL에서만 문자열이고 나머지는 식별자, `[…]`는 SQL Server·SQLite,
// 백틱은 어느 DB든 식별자로 받는다. MySQL 문자열만 역슬래시 이스케이프를 푼다. N'…'(SQL Server 유니코드 문자열)은 접두를 뗀 문자열이다
// @MX:ANCHOR: [AUTO] 토큰 분리기 — 문 나누기, 문 해석기(parse.ts), 소스 구간 바이트 비교(§8.3 원래 타입 글자)가 이 위치 정보를 쓴다.
// @MX:REASON: 줄·열이 틀리면 건너뛴 문 보고(REQ-DB-022)의 줄 번호가 틀리고, start·end가 틀리면 재정의 기록(AC-DB-023)의 바이트 비교가 깨진다
export function tokenize(source: string, db: DatabaseId): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let lineStart = 0;
  /** i에서 to까지 줄바꿈을 세며 나아간다 */
  const advance = (to: number): void => {
    for (; i < to; i++) {
      if (source[i] === '\n') {
        line++;
        lineStart = i + 1;
      }
    }
  };
  const push = (kind: TokenKind, value: string, start: number, at: number, col: number): void => {
    tokens.push({ kind, value, start, end: i, line: at, column: col });
  };
  /** close로 닫히는 구간을 읽는다. close를 두 번 쓰면 글자 하나, backslash면 역슬래시 이스케이프. 닫히지 않으면 null */
  const quoted = (from: number, close: string, backslash: boolean): string | null => {
    let out = '';
    let j = from;
    while (j < source.length) {
      const ch = source[j] as string;
      if (backslash && ch === '\\' && j + 1 < source.length) {
        const next = source[j + 1] as string;
        out +=
          next === 'n'
            ? '\n'
            : next === 't'
              ? '\t'
              : next === 'r'
                ? '\r'
                : next === '0'
                  ? '\0'
                  : next;
        j += 2;
      } else if (ch === close) {
        if (source[j + 1] !== close) {
          advance(j + 1);
          return out;
        }
        out += close;
        j += 2;
      } else {
        out += ch;
        j++;
      }
    }
    advance(source.length);
    return null;
  };

  while (i < source.length) {
    const ch = source[i] as string;
    const start = i;
    const at = line;
    const col = i - lineStart + 1;
    if (ch === '-' && source[i + 1] === '-') {
      const end = source.indexOf('\n', i);
      advance(end < 0 ? source.length : end);
    } else if (ch === '/' && source[i + 1] === '*') {
      const end = source.indexOf('*/', i + 2);
      advance(end < 0 ? source.length : end + 2);
      if (end < 0) push('bad', 'unterminated comment', start, at, col);
    } else if (/\s/.test(ch)) {
      advance(i + 1);
    } else if (
      ch === "'" ||
      (ch === '"' && db === 'mysql') ||
      (/[nN]/.test(ch) && source[i + 1] === "'")
    ) {
      const open = ch === '"' ? '"' : "'";
      const value = quoted(i + (open === ch ? 1 : 2), open, db === 'mysql');
      push(value === null ? 'bad' : 'string', value ?? 'unterminated string', start, at, col);
    } else if (ch === '"' || ch === '`' || (ch === '[' && (db === 'mssql' || db === 'sqlite'))) {
      const value = quoted(i + 1, ch === '[' ? ']' : ch, false);
      push(
        value === null ? 'bad' : 'quoted',
        value ?? 'unterminated quoted identifier',
        start,
        at,
        col,
      );
    } else if (WORD_START.test(ch)) {
      let j = i + 1;
      while (j < source.length && WORD_PART.test(source[j] as string)) j++;
      advance(j);
      push('word', source.slice(start, j), start, at, col);
    } else if (DIGIT.test(ch)) {
      let j = i + 1;
      while (j < source.length && /[0-9.]/.test(source[j] as string)) j++;
      advance(j);
      push('number', source.slice(start, j), start, at, col);
    } else {
      // 기호 하나(서로게이트 쌍은 한 글자로 묶는다)
      advance(i + ((ch.codePointAt(0) as number) > 0xffff ? 2 : 1));
      push('symbol', source.slice(start, i), start, at, col);
    }
  }
  return tokens;
}

const isGo = (tokens: readonly Token[], k: number): boolean => {
  const t = tokens[k] as Token;
  return (
    t.kind === 'word' &&
    t.value.toUpperCase() === 'GO' &&
    tokens[k - 1]?.line !== t.line &&
    tokens[k + 1]?.line !== t.line
  );
};

/** 괄호 깊이 0의 `;`에서 문을 나눈다. SQL Server는 줄 하나가 GO인 줄에서도 나눈다(design.md §8.1 2단계). 빈 문은 버린다 */
export function splitStatements(tokens: readonly Token[], db: DatabaseId): Token[][] {
  const statements: Token[][] = [];
  let current: Token[] = [];
  let depth = 0;
  const flush = (): void => {
    if (current.length > 0) statements.push(current);
    current = [];
    depth = 0;
  };
  tokens.forEach((t, k) => {
    if (t.kind === 'symbol' && t.value === ';' && depth <= 0) flush();
    else if (db === 'mssql' && depth <= 0 && isGo(tokens, k)) flush();
    else {
      if (t.kind === 'symbol') depth += t.value === '(' ? 1 : t.value === ')' ? -1 : 0;
      current.push(t);
    }
  });
  flush();
  return statements;
}
