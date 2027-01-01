// React 페이지의 데모 (SPEC-SITE-001 REQ-SITE-009, AC-SITE-009): @erd-js/react의 ErdEditor를 제어·비제어 모드로 쓴다.
// 각 데모의 run은 React 컴포넌트이고 snippet은 같은 호출을 보여 준다(test/snippets.test.ts). 페이지(pages/react.ts)가 React 루트에 그린다.
// 내장 UI는 붙이지 않는다: core는 툴바 자리를 속성 패널 몫(오른쪽 264px)만큼, 확대 단추 자리를 미니맵 몫만큼 늘 비워 두므로
// 나란히 놓인 좁은 틀(약 540px)에서는 툴바가 270px에 갇혀 넘친다. 대신 부모의 단추가 ref(엔진 API)로 편집기를 움직인다.
import type { ChangeEvent, ErdEditor as Editor } from '@erd-js/core';
import { parseJsonSchema, type Schema } from '@erd-js/core/model';
import { ErdEditor } from '@erd-js/react';
import { useEffect, useReducer, useRef, useState } from 'react';
import { fill, type Translate } from '../i18n/i18n';
import type { Demo } from './demo';
import { controlledReducer, initControlled, noteTable } from './react-state';
import { startViewport } from './sample-schema';

export interface ReactDemoProps {
  /** 처음 스키마(같은 객체를 Reset에도 쓴다) */
  readonly initial: Schema;
  readonly t: Translate;
}

function ControlledDemo({ initial, t }: ReactDemoProps) {
  const editorRef = useRef<Editor>(null);
  const added = useRef(0);
  /** 편집기를 감싼 구역(처음 화면 배율을 틀 폭으로 정한다, SPEC-EDIT-001 REQ-EDIT-023) */
  const frameRef = useRef<HTMLDivElement>(null);
  const [state, dispatch] = useReducer(controlledReducer, initial, initControlled);

  // 엔진은 ErdEditor(자식)의 effect에서 생기므로 부모 effect가 돌 때 ref가 차 있다. 100%로 열어 컬럼 이름이 읽히게 한다.
  // 처음 화면은 그룹 제목 띠를 넣은 내용 범위로 계산한다(SPEC-UI-005 REQ-FIT-011)
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      frameRef.current?.clientWidth,
    );
    if (start) editor.setViewport(start);
  }, []);

  // 페이지의 밝음·어두움 색 계획을 편집기 테마로 따른다(SPEC-SITE-003 F-06, theme-demos.ts follow와 같은 호출)
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return undefined;
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => editor.setTheme(scheme.matches ? 'dark' : 'light');
    apply();
    scheme.addEventListener('change', apply);
    return () => scheme.removeEventListener('change', apply);
  }, []);

  const onChange = (event: ChangeEvent) => {
    // 'replace'는 schema 속성을 넘겨 생긴 교체다. 되먹임하지 않는다
    if (event.cause === 'replace') return;
    const editor = editorRef.current;
    if (editor) dispatch({ type: 'change', schema: parseJsonSchema(editor.serialize('json')) });
  };

  const addTable = () => {
    added.current += 1;
    editorRef.current?.execute({ type: 'addTable', table: noteTable(added.current) });
  };

  return (
    <>
      <div ref={frameRef} role="region" aria-label={t('react.controlled.editorLabel')}>
        <ErdEditor
          ref={editorRef}
          schema={state.schema}
          onChange={onChange}
          fonts={{ webFonts: [] }}
          className="erd-frame erd-frame--react"
        />
      </div>
      <div className="demo-controls react-controls">
        <button type="button" className="demo-button" onClick={addTable}>
          {t('react.addTable')}
        </button>
        <button
          type="button"
          className="demo-button"
          onClick={() => dispatch({ type: 'reset', schema: initial })}
        >
          {t('react.controlled.reset')}
        </button>
      </div>
      <p className="demo-status react-state" id="react-controlled-state" role="status">
        {fill(t('react.controlled.state'), {
          tables: state.schema.tables.length,
          changes: state.changes,
        })}
      </p>
    </>
  );
}

