// AC-CLI-021 — 고정 목록 어긋남(REQ-CLI-019, design.md §6.4). CLI가 사본으로 가진 목록(최상위 낱말, `@` 낱말,
// 보기 설정 키, 관계 기호)의 항목마다 그 항목이 든 최소 .erd를 파서로 읽어 그 줄에 이슈가 없는지,
// 항목의 첫 글자를 x로 바꾼 이웃이 그 종류의 코드(13, 14, 73, 38)를 내는지 본다.
import { parseErd } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import {
  HINTS,
  REL_SYMBOLS,
  TAIL_WORDS,
  TOP_LEVEL_WORDS,
  VIEW_KEYS,
  type HintEntry,
} from '../src/hints.js';

const H = 'erd 1';
const A = ['table a {', '  id INT [pk]', '}'];
const AB = [...A, 'table b {', '  id INT [pk]', '  a_id INT', '}'];

/** 시험 입력 하나: 줄 목록과 항목이 든 줄의 번호(1부터) */
interface Sample {
  readonly rows: readonly string[];
  readonly line: number;
}

function issuesOn(sample: Sample) {
  const result = parseErd(`${sample.rows.join('\n')}\n`);
  return result.errors.filter((issue) => issue.line === sample.line);
}

/** 항목이 든 줄의 그 항목 첫 글자를 x로 바꾼 이웃 */
function neighbour(sample: Sample, item: string): Sample {
  const rows = [...sample.rows];
  const row = rows[sample.line - 1] as string;
  const at = row.indexOf(item);
  rows[sample.line - 1] = `${row.slice(0, at)}x${row.slice(at + 1)}`;
  return { rows, line: sample.line };
}

const TOP_LEVEL_SAMPLES: Readonly<Record<string, readonly string[]>> = {
  table: ['table c {', '  id INT [pk]', '}'],
  rel: ['rel a ||..o{ b'],
  group: ['group g "G" { a }'],
  area: ['area s "S" { a }'],
  // SPEC-CANVAS-001 물건 낱말(design.md §2.3): 자리 줄을 함께 두어 견본 줄에 69가 나오지 않게 한다
  note: ['note n "N"', '---', '@box n 0 0 100 60'],
  shape: ['shape s rect "S"', '---', '@box s 0 0 100 60'],
  text: ['text t "T"', '---', '@box t 0 0 100'],
  line: ['line l', '---', '@line l a (10 20)'],
};
/** 끝 구역 낱말 견본이 `---` 앞에 두는 선언 줄(물건 자리 줄은 선언이 없으면 66을 낸다) */
const TAIL_DECLS: Readonly<Record<string, readonly string[]>> = {
  box: ['note n "N"'],
  line: ['line l'],
};
const TAIL_SAMPLES: Readonly<Record<string, string>> = {
  pos: '@pos a 0 0',
  id: '@id a t1',
  view: '@view names=logical notation=ie',
  meta: '@meta {}',
  ext: '@ext a {"k": 1}',
  target: '@target mysql',
  dbtype: '@dbtype a.id mysql INT',
  box: '@box n 0 0 100 60',
  line: '@line l a (10 20)',
};
/** 보기 설정 키마다 맞는 값(값은 시험이 가진 예일 뿐, 목록은 CLI의 VIEW_KEYS다) */
const VIEW_VALUES: Readonly<Record<string, string>> = {
  names: 'logical',
  notation: 'ie',
  fields: '()',
  viewport: '(0,0,1)',
  area: 's',
  shadow: 'on',
};

