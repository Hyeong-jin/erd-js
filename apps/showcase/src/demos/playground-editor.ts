// 홈·플레이그라운드가 함께 쓰는 편집기 만들기. 전체 편집기는 이 한 곳에서만 만든다.
import { createErd, type ErdEditor } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { erdUi } from '@erd-js/core/ui';
import type { Lang } from '../i18n/i18n';
import { THEME_DEMOS } from './theme-demos';
import { loadShared, playgroundErd } from './playground-schema';
import { startViewport } from './sample-schema';
import { uiLabelsFor } from './ui-labels-en';

export interface PlaygroundEditor {
  readonly editor: ErdEditor;
  /** 테마 구독을 끊고 엔진을 놓는다 */
  release(): void;
}

/** 이어 쓸 상태가 있으면 그것으로, 없으면 예제로 연다 */
export function createPlaygroundEditor(host: HTMLElement, lang: Lang): PlaygroundEditor {
  const text = loadShared(lang) ?? playgroundErd(lang);
  const { schema } = loadSchema(text, erdAdapter);
  const labels = uiLabelsFor(lang);
  const editor = createErd(host, {
    schema,
    fonts: { webFonts: [] },
    ui: erdUi(labels ? { labels } : {}),
  });
  resetView(editor, host);
  const stopTheme = THEME_DEMOS.follow.run(editor);
  return {
    editor,
    release() {
      stopTheme();
      editor.release();
    },
  };
}

/** 예제를 다시 불러온다(실행 취소 기록도 비운다) */
export function reloadExample(editor: ErdEditor, host: HTMLElement, lang: Lang): void {
  editor.load({ format: 'erd', text: playgroundErd(lang) });
  resetView(editor, host);
}

function resetView(editor: ErdEditor, host: HTMLElement): void {
  const start = startViewport(editor.getContentBounds(), editor.getViewInsets(), host.clientWidth);
  if (start) editor.setViewport(start);
}