function UncontrolledDemo({ initial, t }: ReactDemoProps) {
  const editorRef = useRef<Editor>(null);
  const added = useRef(0);
  /** 편집기를 감싼 구역(처음 화면 배율을 틀 폭으로 정한다, SPEC-EDIT-001 REQ-EDIT-023) */
  const frameRef = useRef<HTMLDivElement>(null);
  // 부모가 아는 것은 마지막으로 물어본 값뿐이다(편집해도 부모는 다시 그려지지 않는다)
  const [tables, setTables] = useState<number | null>(null);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      frameRef.current?.clientWidth,
    );
    if (start) editor.setViewport(start);
  }, []);

  // 페이지의 밝음·어두움 색 계획을 편집기 테마로 따른다(SPEC-SITE-003 F-06, theme-demos.ts follow와 같은 호출)
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return undefined;
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => editor.setTheme(scheme.matches ? 'dark' : 'light');
    apply();
    scheme.addEventListener('change', apply);
    return () => scheme.removeEventListener('change', apply);
  }, []);

  const addTable = () => {
    added.current += 1;
    editorRef.current?.execute({ type: 'addTable', table: noteTable(added.current) });
  };

  const read = () => {
    const editor = editorRef.current;
    if (editor) setTables(parseJsonSchema(editor.serialize('json')).tables.length);
  };

  return (
    <>
      <div ref={frameRef} role="region" aria-label={t('react.uncontrolled.editorLabel')}>
        <ErdEditor
          ref={editorRef}
          defaultSchema={initial}
          fonts={{ webFonts: [] }}
          className="erd-frame erd-frame--react"
        />
      </div>
      <div className="demo-controls react-controls">
        <button type="button" className="demo-button" onClick={addTable}>
          {t('react.addTable')}
        </button>
        <button type="button" className="demo-button" onClick={read}>
          {t('react.uncontrolled.read')}
        </button>
      </div>
      <p className="demo-status react-state" id="react-uncontrolled-state" role="status">
        {tables === null ? '' : fill(t('react.uncontrolled.state'), { tables })}
      </p>
    </>
  );
}

/** 두 데모가 같은 꼴로 부르는 색 계획 따르기(SPEC-SITE-003 F-06). 두 run의 effect와 조각이 같은 호출을 한다 */
const FOLLOW_SCHEME_CALLS = [
  "window.matchMedia('(prefers-color-scheme: dark)')",
  "editor.setTheme(scheme.matches ? 'dark' : 'light')",
  "scheme.addEventListener('change', apply)",
  "scheme.removeEventListener('change', apply)",
];
const FOLLOW_SCHEME_SNIPPET = `  // Follow the page's light or dark color scheme
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return undefined;
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => editor.setTheme(scheme.matches ? 'dark' : 'light');
    apply();
    scheme.addEventListener('change', apply);
    return () => scheme.removeEventListener('change', apply);
  }, []);`;

