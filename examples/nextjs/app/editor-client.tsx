'use client';
// 클라이언트 컴포넌트(SPEC-UI-001 design.md §7): 서버가 넘긴 JSON 텍스트를 모델로 읽어 ErdEditor로 그린다.
// 내장 UI는 @erd-js/core/ui의 erdUi로 붙인다(함수 값이라 서버 컴포넌트에서는 넘길 수 없다)
import type { Schema } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import { ErdEditor } from '@erd-js/react';
import { useMemo } from 'react';

export function EditorClient({ schemaJson }: { readonly schemaJson: string }) {
  const schema = useMemo(() => JSON.parse(schemaJson) as Schema, [schemaJson]);
  const ui = useMemo(() => erdUi(), []);
  return (
    <div data-example="client-editor">
      <ErdEditor defaultSchema={schema} ui={ui} width={960} height={560} />
    </div>
  );
}
