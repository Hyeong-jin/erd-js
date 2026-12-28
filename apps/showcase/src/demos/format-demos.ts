// 데이터 형식 페이지의 데모 (SPEC-SITE-001 REQ-SITE-007, AC-SITE-007): 같은 스키마를 .erd 텍스트·JSON·YAML로 오간다.
// 칸 하나를 고치면 그 형식으로 읽고 나머지 두 형식으로 쓴다. 읽지 못하면 오류만 돌려주고 다른 칸 글은 만들지 않는다.
// 각 데모의 run과 snippet은 같은 공개 API를 부른다(test/snippets.test.ts). 페이지(pages/data-formats.ts)는 syncFormats만 부른다.
import type { ErdEditor } from '@erd-js/core';
import {
  ErdError,
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
  type ErdSyntaxIssue,
  type Schema,
} from '@erd-js/core/model';
import { parseYamlSchema, serializeYamlSchema } from '@erd-js/core/yaml';
import type { MessageKey } from '../i18n/i18n';
import type { Demo } from './demo';

export type FormatName = 'erd' | 'json' | 'yaml';

/** 칸 순서 */
export const FORMAT_NAMES: readonly FormatName[] = ['erd', 'json', 'yaml'];

/** 칸 머리·상태 문장에 쓰는 형식 이름(고유명이라 번역하지 않는다) */
export const FORMAT_LABELS: Readonly<Record<FormatName, string>> = {
  erd: '.erd',
  json: 'JSON',
  yaml: 'YAML',
};

/** 읽지 못한 이유. code·message·issues는 라이브러리가 준 값(영어) 그대로다 */
export interface FormatFailure {
  /** ErdError 코드(INVALID_ERD·INVALID_JSON·INVALID_YAML·INVALID_SCHEMA). ErdError가 아니면 UNKNOWN */
  readonly code: string;
  readonly message: string;
  /** 줄·열이 있는 문법 오류(erd·YAML). JSON은 위치가 message 안에 있어 비어 있다 */
  readonly issues: readonly ErdSyntaxIssue[];
}

type Conversion =
  | {
      readonly ok: true;
      readonly schema: Schema;
      readonly texts: Readonly<Partial<Record<FormatName, string>>>;
    }
  | { readonly ok: false; readonly failure: FormatFailure };

export type SyncResult =
  | {
      readonly ok: true;
      readonly schema: Schema;
      /** 세 칸의 글. 고친 칸은 받은 글 그대로다(입력 중인 글을 다시 쓰지 않는다) */
      readonly texts: Readonly<Record<FormatName, string>>;
    }
  | { readonly ok: false; readonly failure: FormatFailure };

const isIssue = (value: unknown): value is ErdSyntaxIssue => {
  const v = value as Partial<ErdSyntaxIssue> | null;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof v.line === 'number' &&
    typeof v.column === 'number' &&
    typeof v.message === 'string'
  );
};

/** 던져진 값을 화면에 보일 실패로 바꾼다. YAML 문법 오류는 ErdError cause에 줄·열 목록이 있다 */
export function toFailure(error: unknown): FormatFailure {
  if (error instanceof ErdError) {
    const cause: unknown = error.cause;
    return {
      code: error.code,
      message: error.message,
      issues: Array.isArray(cause) ? cause.filter(isIssue) : [],
    };
  }
  return {
    code: 'UNKNOWN',
    message: error instanceof Error ? error.message : String(error),
    issues: [],
  };
}

const ERROR_KEYS: Readonly<Record<string, MessageKey>> = {
  INVALID_ERD: 'formats.error.INVALID_ERD',
  INVALID_JSON: 'formats.error.INVALID_JSON',
  INVALID_YAML: 'formats.error.INVALID_YAML',
  INVALID_SCHEMA: 'formats.error.INVALID_SCHEMA',
};

/** 오류 코드 → 번역 문구 키. 모르는 코드는 UNKNOWN */
export function formatErrorKey(code: string): MessageKey {
  return Object.hasOwn(ERROR_KEYS, code)
    ? (ERROR_KEYS[code] as MessageKey)
    : 'formats.error.UNKNOWN';
}

const converted = (
  schema: Schema,
  texts: Readonly<Partial<Record<FormatName, string>>>,
): Conversion => ({ ok: true, schema, texts });
const failed = (failure: FormatFailure): Conversion => ({ ok: false, failure });

