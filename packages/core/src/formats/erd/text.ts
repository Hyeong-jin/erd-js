// erd 텍스트의 가장 작은 단위: 이름·문자열·숫자를 쓰고 읽는다 (design.md §4.1).
//
// - 이름은 식별자(영문, 숫자, `_`)이거나 백틱으로 감싼 문자열이다. 예약어와 같은 이름도 백틱으로 감싼다.
// - 문자열은 큰따옴표로 감싸고 `\"`, `\\`, `\n`, `\r`, `\t`, `\uXXXX`로 이스케이프한다.
//   백틱 이름도 같은 이스케이프를 쓴다(백틱은 `` \` ``). 한 요소는 한 줄이어야 하므로 줄바꿈 문자는 반드시 이스케이프한다.
// - 읽기는 줄 하나 안에서 커서를 앞으로만 옮긴다. 재귀가 없고, 정규식은 모두 sticky 단순 패턴이라 입력 길이에 비례한다.

const IDENT = /^[A-Za-z0-9_]+$/;
const IDENT_AT = /[A-Za-z0-9_]+/y;
const NUMBER_AT = /-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;
const HEX4 = /^[0-9A-Fa-f]{4}$/;

// 줄 첫 토큰이나 끝 구역 대상 종류와 겹칠 수 있는 단어. 이런 이름은 항상 백틱으로 감싼다.
// `obj`는 예외. 다음 글자로 가른다(`parse.ts` `readExtTarget`). 물건 첫 낱말 note·shape·text도 넣지 않는다(SPEC-CANVAS-001 DC3).
const RESERVED = new Set([
  'erd',
  'table',
  'index',
  'rel',
  'group',
  'area',
  'ix',
  'pos',
  'view',
  'viewport',
  'schema',
]);

/** 이름을 식별자 그대로, 또는 백틱으로 감싸 쓴다. */
export function writeName(name: string): string {
  return IDENT.test(name) && !RESERVED.has(name) ? name : `\`${escapeText(name, '`')}\``;
}

/** 큰따옴표 문자열로 쓴다. */
export function writeString(value: string): string {
  return `"${escapeText(value, '"')}"`;
}

/** 숫자를 JS 기본 표기로 쓴다. `Number(writeNumber(n)) === n`이 모든 유한수에서 성립한다. */
export function writeNumber(value: number): string {
  return String(value);
}

// ── 줄 문법 조각: 파서(parse.ts)·직렬화기(serialize.ts)·자리 줄 고치기(patch-positions.ts)·CLI 줄 찾기(locate.ts)가 같이 쓴다 ──

/** 최상위 줄의 첫 낱말(표·관계·그룹·영역·캔버스 물건) */
const TOP_LEVEL = /^(?:table|rel|group|area|note|shape|text|line)(?:[ \t]|$)/;

/** 앞뒤 공백을 뗀 줄이 최상위 줄 시작인가(최상위 낱말, `---`, `@` 줄). 표 본문 안에서 이런 줄을 만나면 블록이 닫힌다 */
export function isTopLevelStart(trimmed: string): boolean {
  return TOP_LEVEL.test(trimmed) || trimmed === '---' || trimmed.startsWith('@');
}

/** 자리(월드 px) */
type At = { readonly x: number; readonly y: number };

/** `@pos <참조 이름> <x> <y>` 줄 */
export function posLine(ref: string, at: At): string {
  return `@pos ${writeName(ref)} ${writeNumber(at.x)} ${writeNumber(at.y)}`;
}

/** `@apos <영역 ID> <참조 이름> <x> <y>` 줄 */
export function aposLine(areaId: string, ref: string, at: At): string {
  return `@apos ${writeName(areaId)} ${writeName(ref)} ${writeNumber(at.x)} ${writeNumber(at.y)}`;
}

function escapeText(value: string, quote: '"' | '`'): string {
  let out = '';
  for (const ch of value) {
    const code = ch.codePointAt(0) as number;
    if (ch === '\\') out += '\\\\';
    else if (ch === quote) out += `\\${quote}`;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (code < 0x20 || code === 0x7f || code === 0x2028 || code === 0x2029) {
      out += `\\u${code.toString(16).padStart(4, '0')}`;
    } else out += ch;
  }
  return out;
}

// @MX:NOTE: [AUTO] 코드·세부 정보(SPEC-CLI-001 design.md §2.1)는 파서의 report()가 이슈에 그대로 옮긴다.
// 잃은 범위는 여기서 정하지 않는다. 오류를 잡은 줄 처리 단위(attempt)가 정한다(§2.3).
/** 한 줄을 읽다가 만난 문법 오류. 줄 단위로 잡아 그 줄만 버린다(design.md §4.5). */
export class LineError extends Error {
  readonly column: number;
  /** 메시지 틀의 안정 코드(SPEC-CLI-001 design.md §2.1) */
  readonly code: number;
  /** 코드마다 순서가 정해진 세부 정보 */
  readonly detail: readonly string[] | undefined;

