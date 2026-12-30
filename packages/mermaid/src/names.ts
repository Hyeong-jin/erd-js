// 모델의 이름·타입·설명을 Mermaid가 읽을 수 있는 글자로 바꾼다. 바꾼 결과를 다시 바꾸면 그대로다.
import type { Column } from '@erd-js/core/model';

// @MX:WARN: [AUTO] 예약어 목록(닫힌 목록, 대소문자 무시). 이 낱말과 같은 엔티티 이름은 따옴표로, 속성 이름·타입은 앞에 `_`를 붙여 쓴다.
// @MX:REASON: Mermaid 어휘 분석기가 이 낱말을 키워드로 읽으면 엔티티가 문장으로, 속성이 키로 읽혀 다시 읽을 때 달라진다.
const RESERVED = new Set(
  'erdiagram direction style classdef class subgraph end acctitle accdescr title default tb bt rl lr to optionally one only zero or many more pk fk uk u'.split(
    ' ',
  ),
);
const reserved = (s: string): boolean => RESERVED.has(s.toLowerCase());

/** 유니코드 공백 */
const W = /[\u{a0}\u{1680}\u{2000}-\u{200a}\u{2028}\u{2029}\u{202f}\u{205f}\u{3000}\u{feff}]/u;
const BARE = /^[A-Za-z_\u0080-\u{10ffff}](?:-?[A-Za-z0-9_\u0080-\u{10ffff}])*$/u;
/** 속성 이름에 쓸 수 없는 글자. 타입은 `~`도 된다 */
const NOT_NAME =
  /[^A-Za-z0-9_\-[\]().,\u{c0}-\u{167f}\u{1681}-\u{1fff}\u{200b}-\u{2027}\u{202a}-\u{202e}\u{2030}-\u{205e}\u{2060}-\u{2fff}\u{3001}-\u{fefe}\u{ff00}-\u{10ffff}]/gu;
const NOT_TYPE = new RegExp(NOT_NAME.source.replace('[^', '[^~'), 'gu');
const FIRST = /^[A-Za-z_\u{c0}-\u{10ffff}]/u;
// eslint-disable-next-line no-control-regex -- 제어 글자를 빈칸으로 바꾼다
const CONTROL = /[\u0000-\u001f\u007f]/g;
// eslint-disable-next-line no-control-regex -- 따옴표 안에 올 수 없는 글자
const NOT_QUOTABLE = /["%\\\u0000-\u001f\u007f\u0085\u{2028}\u{2029}]/gu;
// eslint-disable-next-line no-control-regex -- 별칭·제목에 올 수 없는 글자
const NOT_ALIAS = /["%\\[\]\u0000-\u001f\u007f]/g;

/** 따옴표 없이 쓸 수 있는 이름인가 */
export const isBare = (name: string): boolean =>
  BARE.test(name) && !W.test(name) && !reserved(name);
/** 글에 적을 엔티티 이름(필요하면 따옴표) */
export const entityText = (name: string): string => (isBare(name) ? name : `"${name}"`);
export const entityName = (raw: string): string => raw.replace(NOT_QUOTABLE, '_') || '_';
export const aliasName = (raw: string): string => raw.replace(NOT_ALIAS, '_');
/** 설명·라벨: `"`는 `'`, 제어 글자는 빈칸 하나 */
export const plainText = (s: string): string => s.replace(/"/g, "'").replace(CONTROL, ' ');

function rewrite(raw: string, bad: RegExp): string {
  let s = raw.replace(bad, '_');
  if (s !== '' && !FIRST.test(s)) s = '_' + s;
  return reserved(s) ? '_' + s : s;
}

export const attributeName = (raw: string): string => rewrite(raw, NOT_NAME) || '_';

/** 타입 글자. 길이·정밀도를 따로 가진 컬럼은 괄호로 붙인다 */
export function typeText(c: Column): string {
  const args = c.dataType.includes('(')
    ? ''
    : c.length !== undefined
      ? `(${c.length})`
      : c.precision !== undefined
        ? `(${c.precision}${c.scale === undefined ? '' : `,${c.scale}`})`
        : '';
  return rewrite(c.dataType + args, NOT_TYPE) || 'unknown';
}
