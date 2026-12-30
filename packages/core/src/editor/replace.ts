// 외부 교체 (SPEC-ENGINE-001 T-054, design.md §8.1 load, REQ-ENG-019·021, AC-ENG-019).
// load({ format, text }): 형식 등록부로 텍스트를 읽고(SPEC-CORE-001 loadSchema) 외부 교체 경로(Store.setSchema)로 반영한다.
// 화면 상태는 건드리지 않는다. 저장소가 낸 교체 변경 이벤트(cause 'replace')를 저장소 동기화(store-sync)가 받아
// 바뀐 요소의 렌더링 데이터만 다시 쓰고, 지운 요소는 선택·초점에서 빠진다(createErd의 구독). 배치 결과 무효화는 M7(REQ-ENG-020).
// 받는 텍스트는 신뢰할 수 없는 입력이다: 예외를 호스트로 내보내지 않고 이유를 돌려준다.
import type { ErdSyntaxIssue } from '../formats/erd/index.js';
import type { FormatRegistry } from '../formats/registry.js';
import type { Store } from '../model/commands/types.js';
import { ErdError } from '../model/errors.js';
import { loadSchema } from '../model/load.js';
import { withSubjectArea } from '../model/commands/diff.js';
import type { LoadFinding } from '../model/validate.js';

/** load 입력: 등록된 형식 이름과 텍스트 */
export interface LoadInput {
  readonly format: string;
  readonly text: string;
  /**
   * 활성 주제 영역(탭, SPEC-AREA-001 A9). 없으면 파일의 보기 설정(`@view area=`)을 따른다.
   * 있으면 그 값이 새 모델의 영역일 때 그 탭, 아니거나 null이면 탭 없음("전체")
   */
  readonly subjectAreaId?: string | null;
}

/** load가 반영하지 못한 이유. code는 SPEC-CORE-001 ErdError 코드(형식 미등록, 읽을 수 없는 텍스트 등) */
export interface LoadFailure {
  readonly code: string;
  readonly message: string;
}

export type LoadResult =
  | {
      readonly ok: true;
      /** 모델이 바뀌었는가(같은 내용이면 false: 변경 알림·실행 취소 기록 정리 없음) */
      readonly changed: boolean;
      /** 문법 오류(erd·YAML, 1부터 센 줄·열). 있으면 읽을 수 있는 부분만 반영했다 */
      readonly errors: readonly ErdSyntaxIssue[];
      /** SPEC-CORE-001 불러오기 검사 결과(무효·경고). 반영을 막지 않는다 */
      readonly findings: readonly LoadFinding[];
    }
  | { readonly ok: false; readonly reason: LoadFailure };

// @MX:WARN: [AUTO] 외부 교체도 모델 변경 경로다 — 저장소 교체 이벤트가 store-sync를 지나 렌더링 데이터 data.version을 올려야 한다
// @MX:REASON: 렌더러의 "모두 화면 안" 건너뛰기(renderer.ts)는 필드를 바꾸는 모든 경로가 버전을 올린다는 전제에 기댄다. 저장소를 거치지 않고 렌더링 데이터를 직접 바꾸면 그리기 목록이 옛 값으로 남는다
/** 텍스트를 읽어 외부 교체로 반영한다. 등록되지 않은 형식·읽을 수 없는 텍스트면 모델을 그대로 두고 이유를 돌려준다 */
export function loadIntoStore(
  store: Store,
  registry: FormatRegistry,
  input: LoadInput,
): LoadResult {
  const format = typeof input?.format === 'string' ? input.format : '';
  const text = typeof input?.text === 'string' ? input.text : null;
  if (text === null) {
    return { ok: false, reason: { code: 'INVALID_INPUT', message: 'load needs a text string' } };
  }
  try {
    const adapter = registry.get(format);
    const read = loadSchema(text, adapter);
    // @MX:NOTE: [AUTO] subjectAreaId 덮어쓰기(SPEC-AREA-001 A9) — 호스트가 이미 연 문서를 다시 읽을 때 지금 탭을 넘긴다.
    // 파일의 `@view area=`를 따르는 것은 필드가 없을 때, 곧 처음 열 때뿐이다. 알림은 지금처럼 'replace' 하나다
    const wanted = input?.subjectAreaId;
    const schema =
      wanted === undefined
        ? read.schema
        : withSubjectArea(
            read.schema,
            typeof wanted === 'string' && read.schema.subjectAreas.some((a) => a.id === wanted)
              ? wanted
              : undefined,
          );
    const event = store.setSchema(schema, adapter.withoutPositions);
    return { ok: true, changed: event !== null, errors: read.errors, findings: read.findings };
  } catch (error) {
    const code = error instanceof ErdError ? error.code : 'LOAD_FAILED';
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, reason: { code, message } };
  }
}
