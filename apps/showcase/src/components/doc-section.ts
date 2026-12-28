// 새 기능 페이지의 문서 절 (SPEC-SITE-003 REQ-DOC-013, design.md §8). 제목, 문단·목록, 컨트롤, 결과, 코드 조각을 차례로 담는다.
// createDemoBlock과 같은 CSS 어휘(demo-block, demo-block-text, demo-controls)를 쓴다(spec.md §1.5 결정 12 — 다듬기는 M4).

/** 절 몸통 한 칸: 글이면 문단(`code` 표시 포함), 요소면 그대로 */
export type DocBody = string | HTMLElement;

export interface DocSectionOptions {
  /** 제목 요소 id(section의 aria-labelledby). content/doc-pages.ts sectionId로 만든다 */
  readonly id: string;
  readonly title: string;
  readonly body: readonly DocBody[];
}

/**
 * 문구 안의 `글`을 code 요소로 바꿔 붙인다(API 이름·키 이름 표시). HTML로 해석하지 않으므로 문구에 태그를 넣어도 글자로 보인다.
 * 짝이 맞지 않는 마지막 `는 글자로 둔다
 */
export function appendRichText(target: HTMLElement, text: string): HTMLElement {
  const parts = text.split('`');
  // 짝이 맞지 않으면 마지막 조각은 앞 조각과 합쳐 보통 글로 둔다
  if (parts.length % 2 === 0) {
    const tail = parts.pop() as string;
    parts[parts.length - 1] = `${parts[parts.length - 1] as string}\`${tail}`;
  }
  parts.forEach((part, index) => {
    if (index % 2 === 1) {
      const code = document.createElement('code');
      code.textContent = part;
      target.append(code);
    } else if (part) {
      target.append(part);
    }
  });
  return target;
}

/** 문단 하나 */
export function docParagraph(text: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = 'demo-block-text';
  return appendRichText(p, text) as HTMLParagraphElement;
}

/** 글 목록(키 표, 단추 목록 등) */
export function docList(items: readonly string[]): HTMLUListElement {
  const list = document.createElement('ul');
  list.className = 'doc-list';
  for (const item of items) list.append(appendRichText(document.createElement('li'), item));
  return list;
}

/** 컨트롤 줄(단추·입력칸) */
export function docControls(controls: readonly HTMLElement[]): HTMLDivElement {
  const bar = document.createElement('div');
  bar.className = 'demo-controls';
  bar.append(...controls);
  return bar;
}

export function createDocSection({ id, title, body }: DocSectionOptions): HTMLElement {
  const section = document.createElement('section');
  section.className = 'demo-block doc-section';
  section.setAttribute('aria-labelledby', id);
  const h2 = document.createElement('h2');
  h2.id = id;
  h2.textContent = title;
  section.append(h2);
  for (const part of body) section.append(typeof part === 'string' ? docParagraph(part) : part);
  return section;
}

/** 페이지 끝 "관련 SPEC": SPEC 번호만 적는다(REQ-DOC-022) */
export function createRelated(label: string, specs: readonly string[], none: string): HTMLElement {
  const p = document.createElement('p');
  p.className = 'doc-related';
  if (specs.length === 0) {
    p.textContent = none;
    return p;
  }
  // 이름표는 본문 글꼴, SPEC 번호만 코드 글꼴(M4 F-12)
  p.append(`${label} `);
  specs.forEach((spec, i) => {
    if (i > 0) p.append(', ');
    const code = document.createElement('code');
    code.textContent = spec;
    p.append(code);
  });
  return p;
}
