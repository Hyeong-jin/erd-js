// AI 답의 마크다운을 화면 요소로 바꾼다. 형식은 안내문(prompt.ts)이 정한다: 문단, 굵게, 코드, 목록, 표, 작은 제목.
// 모델이 그 밖의 것을 써도 기호가 그대로 보이지 않게 인용·기울임·취소선·링크·가로줄도 받는다.
// 답은 믿을 수 없는 글이므로 HTML로 넣지 않고 요소와 글자로만 만든다. 링크는 누를 수 없는 글자로, 그림은 설명으로 보인다.
// 마크다운 라이브러리를 쓰지 않는 까닭: CommonMark 규칙으로는 "**18개(권장)**로"처럼 조사가 붙은 한국어의 굵게가 풀리지 않는다.

/** 글자 안의 표시. 차례대로 이스케이프, 코드, 굵게 둘, 취소선, 기울임 둘, 링크·그림, 줄 바꿈 */
const INLINE =
  /\\([\\`*_~|[\]()#<>.+-])|(`+)(.+?)\2(?!`)|\*\*(\S|\S.*?\S)\*\*|\b__(\S|\S.*?\S)__(?!\w)|~~(\S|\S.*?\S)~~|\*([^\s*]|[^\s*][^*]*[^\s*])\*(?![\w*])|\b_([^\s_]|[^\s_][^_]*[^\s_])_(?!\w)|!?\[([^\]]*)\]\(([^()\s]+)(?:\s[^)]*)?\)|<br\s*\/?>/gs;
/** 바로 앞 글자가 낱말이면 여는 기호로 보지 않는 것(snake_case, 3*4*5) */
const WORD_END = /[\p{L}\p{N}_*]$/u;

const FENCE = /^\s*(`{3,}|~{3,})\s*([\w-]*)/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/;
const RULE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const QUOTE = /^\s{0,3}(?:>\s?)+/;
const ITEM = /^(\s*)(?:[-*+•]|(\d{1,9})[.)])\s+(.*)$/;
/** 목록 안의 목록은 이만큼까지만 나눈다 */
const MAX_DEPTH = 8;
const DIVIDER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

const blank = (line: string | undefined): boolean => line === undefined || line.trim() === '';
const indentOf = (line: string): number => /^\s*/.exec(line)?.[0].length ?? 0;
const isTable = (lines: readonly string[], at: number): boolean =>
  (lines[at] ?? '').includes('|') &&
  (lines[at + 1] ?? '').includes('|') &&
  DIVIDER.test(lines[at + 1] ?? '');

