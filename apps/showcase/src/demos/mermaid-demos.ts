// Mermaid 페이지의 데모 (SPEC-SITE-003 REQ-DOC-014, design.md §8.1, 근거 SPEC-MERMAID-001).
// Mermaid erDiagram 글을 편집기에 바로 불러오고, 그림에서 고칠 때마다 같은 글의 바뀐 곳만 고쳐 돌려준다.
// 페이지(pages/mermaid.ts)가 부르는 공개 호출은 모두 아래 run 안에 있다 — run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import { createErd, type ErdEditor } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import { mermaidAdapter } from '@erd-js/mermaid';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { uiLabelsFor } from './ui-labels-en';

const NAMES = {
  ko: {
    student: '학생',
    course: '강의',
    takes: '수강한다',
    teaches: '가르친다',
    note: '학사 시스템',
    group: '교무',
  },
  en: {
    student: 'Student',
    course: 'Course',
    takes: 'takes',
    teaches: 'teaches',
    note: 'School records',
    group: 'Staff',
  },
} as const satisfies Record<Lang, Record<string, string>>;

/** 편집 칸의 처음 글: 다대다 관계, 주석, subgraph, 꾸밈이 있다 */
export function mermaidSample(lang: Lang): string {
  const n = NAMES[lang];
  return `erDiagram
    direction LR

    %% ${n.note}
    STUDENT["${n.student}"] {
        int id PK
        string name
        string email UK
    }
    COURSE["${n.course}"] {
        int id PK
        string title
        int teacher_id FK
    }
    STUDENT }o--o{ COURSE : "${n.takes}"

    subgraph staff ["${n.group}"]
        TEACHER {
            int id PK
            string name
        }
    end
    TEACHER ||..o{ COURSE : "${n.teaches}"
    style STUDENT fill:#b8562b
`;
}

const create = {
  keyCalls: ['createErd(host, {', 'formats: [mermaidAdapter]', 'erdUi('],
  snippet: `import { createErd } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import { mermaidAdapter } from '@erd-js/mermaid';

const editor = createErd(host, {
  formats: [mermaidAdapter],
  fonts: { webFonts: [] },
  ui: erdUi(),
});`,
  run(host: HTMLElement, lang: Lang): ErdEditor {
    const labels = uiLabelsFor(lang);
    return createErd(host, {
      formats: [mermaidAdapter],
      fonts: { webFonts: [] },
      ui: erdUi(labels ? { labels } : {}),
    });
  },
} satisfies Demo;

const load = {
  keyCalls: ["editor.load({ format: 'mermaid', text })", 'editor.fitAll()'],
  snippet: `// Mermaid text has no positions: tables are placed for you.
// Issues come back with a line and a column. Text that is not
// an erDiagram gives { ok: false } and keeps the diagram
const result = editor.load({ format: 'mermaid', text });
editor.fitAll();`,
  run(editor: ErdEditor, text: string): ReturnType<ErdEditor['load']> {
    const result = editor.load({ format: 'mermaid', text });
    if (result.ok) editor.fitAll();
    return result;
  },
} satisfies Demo;

const write = {
  keyCalls: ["editor.on('change'", "editor.serialize('mermaid', text"],
  snippet: `// After every edit: pass the current text, and only the parts
// that changed are rewritten. Comments and spacing stay
editor.on('change', ({ cause }) => {
  if (cause === 'replace') return; // our own load
  text = editor.serialize('mermaid', text);
});`,
  /** 그림에서 고칠 때마다 `text()`의 바뀐 곳만 고친 글을 넘긴다. 돌려준 함수가 그만둔다 */
  run(editor: ErdEditor, text: () => string, changed: (text: string) => void): () => void {
    return editor.on('change', ({ cause }) => {
      if (cause === 'replace') return;
      changed(editor.serialize('mermaid', text()));
    });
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

export const MERMAID_DEMOS = { create, load, write, release };
