// CM6 묶음(동적 import 대상, SPEC-SITE-003 design.md §2.3). 이 모듈과 언어 모듈만 CM6을 정적으로 가져온다.
// 넣지 않는 것: codemirror 묶음의 기본 설정 묶음, indentWithTab(Tab 덫, REQ-DOC-009), 자동 완성·린트·접기·찾기 창, EditorView.editable.of(false)(키보드 선택이 막힘).
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { syntaxHighlighting } from '@codemirror/language';
import {
  Annotation,
  Compartment,
  EditorSelection,
  EditorState,
  type Extension,
} from '@codemirror/state';
import { EditorView, keymap, lineNumbers, placeholder } from '@codemirror/view';
import { siteHighlight, siteTheme } from './highlight';

export interface ViewSpec {
  readonly parent: HTMLElement;
  readonly doc: string;
  readonly language: Extension | null;
  readonly readOnly: boolean;
  readonly wrap: boolean;
  /** 내용 요소에 달 속성(aria-label, aria-labelledby, id, aria-describedby) */
  readonly attributes: Readonly<Record<string, string>>;
  readonly placeholder?: string | undefined;
  readonly onUserChange?: ((text: string) => void) | undefined;
}

export interface MountedView {
  readonly view: EditorView;
  getText(): string;
  setText(text: string): void;
  selectAll(): void;
  setInvalid(invalid: boolean): void;
  focus(cursor: number): void;
  destroy(): void;
}

/** 뷰어 자신의 글 설정(setText)에만 붙는 비공개 표시. 이 모듈 밖으로 내보내지 않는다(design.md §2.2) */
const viewerSet = Annotation.define<true>();

/** 읽기 전용 지킴: 뷰어 자신의 설정이 아닌 문서 바뀜은 모두 버린다(spec §1.5 결정 15). filter: false 거래는 쓰지 않는다 */
const keepReadOnly = EditorState.transactionFilter.of((tr) =>
  tr.docChanged && !tr.annotation(viewerSet) ? [] : tr,
);

export function createView(spec: ViewSpec): MountedView {
  const invalid = new Compartment();
  /** 조합 중에 온 setText: 조합이 끝난 뒤 쓴다 */
  let pending: string | null = null;

  const apply = (text: string): void => {
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      annotations: viewerSet.of(true),
    });
  };

  const flush = (): void => {
    if (pending === null || view.composing) return;
    const text = pending;
    pending = null;
    apply(text);
  };

  const extensions: Extension[] = [
    lineNumbers(),
    keymap.of(defaultKeymap),
    syntaxHighlighting(siteHighlight),
    siteTheme,
    EditorView.contentAttributes.of({ ...spec.attributes }),
    invalid.of([]),
    EditorView.updateListener.of((update) => {
      // 조합이 끝난 갱신 뒤에 미뤄 둔 글을 쓴다(갱신 중에는 dispatch할 수 없어 작업 차례를 넘긴다)
      if (pending !== null && !update.view.composing) queueMicrotask(flush);
      if (!update.docChanged || !spec.onUserChange) return;
      if (update.transactions.some((tr) => tr.annotation(viewerSet))) return;
      spec.onUserChange(update.state.doc.toString());
    }),
  ];
  if (spec.language) extensions.push(spec.language);
  if (spec.wrap) extensions.push(EditorView.lineWrapping);
  if (spec.placeholder) extensions.push(placeholder(spec.placeholder));
  if (spec.readOnly) {
    // 초점과 키보드 선택은 되고(aria-readonly), 화상 키보드는 뜨지 않는다(spec §1.5 결정 16)
    extensions.push(
      EditorState.readOnly.of(true),
      keepReadOnly,
      EditorView.contentAttributes.of({ inputmode: 'none' }),
    );
  } else {
    extensions.push(history(), keymap.of(historyKeymap));
  }

  const view = new EditorView({
    parent: spec.parent,
    state: EditorState.create({ doc: spec.doc, extensions }),
  });

  return {
    view,
    getText: () => view.state.doc.toString(),
    setText(text) {
      if (view.composing) {
        pending = text;
        return;
      }
      pending = null;
      apply(text);
    },
    selectAll() {
      view.dispatch({ selection: EditorSelection.single(0, view.state.doc.length) });
      view.focus();
    },
    setInvalid(on) {
      view.dispatch({
        effects: invalid.reconfigure(
          on ? EditorView.contentAttributes.of({ 'aria-invalid': 'true' }) : [],
        ),
      });
    },
    focus(cursor) {
      view.dispatch({ selection: { anchor: Math.min(cursor, view.state.doc.length) } });
      view.focus();
    },
    destroy() {
      pending = null;
      view.destroy();
    },
  };
}
