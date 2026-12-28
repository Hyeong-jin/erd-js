// 페이지 머리: 제목과 설명.

export interface PageHeadOptions {
  readonly title: string;
  readonly description: string;
}

export function createPageHead({ title, description }: PageHeadOptions): HTMLElement {
  const head = document.createElement('header');
  head.className = 'page-head';

  const body = document.createElement('div');
  body.className = 'page-head-body';
  const h1 = document.createElement('h1');
  h1.textContent = title;
  const lead = document.createElement('p');
  lead.className = 'page-head-lead';
  lead.textContent = description;
  body.append(h1, lead);

  head.append(body);
  return head;
}