/** 표 한 줄의 칸. 코드 안의 |와 \|는 나누지 않는다 */
function cells(line: string): string[] {
  const text = line
    .trim()
    .replace(/^\|/, '')
    .replace(/(^|[^\\])\|$/, '$1');
  const out = [''];
  for (const part of text.match(/\\.|`[^`]*`|[^]/g) ?? []) {
    if (part === '|') out.push('');
    else out[out.length - 1] += part === '\\|' ? '|' : part;
  }
  return out.map((cell) => cell.trim());
}

export function renderMarkdown(doc: Document, source: string): HTMLElement {
  const el = (tag: string, ...children: (Node | string)[]): HTMLElement => {
    const node = doc.createElement(tag);
    node.append(...children);
    return node;
  };

  const inline = (text: string): (Node | string)[] => {
    const out: (Node | string)[] = [];
    let from = 0;
    const marks = new RegExp(INLINE);
    for (let m = marks.exec(text); m; m = marks.exec(text)) {
      const [all, escaped, , code, bold, under, strike, star, low, label, url] = m;
      const before = text.slice(from, m.index);
      if ((star ?? under ?? low) !== undefined && WORD_END.test(before)) {
        marks.lastIndex = m.index + 1;
        continue;
      }
      out.push(before);
      from = marks.lastIndex;
      if (escaped !== undefined) out.push(escaped);
      else if (code !== undefined) {
        // 긴 이름은 _와 . 뒤에서 줄이 바뀐다
        const parts = code.trim().match(/[^_.]*[_.]+|[^_.]+/g) ?? [code];
        out.push(el('code', ...parts.flatMap((part, i) => (i > 0 ? [el('wbr'), part] : [part]))));
      } else if (bold !== undefined || under !== undefined)
        out.push(el('strong', ...inline(bold ?? under ?? '')));
      else if (strike !== undefined) out.push(el('del', ...inline(strike)));
      else if (star !== undefined || low !== undefined)
        out.push(el('em', ...inline(star ?? low ?? '')));
      else if (url !== undefined) {
        out.push(...inline(label ?? ''));
        if (!all.startsWith('!') && label !== url) out.push(` (${url})`);
      } else out.push(el('br'));
    }
    out.push(text.slice(from));
    return out.filter((part) => part !== '');
  };

  const table = (lines: readonly string[]): HTMLElement => {
    const head = cells(lines[0] ?? '');
    const row = (tag: string, values: readonly string[]): HTMLElement =>
      el('tr', ...head.map((_, i) => el(tag, ...inline(values[i] ?? ''))));
    const body = lines.slice(2).map((line) => {
      const values = cells(line);
      // 칸이 머리보다 많으면 남는 것을 마지막 칸에 잇는다(글을 잃지 않게)
      const last = head.length - 1;
      return row('td', [...values.slice(0, last), values.slice(last).join(' | ')]);
    });
    const view = el('div', el('table', el('thead', row('th', head)), el('tbody', ...body)));
    view.setAttribute('data-erd-ai-table', '');
    return view;
  };

  const startsBlock = (lines: readonly string[], at: number): boolean => {
    const line = lines[at] ?? '';
    return [FENCE, HEADING, RULE, QUOTE, ITEM].some((r) => r.test(line)) || isTable(lines, at);
  };

  const blocks = (lines: readonly string[], depth = 0): HTMLElement[] => {
    const out: HTMLElement[] = [];
    if (depth > MAX_DEPTH) return [el('p', lines.join('\n'))];
    let i = 0;
    /** 조건이 맞는 동안의 줄을 가져간다 */
    const take = (more: (line: string, at: number) => boolean): string[] => {
      const from = i;
      while (i < lines.length && more(lines[i] ?? '', i)) i += 1;
      return lines.slice(from, i);
    };
    while (i < lines.length) {
      const line = lines[i] ?? '';
      const fence = FENCE.exec(line);
      const item = ITEM.exec(line);
      if (blank(line)) i += 1;
      else if (fence) {
        i += 1;
        const mark = fence[1] ?? '';
        const code = take((l) => !l.trim().startsWith(mark));
        i += 1;
        out.push(el('pre', el('code', code.join('\n'))));
      } else if (isTable(lines, i)) {
        const at = i;
        out.push(table(take((l, k) => k < at + 2 || (!blank(l) && l.includes('|')))));
      } else if (HEADING.test(line)) {
        i += 1;
        out.push(el('h4', ...inline(HEADING.exec(line)?.[1] ?? '')));
      } else if (RULE.test(line)) {
        i += 1;
        out.push(el('hr'));
      } else if (QUOTE.test(line)) {
        const inner = take((l) => QUOTE.test(l)).map((l) => l.replace(QUOTE, ''));
        out.push(el('blockquote', ...blocks(inner, depth + 1)));
      } else if (item) {
        const base = indentOf(line);
        const ordered = item[2] !== undefined;
        const list = el(ordered ? 'ol' : 'ul');
        if (ordered && item[2] !== '1') list.setAttribute('start', item[2] ?? '1');
        /** 이 목록의 항목이 시작하는 줄인가(들여쓰기가 한 칸 어긋나도 같은 목록으로 본다) */
        const sibling = (l: string): boolean => {
          const m = ITEM.exec(l);
          return !!m && !RULE.test(l) && indentOf(l) < base + 2 && (m[2] !== undefined) === ordered;
        };
        while (i < lines.length && sibling(lines[i] ?? '')) {
          const first = ITEM.exec(lines[i] ?? '')?.[3] ?? '';
          i += 1;
          const rest = take((l, k) => {
            if (!blank(l)) return indentOf(l) >= base + 2 || !startsBlock(lines, k);
            const next = lines[k + 1];
            return !blank(next) && indentOf(next ?? '') >= base + 2;
          });
          const inset = Math.min(...rest.filter((l) => !blank(l)).map(indentOf));
          list.append(el('li', ...blocks([first, ...rest.map((l) => l.slice(inset))], depth + 1)));
          // 항목 사이의 빈 줄은 같은 목록으로 잇는다
          if (blank(lines[i]) && sibling(lines[i + 1] ?? '')) i += 1;
        }
        out.push(list);
      } else {
        const at = i;
        const text = take((l, k) => k === at || (!blank(l) && !startsBlock(lines, k)));
        out.push(el('p', ...inline(text.map((l) => l.trim()).join('\n'))));
      }
    }
    return out;
  };

  let text = source.replace(/\r\n?/g, '\n').trim();
  // 답 전체를 ```markdown으로 감싸 보내는 모델이 있다
  const whole = /^```(?:markdown|md)\n([^]*?)\n```$/.exec(text);
  if (whole) text = whole[1] ?? text;
  const view = el('div', ...blocks(text.split('\n')));
  view.setAttribute('data-erd-ai-answer', '');
  return view;
}