const controlled = {
  keyCalls: [
    'useReducer(',
    'controlledReducer, initial, initControlled',
    'editor.getContentBounds()',
    'editor.getViewInsets()',
    'editor.setViewport(',
    ...FOLLOW_SCHEME_CALLS,
    "if (event.cause === 'replace') return;",
    "parseJsonSchema(editor.serialize('json'))",
    "dispatch({ type: 'change'",
    "editorRef.current?.execute({ type: 'addTable', table: noteTable(added.current) })",
    "dispatch({ type: 'reset', schema: initial })",
  ],
  snippet: `'use client';
import type { ChangeEvent, ErdEditor as Editor } from '@erd-js/core';
import { parseJsonSchema } from '@erd-js/core/model';
import { ErdEditor } from '@erd-js/react';
import { useEffect, useReducer, useRef } from 'react';

// state = { schema, changes }: 'change' keeps
// the editor's schema, 'reset' puts initial back
const controlledReducer = (state, action) =>
  action.type === 'reset'
    ? { schema: action.schema, changes: 0 }
    : { schema: action.schema, changes: state.changes + 1 };
const initControlled = (schema) => ({ schema, changes: 0 });

function Controlled({ initial }) {
  // The ref is the engine API (the createErd editor)
  const editorRef = useRef<Editor>(null);
  const added = useRef(0);
  const [state, dispatch] = useReducer(
    controlledReducer, initial, initControlled,
  );

  // The engine exists once ErdEditor has mounted:
  // open at 100%, where column names are readable,
  // with the content's top-left (group titles
  // included) 24 px inside the canvas
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const bounds = editor.getContentBounds();
    if (bounds) {
      editor.setViewport({
        x: bounds.x - editor.getViewInsets().left - 24,
        y: bounds.y - editor.getViewInsets().top - 24,
        zoom: 1,
      });
    }
  }, []);

${FOLLOW_SCHEME_SNIPPET}

  // Every edit, from the canvas or from code,
  // is read back into the parent state
  const onChange = (event: ChangeEvent) => {
    // 'replace' comes from the schema prop itself
    if (event.cause === 'replace') return;
    const editor = editorRef.current;
    if (editor) dispatch({ type: 'change',
      schema: parseJsonSchema(editor.serialize('json')) });
  };

  const addTable = () => {
    added.current += 1;
    // noteTable(n) = { id, physicalName, columns }
    editorRef.current?.execute({ type: 'addTable', table: noteTable(added.current) });
  };

  return (
    <>
      {/* A new schema reference is loaded into
          the editor; the same content is a no-op */}
      <ErdEditor
        ref={editorRef}
        schema={state.schema}
        onChange={onChange}
        fonts={{ webFonts: [] }}
        height={440}
      />
      <button onClick={addTable}>Add table</button>
      <button onClick={() =>
        dispatch({ type: 'reset', schema: initial })}>
        Reset
      </button>
      <p>{state.schema.tables.length} tables</p>
    </>
  );
}`,
  run: ControlledDemo,
} satisfies Demo;

const uncontrolled = {
  keyCalls: [
    'editor.getContentBounds()',
    'editor.getViewInsets()',
    'editor.setViewport(',
    ...FOLLOW_SCHEME_CALLS,
    "editorRef.current?.execute({ type: 'addTable', table: noteTable(added.current) })",
    "parseJsonSchema(editor.serialize('json')).tables.length",
  ],
  snippet: `'use client';
import type { ErdEditor as Editor } from '@erd-js/core';
import { parseJsonSchema } from '@erd-js/core/model';
import { ErdEditor } from '@erd-js/react';
import { useEffect, useRef, useState } from 'react';

function Uncontrolled({ initial }) {
  const editorRef = useRef<Editor>(null);
  const added = useRef(0);
  const [tables, setTables] = useState(null);

  // Open at 100% from the content's top-left
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const bounds = editor.getContentBounds();
    if (bounds) {
      editor.setViewport({
        x: bounds.x - editor.getViewInsets().left - 24,
        y: bounds.y - editor.getViewInsets().top - 24,
        zoom: 1,
      });
    }
  }, []);

${FOLLOW_SCHEME_SNIPPET}

  // Edits stay in the editor; the parent does
  // not re-render
  const addTable = () => {
    added.current += 1;
    editorRef.current?.execute({ type: 'addTable', table: noteTable(added.current) });
  };

  // Ask the editor through the ref when you
  // need the current model
  const read = () => {
    const editor = editorRef.current;
    if (editor) setTables(parseJsonSchema(editor.serialize('json')).tables.length);
  };

  return (
    <>
      {/* Read once at mount; later changes to
          defaultSchema are ignored */}
      <ErdEditor
        ref={editorRef}
        defaultSchema={initial}
        fonts={{ webFonts: [] }}
        height={440}
      />
      <button onClick={addTable}>Add table</button>
      <button onClick={read}>Read the editor</button>
      <p>{tables}</p>
    </>
  );
}`,
  run: UncontrolledDemo,
} satisfies Demo;

export const REACT_DEMOS = { controlled, uncontrolled };
