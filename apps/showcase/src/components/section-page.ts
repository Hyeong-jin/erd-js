// 하위 목차가 있는 묶음(시작하기·데이터 변환·연동 도구·문서)의 틀.
// 왼쪽에 묶음의 하위 목차, 오른쪽에 본문 페이지를 마운트한다. 본문은 옛 페이지 모듈을 그대로 쓸 수 있다.
import type { PageLoader, PageModule } from '../page';
import type { RoutePath } from '../router';
import { SECTION_LABEL, SITE, entryFor } from '../site-map';

export function withSection(path: RoutePath, load: PageLoader): PageLoader {
  return async () => {
    const inner = await load();
    const module: PageModule = {
      mount(container, ctx) {
        const entry = entryFor(path);
        const section = entry?.section ?? 'docs';
        const layout = document.createElement('div');
        layout.className = 'section-layout';

        const aside = document.createElement('nav');
        aside.className = 'section-nav';
        aside.setAttribute('aria-label', SECTION_LABEL[section][ctx.lang]);
        const head = document.createElement('p');
        head.className = 'section-nav-head';
        head.textContent = SECTION_LABEL[section][ctx.lang];
        const list = document.createElement('ul');
        for (const item of SITE) {
          if (item.section !== section) continue;
          const a = document.createElement('a');
          a.href = item.path;
          a.textContent = item.label[ctx.lang];
          if (item.path === path) a.setAttribute('aria-current', 'page');
          const li = document.createElement('li');
          li.append(a);
          list.append(li);
        }
        aside.append(head, list);

        const body = document.createElement('div');
        body.className = 'section-body';
        layout.append(aside, body);
        container.append(layout);

        return inner.mount(body, ctx);
      },
    };
    return module;
  };
}
