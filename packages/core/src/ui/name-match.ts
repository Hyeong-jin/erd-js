// 이름을 느슨하게 찾는 규칙(2026-12-24 사용자 요청, 주제 영역 테이블 목록과 툴바 검색). 순수 계산만 둔다.
// 찾는 말을 공백으로 나눈 조각이 모두 맞아야 한다. 조각마다 그대로 들어 있는 이름이 먼저다. 그다음은 글자가 차례대로 있거나(사이에 다른
// 글자 허용) 오타가 한둘인(4글자부터 하나, 8글자부터 둘) 이름이고, 친 글자를 앞에서부터 이어서 길게 가진 것부터다. 한글은 초성만 쳐도, 받침을 아직 안 쳐도 맞는다.

const SYLLABLE = 0xac00;
const SYLLABLE_END = 0xd7a3;
/** 초성 19개의 호환 자모 코드(유니코드 음절 차례) */
const INITIALS = [
  0x3131, 0x3132, 0x3134, 0x3137, 0x3138, 0x3139, 0x3141, 0x3142, 0x3143, 0x3145, 0x3146, 0x3147,
  0x3148, 0x3149, 0x314a, 0x314b, 0x314c, 0x314d, 0x314e,
];
/** 겹받침 자모 → 두 초성. 어떤 입력기는 초성 둘을 이어 치면 겹받침 한 글자로 합친다 */
const CLUSTERS: Readonly<Record<number, readonly [number, number]>> = {
  0x3133: [0x3131, 0x3145],
  0x3135: [0x3134, 0x3148],
  0x3136: [0x3134, 0x314e],
  0x313a: [0x3139, 0x3131],
  0x313b: [0x3139, 0x3141],
  0x313c: [0x3139, 0x3142],
  0x313d: [0x3139, 0x3145],
  0x313e: [0x3139, 0x314c],
  0x313f: [0x3139, 0x314d],
  0x3140: [0x3139, 0x314e],
  0x3144: [0x3142, 0x3145],
};

/** 받침 27개의 호환 자모 코드(유니코드 음절 차례): ㄱ~ㅎ 가운데 받침이 못 되는 셋을 뺀 것 */
const FINALS = Array.from({ length: 30 }, (_, i) => 0x3131 + i).filter(
  (c) => c !== 0x3138 && c !== 0x3143 && c !== 0x3149,
);

/** 겹모음의 첫 모음 번호(ㅘ를 치는 중에는 ㅗ다). 겹모음이 아니면 그대로 */
const firstVowel = (v: number): number =>
  v >= 9 && v <= 11 ? 8 : v >= 14 && v <= 16 ? 13 : v === 19 ? 18 : v;

/**
 * 받침이 다음 글자의 초성으로 넘어갈 수 있는 끝 글자를 나눈다("회사"를 치는 중의 "횟" → "회" + ㅅ).
 * 받침이 없거나 한글이 아니면 null
 */
function splitFinal(token: readonly number[]): number[] | null {
  const c = token.at(-1) as number;
  const final = c < SYLLABLE || c > SYLLABLE_END ? 0 : (c - SYLLABLE) % 28;
  if (final === 0) return null;
  const jamo = FINALS[final - 1] as number;
  const pair = CLUSTERS[jamo];
  const tail = pair ? [c - final + FINALS.indexOf(pair[0]) + 1, pair[1]] : [c - final, jamo];
  return [...token.slice(0, -1), ...tail];
}

const codes = (text: string): number[] =>
  Array.from(text.normalize('NFC').toLowerCase(), (c) => c.codePointAt(0) as number);

/** 친 글자 q가 이름의 글자 c에 맞는가: 같은 글자, c의 초성, c에서 받침을 뺀 글자(겹모음은 첫 모음만 쳐도) */
function same(q: number, c: number): boolean {
  if (q === c) return true;
  if (c < SYLLABLE || c > SYLLABLE_END) return false;
  const at = c - SYLLABLE;
  if (q < SYLLABLE) return INITIALS[Math.floor(at / 588)] === q;
  if (q > SYLLABLE_END || (q - SYLLABLE) % 28 !== 0) return false;
  const [open, whole] = [(q - SYLLABLE) / 28, Math.floor(at / 28)];
  // 초성과 모음이 같거나, 치는 중인 겹모음의 첫 모음이다
  return (
    open === whole ||
    (Math.floor(open / 21) === Math.floor(whole / 21) && open % 21 === firstVowel(whole % 21))
  );
}

