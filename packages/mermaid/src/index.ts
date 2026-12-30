// @erd-js/mermaid — Mermaid erDiagram 형식 어댑터(SPEC-MERMAID-001 REQ-MMD-002, design.md §1.1).
// 이 진입점은 값 하나(mermaidAdapter)만 내보낸다: 0바이트 증가 검사가 진입점의 모든 값을 등록부에 넘긴다(research.md §13 V-4).
// 타입은 내보내도 된다. 런타임 import는 core 공개 진입점 @erd-js/core/model뿐이다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import { ErdError } from '@erd-js/core/model';
import type { FormatAdapter } from '@erd-js/core/model';
import { readMermaid } from './read.js';
import { isErrorKind } from './symbols.js';
import { writeMermaid } from './write.js';

export type {
  MermaidErrorIssueKind,
  MermaidIssueKind,
  MermaidWarningIssueKind,
} from './symbols.js';

// @MX:ANCHOR: [AUTO] Mermaid 형식 어댑터 — 형식 등록부(createFormatRegistry().register), erd-js-markdown 호스트 변환(M3), 0바이트 증가 검사
// (scripts/bundle-size.mjs --adapter packages/mermaid)가 함께 부른다.
// @MX:REASON: REQ-MMD-002·003·004 계약(이름 mermaid, read는 erDiagram이 아닐 때만 INVALID_SCHEMA를 던짐, parse는 오류 등급 이슈가 있으면 던짐)의
// 유일한 진입로다. 호스트는 read의 던짐으로 erDiagram을 판별하므로(DD17) 던지는 조건을 바꾸면 미리보기 넘김 판정이 함께 바뀐다.
/**
 * Mermaid erDiagram 형식 어댑터(형식 이름 `mermaid`).
 * - `read`: erDiagram이 아니면 `ErdError(INVALID_SCHEMA)`를 던지고, 그 밖의 글은 던지지 않고 스키마와 이슈 목록(줄·열, `detail[0]` = 종류)을 돌려준다.
 * - `parse`: 오류 등급 이슈가 있으면 `ErdError(INVALID_SCHEMA)`(cause = 이슈 목록)를 던지고, 아니면 `read`와 같은 스키마를 돌려준다.
 * - `serialize`: 스키마를 Mermaid 글로 쓴다. 이전 글을 함께 주면 바뀐 조각만 고치고 나머지는 원문 그대로 둔다.
 */
export const mermaidAdapter: FormatAdapter = {
  name: 'mermaid',
  withoutPositions: true,
  read: readMermaid,
  parse(text) {
    const { schema, errors } = readMermaid(text);
    const failed = errors.filter((e) => isErrorKind(e.detail?.[0]));
    const first = failed[0];
    if (first !== undefined) {
      throw new ErdError(
        'INVALID_SCHEMA',
        `Mermaid erDiagram has ${failed.length} error(s); the first is at line ${first.line}, column ${first.column}: ${first.message}`,
        { cause: errors },
      );
    }
    return schema;
  },
  serialize: writeMermaid,
};
