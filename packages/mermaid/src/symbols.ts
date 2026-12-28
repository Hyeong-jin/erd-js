// 관계 기호 표와 이슈 종류 표 (SPEC-MERMAID-001 design.md §4.1, §7).
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).

/** Mermaid 끝 카디널리티 네 가지를 모델 이름으로 옮긴 값 */
export type Cardinality = 'zeroOrOne' | 'one' | 'zeroOrMany' | 'oneOrMany';

// @MX:NOTE: [AUTO] 관계 기호 표는 core `.erd`의 formats/erd/shared.ts와 따로 있는 사본이다. shared.ts는 공개 진입점이 아니라서 다시 적었다
// (research.md §6.1, 후속 F-6에서 core 공개 진입점으로 하나로 합친다). Mermaid 문법이 기호를 늘리면 이 표와 시험(AC-MMD-006)을 함께 고친다.
/** 왼쪽 끝 기호(2자) → 카디널리티 */
export const LEFT_SYMBOLS: Readonly<Record<string, Cardinality>> = {
  '|o': 'zeroOrOne',
  '||': 'one',
  '}o': 'zeroOrMany',
  '}|': 'oneOrMany',
};

/** 오른쪽 끝 기호(2자) → 카디널리티 */
export const RIGHT_SYMBOLS: Readonly<Record<string, Cardinality>> = {
  'o|': 'zeroOrOne',
  '||': 'one',
  'o{': 'zeroOrMany',
  '|{': 'oneOrMany',
};

/** relType 기호(2자) → 식별 관계 여부 */
export const REL_SYMBOLS: Readonly<Record<string, boolean>> = {
  '--': true,
  '..': false,
  '.-': false,
  '-.': false,
};

/** 카디널리티 낱말 꼴. 길게 맞는 쪽부터 맞추도록 길이 내림차순으로 정렬해 둔다(대소문자 무시는 맞출 때 한다) */
export const CARDINALITY_WORDS: readonly (readonly [string, Cardinality])[] = (
  [
    ['one or zero', 'zeroOrOne'],
    ['zero or one', 'zeroOrOne'],
    ['one', 'one'],
    ['only one', 'one'],
    ['1', 'one'],
    ['zero or more', 'zeroOrMany'],
    ['zero or many', 'zeroOrMany'],
    ['many', 'zeroOrMany'],
    ['many(0)', 'zeroOrMany'],
    ['0+', 'zeroOrMany'],
    ['one or more', 'oneOrMany'],
    ['one or many', 'oneOrMany'],
    ['many(1)', 'oneOrMany'],
    ['1+', 'oneOrMany'],
  ] as const
)
  .slice()
  .sort((a, b) => b[0].length - a[0].length);

/** relType 낱말 꼴(길게 맞는 쪽부터) → 식별 관계 여부 */
export const REL_WORDS: readonly (readonly [string, boolean])[] = [
  ['optionally to', false],
  ['to', true],
];

/** 다수 카디널리티인가(방향 표, design.md §4.2) */
export const isMany = (c: Cardinality): boolean => c === 'zeroOrMany' || c === 'oneOrMany';

/** 오류 등급 이슈 종류. 이 종류가 하나라도 있으면 `parse`가 던지고 호스트가 원래 렌더러로 넘긴다 */
export type MermaidErrorIssueKind =
  'mermaid.syntax' | 'mermaid.unclosed-block' | 'mermaid.unsupported-cardinality';

/** 경고 등급 이슈 종류. 읽고 건너뛰거나 바꾼 것을 알린다(`meta-*`는 M2에서 메타데이터와 함께 쓴다) */
export type MermaidWarningIssueKind =
  | 'mermaid.skipped-statement'
  | 'mermaid.skipped-subgraph'
  | 'mermaid.class-suffix'
  | 'mermaid.duplicate-attribute'
  | 'mermaid.synthesized-column'
  | 'mermaid.meta-version'
  | 'mermaid.meta-syntax'
  | 'mermaid.meta-mismatch';

/** `read`가 내는 이슈의 `detail[0]` 값(닫힌 목록, design.md §7) */
export type MermaidIssueKind = MermaidErrorIssueKind | MermaidWarningIssueKind;

const ERROR_KINDS: ReadonlySet<string> = new Set<MermaidErrorIssueKind>([
  'mermaid.syntax',
  'mermaid.unclosed-block',
  'mermaid.unsupported-cardinality',
]);

/** 종류 이름이 오류 등급인가 */
export const isErrorKind = (kind: string | undefined): boolean =>
  kind !== undefined && ERROR_KINDS.has(kind);
