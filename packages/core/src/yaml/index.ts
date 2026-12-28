// @erd-js/core/yaml — YAML 형식 어댑터 진입점 (design.md §2, plan.md P5 / NC-08, REQ-CORE-004·005·006).
// core의 유일한 런타임 의존성 js-yaml을 쓰는 곳은 이 진입점뿐이다(spec.md §4). 루트·model·layout 진입점은 이 파일을 import하지 않는다.
// 기본 등록부에 넣지 않는다. 쓰려는 호스트가 `registry.register(yamlAdapter)`로 등록한다.
// YAML은 JSON과 같은 구조다(design.md §3.1): 같은 object-codec으로 알려진 필드·모르는 필드·프로토타입 오염 방지·열거값 검사를 한다.
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import { CORE_SCHEMA, YAMLException, dump, load } from 'js-yaml';
import type { ErdSyntaxIssue } from '../formats/erd/index.js';
import { canonicalJson, decodeSchemaObject, encodeSchemaObject } from '../formats/object-codec.js';
import type { FormatAdapter, FormatReadResult } from '../formats/registry.js';
import { checkCanvasReferences } from '../model/canvas-objects.js';
import { ErdError } from '../model/errors.js';
import { normalizeSchema } from '../model/normalize.js';
import type { Schema } from '../model/types.js';

// @MX:NOTE: [AUTO] 신뢰할 수 없는 YAML의 읽기 규칙(js-yaml 5.5.0에서 확인) —
// (1) CORE_SCHEMA만 쓴다: null·bool·int·float·str·seq·map. 사용자 정의 태그, `!!js/*`, `!!binary`, `!!set`, 날짜는 오류이거나 문자열이다.
// (2) 별칭(`*ref`)은 받지 않는다(maxAliases 0). 같은 노드를 여러 번 펼치는 입력이 아래 (3)의 복사에서 지수적으로 커지는 것을 막는다.
// (3) 읽은 값은 canonicalJson으로 JSON 값만 남긴 사본을 만든다. `.inf`·`.nan` 같은 JSON에 없는 수는 위치를 담아 거부한다.
// 키는 setOwn으로 자기 속성만 만든다. js-yaml의 기본 매핑도 `__proto__`를 자기 속성으로 만든다(시험으로 확인).
const LOAD_OPTIONS = { schema: CORE_SCHEMA, maxAliases: 0 } as const;
// 별칭을 만들지 않고(noRefs), 줄을 접지 않는다(lineWidth -1). 들여쓰기 2칸, LF, 끝 줄바꿈 하나. 같은 모델이면 같은 텍스트다.
const DUMP_OPTIONS = { noRefs: true, lineWidth: -1 } as const;

/** YAML 텍스트를 스키마로 읽는다. 문법 오류는 줄·열을 담은 INVALID_YAML, 구조 오류는 INVALID_SCHEMA 오류를 던진다 */
export function parseYamlSchema(text: string): Schema {
  let value: unknown;
  try {
    value = load(text, LOAD_OPTIONS);
  } catch (error) {
    const issue = toIssue(error);
    throw new ErdError(
      'INVALID_YAML',
      `Invalid YAML: line ${issue.line}, column ${issue.column}: ${issue.message}`,
      { cause: [issue] },
    );
  }
  return decode(value);
}

/** 스키마를 결정적 YAML 텍스트로 쓴다. 정규화는 하지 않고 받은 모양 그대로 쓴다 */
export function serializeYamlSchema(schema: Schema): string {
  return dump(encodeSchemaObject(schema), DUMP_OPTIONS);
}

/** 문법 오류를 던지지 않고 목록으로 돌려준다(loadSchema 경로). 읽지 못하면 빈 스키마다. 구조 오류는 던진다 */
function readYamlSchema(text: string): FormatReadResult {
  let value: unknown;
  try {
    value = load(text, LOAD_OPTIONS);
  } catch (error) {
    return { schema: emptySchema(), errors: [toIssue(error)] };
  }
  return { schema: decode(value), errors: [] };
}

function decode(value: unknown): Schema {
  const schema = normalizeSchema(decodeSchemaObject(canonicalJson(value, '$')));
  // 캔버스 물건의 참조 규칙은 JSON 읽기와 같다(SPEC-CANVAS-001 design.md §2.2)
  checkCanvasReferences(schema);
  return schema;
}

// js-yaml의 mark.line·mark.column은 0부터 센다. erd 문법 오류와 같이 1부터 세도록 바꾼다.
// 위치가 없는 오류(빈 입력, 문서가 둘 이상)와 YAMLException이 아닌 오류는 1줄 1열로 둔다.
function toIssue(error: unknown): ErdSyntaxIssue {
  if (error instanceof YAMLException) {
    const mark = error.mark;
    return {
      line: mark === undefined ? 1 : mark.line + 1,
      column: mark === undefined ? 1 : mark.column + 1,
      message: error.reason,
    };
  }
  return { line: 1, column: 1, message: error instanceof Error ? error.message : String(error) };
}

function emptySchema(): Schema {
  return { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
}

export const yamlAdapter: FormatAdapter = {
  name: 'yaml',
  parse: parseYamlSchema,
  serialize: serializeYamlSchema,
  read: readYamlSchema,
};