/** 이름 안에서 조각의 글자가 차례대로 나오는 가장 짧은 범위의 길이와 처음 자리. 없으면 null */
function tightest(token: readonly number[], name: readonly number[]): [number, number] | null {
  let best: [number, number] | null = null;
  for (let start = 0; start + token.length <= name.length; start++) {
    if (!same(token[0] as number, name[start] as number)) continue;
    let hit = 1;
    let at = start + 1;
    for (; at < name.length && hit < token.length; at++)
      if (same(token[hit] as number, name[at] as number)) hit++;
    if (hit < token.length) break;
    if (!best || at - start < best[0]) best = [at - start, start];
  }
  return best;
}

/** 조각의 앞에서부터 이름 안에 이어서 들어 있는 가장 긴 글자 수("setting_43" → "setting_4_7"에는 9) */
function lead(token: readonly number[], name: readonly number[]): number {
  let best = 0;
  name.forEach((_, start) => {
    let n = 0;
    while (
      n < token.length &&
      start + n < name.length &&
      same(token[n] as number, name[start + n] as number)
    )
      n++;
    best = Math.max(best, n);
  });
  return best;
}

/** 이름의 어느 부분과 견줘 가장 적은 오타 수(빠짐·더함·바뀜·이웃한 두 글자 뒤바뀜을 하나로 센다) */
function typos(token: readonly number[], name: readonly number[]): number {
  let older: number[] = [];
  let last = new Array<number>(name.length + 1).fill(0);
  token.forEach((q, i) => {
    const row = [i + 1];
    name.forEach((c, j) => {
      let cost = Math.min(
        (last[j] as number) + (same(q, c) ? 0 : 1),
        (last[j + 1] as number) + 1,
        (row[j] as number) + 1,
      );
      if (i > 0 && j > 0 && same(q, name[j - 1] as number) && same(token[i - 1] as number, c))
        cost = Math.min(cost, (older[j - 1] as number) + 1);
      row.push(cost);
    });
    older = last;
    last = row;
  });
  return Math.min(...last);
}

const isWord = (c: number | undefined): boolean => c !== undefined && c !== 0x5f && c !== 0x20;

/** 조각 하나의 점수(작을수록 잘 맞음). 맞지 않으면 Infinity */
function tokenScore(token: readonly number[], name: readonly number[]): number {
  const found = tightest(token, name);
  // 앞에서부터 이어진 길이가 같을 때의 차례(0~1): 글자가 다 있으면 사이에 낀 글자가 적은 것부터, 그다음 오타가 적은 것부터
  let rest: number;
  if (found) {
    const [span, at] = found;
    // 그대로 들어 있으면 이름 처음 0, 낱말 처음 1, 그 밖 2
    if (span === token.length) return at === 0 ? 0 : isWord(name[at - 1]) ? 2 : 1;
    rest = (1 - token.length / span) / 2;
  } else {
    const allowed = token.length < 4 ? 0 : token.length < 8 ? 1 : 2;
    const wrong = allowed === 0 ? Infinity : typos(token, name);
    if (wrong > allowed) return Infinity;
    rest = 0.5 + wrong / 10;
  }
  return 3 + (4 * (token.length - lead(token, name) + rest)) / token.length;
}

/** 찾는 말에 맞는 것만 잘 맞는 차례로(같으면 짧은 이름, 그다음 원래 차례). 찾는 말이 비면 그대로 */
export function matchNames<T>(
  items: readonly T[],
  query: string,
  namesOf: (item: T) => readonly (string | undefined)[],
  /** 점수에 더할 값(0~1). 비슷하게 맞을 때 뒤로 미룰 것에 준다 */
  later: (item: T) => number = () => 0,
): readonly T[] {
  const tokens = query
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '')
    .map((t) => codes(t).flatMap((c) => CLUSTERS[c] ?? [c]));
  if (tokens.length === 0) return items;
  // 끝 조각은 아직 치는 중일 수 있다
  const typing = splitFinal(tokens.at(-1) as number[]);
  const hits: { item: T; score: number }[] = [];
  // 컬럼은 같은 이름(id, created_at …)이 많아 같은 이름의 점수는 한 번만 셈한다
  const known = new Map<string, number>();
  for (const item of items) {
    const texts = namesOf(item);
    const key = texts.join('\n');
    let score = known.get(key);
    if (score === undefined) known.set(key, (score = scoreOf(texts)));
    if (score < Infinity) hits.push({ item, score: score + later(item) });
  }
  return hits.sort((a, b) => a.score - b.score).map((h) => h.item);

  function scoreOf(texts: readonly (string | undefined)[]): number {
    const names = texts.flatMap((n) => (n ? [codes(n)] : []));
    let score = Math.min(...names.map((n) => n.length)) / 1000;
    tokens.forEach((token, i) => {
      const forms = typing && i === tokens.length - 1 ? [token, typing] : [token];
      score += Math.min(...names.flatMap((n) => forms.map((form) => tokenScore(form, n))));
    });
    return score;
  }
}
