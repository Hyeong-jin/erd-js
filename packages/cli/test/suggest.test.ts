// AC-CLI-019 — 비슷한 이름 제안(REQ-CLI-017, design.md §6.2). 순서 규칙, 문턱, 상한, 바꿔 쓰기 표 0단계.
import { describe, expect, it } from 'vitest';
import { corpus } from '../../core/test/formats/erd-diagnostics.cases.js';
import { ATTRIBUTE_REWRITES } from '../src/hints.js';
import { boundedDistance, suggest } from '../src/suggest.js';
import { runCli, runJson } from './helpers.js';

const COLUMN_KEYS = 'pk nn unique auto default precision scale note'.split(' ');
const input = (id: string): string => {
  const found = corpus.find((c) => c.id === id);
  if (found === undefined) throw new Error(`no corpus case ${id}`);
  return found.input;
};

describe('AC-CLI-019 비슷한 이름 제안', () => {
  it('(1) member / [members, order] → members', () => {
    expect(suggest('member', ['members', 'order'])).toBe('members');
  });

  it('(2) Member / [member, membre] → member(대소문자만 다름이 먼저)', () => {
    expect(suggest('Member', ['member', 'membre'])).toBe('member');
    expect(suggest('Member', ['membre', 'member'])).toBe('member');
  });

  it('(3) incremnt / 받는 키 + 속성 바꿔 쓰기 표 → auto(표 키 increment와 거리 1)', () => {
    expect(suggest('incremnt', COLUMN_KEYS, { rewrites: ATTRIBUTE_REWRITES })).toBe('auto');
  });

  it('(4) ab / [ac, ad] → ac(같은 거리면 후보 순서)', () => {
    expect(suggest('ab', ['ac', 'ad'])).toBe('ac');
  });

  it('(5) zz / [a, order] → 없음(문턱 넘음)', () => {
    expect(suggest('zz', ['a', 'order'])).toBeNull();
  });

  it('(6) 65글자 질의 → 없음, 빈 질의 → 없음', () => {
    const long = 'a'.repeat(65);
    expect(suggest(long, [`${long}b`, long.slice(1)])).toBeNull();
    expect(suggest('a'.repeat(64), ['a'.repeat(63)])).toBe('a'.repeat(63));
    expect(suggest('', ['a'])).toBeNull();
  });

  it('(7) member / [mamber, membar] → mamber(후보 순서)', () => {
    expect(suggest('member', ['mamber', 'membar'])).toBe('mamber');
  });

  it('(8) 후보 3,000개 → 앞의 2,000개만 거리를 잰다', () => {
    // 모두 질의와 길이가 같아 길이 차로 걸러지지 않는다. 2,500번째에 거리 1 후보를 둔다
    const candidates = Array.from({ length: 3000 }, (_, i) => `q${String(i).padStart(5, '0')}`);
    candidates[2500] = 'members';
    const stats = { measured: 0 };
    expect(suggest('member', candidates, { stats })).toBeNull();
    expect(stats.measured).toBe(2000);
    candidates[1999] = 'membres';
    expect(suggest('member', candidates)).toBe('membres');
  });

  it('(9) M12 did you mean: members?, C14 did you mean: auto?', () => {
    const m12 = runCli(['check', 'schema.erd'], { 'schema.erd': input('M12') }).stdout;
    expect(m12).toContain('  did you mean: members?\n');
    const c14 = runCli(['check', 'schema.erd'], { 'schema.erd': input('C14') }).stdout;
    expect(c14).toContain('  did you mean: auto?\n');
    const json = runJson(['schema.erd'], { 'schema.erd': input('C14') });
    expect(json.doc.files[0]?.diagnostics[0]?.suggestion).toBe('auto');
  });

  it('같은 입력으로 100번 부르면 늘 같은 답이다', () => {
    const answers = new Set<string | null>();
    for (let i = 0; i < 100; i++) {
      answers.add(suggest('membr', ['members', 'member', 'mamber']));
    }
    expect([...answers]).toEqual(['member']);
  });

  it('질의와 대소문자까지 같은 후보는 제안하지 않는다', () => {
    expect(suggest('member', ['member'])).toBeNull();
    expect(suggest('member', ['member', 'members'])).toBe('members');
  });

  it('바꿔 쓰기 표 0단계는 대소문자를 무시하고 거리를 재지 않는다', () => {
    const stats = { measured: 0 };
    expect(suggest('AutoIncrement', COLUMN_KEYS, { rewrites: ATTRIBUTE_REWRITES, stats })).toBe(
      'auto',
    );
    expect(stats.measured).toBe(0);
  });

  it('문턱: 4글자 이하 1, 8글자 이하 2, 그보다 길면 3', () => {
    expect(suggest('abcd', ['abxy'])).toBeNull();
    expect(suggest('abcd', ['abcx'])).toBe('abcx');
    expect(suggest('abcdefgh', ['abcdefxy'])).toBe('abcdefxy');
    expect(suggest('abcdefgh', ['abcdexyz'])).toBeNull();
    expect(suggest('abcdefghi', ['abcdefxyz'])).toBe('abcdefxyz');
  });

  it('대소문자만 다른 후보는 거리와 상관없이 맨 앞이다(TABLE → table)', () => {
    expect(suggest('TABLE', ['tables', 'table'])).toBe('table');
  });
});

describe('boundedDistance(최적 정렬 거리, 띠 제한)', () => {
  it('삽입·삭제·바꾸기·이웃 바꿈이 각각 1이다', () => {
    expect(boundedDistance('member', 'members', 3)).toBe(1);
    expect(boundedDistance('members', 'member', 3)).toBe(1);
    expect(boundedDistance('member', 'mamber', 3)).toBe(1);
    expect(boundedDistance('member', 'memebr', 3)).toBe(1);
    expect(boundedDistance('abc', 'abc', 1)).toBe(0);
  });

  it('문턱을 넘으면 문턱 + 1에서 멈춘다', () => {
    expect(boundedDistance('member', 'order', 2)).toBe(3);
    expect(boundedDistance('a', 'abcdef', 2)).toBe(3);
    expect(boundedDistance('zz', 'a', 1)).toBe(2);
  });
});
