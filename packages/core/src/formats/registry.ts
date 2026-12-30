// 형식 어댑터 계약과 등록부 (REQ-CORE-004, 설계 문서 §2.5).
// 어댑터 = 형식 이름 + "텍스트 → 스키마" + "스키마 → 텍스트". JSON·YAML·erd 어댑터와 이후 단계 패키지가 같은 계약을 쓴다.
// 등록부는 만들 때마다 따로 상태를 가진다. 모듈 전역 등록부는 두지 않는다.
// 기본 등록부에는 core에 든 json·erd 어댑터가 들어 있다. YAML은 서브패스 어댑터라 호스트가 등록한다(plan.md P5).
import { ErdError } from '../model/errors.js';
import type { Schema } from '../model/types.js';
import { erdAdapter } from './erd/index.js';
import type { ErdSyntaxIssue } from './erd/index.js';
import { jsonAdapter } from './json.js';

/** 문법 오류를 던지지 않고 읽은 결과. 줄과 열은 1부터 센다 */
export interface FormatReadResult {
  /** 읽을 수 있었던 부분으로 만든 스키마. 전혀 읽지 못했으면 빈 스키마다 */
  readonly schema: Schema;
  readonly errors: readonly ErdSyntaxIssue[];
}

export interface FormatAdapter {
  /** 형식 이름. 예: 'json', 'yaml', 'erd' */
  readonly name: string;
  /** 텍스트를 스키마로 읽는다. 읽을 수 없으면 오류를 던진다. */
  parse(text: string): Schema;
  /**
   * 스키마를 텍스트로 쓴다. 같은 스키마는 항상 같은 텍스트가 된다.
   * `previous`는 고칠 이전 글이다. 원문을 지키는 형식(Mermaid)만 쓰고, 표준 모양으로 쓰는 형식은 무시한다.
   */
  serialize(schema: Schema, previous?: string): string;
  /**
   * 선택. 문법 오류를 던지지 않고 줄·열을 담은 목록과 부분 결과로 돌려준다(erd, YAML).
   * 있으면 `loadSchema`가 이 함수를 쓰고, 없으면 `parse`를 쓴다. 구조 오류(모르는 열거값 등)는 여기서도 던져도 된다.
   */
  read?(text: string): FormatReadResult;
  /** 선택. 글에 테이블 위치를 담지 못하는 형식이면 true. 다시 읽을 때 같은 테이블의 지금 자리를 지킨다 */
  readonly withoutPositions?: boolean;
}

export interface FormatRegistry {
  /** 어댑터를 등록한다. 같은 이름이 이미 있거나 계약을 지키지 않으면 오류를 던진다. */
  register(adapter: FormatAdapter): void;
  has(name: string): boolean;
  /** 이름으로 어댑터를 찾는다. 없으면 `ADAPTER_NOT_REGISTERED` 오류를 던진다. */
  get(name: string): FormatAdapter;
  /** 등록한 형식 이름 목록(등록 순서). 돌려준 배열은 사본이다. */
  list(): string[];
}

// @MX:ANCHOR: [AUTO] 형식 어댑터 등록부 — 엔진의 불러오기·직렬화, 가져오기·내보내기 메뉴, 이후 단계 형식 패키지가 모두 이 계약으로 형식을 찾는다.
// @MX:REASON: REQ-CORE-004 확장 지점의 유일한 진입로다. 등록·조회 규칙(중복 거부, 미등록 오류)을 바꾸면 모든 형식 소비자가 영향을 받는다.
export function createFormatRegistry(
  adapters: readonly FormatAdapter[] = [jsonAdapter, erdAdapter],
): FormatRegistry {
  const byName = new Map<string, FormatAdapter>();

  const register = (adapter: FormatAdapter): void => {
    assertAdapter(adapter);
    if (byName.has(adapter.name)) {
      throw new ErdError(
        'ADAPTER_ALREADY_REGISTERED',
        `Format adapter "${adapter.name}" is already registered`,
      );
    }
    byName.set(adapter.name, adapter);
  };

  for (const adapter of adapters) register(adapter);

  return {
    register,
    has: (name) => byName.has(name),
    get: (name) => {
      const adapter = byName.get(name);
      if (adapter === undefined) {
        throw new ErdError('ADAPTER_NOT_REGISTERED', `Format adapter "${name}" is not registered`);
      }
      return adapter;
    },
    list: () => [...byName.keys()],
  };
}

// 제3자 패키지는 타입 검사 없이 JS로 부를 수 있으므로 실행 중에도 계약을 확인한다.
function assertAdapter(adapter: unknown): asserts adapter is FormatAdapter {
  const candidate = adapter as Partial<FormatAdapter> | null;
  if (
    typeof candidate !== 'object' ||
    candidate === null ||
    typeof candidate.name !== 'string' ||
    candidate.name === '' ||
    typeof candidate.parse !== 'function' ||
    typeof candidate.serialize !== 'function' ||
    (candidate.read !== undefined && typeof candidate.read !== 'function')
  ) {
    throw new ErdError(
      'INVALID_ADAPTER',
      'Format adapter must have a non-empty name and parse/serialize functions (and read, if given, must be a function)',
    );
  }
}