function topLevelSample(word: string): Sample {
  const rows = TOP_LEVEL_SAMPLES[word];
  if (rows === undefined) throw new Error(`no sample for ${word}`);
  return { rows: [H, ...AB, ...rows], line: AB.length + 2 };
}
function tailSample(word: string): Sample {
  const row = TAIL_SAMPLES[word];
  if (row === undefined) throw new Error(`no sample for @${word}`);
  const decls = TAIL_DECLS[word] ?? [];
  return { rows: [H, ...A, ...decls, '---', row], line: A.length + decls.length + 3 };
}
function viewSample(key: string): Sample {
  const value = VIEW_VALUES[key];
  if (value === undefined) throw new Error(`no value for view setting ${key}`);
  const extra = key === 'names' || key === 'notation' ? '' : ` ${key}=${value}`;
  return {
    rows: [H, ...A, 'area s "S" { a }', '---', `@view names=logical notation=ie${extra}`],
    line: A.length + 4,
  };
}
function symbolSample(symbol: string): Sample {
  // 부모 끝이 여럿이면 컬럼을 적지 않는다
  const row = /^}/.test(symbol) ? `rel a ${symbol} b` : `rel a(id) ${symbol} b(a_id)`;
  return { rows: [H, ...AB, row], line: AB.length + 2 };
}

const LISTS: readonly {
  readonly name: string;
  readonly items: readonly string[];
  readonly code: number;
  readonly sample: (item: string) => Sample;
  readonly token: (item: string) => string;
}[] = [
  {
    name: '최상위 낱말',
    items: TOP_LEVEL_WORDS,
    code: 13,
    sample: topLevelSample,
    token: (w) => w,
  },
  { name: '@ 낱말', items: TAIL_WORDS, code: 14, sample: tailSample, token: (w) => w },
  { name: '보기 설정 키', items: VIEW_KEYS, code: 73, sample: viewSample, token: (k) => `${k}=` },
  { name: '관계 기호', items: REL_SYMBOLS, code: 38, sample: symbolSample, token: (s) => s },
];

describe('AC-CLI-021 고정 목록 어긋남', () => {
  // SPEC-CANVAS-001: 최상위 note·shape·text·line, 끝 구역 @box·@line을 더해 8·9
  it('목록 크기: 최상위 낱말 8, @ 낱말 9, 관계 기호 32', () => {
    expect(TOP_LEVEL_WORDS).toHaveLength(8);
    expect(TAIL_WORDS).toHaveLength(9);
    expect(REL_SYMBOLS).toHaveLength(32);
    expect(new Set(REL_SYMBOLS).size).toBe(32);
  });

  // SPEC-CANVAS-001 design.md §2.3 (N5): 안내 글은 목록에서 만든다. 누가 글을 다시 박아 넣으면 잡는다
  it('ERD13 기본 글·대소문자 변형 글에 최상위 낱말이 모두 있고, ERD14 글에 @ 낱말이 모두 있다', () => {
    const erd13 = HINTS.ERD13 as HintEntry;
    // 두 글 모두 고정 문자열이다(목록에서 만든 템플릿 글)
    const base = erd13.text as string;
    const lower = erd13.variants
      ?.map((v) => v.text)
      .find((t): t is string => typeof t === 'string' && t.startsWith('Keywords are lowercase'));
    expect(lower).toBeDefined();
    const erd14 = (HINTS.ERD14 as HintEntry).text as string;
    for (const word of TOP_LEVEL_WORDS) {
      expect(base, word).toMatch(new RegExp(`\\b${word}\\b`));
      expect(lower, word).toMatch(new RegExp(`\\b${word}\\b`));
    }
    for (const word of TAIL_WORDS) expect(erd14, word).toContain(`@${word}`);
  });

  for (const list of LISTS) {
    it(`${list.name}: x로 시작하는 항목이 없다`, () => {
      expect(list.items.filter((item) => item.startsWith('x'))).toEqual([]);
    });

    it(`${list.name}: 항목의 줄에 이슈가 없고, 첫 글자를 x로 바꾼 이웃은 코드 ${list.code}를 낸다`, () => {
      for (const item of list.items) {
        const sample = list.sample(item);
        expect(issuesOn(sample), item).toEqual([]);
        const near = issuesOn(neighbour(sample, list.token(item)));
        expect(
          near.map((issue) => issue.code),
          item,
        ).toEqual([list.code]);
      }
    });
  }
});
