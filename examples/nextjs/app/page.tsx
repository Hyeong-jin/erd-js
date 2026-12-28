// 서버 컴포넌트(SPEC-UI-001 design.md §7, AC-UI-019): erd 원문을 @erd-js/core/model로 읽어 JSON 텍스트로 바꾸고,
// 클라이언트 컴포넌트(editor-client.tsx)에 넘긴다. 이 파일에는 "use client"가 없다 — 직렬화 진입점은 서버에서 돈다
import { parseErd, serializeJsonSchema } from '@erd-js/core/model';
import { EditorClient } from './editor-client';
import { ERD_SOURCE } from './schema-source';

export default function Page() {
  const { schema, errors } = parseErd(ERD_SOURCE);
  if (errors.length > 0) {
    throw new Error(`erd source has ${errors.length} syntax issue(s)`);
  }
  return (
    <main style={{ padding: 16 }}>
      <h1 style={{ fontSize: 20 }}>erd-js Next.js App Router example</h1>
      <EditorClient schemaJson={serializeJsonSchema(schema)} />
    </main>
  );
}
