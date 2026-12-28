// .erd StreamLanguage 토큰기 (SPEC-SITE-003 REQ-DOC-005, design.md §4). 이 파일은 cm.ts와 같은 늦은 청크로만 들어온다.
// @MX:NOTE: [AUTO] 색칠용 근사다. 파서(packages/core/src/formats/erd/parse.ts)와 다르게 읽을 수 있다(타입 자리 추정 등).
// 줄 가운데 `//`는 주석이 아니다(.erd 주석은 줄 전체만, erd-syntax.txt "Never put a comment at the end of another line").
// @MX:SPEC: SPEC-SITE-003
import { StreamLanguage, type StringStream } from '@codemirror/language';
import { tags } from '@lezer/highlight';

interface ErdState {
  /** 첫 의미 있는 줄을 지났는가(머리 줄 `erd 1`은 그 줄만) */
  headerSeen: boolean;
  /** `---` 뒤 끝 구역(지시어 줄) */
  tail: boolean;
  /** 지금 줄에서 토큰을 몇 개 냈는가(줄 처음 판정) */
  tokensOnLine: number;
  /** `[` … `]` 안 */
  inBracket: boolean;
  /** 대괄호 안에서 다음 낱말이 속성 이름 자리인가(`[`·`,` 뒤) */
  expectAttr: boolean;
  /**
   * 컬럼 줄의 자리: 0 = 줄 처음(이름 자리), 1 = 이름 뒤(논리명 문자열이나 타입), 2 = 논리명 뒤(타입), 3 = 컬럼 줄이 아니거나 타입을 지남
   */
  column: 0 | 1 | 2 | 3;
}

const KEYWORDS = new Set(['table', 'rel', 'group', 'area', 'index']);
const DIRECTIVE = /^@(pos|id|view|meta|ext|target|dbtype)\b/;
const END = '(?:\\|\\||\\|o|o\\||o\\{|\\|\\{)';
const RELATION = new RegExp(`^${END}(?:--|\\.\\.)${END}`);
const WORD = /^[\p{L}_][\p{L}\p{N}_]*/u;
const NUMBER = /^-?\d+(?:\.\d+)?/;

/** 따옴표나 백틱으로 시작한 글을 닫는 글자까지(이스케이프 포함), 닫히지 않으면 줄 끝까지 먹는다 */
function eatQuoted(stream: StringStream, quote: string): void {
  let escaped = false;
  while (!stream.eol()) {
    const ch = stream.next();
    if (ch === quote && !escaped) return;
    escaped = !escaped && ch === '\\';
  }
}

function token(stream: StringStream, state: ErdState): string | null {
  if (stream.sol()) {
    state.tokensOnLine = 0;
    state.inBracket = false;
    state.expectAttr = false;
    state.column = 0;
  }
  if (stream.eatSpace()) return null;
  const lineStart = state.tokensOnLine === 0;
  state.tokensOnLine += 1;

  // 줄 전체 주석: 줄 처음(앞 공백 뒤)의 // 만
  if (lineStart && stream.match('//')) {
    stream.skipToEnd();
    return 'lineComment';
  }

  if (lineStart) {
    const first = !state.headerSeen;
    state.headerSeen = true;
    if (first && stream.match(/^erd\b/)) {
      state.column = 3;
      return 'erdHeader';
    }
    if (stream.match(/^---\s*$/)) {
      state.tail = true;
      state.column = 3;
      return 'separator';
    }
    if (stream.match(DIRECTIVE)) {
      state.column = 3;
      return 'meta';
    }
    // 끝 구역 줄과 닫는 괄호 줄은 컬럼 줄이 아니다
    if (state.tail || stream.peek() === '}') state.column = 3;
  }

  const ch = stream.peek() as string;
  if (ch === '"') {
    stream.next();
    eatQuoted(stream, '"');
    if (state.column === 1) state.column = 2;
    return 'string';
  }
  if (ch === '`') {
    stream.next();
    eatQuoted(stream, '`');
    return 'backtick';
  }
  if (ch === '[') {
    stream.next();
    state.inBracket = true;
    state.expectAttr = true;
    state.column = 3;
    return 'punctuation';
  }
  if (ch === ']') {
    stream.next();
    state.inBracket = false;
    state.expectAttr = false;
    return 'punctuation';
  }
  if (stream.match(RELATION) || stream.match('--') || stream.match('..')) return 'operator';
  if (stream.match(NUMBER)) return 'number';
  if (ch === ',') {
    stream.next();
    if (state.inBracket) state.expectAttr = true;
    return 'punctuation';
  }
  if ('{}():=.'.includes(ch)) {
    stream.next();
    return 'punctuation';
  }

  const word = stream.match(WORD) as RegExpMatchArray | null;
  if (word) {
    const text = word[0];
    if (state.inBracket && state.expectAttr) {
      state.expectAttr = false;
      return 'attributeName';
    }
    if (lineStart && KEYWORDS.has(text)) {
      state.column = 3;
      return 'keyword';
    }
    if (text === 'true' || text === 'false') return 'bool';
    if (text === 'null') return 'null';
    if (state.column === 0) {
      state.column = 1;
      return 'variableName';
    }
    if (state.column === 1 || state.column === 2) {
      state.column = 3;
      return 'typeName';
    }
    return 'variableName';
  }

  // 그 밖의 글자: 한 글자씩 먹고 색을 주지 않는다(어떤 입력에도 멈추거나 던지지 않음)
  stream.next();
  return null;
}

export const erdLanguage = StreamLanguage.define<ErdState>({
  name: 'erd',
  startState: () => ({
    headerSeen: false,
    tail: false,
    tokensOnLine: 0,
    inBracket: false,
    expectAttr: false,
    column: 0,
  }),
  token,
  languageData: { commentTokens: { line: '//' } },
  tokenTable: {
    erdHeader: tags.processingInstruction,
    lineComment: tags.lineComment,
    keyword: tags.keyword,
    separator: tags.separator,
    meta: tags.meta,
    string: tags.string,
    backtick: tags.special(tags.variableName),
    attributeName: tags.attributeName,
    operator: tags.operator,
    number: tags.number,
    typeName: tags.typeName,
    punctuation: tags.punctuation,
    variableName: tags.variableName,
    bool: tags.bool,
    null: tags.null,
  },
});
