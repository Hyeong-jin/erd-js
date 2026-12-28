// History API 기반 클라이언트 라우터 (SPEC-SITE-001 REQ-SITE-001). 라우터 라이브러리 없이 경로 일치와 링크 가로채기만 한다.

/**
 * 페이지 경로. 상위 메뉴 일곱(홈 포함)과 그 아래 하위 문서 경로다. 순서가 내비게이션·하위 목차 순서다.
 * 옛 경로는 ROUTE_ALIASES가 새 자리로 넘긴다.
 */
export const ROUTE_PATHS = [
  '/',
  '/playground',
  '/start',
  '/start/agents',
  '/formats',
  '/formats/ddl',
  '/formats/mermaid',
  '/integrations',
  '/integrations/markdown',
  '/integrations/cli',
  '/integrations/vscode',
  '/integrations/ai',
  '/performance',
  '/docs',
  '/docs/engine/viewport',
  '/docs/ui',
  '/docs/ui/layout',
  '/docs/editing',
  '/docs/shortcuts',
  '/docs/plugins',
  '/docs/changelog',
] as const;

/** 옛 경로 → 새 자리(해시 포함). 주소창은 새 자리로 바꾸되 뒤로 가기 항목을 늘리지 않는다 */
export const ROUTE_ALIASES: Readonly<Record<string, string>> = {
  '/engine-api': '/docs',
  '/built-in-ui': '/docs/ui',
  '/data-formats': '/formats',
  '/db-ddl': '/formats/ddl',
  '/react': '/integrations',
  '/markdown': '/integrations/markdown',
  '/table-editing': '/playground#table',
  '/column-style': '/playground#style',
  '/toolbar-search': '/playground#search',
  '/fit-view': '/docs/engine/viewport',
  '/ui-options': '/docs/ui/layout',
  '/relationships': '/playground#relationships',
  '/mermaid': '/formats/mermaid',
  '/cli': '/integrations/cli',
  '/vscode': '/integrations/vscode',
  '/ai-command': '/integrations/ai',
  '/plugins': '/docs/plugins',
  '/changes': '/docs/changelog',
};

export type RoutePath = (typeof ROUTE_PATHS)[number];

const ROUTE_SET: ReadonlySet<string> = new Set(ROUTE_PATHS);

/** 끝 슬래시를 떼고(루트 제외) 앞 슬래시를 붙인다. 진입 문서 경로(/index.html)는 홈으로 본다. */
export function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '/index.html') return '/';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** 옛 경로면 새 자리 주소(쿼리는 지키고, 해시는 주소에 해시가 없을 때만 새 자리 것을 쓴다). 아니면 null */
export function aliasTarget(pathname: string, search: string, hash: string): string | null {
  const target = ROUTE_ALIASES[normalizePath(pathname)];
  if (target === undefined) return null;
  const [path, aliasHash = ''] = target.split('#');
  return path + search + (hash || (aliasHash ? `#${aliasHash}` : ''));
}

/** 알려진 페이지면 그 경로, 아니면 null(404 페이지). 대소문자를 구분한다. */
export function matchRoute(pathname: string): RoutePath | null {
  const path = normalizePath(pathname);
  return ROUTE_SET.has(path) ? (path as RoutePath) : null;
}

/** 클릭 이벤트 가운데 판단에 쓰는 부분 */
export interface ClickLike {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly defaultPrevented: boolean;
}

/**
 * 이 클릭을 라우터가 처리해야 하면 이동할 경로(pathname+search+hash), 브라우저에 맡겨야 하면 null.
 * 보조 키·가운데 버튼 클릭(새 탭), 다른 출처, target이 있는 링크, download 링크는 브라우저가 처리한다.
 */
export function internalLinkTarget(
  event: ClickLike,
  anchor: HTMLAnchorElement | null,
  origin: string,
): string | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  if (!anchor || anchor.hasAttribute('download')) return null;
  const target = anchor.getAttribute('target');
  if (target && target !== '_self') return null;
  const url = new URL(anchor.href);
  if (url.origin !== origin) return null;
  return url.pathname + url.search + url.hash;
}

export interface Router {
  /** 지금 주소의 정규화된 경로 */
  current(): string;
  /** 다른 경로면 history 항목을 쌓고 onNavigate를 부른다 */
  navigate(path: string): void;
  stop(): void;
}

export interface RouterOptions {
  readonly window: Window;
  /** 경로가 바뀔 때마다(링크 클릭, navigate, 뒤로·앞으로) 정규화된 경로로 불린다. 시작 시에는 부르지 않는다. */
  readonly onNavigate: (pathname: string) => void;
}

export function startRouter({ window: win, onNavigate }: RouterOptions): Router {
  // 옛 경로로 들어오면 주소창을 새 자리로 바꾼다(뒤로 가기 항목을 늘리지 않는다)
  const redirectAlias = (): void => {
    const loc = win.location;
    const target = aliasTarget(loc.pathname, loc.search, loc.hash);
    if (target !== null) win.history.replaceState(win.history.state, '', target);
  };
  redirectAlias();

  // 지금 그려진 페이지의 경로. 주소창이 아니라 이 값과 비교해 다시 그릴지 정한다.
  let rendered = normalizePath(win.location.pathname);

  // 끝 슬래시 같은 표기 차이를 주소창에서도 맞춘다(뒤로 가기 항목을 늘리지 않는다)
  if (win.location.pathname !== rendered) {
    win.history.replaceState(
      win.history.state,
      '',
      rendered + win.location.search + win.location.hash,
    );
  }

  const navigate = (path: string): void => {
    let url = new URL(path, win.location.href);
    const alias = aliasTarget(url.pathname, url.search, url.hash);
    if (alias !== null) url = new URL(alias, win.location.href);
    const pathname = normalizePath(url.pathname);
    if (pathname === rendered) {
      // 같은 페이지 안 이동(해시만 다름)은 다시 그리지 않는다
      if (url.hash !== win.location.hash) win.location.hash = url.hash;
      return;
    }
    win.history.pushState(null, '', pathname + url.search + url.hash);
    rendered = pathname;
    onNavigate(pathname);
  };

  const onClick = (event: MouseEvent): void => {
    const clicked = event.target instanceof Element ? event.target : null;
    const anchor = clicked?.closest('a') ?? null;
    const path = internalLinkTarget(event, anchor, win.location.origin);
    if (path === null) return;
    event.preventDefault();
    navigate(path);
  };

  const onPopState = (): void => {
    redirectAlias();
    const pathname = normalizePath(win.location.pathname);
    // 같은 페이지 안의 해시 이동도 popstate를 낸다. 페이지가 그대로면 다시 그리지 않는다
    if (pathname === rendered) return;
    rendered = pathname;
    onNavigate(pathname);
  };

  win.document.addEventListener('click', onClick);
  win.addEventListener('popstate', onPopState);

  return {
    current: () => rendered,
    navigate,
    stop() {
      win.document.removeEventListener('click', onClick);
      win.removeEventListener('popstate', onPopState);
    },
  };
}
