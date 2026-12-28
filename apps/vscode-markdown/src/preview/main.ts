// 마크다운 미리보기 스크립트 진입점 (SPEC-MDVIEW-001 REQ-MDV-019~022, design.md §7.3). 접착 모듈이다.
// package.json contributes "markdown.previewScripts"의 고전 스크립트(dist/preview.js, IIFE)로 내장 마크다운 미리보기에 들어간다.
// 미리보기의 erd 블록(markdown-it 플러그인이 만든 자리표시 요소)을 클릭 방식 renderErdBlocks로 바꾼다. 판단은 모두 논리 모듈에 있다:
//   시작 시점·갱신 처리 → logic/preview-controller.ts, 렌더 옵션·테마 → logic/preview-options.ts, 이미지 저장소 → logic/image-store.ts
// 문서를 고치지 않고 블록 변경 처리기를 두지 않으며, 확장과 통신하지 않는다(미리보기 자체 스크립트가 이미 웹뷰 API를 가져갔다).
import { erdUi } from '@erd-js/core/ui';
import { renderErdBlocks } from '@erd-js/markdown';
import { createImageStore } from '../logic/image-store';
import { createPreviewController, whenContentReady } from '../logic/preview-controller';
import { observeTheme, previewRenderOptions, previewTheme } from '../logic/preview-options';
import { openImageBackend } from './idb';

/** 엔진 버전 문자열(scripts/build.mjs가 정의, logic/engine-version.ts) */
declare const __ERD_PREVIEW_VERSION__: string;

const store = createImageStore({ backend: openImageBackend() });
const controller = createPreviewController({
  render: (theme) =>
    renderErdBlocks(
      document.body,
      previewRenderOptions({ theme, store, version: __ERD_PREVIEW_VERSION__, erdUi }),
    ),
  textOf: (block) => block.querySelector('code')?.textContent ?? '',
  theme: () => previewTheme(document.body.getAttribute('data-vscode-theme-kind')),
});

// 시작 시점은 whenContentReady(@MX:NOTE, design.md §7.3). 갱신은 vscode.markdown.updateContent, 테마는 body 속성 변화
whenContentReady(document, () => {
  controller.refresh();
  window.addEventListener('vscode.markdown.updateContent', () => controller.refresh());
  observeTheme(document.body, () => controller.themeChanged());
});
