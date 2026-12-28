// @vitest-environment happy-dom
// SPEC-UI-002 M4 공유 스타일 요소의 nonce 규칙과 style 속성 쓰기 없음 (REQ-UIH-017·018, design.md §7.1·§7.2, AC-UIH-018).
// happy-dom 21.0.4에는 IDL nonce가 없어 nonce 값은 getAttribute('nonce')로 읽는다(design.md §7.1, plan.md R16).
// 브라우저가 nonce를 실제로 받아들였는지는 e2e/ui-csp.spec.ts AC-UIH-019가 판정한다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { mountUi, type UiHandle, type UiOptions } from '../../src/ui/index.js';

const schema: Schema = {
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

/** 공유 스타일 요소만 보면 되므로 부품은 모두 끈다(ensureStyle은 부품과 무관하게 mount마다 돈다) */
const ALL_OFF: UiOptions = {
  toolbar: false,
  inspector: false,
  minimap: false,
  zoomButtons: false,
  inlineEditor: false,
  tooltip: false,
  importExportMenu: false,
  contextMenu: false,
};

const SELECTOR = 'style[data-erd-js-ui]';
let cleanups: (() => void)[] = [];

/** 사례마다 공유 스타일 요소를 지운 문서에서 시작한다(AC-UIH-018 Given) */
beforeEach(() => {
  for (const el of document.querySelectorAll(SELECTOR)) el.remove();
});
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
  document.body.replaceChildren();
  for (const el of document.querySelectorAll(SELECTOR)) el.remove();
});

/** 새 에디터 루트·캔버스 호스트에 엔진을 만들고 옵션으로 UI를 붙인다 */
function mount(options: UiOptions = {}): { ui: UiHandle; editor: ErdEditor } {
  const root = document.createElement('div');
  const host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  const editor = createErd(host, { schema });
  const ui = mountUi(editor, { ...ALL_OFF, ...options });
  cleanups.push(() => {
    ui.destroy();
    editor.release();
  });
  return { ui, editor };
}

/** 공유 스타일 요소가 정확히 하나이고 글이 UI_STYLE_TEXT인지 확인하고 그 요소를 돌려준다 */
function onlyStyle(): HTMLStyleElement {
  const all = document.querySelectorAll<HTMLStyleElement>(SELECTOR);
  expect(all.length).toBe(1);
  const style = all[0] as HTMLStyleElement;
  expect(style.textContent).toBe(UI_STYLE_TEXT);
  return style;
}

describe('AC-UIH-018 공유 스타일 요소 nonce 규칙 (REQ-UIH-017)', () => {
  it("AC-UIH-018 (1) styleNonce: 'n1'로 붙이면 nonce n1을 단 요소를 만든다", () => {
    mount({ styleNonce: 'n1' });
    expect(onlyStyle().getAttribute('nonce')).toBe('n1');
  });

  it("AC-UIH-018 (2) 옵션 없이 붙인 뒤 다른 에디터에 'n1'로 붙이면 같은 자리의 nonce 요소로 바꾼다", () => {
    mount();
    const before = onlyStyle();
    expect(before.getAttribute('nonce')).toBeNull();
    const parent = before.parentNode;
    const next = before.nextSibling;
    mount({ styleNonce: 'n1' });
    const after = onlyStyle();
    expect(after).not.toBe(before);
    expect(after.getAttribute('nonce')).toBe('n1');
    expect(before.isConnected).toBe(false);
    // 같은 자리(design.md §7.1): 부모와 다음 형제가 그대로다
    expect(after.parentNode).toBe(parent);
    expect(after.nextSibling).toBe(next);
  });

  it("AC-UIH-018 (3) 'n1'로 붙인 뒤 다른 에디터에 'n2'로 붙이면 먼저 있는 nonce n1을 유지한다", () => {
    mount({ styleNonce: 'n1' });
    const first = onlyStyle();
    mount({ styleNonce: 'n2' });
    const after = onlyStyle();
    expect(after).toBe(first);
    expect(after.getAttribute('nonce')).toBe('n1');
  });

  it("AC-UIH-018 (4) styleNonce: ''과 문자열이 아닌 값(42)은 무시한다", () => {
    mount({ styleNonce: '' });
    expect(onlyStyle().getAttribute('nonce')).toBeNull();
    mount({ styleNonce: 42 as unknown as string });
    expect(onlyStyle().getAttribute('nonce')).toBeNull();
  });

  it('AC-UIH-018 (4) 문서가 새로울 때도 42는 nonce 없는 요소를 만든다', () => {
    mount({ styleNonce: 42 as unknown as string });
    expect(onlyStyle().getAttribute('nonce')).toBeNull();
  });

  it("AC-UIH-018 (5) 'n1'로 붙인 뒤 해제해도 요소가 남는다", () => {
    const { ui } = mount({ styleNonce: 'n1' });
    const style = onlyStyle();
    ui.destroy();
    expect(onlyStyle()).toBe(style);
    expect(style.getAttribute('nonce')).toBe('n1');
  });
});

describe('AC-UIH-018 style 속성 쓰기 없음 (REQ-UIH-018, design.md §7.2)', () => {
  it('src/ui 소스에 style 속성 키와 setAttribute("style")가 없다 (grep -rnE "setAttribute\\(\'style\'|["\' ]style: ")', () => {
    // acceptance.md AC-UIH-018의 grep과 같은 정규식. 주석도 지우지 않고 그대로 본다(grep과 같은 판정)
    const pattern = /setAttribute\('style'|["' ]style: /;
    const dir = join(import.meta.dirname, '../../src/ui');
    const offenders: string[] = [];
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.ts')) continue;
      readFileSync(join(dir, name), 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (pattern.test(line)) offenders.push(`${name}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
