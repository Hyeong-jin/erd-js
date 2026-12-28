// ErdEditor — erd-js 엔진을 감싸는 React 클라이언트 컴포넌트(SPEC-UI-001 REQ-UI-013, design.md §5).
// 서버와 첫 클라이언트 렌더는 크기만 준 빈 div 하나다. 엔진은 브라우저의 effect에서만 만들고 정리 함수에서 해제한다.
// 모듈 최상위에서는 DOM·WebGL에 닿지 않는다(Node import·renderToString이 안전해야 한다, REQ-UI-025).
import {
  createErd,
  serializeJsonSchema,
  type ChangeEvent,
  type CreateErdOptions,
  type ErdEditor as Editor,
  type Schema,
} from '@erd-js/core';
import { forwardRef, useEffect, useRef, type CSSProperties, type ForwardedRef } from 'react';

/**
 * ErdEditor 속성. 엔진 옵션(CreateErdOptions에서 schema를 뺀 나머지: readOnly, theme, formats, ui …)은 그대로 createErd에 넘긴다
 * (결정 D6). 내장 UI는 `ui={erdUi({...})}`(`@erd-js/core/ui`)로 붙인다. 엔진 옵션은 엔진을 만들 때 한 번 읽는다.
 */
export interface ErdEditorProps extends Omit<CreateErdOptions, 'schema'> {
  /** 비제어: 처음 모델. 마운트 뒤에 바꿔도 반영하지 않는다 */
  readonly defaultSchema?: Schema;
  /** 제어: 참조가 바뀌면 외부 교체 경로(load)로 넘긴다. 실행 취소 기록이 비고 변경 원인은 'replace'다 */
  readonly schema?: Schema;
  /** 엔진의 변경 이벤트를 그대로 받는다(명령·실행 취소·다시 실행·외부 교체) */
  readonly onChange?: (event: ChangeEvent) => void;
  /** 자리표시 div의 너비(숫자는 px) */
  readonly width?: number | string;
  /** 자리표시 div의 높이(숫자는 px) */
  readonly height?: number | string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

/** 엔진 옵션이 아닌 래퍼 속성. 나머지는 모두 createErd 옵션으로 그대로 넘긴다 */
const WRAPPER_KEYS: ReadonlySet<string> = new Set([
  'defaultSchema',
  'schema',
  'onChange',
  'width',
  'height',
  'className',
  'style',
  'children',
]);

function engineOptions(props: ErdEditorProps, schema: Schema | undefined): CreateErdOptions {
  const options: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!WRAPPER_KEYS.has(key) && value !== undefined) options[key] = value;
  }
  if (schema !== undefined) options.schema = schema;
  return options as CreateErdOptions;
}

function assignRef(ref: ForwardedRef<Editor>, value: Editor | null): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

// @MX:ANCHOR: [AUTO] @erd-js/react의 유일한 공개 컴포넌트 — 서버 자리표시·엔진 수명·schema 교체 계약의 경계
// @MX:REASON: 서버 HTML(빈 div 하나)과 첫 클라이언트 렌더가 같아야 하이드레이션 불일치가 없고(AC-UI-013), 호스트·Next.js 예제(M6)·마크다운 연동이 이 계약에 기댄다
// @MX:SPEC: SPEC-UI-001 REQ-UI-013
export const ErdEditor = forwardRef<Editor, ErdEditorProps>(function ErdEditor(props, ref) {
  const { schema, width, height, className, style } = props;
  const rootRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Editor | null>(null);
  /** 마지막으로 엔진에 넣은 schema 속성 참조(같은 참조면 다시 교체하지 않는다) */
  const appliedRef = useRef<Schema | undefined>(undefined);
  /** 최신 속성·ref. 엔진 effect는 한 번만 붙고, 알림 콜백과 재마운트는 이 값을 읽는다 */
  const latestRef = useRef({ props, ref });

  // 선언 순서대로 돈다: 이 effect가 엔진 effect보다 먼저 최신 값을 적는다
  useEffect(() => {
    latestRef.current = { props, ref };
  });

  // @MX:WARN: [AUTO] StrictMode는 개발 모드에서 이 effect를 마운트 → 정리 → 마운트로 두 번 돌린다
  // @MX:REASON: 정리에서 release()로 WebGL 컨텍스트를 내놓고 캔버스 호스트를 떼지 않으면 엔진·컨텍스트·UI 부착이 둘 남는다(AC-UI-013 "살아 있는 엔진과 WebGL 컨텍스트는 1개"). 캔버스 호스트는 마운트마다 새로 만들어 UI 이중 부착을 막는다
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    const { props: current, ref: forwarded } = latestRef.current;
    // 내장 UI 자리는 캔버스 호스트의 형제로 붙는다(에디터 루트 = 캔버스 호스트의 부모). 그래서 바깥 div 안에 호스트를 따로 둔다.
    // 호스트는 React가 그리지 않는 자식이라 서버 HTML과 하이드레이션에는 나타나지 않는다
    const canvasHost = root.ownerDocument.createElement('div');
    canvasHost.style.width = '100%';
    canvasHost.style.height = '100%';
    root.append(canvasHost);
    const initial = current.schema ?? current.defaultSchema;
    const editor = createErd(canvasHost, engineOptions(current, initial));
    appliedRef.current = current.schema;
    const off = editor.on('change', (event) => latestRef.current.props.onChange?.(event));
    editorRef.current = editor;
    assignRef(forwarded, editor);
    return () => {
      assignRef(forwarded, null);
      editorRef.current = null;
      off();
      editor.release();
      canvasHost.remove();
    };
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || schema === undefined || schema === appliedRef.current) return;
    appliedRef.current = schema;
    // 외부 교체(SPEC-CORE-001 setSchema 경로): 내용이 같으면 변경 알림·실행 취소 기록 정리가 없어 제어 모드 되먹임이 끝난다
    editor.load({ format: 'json', text: serializeJsonSchema(schema) });
  }, [schema]);

  return <div ref={rootRef} className={className} style={{ width, height, ...style }} />;
});