  constructor(column: number, message: string, code: number, detail?: readonly string[]) {
    super(message);
    this.name = 'LineError';
    this.column = column;
    this.code = code;
    this.detail = detail;
  }
}

/** 줄 하나를 앞에서부터 읽는 커서. 모든 read* 함수는 앞의 공백을 건너뛴다. */
export class LineReader {
  private pos = 0;

  constructor(private readonly text: string) {}

  /** 문법 오류를 던진다. `code`는 메시지 틀의 코드, `at`은 0부터 센 위치(기본은 커서) */
  fail(message: string, code: number, at: number = this.pos, detail?: readonly string[]): never {
    throw new LineError(at + 1, message, code, detail);
  }

  skipSpaces(): void {
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos];
      if (ch !== ' ' && ch !== '\t') break;
      this.pos++;
    }
  }

  /** 공백을 건너뛴 뒤의 다음 글자(없으면 빈 문자열) */
  peek(): string {
    this.skipSpaces();
    return this.text[this.pos] ?? '';
  }

  /** 공백을 건너뛰지 않은 바로 다음 글자 */
  peekRaw(): string {
    return this.text[this.pos] ?? '';
  }

  atEnd(): boolean {
    return this.peek() === '';
  }

  expectEnd(): void {
    if (!this.atEnd()) this.fail(`unexpected "${this.text.slice(this.pos, this.pos + 10)}"`, 20);
  }

  tryChar(ch: string): boolean {
    if (this.peek() !== ch) return false;
    this.pos++;
    return true;
  }

  expectChar(ch: string): void {
    if (!this.tryChar(ch)) this.fail(`expected "${ch}"`, 21, undefined, [ch]);
  }

  /** 백틱이 아닌 맨 식별자 하나. 없으면 null */
  tryWord(): string | null {
    this.skipSpaces();
    IDENT_AT.lastIndex = this.pos;
    const match = IDENT_AT.exec(this.text);
    if (match === null) return null;
    this.pos += match[0].length;
    return match[0];
  }

  /** 식별자 또는 백틱 이름. 없으면 null */
  tryName(): string | null {
    if (this.peek() === '`') return this.readQuoted('`');
    return this.tryWord();
  }

  readName(what = 'name'): string {
    const name = this.tryName();
    if (name === null) this.fail(`expected ${what}`, 22, undefined, [what]);
    return name;
  }

  readString(): string {
    if (this.peek() !== '"') this.fail('expected a quoted string', 23);
    return this.readQuoted('"');
  }

  tryNumber(): number | null {
    this.skipSpaces();
    NUMBER_AT.lastIndex = this.pos;
    const match = NUMBER_AT.exec(this.text);
    if (match === null) return null;
    const value = Number(match[0]);
    if (!Number.isFinite(value)) this.fail('number out of range', 24);
    this.pos += match[0].length;
    return value;
  }

  readNumber(): number {
    const value = this.tryNumber();
    if (value === null) this.fail('expected a number', 25);
    return value;
  }

  /** 공백을 건너뛴 뒤 남은 글자 n개를 읽는다. */
  take(count: number): string {
    this.skipSpaces();
    const out = this.text.slice(this.pos, this.pos + count);
    this.pos += out.length;
    return out;
  }

  /** 공백을 건너뛴 뒤 줄 끝까지 남은 글자 */
  rest(): string {
    this.skipSpaces();
    const out = this.text.slice(this.pos);
    this.pos = this.text.length;
    return out;
  }

  get position(): number {
    return this.pos;
  }

  set position(value: number) {
    this.pos = value;
  }

  private readQuoted(quote: '"' | '`'): string {
    const start = this.pos;
    this.pos++;
    let out = '';
    while (this.pos < this.text.length) {
      const ch = this.text[this.pos] as string;
      if (ch === quote) {
        this.pos++;
        return out;
      }
      if (ch !== '\\') {
        out += ch;
        this.pos++;
        continue;
      }
      const next = this.text[this.pos + 1];
      switch (next) {
        case 'n':
          out += '\n';
          break;
        case 'r':
          out += '\r';
          break;
        case 't':
          out += '\t';
          break;
        case '\\':
        case '"':
        case '`':
          out += next;
          break;
        case 'u': {
          const hex = this.text.slice(this.pos + 2, this.pos + 6);
          if (!HEX4.test(hex)) this.fail('invalid \\u escape', 26);
          out += String.fromCharCode(parseInt(hex, 16));
          this.pos += 4;
          break;
        }
        default:
          this.fail('invalid escape', 27);
      }
      this.pos += 2;
    }
    const kind = quote === '"' ? 'string' : 'name';
    return this.fail(`unterminated ${kind}`, 28, start, [kind]);
  }
}
