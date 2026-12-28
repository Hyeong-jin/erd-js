// 머리줄 찾기와 줄 안 글자 훑기 (SPEC-MERMAID-001 design.md §2, §3.1).
// 입력은 신뢰할 수 없는 글이다. 재귀 없이 앞에서 뒤로 한 번 훑는다(입력 길이에 비례).

/** 머리줄을 찾은 결과. `lines`는 BOM을 뗀 글을 줄로 나눈 것이다 */
export interface HeaderScan {
  readonly lines: readonly string[];
  /** 머리줄의 0부터 센 줄 번호 */
  readonly header: number;
}

const BOM = 0xfeff;

// @MX:NOTE: [AUTO] erDiagram 판별 규칙의 유일한 구현이다(design.md §2, DD17). 호스트는 따로 판별하지 않고 read의 INVALID_SCHEMA 던짐으로 판별한다.
// Mermaid 판별기와 달리 낱말 경계를 요구하고(`erDiagramX`는 아님) 대소문자를 가린다(`ERDIAGRAM`은 아님).
/** 첫 의미 있는 줄이 `erDiagram`이면 그 줄 번호를, 아니면 null을 돌려준다 */
export function scanHeader(text: string): HeaderScan | null {
  // 1. 맨 앞 BOM(U+FEFF) 하나를 무시한다. 2. 줄은 CRLF, LF, CR로 나눈다
  const lines = (text.charCodeAt(0) === BOM ? text.slice(1) : text).split(/\r\n|\n|\r/);
  let i = 0;
  // 3. front matter: 첫 줄이 정확히 ---이면 다음 --- 줄까지 건너뛴다. 닫는 줄이 없으면 erDiagram이 아니다
  if ((lines[0] as string).trim() === '---') {
    i = 1;
    while (i < lines.length && (lines[i] as string).trim() !== '---') i++;
    if (i >= lines.length) return null;
    i++;
  }
  for (; i < lines.length; i++) {
    const t = (lines[i] as string).trimStart();
    if (t === '') continue;
    if (t.startsWith('%%{')) {
      // 4. 지시문: 그 줄부터 }%%가 처음 나오는 줄까지 건너뛴다(같은 줄 포함). 닫지 않으면 erDiagram이 아니다
      const end = directiveEnd(lines, i);
      if (end < 0) return null;
      i = end;
      continue;
    }
    if (t.startsWith('%%')) continue;
    // 5. 남은 첫 줄이 erDiagram으로 시작하고 그 뒤가 줄 끝이거나 공백이면 머리줄이다
    return /^erDiagram(?:\s|$)/.test(t) ? { lines, header: i } : null;
  }
  return null;
}

/** `%%{`로 시작하는 줄 `start`부터 `}%%`가 처음 나오는 줄 번호. 없으면 -1 */
export function directiveEnd(lines: readonly string[], start: number): number {
  const first = lines[start] as string;
  if (first.indexOf('}%%', first.indexOf('%%{') + 3) >= 0) return start;
  for (let i = start + 1; i < lines.length; i++) {
    if ((lines[i] as string).includes('}%%')) return i;
  }
  return -1;
}

/** 줄 안의 공백(ASCII). Mermaid 낱말 패턴은 U+0080 이상을 이름 글자로 받으므로 유니코드 공백으로는 나누지 않는다 */
export const isSpace = (ch: string | undefined): boolean =>
  ch === ' ' || ch === '\t' || ch === '\f' || ch === '\v';

/** 블록 밖 문장 끝 `;` 하나를 뗀다: 따옴표 밖의 마지막 글자가 `;`일 때만(design.md §3.1) */
export function stripTrailingSemicolon(s: string): string {
  let quoted = false;
  let last = -1;
  let lastOutside = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '"') quoted = !quoted;
    if (!isSpace(c)) {
      last = i;
      lastOutside = !quoted && c !== '"';
    }
  }
  return lastOutside && s[last] === ';' ? s.slice(0, last) : s;
}

/** 한 줄을 앞에서 뒤로 읽는 자리표. `col`은 그 줄에서 1부터 센 열이다 */
export class Cursor {
  i = 0;
  constructor(
    readonly s: string,
    /** s[0]의 열(1부터) */
    readonly col0: number,
  ) {}

  get col(): number {
    return this.col0 + this.i;
  }

  get eof(): boolean {
    return this.i >= this.s.length;
  }

  /** 지금 글자. 메서드라서 타입 좁히기가 자리를 옮긴 뒤까지 남지 않는다 */
  ch(): string | undefined {
    return this.s[this.i];
  }

  skipSpace(): void {
    while (isSpace(this.s[this.i])) this.i++;
  }

  startsWith(t: string): boolean {
    return this.s.startsWith(t, this.i);
  }

  /** 붙박이(y) 정규식을 지금 자리에 맞춘다. 맞으면 자리를 옮기고 맞은 결과를 돌려준다 */
  match(re: RegExp): RegExpExecArray | null {
    re.lastIndex = this.i;
    const m = re.exec(this.s);
    if (m !== null) this.i += m[0].length;
    return m;
  }

  /** 따옴표 글 하나를 읽는다(여는 따옴표 위에서 부른다). 같은 줄에서 닫지 않았으면 null */
  quoted(): string | null {
    const end = this.s.indexOf('"', this.i + 1);
    if (end < 0) return null;
    const text = this.s.slice(this.i + 1, end);
    this.i = end + 1;
    return text;
  }
}
