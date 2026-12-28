// 마크다운 미리보기 렌더 옵션과 테마 (SPEC-MDVIEW-001 REQ-MDV-013·019·021, design.md §5.2·§7.3·§7.5).
// 이 모듈의 엔진 옵션은 미리보기 이미지 모습을 정하므로 엔진 버전 문자열의 입력에 들어간다(design.md §7.2, engine-version.ts).
// vscode를 import하지 않는다(REQ-VSC-024). 내장 UI(erdUi)는 주입받아 이 모듈이 UI 코드를 묶지 않게 한다.
import type { CreateErdOptions } from '@erd-js/core';
import type { ErdImageStore, RenderErdBlocksOptions } from '@erd-js/markdown';
import type { EngineTheme } from '@erd-js/vscode-common/theme';

/** 미리보기 body의 `data-vscode-theme-kind` 중 어두운 엔진 테마를 쓰는 값 */
const DARK_KINDS: ReadonlySet<string> = new Set(['vscode-dark', 'vscode-high-contrast']);

// @MX:NOTE: [AUTO] 테마 대응 표(design.md §7.5, DD7) — @erd-js/vscode-common/theme themeForKind와 같은 결과다(어두움·고대비 → dark, 밝음·고대비 밝음·그 밖·없음 → light).
// body의 vscode-* 클래스는 쓰지 않는다: 고대비 밝음에도 vscode-high-contrast 클래스가 붙어 어둡게 잘못 분류된다(Mermaid 확장의 결함)
/** 미리보기 body의 `data-vscode-theme-kind` 값을 엔진 테마로 바꾼다 */
export function previewTheme(kind: string | null | undefined): EngineTheme {
  return kind != null && DARK_KINDS.has(kind) ? 'dark' : 'light';
}

export interface PreviewOptionsInput {
  readonly theme: EngineTheme;
  /** 이미지 저장소(메모리 층 + IndexedDB, image-store.ts) */
  readonly store: ErdImageStore;
  /** 엔진 버전 문자열(빌드 정의, engine-version.ts) */
  readonly version: string;
  /** `@erd-js/core/ui`의 erdUi */
  readonly erdUi: (options: { readonly toolbar: false }) => NonNullable<CreateErdOptions['ui']>;
}

/**
 * 미리보기의 renderErdBlocks 옵션(REQ-MDV-019): 클릭 방식, 읽기 전용 활성 엔진과 툴바 없는 내장 UI, 줄 안에서 속성 패널·미니맵 숨김,
 * 웹 글꼴 기다리지 않음, 이미지 캐시. 블록 변경 처리기는 두지 않는다(문서를 고치지 않는다, REQ-MDV-022)
 */
export function previewRenderOptions(input: PreviewOptionsInput): RenderErdBlocksOptions {
  return {
    activation: 'click',
    editor: { theme: input.theme, fonts: { webFonts: [] } },
    active: {
      editor: { readOnly: true, ui: input.erdUi({ toolbar: false }) },
      hideInline: ['inspector', 'minimap'],
    },
    cache: { store: input.store, version: input.version },
  };
}

/** 테마 속성(`data-vscode-theme-kind`)이 바뀔 때마다 onTheme을 부른다. 관찰을 멈추는 함수를 돌려준다 */
export function observeTheme(
  target: Node,
  onTheme: () => void,
  Observer: typeof MutationObserver | undefined = globalThis.MutationObserver,
): () => void {
  if (typeof Observer !== 'function') return () => {};
  const observer = new Observer(() => onTheme());
  observer.observe(target, { attributes: true, attributeFilter: ['data-vscode-theme-kind'] });
  return () => observer.disconnect();
}
