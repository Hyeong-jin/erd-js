// 관계 기호 표와 이슈 종류 표. 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import type { ChildCardinality } from '@erd-js/core/model';

/** Mermaid 끝 카디널리티. 모델의 네 이름과 같다 */
export type Cardinality = ChildCardinality;

// @MX:NOTE: [AUTO] 관계 기호 표는 core `.erd`의 formats/erd/shared.ts와 따로 있는 사본이다(shared.ts는 공개 진입점이 아니다).
/** 끝 기호(2자) → 카디널리티. Mermaid는 어느 쪽 꼴이든 양쪽에서 받는다(`o{--||`도 읽는다) */
export const SYMBOLS: Readonly<Record<string, Cardinality>> = {
  '|o': 'zeroOrOne',
  'o|': 'zeroOrOne',
  '||': 'one',
  '}o': 'zeroOrMany',
  'o{': 'zeroOrMany',
  '}|': 'oneOrMany',
  '|{': 'oneOrMany',
};

/** 카디널리티 → 쓸 때의 왼쪽·오른쪽 끝 기호 */
export const LEFT: Readonly<Record<Cardinality, string>> = {
  zeroOrOne: '|o',
  one: '||',
  zeroOrMany: '}o',
  oneOrMany: '}|',
};
export const RIGHT: Readonly<Record<Cardinality, string>> = {
  zeroOrOne: 'o|',
  one: '||',
  zeroOrMany: 'o{',
  oneOrMany: '|{',
};

/** 카디널리티 낱말 꼴. 긴 것부터 맞춘다(대소문자 무시) */
export const CARDINALITY_WORDS: readonly (readonly [string, Cardinality])[] = [
  ['zero or more', 'zeroOrMany'],
  ['zero or many', 'zeroOrMany'],
  ['zero or one', 'zeroOrOne'],
  ['one or zero', 'zeroOrOne'],
  ['one or more', 'oneOrMany'],
  ['one or many', 'oneOrMany'],
  ['only one', 'one'],
  ['many(0)', 'zeroOrMany'],
  ['many(1)', 'oneOrMany'],
  ['many', 'zeroOrMany'],
  ['one', 'one'],
  ['0+', 'zeroOrMany'],
  ['1+', 'oneOrMany'],
  ['1', 'one'],
];

/** 다수 카디널리티인가 */
export const isMany = (c: Cardinality): c is 'zeroOrMany' | 'oneOrMany' =>
  c === 'zeroOrMany' || c === 'oneOrMany';

/** 오류 등급 이슈 종류. 이 종류가 하나라도 있으면 `parse`가 던지고 호스트가 원래 렌더러로 넘긴다 */
export type MermaidErrorIssueKind = 'mermaid.syntax' | 'mermaid.unclosed-block';

/** 경고 등급 이슈 종류. 글에는 그대로 있지만 그림에 나타내지 못한 것을 알린다 */
export type MermaidWarningIssueKind =
  'mermaid.duplicate-attribute' | 'mermaid.subgraph-relationship';

/** `read`가 내는 이슈의 `detail[0]` 값(닫힌 목록) */
export type MermaidIssueKind = MermaidErrorIssueKind | MermaidWarningIssueKind;

/** 종류 이름이 오류 등급인가 */
export const isErrorKind = (kind: string | undefined): boolean =>
  kind === 'mermaid.syntax' || kind === 'mermaid.unclosed-block';

/** 비어 있는 값: `base`, 아니면 처음 비는 `<base><sep>2`, `<base><sep>3`… */
export function free(base: string, taken: { has(key: string): boolean }, sep: string): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}${sep}${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
