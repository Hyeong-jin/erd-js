// 마크다운 미리보기 갱신 처리 제어기 (SPEC-MDVIEW-001 REQ-MDV-019~021, design.md §7.3·§7.4·§7.5).
// 렌더 함수(renderErdBlocks 감싼 것)와 블록 원문 읽기를 주입받는다. 미리보기 스크립트(src/preview/main.ts)는 이 제어기를
// 시작·갱신 이벤트·테마 변화에 잇기만 한다. vscode를 import하지 않는다(REQ-VSC-024).
// 결정 DD1 기본안 (a), 스파이크 S1(2026-11-18)으로 유지: 갱신마다 앞 손잡이 해제 → 새 내용 렌더 → 블록 키로 활성 블록·크게 보기·
// 화면 위치를 되살린다. 되살릴 때는 초점을 옮기지 않는다(focus: false, 사용자 결정 2026-11-18).
import type { EngineTheme } from '@erd-js/vscode-common/theme';
import { blockKeys } from './preview-keys.ts';

/** 제어기가 쓰는 손잡이 부분(@erd-js/markdown ErdBlocks의 부분 집합). B는 블록, V는 화면 위치 */
export interface PreviewHandle<B, V> {
  readonly blocks: readonly B[];
  activeBlock(): B | null;
  isExpanded(): boolean;
  editorOf(block: B): { getViewport(): V; setViewport(viewport: V): unknown } | null;
  activate(block: B, options: { readonly expanded?: boolean; readonly focus?: boolean }): boolean;
  release(): void;
}

export interface PreviewControllerOptions<B, V> {
  /** 지금 문서의 블록을 이 테마로 렌더한다 */
  render(theme: EngineTheme): PreviewHandle<B, V>;
  /** 블록 원문(블록 키 계산) */
  textOf(block: B): string;
  /** 지금 미리보기 테마 */
  theme(): EngineTheme;
}

export interface PreviewController {
  /** 처음 렌더와 갱신(vscode.markdown.updateContent): 앞 손잡이를 풀고 다시 렌더한 뒤 활성 상태를 되살린다 */
  refresh(): void;
  /** 테마 속성이 바뀌었다: 엔진 테마가 달라졌으면 refresh와 같은 경로로 다시 렌더한다 */
  themeChanged(): void;
}

export function createPreviewController<B, V>(
  options: PreviewControllerOptions<B, V>,
): PreviewController {
  let handle: PreviewHandle<B, V> | null = null;
  let keys = new Map<B, string>();
  let rendered: EngineTheme | null = null;

  // @MX:ANCHOR: [AUTO] 미리보기 다시 렌더 경로 — 처음 렌더, 갱신 이벤트, 테마 변화가 모두 이 함수로 온다
  // @MX:REASON: 해제를 렌더보다 먼저 해야 떨어진 엔진이 남지 않고(REQ-MDV-020), 복원을 focus: false로 해야 갱신마다 초점이 원문 편집기에서 미리보기로 넘어가지 않는다(S1).
  // 줄 안 활성화 → 화면 위치 → 크게 보기 순서를 바꾸면 크게 보기 복원에서 화면 위치가 사라진다(sync-audit F1)
  const refresh = (): void => {
    const prev = handle;
    const active = prev?.activeBlock() ?? null;
    const key = active === null ? undefined : keys.get(active);
    const expanded = prev?.isExpanded() ?? false;
    const viewport = active === null ? null : (prev?.editorOf(active)?.getViewport() ?? null);
    prev?.release();
    handle = null;

    const theme = options.theme();
    const next = options.render(theme);
    handle = next;
    rendered = theme;
    const nextKeys = blockKeys(next.blocks.map((b) => options.textOf(b)));
    keys = new Map(next.blocks.map((b, i) => [b, nextKeys[i] as string]));
    if (key === undefined) return;
    const target = next.blocks.find((b) => keys.get(b) === key);
    if (target === undefined || !next.activate(target, { expanded: false, focus: false })) return;
    if (viewport !== null) next.editorOf(target)?.setViewport(viewport);
    // 크게 보기는 화면 위치를 넣은 뒤에 연다. 열 때 패키지가 그 순간의 화면 위치를 적어 두고 크기 알림(ResizeObserver) 뒤 다시 넣으므로,
    // 먼저 열고 위치를 넣으면 몇 프레임 뒤 기본 위치로 덮어써진다(sync-audit F1)
    if (expanded) next.activate(target, { expanded: true, focus: false });
  };

  return {
    refresh,
    themeChanged() {
      if (handle !== null && options.theme() !== rendered) refresh();
    },
  };
}

/** 시작 시점 판단이 읽는 문서 부분 */
export interface ReadyDocument {
  readonly readyState: DocumentReadyState;
  addEventListener(type: 'DOMContentLoaded', listener: () => void, options: { once: true }): void;
}

// @MX:NOTE: [AUTO] 미리보기 시작 시점(design.md §7.3) — VS Code는 처음 내용을 갱신 이벤트 없이 문서 로드 때 넣는다(preview-src/index.ts
// onceDocumentLoaded). async 스크립트가 그 앞에 돌 수 있어 문서가 아직 loading이면 DOMContentLoaded 뒤 다음 작업에서 시작한다.
// S1(2026-11-18, VS Code 1.146.0): 스크립트가 돌 때 이미 블록 3개가 있었고 이 규칙이 45~76 ms에 모두 렌더했다
/** 처음 내용이 들어온 뒤 start를 한 번 부른다 */
export function whenContentReady(
  doc: ReadyDocument,
  start: () => void,
  defer: (task: () => void) => void = (task) => {
    setTimeout(task, 0);
  },
): void {
  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', () => defer(start), { once: true });
  } else {
    start();
  }
}
