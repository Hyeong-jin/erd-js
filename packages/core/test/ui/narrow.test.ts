// @vitest-environment happy-dom
// SPEC-EDIT-001 M5: 좁은 배치 판정(REQ-EDIT-018, design.md §6.1)과 루트 크기 관찰의 다시 판정·해제(REQ-EDIT-018·019, spec.md §5.4).
// 자리 기하·팝업 자르기·미니맵 시작 상태는 브라우저가 필요해 e2e/ui-narrow.spec.ts가 본다. 여기서는 계산된 폭과 변수 읽기, 관찰자 수명을 본다
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createErd } from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { mountUi } from '../../src/ui/index.js';
import { contentWidth, isNarrow } from '../../src/ui/layout.js';

const schema: Schema = {
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

/** 폭을 인라인으로 준 루트(부모 wrap 안) */
function rootOf(css: string): { wrap: HTMLDivElement; root: HTMLDivElement } {
  const wrap = document.createElement('div');
  const root = document.createElement('div');
  root.style.cssText = css;
  wrap.appendChild(root);
  document.body.appendChild(wrap);
  return { wrap, root };
}

describe('isNarrow (AC-EDIT-018 단위)', () => {
  it('내용 폭 < 600이고 자리 변수가 없을 때만 좁다(소수 폭 그대로)', () => {
    expect(isNarrow(rootOf('width:599.5px').root)).toBe(true);
    expect(isNarrow(rootOf('width:600px').root)).toBe(false);
    expect(isNarrow(rootOf('width:375px;--erd-ui-toolbar-right:200px').root)).toBe(false);
    // --erd-ui-z는 자리 변수가 아니다
    expect(isNarrow(rootOf('width:375px;--erd-ui-z:1').root)).toBe(true);
  });

  it('border-box면 안쪽 여백과 테두리를 뺀 내용 폭으로 판정한다', () => {
    const { root } = rootOf('box-sizing:border-box;width:620px;padding:0 10px;border:1px solid');
    expect(contentWidth(root)).toBe(598);
    expect(isNarrow(root)).toBe(true);
  });

  // 부모 요소에 준 자리 변수(상속)는 happy-dom이 계산된 값으로 물려주지 않아 브라우저 시험(e2e/ui-narrow.spec.ts AC-EDIT-018 (6))이 본다

  it('창이 없는 문서의 요소는 폭을 읽을 수 없어 좁지 않다', () => {
    const doc = document.implementation.createHTMLDocument('');
    const root = doc.createElement('div');
    expect(contentWidth(root)).toBeNaN();
    expect(isNarrow(root)).toBe(false);
  });
});

describe('루트 크기 관찰 (AC-EDIT-018 (4)(9) 단위)', () => {
  it('폭이 바뀔 때만 다시 판정하고 해제 때 끊는다', () => {
    const callbacks: (() => void)[] = [];
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(cb: () => void) {
          callbacks.push(cb);
        }
        observe(): void {}
        disconnect(): void {
          disconnect();
        }
      },
    );
    const { root } = rootOf('width:375px;height:300px');
    const host = document.createElement('div');
    root.appendChild(host);
    const editor = createErd(host, { schema, fonts: { webFonts: [] } });
    const ui = mountUi(editor);
    expect(root.hasAttribute('data-erd-narrow')).toBe(true);
    const fire = (): void => {
      for (const cb of callbacks) cb();
    };
    // 폭이 그대로면 변수를 정해도 다시 판정하지 않는다
    root.style.setProperty('--erd-ui-toolbar-right', '200px');
    fire();
    expect(root.hasAttribute('data-erd-narrow')).toBe(true);
    root.style.width = '380px';
    fire();
    expect(root.hasAttribute('data-erd-narrow')).toBe(false);
    // 변수를 지우고 폭을 바꾸면 다시 좁다
    root.style.removeProperty('--erd-ui-toolbar-right');
    root.style.width = '370px';
    fire();
    expect(root.hasAttribute('data-erd-narrow')).toBe(true);
    // 넓어지면 좁지 않다
    root.style.width = '800px';
    fire();
    expect(root.hasAttribute('data-erd-narrow')).toBe(false);
    ui.destroy();
    expect(disconnect).toHaveBeenCalled();
    expect(root.hasAttribute('data-erd-narrow')).toBe(false);
    editor.release();
  });
});
