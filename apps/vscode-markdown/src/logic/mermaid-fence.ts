// mermaid 펜스 변환과 넘김 (SPEC-MERMAID-001 REQ-MMD-015·017, design.md §11.2, DD8·DD17).
// 펜스 글이 erDiagram이면 erd 글로 바꿔 돌려주고, 그 밖의 모든 경우는 undefined(넘김)를 돌려준다. 넘긴 펜스는 extension-api의
// 감싸기가 원래 렌더러(내장 Mermaid 포함)에 원래 인자 그대로 넘긴다. 어떤 입력에도 던지지 않는다.
// vscode를 import하지 않는다. 확장 호스트(Node)에서 돈다.
import { serializeErd } from '@erd-js/core/model';
import { mermaidAdapter, type MermaidErrorIssueKind } from '@erd-js/mermaid';

// @MX:NOTE: [AUTO] 50,000은 내장 Mermaid 확장의 markdown-mermaid.maxTextSize 기본값이다(DD8). 이보다 긴 글은 Mermaid도 그리지 않으므로
// 변환하지 않고 넘긴다. 길이는 JS 문자열 길이(UTF-16 코드 단위, 끝 줄바꿈 포함)로 잰다
/** 변환할 펜스 글의 최대 길이(이 값까지는 변환, 넘으면 넘김) */
export const MERMAID_TEXT_LIMIT = 50_000;

// 오류 등급 이슈 종류(design.md §7). 패키지 진입점은 값 하나만 내보내므로(V-4) 등급 표는 타입으로 받아 여기 둔다.
// satisfies가 종류가 빠지거나 남으면 타입 검사를 실패시켜 패키지의 등급 표와 어긋나지 않게 한다
const ERROR_KINDS = {
  'mermaid.syntax': true,
  'mermaid.unclosed-block': true,
  'mermaid.unsupported-cardinality': true,
} as const satisfies Record<MermaidErrorIssueKind, true>;

const isErrorKind = (kind: string | undefined): boolean =>
  kind !== undefined && Object.hasOwn(ERROR_KINDS, kind);

// @MX:NOTE: [AUTO] 넘김 판정. erDiagram인지 따로 보지 않는다: 어댑터 read가 erDiagram이 아니면 INVALID_SCHEMA를 던지므로 그 던짐이
// 판별을 겸한다(DD17). 판별 규칙은 어댑터에만 있다. 그 밖의 예외, 오류 등급 이슈, 테이블 0개, serializeErd 예외도 모두 넘김이다(DD8)
/**
 * mermaid 펜스 글을 erd 글로 바꾼다. 바꿀 수 없으면 undefined(원래 렌더러로 넘김).
 * 넘김: 길이가 {@link MERMAID_TEXT_LIMIT}를 넘음, 어댑터 read가 던짐(erDiagram 아님 포함), 오류 등급 이슈가 있음, 테이블이 0개,
 * serializeErd가 던짐.
 */
export function convertMermaidFence(text: string): string | undefined {
  if (text.length > MERMAID_TEXT_LIMIT) return undefined;
  try {
    const result = mermaidAdapter.read?.(text);
    if (result === undefined) return undefined;
    if (result.errors.some((issue) => isErrorKind(issue.detail?.[0]))) return undefined;
    if (result.schema.tables.length === 0) return undefined;
    return serializeErd(result.schema);
  } catch {
    return undefined;
  }
}