const fromErd = {
  keyCalls: ['parseErd(text)', 'serializeJsonSchema(schema)', 'serializeYamlSchema(schema)'],
  snippet: `import {
  parseErd,
  serializeJsonSchema,
} from '@erd-js/core/model';
import { serializeYamlSchema } from '@erd-js/core/yaml';

// parseErd does not throw on syntax errors:
// it returns the part it could read and the
// errors with line and column numbers
const { schema, errors } = parseErd(text);
if (errors.length === 0) {
  json = serializeJsonSchema(schema);
  yaml = serializeYamlSchema(schema);
}`,
  run(text: string): Conversion {
    try {
      const { schema, errors } = parseErd(text);
      if (errors.length > 0) {
        return failed({ code: 'INVALID_ERD', message: 'Invalid erd text', issues: errors });
      }
      return converted(schema, {
        json: serializeJsonSchema(schema),
        yaml: serializeYamlSchema(schema),
      });
    } catch (error) {
      return failed(toFailure(error));
    }
  },
} satisfies Demo;

const fromJson = {
  keyCalls: ['parseJsonSchema(text)', 'serializeErd(schema)', 'serializeYamlSchema(schema)'],
  snippet: `import {
  ErdError,
  parseJsonSchema,
  serializeErd,
} from '@erd-js/core/model';
import { serializeYamlSchema } from '@erd-js/core/yaml';

// parseJsonSchema throws an ErdError:
// INVALID_JSON for broken text,
// INVALID_SCHEMA for a wrong structure
try {
  const schema = parseJsonSchema(text);
  erd = serializeErd(schema);
  yaml = serializeYamlSchema(schema);
} catch (error) {
  if (error instanceof ErdError) {
    console.warn(error.code, error.message);
  }
}`,
  run(text: string): Conversion {
    try {
      const schema = parseJsonSchema(text);
      return converted(schema, { erd: serializeErd(schema), yaml: serializeYamlSchema(schema) });
    } catch (error) {
      return failed(toFailure(error));
    }
  },
} satisfies Demo;

const fromYaml = {
  keyCalls: ['parseYamlSchema(text)', 'serializeErd(schema)', 'serializeJsonSchema(schema)'],
  snippet: `import {
  ErdError,
  serializeErd,
  serializeJsonSchema,
} from '@erd-js/core/model';
import { parseYamlSchema } from '@erd-js/core/yaml';

// YAML has its own entry point, so only apps
// that import it load js-yaml. A syntax error
// is an ErdError (INVALID_YAML) whose cause
// lists { line, column, message }
try {
  const schema = parseYamlSchema(text);
  erd = serializeErd(schema);
  json = serializeJsonSchema(schema);
} catch (error) {
  if (error instanceof ErdError) {
    console.warn(error.code, error.cause);
  }
}`,
  run(text: string): Conversion {
    try {
      const schema = parseYamlSchema(text);
      return converted(schema, { erd: serializeErd(schema), json: serializeJsonSchema(schema) });
    } catch (error) {
      return failed(toFailure(error));
    }
  },
} satisfies Demo;

const reload = {
  keyCalls: ["editor.load({ format: 'json', text: json })"],
  snippet: `import { createErd } from '@erd-js/core';

const editor = createErd(host, {
  schema,
  fonts: { webFonts: [] },
});

// After each valid edit, replace the model in
// place: same editor, same viewport. Undo
// history starts over
editor.load({ format: 'json', text: json });`,
  run(editor: ErdEditor, json: string): ReturnType<ErdEditor['load']> {
    return editor.load({ format: 'json', text: json });
  },
} satisfies Demo;

export const FORMAT_DEMOS = { fromErd, fromJson, fromYaml, reload };

const RUNS: Readonly<Record<FormatName, (text: string) => Conversion>> = {
  erd: fromErd.run,
  json: fromJson.run,
  yaml: fromYaml.run,
};

/** 고친 칸(source)의 글을 읽어 세 칸의 글을 만든다. 읽지 못하면 실패만 돌려준다 */
export function syncFormats(source: FormatName, text: string): SyncResult {
  const result = RUNS[source](text);
  if (!result.ok) return result;
  return {
    ok: true,
    schema: result.schema,
    texts: { ...result.texts, [source]: text } as Record<FormatName, string>,
  };
}

/** 칸 하나를 고친 뒤 세 칸에 보일 글. 실패하면 고친 칸만 바뀌고 다른 칸은 마지막 올바른 글 그대로다 */
export function nextPaneTexts(
  current: Readonly<Record<FormatName, string>>,
  source: FormatName,
  text: string,
): { readonly texts: Readonly<Record<FormatName, string>>; readonly result: SyncResult } {
  const result = syncFormats(source, text);
  return { texts: result.ok ? result.texts : { ...current, [source]: text }, result };
}
