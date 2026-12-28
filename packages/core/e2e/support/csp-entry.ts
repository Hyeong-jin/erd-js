// SPEC-UI-002 엄격한 CSP 시험 페이지 진입점 (design.md §7.3, plan.md §F M1 스파이크 S1, M4 AC-UIH-019).
// csp.html(site.ts)만 이 번들을 연다. 기존 하네스 번들을 쓰지 않는다: 하네스가 쓰는 style 속성이 위반을 내면 core의 것과 가를 수 없다.
// 이 파일과 그 import는 style 속성(setAttribute('style'), 요소 style 내용 속성)을 쓰지 않는다. 크기는 CSSOM으로 정한다.
// 페이지 nonce는 csp.html의 <style nonce>에서 읽는다(값은 site.ts 한 곳에만 둔다).
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import { erdUi } from '../../src/ui/index.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { uiSchema } from './ui-harness.js';

/** securitypolicyviolation 사건에서 남기는 값 */
export interface CspViolation {
  readonly violatedDirective: string;
  readonly effectiveDirective: string;
  readonly blockedURI: string;
  readonly sourceFile: string;
  readonly lineNumber: number;
  readonly columnNumber: number;
  readonly sample: string;
}

export interface CspMountOptions {
  /**
   * 스파이크 S1 전용 시험 도우미: mount 전에 페이지 nonce를 단 공유 스타일 요소(`style[data-erd-js-ui]`, 글은 UI_STYLE_TEXT)를
   * 먼저 넣는다. 지금 ensureStyle은 요소가 있으면 새로 만들지 않으므로 "공유 스타일 요소만 nonce를 단" 상태가 된다
   */
  readonly nonceStyle?: boolean;
  /** erdUi의 styleNonce로 넘길 값(SPEC-UI-002 M4, AC-UIH-019 (1)). 주지 않으면 옵션 없이 붙인다(대조 (2)) */
  readonly styleNonce?: string;
}

const violations: CspViolation[] = [];
document.addEventListener('securitypolicyviolation', (event) => {
  violations.push({
    violatedDirective: event.violatedDirective,
    effectiveDirective: event.effectiveDirective,
    blockedURI: event.blockedURI,
    sourceFile: event.sourceFile,
    lineNumber: event.lineNumber,
    columnNumber: event.columnNumber,
    sample: event.sample,
  });
});

/** csp.html의 페이지 nonce(<style nonce>). 브라우저는 IDL nonce를 돌려준다 */
function pageNonce(): string {
  const style = document.querySelector<HTMLStyleElement>('style[nonce]');
  return style ? style.nonce || style.getAttribute('nonce') || '' : '';
}

let editor: ErdEditor | null = null;
let root: HTMLDivElement | null = null;
let host: HTMLDivElement | null = null;

export const cspHarness = {
  nonce: pageNonce,
  /** 지금까지 모은 위반(복사본) */
  violations: (): CspViolation[] => [...violations],
  clearViolations(): void {
    violations.length = 0;
  },
  /** 에디터 루트(1000×700, 고정 위치) 안에 캔버스 호스트를 두고 모든 내장 부품을 붙인다 */
  mount(options: CspMountOptions = {}): void {
    cspHarness.release();
    if (options.nonceStyle && !document.querySelector('style[data-erd-js-ui]')) {
      const style = document.createElement('style');
      style.setAttribute('data-erd-js-ui', '');
      style.setAttribute('nonce', pageNonce());
      style.textContent = UI_STYLE_TEXT;
      document.head.appendChild(style);
    }
    root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:0;top:0;width:1000px;height:700px;overflow:hidden';
    host = document.createElement('div');
    host.style.width = '100%';
    host.style.height = '100%';
    root.appendChild(host);
    document.body.appendChild(root);
    const ui =
      options.styleNonce === undefined ? erdUi() : erdUi({ styleNonce: options.styleNonce });
    editor = createErd(host, { schema: uiSchema(), fonts: { webFonts: [] }, ui });
    editor.setViewport({ x: -250, y: -250, zoom: 1 });
  },
  /** 편집할 수 있는 이름(getNameRect) 가운데의 페이지 좌표 */
  namePoint(elementId: string): { x: number; y: number } | null {
    const r = editor?.getNameRect(elementId);
    const box = host?.querySelector('canvas')?.getBoundingClientRect();
    if (!r || !box) return null;
    return { x: box.left + r.x + r.width / 2, y: box.top + r.y + r.height / 2 };
  },
  release(): void {
    editor?.release();
    root?.remove();
    editor = null;
    root = null;
    host = null;
  },
};

declare global {
  interface Window {
    erdCsp: typeof cspHarness;
  }
}

window.erdCsp = cspHarness;
