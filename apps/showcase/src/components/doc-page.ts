// 글과 코드만 있는 문서 페이지(시작하기·에이전트 안내·편집 가이드). 편집기를 띄우지 않는다.
import type { PackageId } from '../content/publish-state';
import type { Lang, Translate } from '../i18n/i18n';
import type { PageModule } from '../page';
import { createCodeSnippet } from './code-snippet';
import type { LanguageName } from './code-viewer/languages';
import { createViewerScope } from './code-viewer';
import { appendRichText, docList } from './doc-section';
import { createInstallCommand } from './install-command';
import { createPageHead } from './page-head';

export interface DocCode {
  readonly text: string;
  readonly language: LanguageName;
}

/** 절 안의 작은 제목 하나. 몸통은 글(문단), 글 목록, 코드 조각을 차례로 담는다 */
export interface DocPart {
  readonly title: string;
  readonly body: readonly (string | readonly string[] | DocCode)[];
}

export interface DocSection {
  readonly id: string;
  readonly title: string;
  readonly paragraphs: readonly string[];
  readonly code?: DocCode;
  readonly parts?: readonly DocPart[];
  /** 설치 명령. 게시 전이면 "게시 예정" 표시가 붙는다 */
  readonly install?: PackageId;
  /** 이어지는 곳(플레이그라운드 체험 등) */
  readonly link?: { readonly href: string; readonly text: string };
}

export interface DocContent {
  readonly path: string;
  readonly title: string;
  readonly lead: string;
  /** 절이 많은 페이지: 머리 아래에 절로 가는 목차를 이 이름으로 둔다 */
  readonly contents?: string;
  readonly sections: readonly DocSection[];
}

export function docPage(content: (lang: Lang, t: Translate) => DocContent): PageModule {
  return {
    mount(container, { lang, t }) {
      const c = content(lang, t);
      const scope = createViewerScope();
      container.append(createPageHead({ title: c.title, description: c.lead }));
      const snippet = ({ text, language }: DocCode): HTMLElement =>
        createCodeSnippet({ code: text, language, t, scope });
      if (c.contents) {
        const nav = document.createElement('nav');
        nav.className = 'doc-page-contents';
        nav.setAttribute('aria-label', c.contents);
        const list = document.createElement('ul');
        for (const s of c.sections) {
          const a = document.createElement('a');
          a.href = `#${s.id}`;
          a.textContent = s.title;
          const li = document.createElement('li');
          li.append(a);
          list.append(li);
        }
        nav.append(list);
        container.append(nav);
      }
      for (const s of c.sections) {
        const section = document.createElement('section');
        section.className = 'doc-page-section';
        section.id = s.id;
        const h2 = document.createElement('h2');
        h2.textContent = s.title;
        section.append(h2);
        for (const text of s.paragraphs) {
          section.append(appendRichText(document.createElement('p'), text));
        }
        if (s.install) {
          section.append(createInstallCommand({ packageId: s.install, t, scope }));
        }
        if (s.code) section.append(snippet(s.code));
        for (const part of s.parts ?? []) {
          const h3 = document.createElement('h3');
          h3.textContent = part.title;
          section.append(h3);
          for (const item of part.body) {
            if (typeof item === 'string')
              section.append(appendRichText(document.createElement('p'), item));
            else if ('text' in item) section.append(snippet(item));
            else section.append(docList(item));
          }
        }
        if (s.link) {
          const a = document.createElement('a');
          a.className = 'text-link';
          a.href = s.link.href;
          a.textContent = s.link.text;
          const p = document.createElement('p');
          p.append(a);
          section.append(p);
        }
        container.append(section);
      }
      return () => scope.destroyAll();
    },
  };
}
