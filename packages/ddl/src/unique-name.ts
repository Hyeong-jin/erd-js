// 1:1 합성 UNIQUE 이름 (SPEC-REL-001 REQ-REL-025, 결정 D5, design.md §8.2). 내보내기(generate.ts)와 가져오기(parse.ts)가 같은 함수를 쓴다.
// 이름은 그 DB 식별자 쓰기 규칙을 거친 이름으로 계산한다: Oracle W11은 큰따옴표를 뺀다(SPEC-DB-001 design.md §7.4).
// 다른 DB는 따옴표로 감쌀 뿐 이름 글자를 바꾸지 않는다. 가져온 이름은 이미 이 규칙을 거친 이름이라 같은 결과가 나온다.
import { NAME_LIMITS, nameLength } from '@erd-js/core/dialects';
import type { DatabaseId } from '@erd-js/core/model';

/** 그 DB 식별자 쓰기 규칙을 거친 이름(Oracle: 큰따옴표를 뺀 이름) */
export const writtenName = (db: DatabaseId, name: string): string =>
  db === 'oracle' ? name.replaceAll('"', '') : name;

/** 합성 UNIQUE 이름의 두 꼴 */
export interface UniqueNameForms {
  /** FK 컬럼 이름을 코드 포인트 순(JavaScript 기본 문자열 비교)으로 정렬한 목록 F. UNIQUE 컬럼 목록도 이 순서다 */
  readonly sorted: readonly string[];
  /** 기본 꼴 B = uq_<자식>_<F를 _로 이음> */
  readonly base: string;
  /** 해시 꼴 H = cut(B, L − 9) + _ + FNV-1a 32비트 8자(sqlite는 자르지 않음) */
  readonly hashed: string;
  /** B가 그 DB 한도 안인가(sqlite는 늘 참) */
  readonly fits: boolean;
}

// @MX:ANCHOR: [AUTO] 합성 UNIQUE 이름 규칙의 단일 구현 — 내보내기의 이름 고르기(generate.ts planUniques)와 가져오기의 흡수 판정(parse.ts)이 부른다.
// @MX:REASON: 두 쪽이 같은 함수로 같은 두 꼴을 내야 내보내기 → 가져오기 → 내보내기가 같은 텍스트가 된다(AC-REL-025 (5)·(7)).
// 해시 키는 잘리기 전 이름 목록 JSON이라 (a_b, c)·(a, b_c)처럼 B가 같은 묶음도 H가 다르다
/** 자식 테이블 이름과 FK 컬럼 이름(둘 다 쓰기 규칙을 거친 이름)으로 두 꼴을 계산한다 */
export function uniqueNameForms(
  db: DatabaseId,
  child: string,
  fkNames: readonly string[],
): UniqueNameForms {
  const sorted = [...fkNames].sort();
  const base = `uq_${child}_${sorted.join('_')}`;
  const hash = `_${fnv1a(JSON.stringify([child, ...sorted]))}`;
  const limit = NAME_LIMITS[db];
  if (limit === undefined) return { sorted, base, hashed: base + hash, fits: true };
  return {
    sorted,
    base,
    hashed: cut(base, limit.max - hash.length, limit.unit) + hash,
    fits: nameLength(base, limit.unit) <= limit.max,
  };
}

/** text를 앞에서부터 한도 단위 n 이하가 되도록 글자(코드 포인트) 경계에서 자른다 */
function cut(text: string, n: number, unit: 'bytes' | 'chars'): string {
  let out = '';
  let size = 0;
  for (const ch of text) {
    size += nameLength(ch, unit);
    if (size > n) break;
    out += ch;
  }
  return out;
}

/** FNV-1a 32비트(UTF-8 바이트), 16진 소문자 8자 */
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) h = Math.imul(h ^ byte, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}
