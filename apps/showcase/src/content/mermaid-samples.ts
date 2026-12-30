// Mermaid 페이지의 조각 원문 가운데 데모가 없는 것 (SPEC-SITE-003 design.md §6 "글을 두는 자리", 근거 SPEC-MERMAID-001).
// 변환 데모의 조각은 src/demos/mermaid-demos.ts에 있다.
import type { Lang } from '../i18n/i18n';

/**
 * 어댑터의 세 함수. `mermaidAdapter`의 형은 core FormatAdapter라 `read`가 선택 칸이다 — 그래서 read는 그것을 부르는
 * loadSchema로 보인다(형 검사를 받는 같은 호출이 test/mermaid-demo.test.ts에 있다)
 */
export const MERMAID_API_SAMPLE = `import { createFormatRegistry, loadSchema } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';

// read (through loadSchema): never throws for erDiagram text.
// Returns the schema and the issues, each with a line and a column
const { schema, errors } = loadSchema(text, mermaidAdapter);

// parse: throws ErdError('INVALID_SCHEMA') if any issue is an error
const strict = mermaidAdapter.parse(text);

// serialize: edits the given text; without it, writes new text
const edited = mermaidAdapter.serialize(schema, text);
const mermaid = mermaidAdapter.serialize(schema);

// Or register it next to the built-in formats (format name 'mermaid')
const registry = createFormatRegistry();
registry.register(mermaidAdapter);`;

const ALIASES = {
  ko: { customer: '고객', order: '주문' },
  en: { customer: 'Customer', order: 'Order' },
} as const satisfies Record<Lang, Record<string, string>>;

/** VS Code 마크다운 미리 보기가 erd-js 다이어그램으로 바꾸는 mermaid 코드 블록 */
export function mermaidFenceSample(lang: Lang): string {
  const a = ALIASES[lang];
  return `\`\`\`mermaid
erDiagram
    CUSTOMER ["${a.customer}"] {
        int id PK
        string name
    }
    ORDER ["${a.order}"] {
        int id PK
        int customer_id FK
    }
    CUSTOMER ||..o{ ORDER : "places"
\`\`\`
`;
}
