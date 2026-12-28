// Mermaid 페이지의 데모 (SPEC-SITE-003 REQ-DOC-014, design.md §8.1, 근거 SPEC-MERMAID-001).
// 브라우저에서 Mermaid erDiagram 글을 @erd-js/mermaid로 스키마로 읽고, .erd 글로 써서 내장 UI 없는 엔진에 불러온다.
// 페이지(pages/mermaid.ts)가 부르는 공개 호출은 모두 아래 run 안에 있다 — run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import { createErd, type ErdEditor } from '@erd-js/core';
import { ErdError, erdAdapter, loadSchema, type ErdSyntaxIssue } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';

/** 변환 결과. 실패는 라이브러리가 준 code·message(영어) 그대로다 */
export type MermaidConversion =
  | {
      readonly ok: true;
      /** 같은 스키마의 .erd 글 */
      readonly erd: string;
      readonly tables: number;
      /** 줄·열(1부터)과 종류(detail[0])가 있는 이슈. 오류 등급 이슈가 있어도 읽을 수 있는 부분은 변환된다 */
      readonly issues: readonly ErdSyntaxIssue[];
    }
  | { readonly ok: false; readonly code: string; readonly message: string };

const NAMES = {
  ko: { customer: '고객', order: '주문' },
  en: { customer: 'Customer', order: 'Order' },
} as const satisfies Record<Lang, Record<string, string>>;

/** 편집 칸의 처음 글: 엔터티 둘, 관계 하나 */
export function mermaidSample(lang: Lang): string {
  const n = NAMES[lang];
  return `erDiagram
    CUSTOMER ["${n.customer}"] {
        int id PK
        string name
        string email UK
    }
    ORDER ["${n.order}"] {
        int id PK
        int customer_id FK
        date ordered_at
    }
    CUSTOMER ||..o{ ORDER : "places"
`;
}

const convert = {
  keyCalls: ['loadSchema(text, mermaidAdapter)', 'erdAdapter.serialize(schema)'],
  snippet: `import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';

// Read the Mermaid text. Issues come back with a line and a
// column; the rest of the diagram is still read. Only text that
// is not an erDiagram throws ErdError('INVALID_SCHEMA')
const { schema, errors } = loadSchema(text, mermaidAdapter);

// The same schema as .erd text
const erd = erdAdapter.serialize(schema);`,
  run(text: string): MermaidConversion {
    try {
      const { schema, errors } = loadSchema(text, mermaidAdapter);
      const erd = erdAdapter.serialize(schema);
      return { ok: true, erd, tables: schema.tables.length, issues: errors };
    } catch (error) {
      // loadSchema와 어댑터가 던지는 값은 모두 Error다(ErdError, 또는 글이 아닌 입력의 TypeError)
      return {
        ok: false,
        code: error instanceof ErdError ? error.code : 'UNKNOWN',
        message: (error as Error).message,
      };
    }
  },
} satisfies Demo;

const create = {
  keyCalls: ['createErd(host, { fonts: { webFonts: [] } })'],
  snippet: `import { createErd } from '@erd-js/core';

// A plain engine without the built-in UI shows the result
const editor = createErd(host, { fonts: { webFonts: [] } });`,
  run(host: HTMLElement): ErdEditor {
    return createErd(host, { fonts: { webFonts: [] } });
  },
} satisfies Demo;

const load = {
  keyCalls: ["editor.load({ format: 'erd', text: erd })", 'editor.fitAll()'],
  snippet: `// Show the converted text. Tables without a position are
// placed automatically; then fit them into the canvas
editor.load({ format: 'erd', text: erd });
editor.fitAll();`,
  run(editor: ErdEditor, erd: string): ReturnType<ErdEditor['load']> {
    const result = editor.load({ format: 'erd', text: erd });
    editor.fitAll();
    return result;
  },
} satisfies Demo;

/** 페이지를 떠날 때(정리) 엔진을 놓는다 */
const release = {
  keyCalls: ['editor.release()'],
  snippet: `// When you are done: give back the WebGL context
editor.release();`,
  run(editor: ErdEditor): void {
    editor.release();
  },
} satisfies Demo;

export const MERMAID_DEMOS = { convert, create, load, release };
