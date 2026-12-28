// React 시험 페이지의 앱(SPEC-UI-001 M5, AC-UI-013). 서버 렌더(ssr.tsx)와 브라우저 하이드레이션(client.tsx)이 같은 컴포넌트를 쓴다.
// 제어 모드: schema 상태를 페이지 API(setSchema)로 바꾼다. 내장 UI는 @erd-js/core/ui의 erdUi로 붙인다(결정 D6).
import type { ChangeEvent, ErdEditor as Editor, Schema } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import { useEffect, useState, type Ref } from 'react';
import { ErdEditor } from '../../src/index.js';

export const EDITOR_WIDTH = 960;
export const EDITOR_HEIGHT = 600;

/** member.name 컬럼 타입만 다른 스키마(AC-UI-013 "컬럼 하나만 다른 값") */
export function makeSchema(memberNameType: string): Schema {
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: 'Member',
        position: { x: 40, y: 40 },
        columns: [
          {
            id: 'member.id',
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
          {
            id: 'member.name',
            physicalName: 'name',
            dataType: memberNameType,
            nullable: true,
            primaryKey: false,
          },
        ],
      },
      {
        id: 'order',
        physicalName: 'order',
        logicalName: 'Order',
        position: { x: 360, y: 40 },
        columns: [
          {
            id: 'order.id',
            physicalName: 'id',
            dataType: 'INT',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
}

export const SCHEMAS: Readonly<Record<'a' | 'b', Schema>> = {
  a: makeSchema('VARCHAR'),
  b: makeSchema('TEXT'),
};

// 같은 부착 함수를 마운트마다 다시 쓴다(StrictMode 재마운트에서 UI가 두 번 붙지 않는지 본다)
const ui = erdUi();

export interface AppHooks {
  readonly editorRef?: Ref<Editor>;
  readonly onChange?: (event: ChangeEvent) => void;
  /** 앱이 schema 상태를 바꾸는 함수를 넘긴다(마운트 동안만) */
  readonly exposeSetSchema?: (set: ((schema: Schema) => void) | null) => void;
}

export function App({ editorRef, onChange, exposeSetSchema }: AppHooks) {
  const [schema, setSchema] = useState<Schema>(SCHEMAS.a);
  useEffect(() => {
    exposeSetSchema?.(setSchema);
    return () => exposeSetSchema?.(null);
  }, [exposeSetSchema]);
  return (
    <ErdEditor
      ref={editorRef}
      width={EDITOR_WIDTH}
      height={EDITOR_HEIGHT}
      schema={schema}
      ui={ui}
      fonts={{ webFonts: [] }}
      {...(onChange ? { onChange } : {})}
    />
  );
}
