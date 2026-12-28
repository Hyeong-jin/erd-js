// 쇼케이스 진입점: 다국어 → 레이아웃 → 페이지 자리 → 라우터 순으로 잇는다.
import './styles.css';
import { createI18n, type LangStore } from './i18n/i18n';
import { createLayout } from './layout';
import type { PageContext } from './page';
import { focusHashTarget, focusPageStart } from './page-focus';
import { createPageHost } from './page-host';
import { startRouter } from './router';
import { NOT_FOUND, routeFor } from './routes';

/** localStorage 접근 자체가 예외를 던지는 환경(차단된 사이트 데이터)에서는 저장 없이 동작한다 */
function safeLocalStorage(): LangStore | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

const root = document.getElementById('app');
if (!root) throw new Error('#app element is missing from index.html');

// 지금 언어의 문구 파일이 온 뒤에 레이아웃을 그린다: 첫 화면에 문구 키가 보이는 순간이 없다(design.md §9 개정 L1, M4 F-07)
const i18n = await createI18n({ store: safeLocalStorage(), navigatorLanguage: navigator.language });
const layout = createLayout(root, {
  // 다른 언어 문구 파일을 불러온 뒤 바꾼다. 불러오지 못하면 지금 언어 그대로 둔다
  onSelectLanguage: (lang) => {
    i18n.setLang(lang).catch((error: unknown) => console.error(error));
  },
});

// router는 아래에서 만든다. 이 함수는 첫 render(라우터 생성 뒤)부터 불리므로 그때는 이미 값이 있다
const context = (): PageContext => ({
  lang: i18n.lang,
  t: i18n.t,
  navigate: (path) => router.navigate(path),
});
const host = createPageHost(layout.main, context);

const updateTitle = (pathname: string): void => {
  const label = routeFor(pathname)?.label ?? NOT_FOUND.label;
  const siteName = i18n.t('site.name');
  document.title = pathname === '/' ? siteName : `${label[i18n.lang]} | ${siteName}`;
};

const render = (pathname: string): Promise<void> => {
  const route = routeFor(pathname);
  layout.setActive(route?.section ?? null);
  updateTitle(pathname);
  return host.show(route?.load ?? NOT_FOUND.load).catch((error: unknown) => {
    // 페이지 청크를 내려받지 못한 경우(배포 직후 옛 청크 등). 사이트의 나머지는 계속 동작한다
    console.error(error);
  });
};

const router = startRouter({
  window,
  onNavigate: (pathname) => {
    void render(pathname).then(() => {
      if (focusHashTarget(layout.main, window.location.hash)) return;
      window.scrollTo(0, 0);
      // 새 페이지 제목(h1)으로 초점을 옮겨 화면 낭독기가 페이지 이름부터 읽게 한다. 제목이 없으면 본문
      focusPageStart(layout.main);
    });
  },
});

// 언어가 바뀌면 레이아웃 문구를 바꾸고 지금 페이지를 정리한 뒤 새 언어로 다시 마운트한다(page.ts 계약)
i18n.subscribe((lang) => {
  layout.applyLanguage(lang, i18n.t);
  updateTitle(router.current());
  host.remount();
});

layout.applyLanguage(i18n.lang, i18n.t);
void render(router.current()).then(() => focusHashTarget(layout.main, window.location.hash));
