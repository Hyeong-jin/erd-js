// @vitest-environment happy-dom
// 블록 찾기 시험 (SPEC-UI-001 M2, design.md §6.1, REQ-UI-014).
import { beforeEach, describe, expect, it } from 'vitest';
import { RENDERED_ATTR, findErdBlocks } from '../src/find-blocks.js';

/** 시험 문서를 만든다. 원문은 텍스트 노드로만 넣는다 */
function page(build: (root: HTMLElement) => void): HTMLElement {
  const root = document.createElement('article');
  build(root);
  document.body.append(root);
  return root;
}

function codeBlock(parent: HTMLElement, lang: string, text: string): HTMLPreElement {
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.className = `language-${lang}`;
  code.textContent = text;
  pre.append(code);
  parent.append(pre);
  return pre;
}

function placeholder(parent: HTMLElement, text: string, line: string | null): HTMLDivElement {
  const div = document.createElement('div');
  div.className = 'erd-js-block';
  div.setAttribute('data-erd-js', '1');
  if (line !== null) div.setAttribute('data-erd-line', line);
  codeBlock(div, 'erd', text);
  parent.append(div);
  return div;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('findErdBlocks', () => {
  it('일반 pre > code.language-erd 블록: 블록 요소는 pre, 줄 번호 없음', () => {
    let pre!: HTMLPreElement;
    const root = page((r) => {
      pre = codeBlock(r, 'erd', 'erd 1\ntable a {\n}\n');
    });
    const found = findErdBlocks(root);
    expect(found).toHaveLength(1);
    expect(found[0]?.element).toBe(pre);
    expect(found[0]?.source).toBe(pre);
    expect(found[0]?.text).toBe('erd 1\ntable a {\n}\n');
    expect(found[0]?.line).toBeUndefined();
  });

  it('자리표시 요소: 블록 요소는 [data-erd-js], 원문은 그 안의 pre, 줄 번호는 data-erd-line 숫자. 안의 code를 따로 세지 않는다', () => {
    let holder!: HTMLDivElement;
    const root = page((r) => {
      holder = placeholder(r, 'erd 1\n', '42');
    });
    const found = findErdBlocks(root);
    expect(found).toHaveLength(1);
    expect(found[0]?.element).toBe(holder);
    expect(found[0]?.source).toBe(holder.querySelector('pre'));
    expect(found[0]?.text).toBe('erd 1\n');
    expect(found[0]?.line).toBe(42);
  });

  it('문서 순서대로 돌려주고 다른 언어 코드 블록은 건너뛴다', () => {
    const root = page((r) => {
      codeBlock(r, 'erd', 'B1');
      codeBlock(r, 'js', 'x');
      placeholder(r, 'P1', '7');
      codeBlock(r, 'erd', 'B2');
    });
    expect(findErdBlocks(root).map((b) => b.text)).toEqual(['B1', 'P1', 'B2']);
  });

  it('이미 처리한 블록은 다시 돌려주지 않는다', () => {
    const root = page((r) => {
      codeBlock(r, 'erd', 'B1').setAttribute(RENDERED_ATTR, '');
      placeholder(r, 'P1', '1').setAttribute(RENDERED_ATTR, '');
      codeBlock(r, 'erd', 'B2');
    });
    expect(findErdBlocks(root).map((b) => b.text)).toEqual(['B2']);
  });

  it('data-erd-line이 양의 정수가 아니면 줄 번호 없음', () => {
    const root = page((r) => {
      placeholder(r, 'a', null);
      placeholder(r, 'b', 'abc');
      placeholder(r, 'c', '0');
      placeholder(r, 'd', '3.5');
      placeholder(r, 'e', '12');
    });
    expect(findErdBlocks(root).map((b) => b.line)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      12,
    ]);
  });

  it('pre가 없는 자리표시 요소는 그 요소 자체가 원문이고 글자 내용이 원문이다', () => {
    let holder!: HTMLDivElement;
    const root = page((r) => {
      holder = document.createElement('div');
      holder.setAttribute('data-erd-js', '1');
      holder.textContent = 'erd 1\n';
      r.append(holder);
    });
    const found = findErdBlocks(root);
    expect(found[0]?.source).toBe(holder);
    expect(found[0]?.text).toBe('erd 1\n');
  });

  it('부모가 pre가 아닌 code.language-erd(인라인)는 블록이 아니다', () => {
    const root = page((r) => {
      const p = document.createElement('p');
      const code = document.createElement('code');
      code.className = 'language-erd';
      code.textContent = 'x';
      p.append(code);
      r.append(p);
    });
    expect(findErdBlocks(root)).toEqual([]);
  });
});
