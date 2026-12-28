// 알 수 없는 경로의 404 페이지. 정적 호스팅의 SPA 대체 응답(index.html)이 이 페이지를 그린다.
import { createPageHead } from '../components/page-head';
import type { PageModule } from '../page';

const notFound: PageModule = {
  mount(container, { t }) {
    const home = document.createElement('a');
    home.href = '/';
    home.className = 'text-link';
    home.textContent = t('notFound.homeLink');
    const p = document.createElement('p');
    p.append(home);
    container.append(
      createPageHead({ title: t('notFound.title'), description: t('notFound.description') }),
      p,
    );
    return () => undefined;
  },
};

export default notFound;
