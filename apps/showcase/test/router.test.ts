import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ROUTE_ALIASES,
  ROUTE_PATHS,
  aliasTarget,
  internalLinkTarget,
  matchRoute,
  normalizePath,
  startRouter,
  type Router,
} from '../src/router';
import { NOT_FOUND, ROUTES, routeFor } from '../src/routes';
import { SITE, TOP_NAV } from '../src/site-map';
import { LANGS } from '../src/i18n/i18n';
import { EXPECTED_ALIASES, EXPECTED_ROUTES } from './expected-routes';

const plainClick = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  defaultPrevented: false,
};

const anchor = (href: string, attrs: Record<string, string> = {}): HTMLAnchorElement => {
  const a = document.createElement('a');
  a.href = href;
  for (const [name, value] of Object.entries(attrs)) a.setAttribute(name, value);
  return a;
};

describe('route table', () => {
  it('lists every page in menu order', () => {
    expect(ROUTE_PATHS).toEqual(EXPECTED_ROUTES);
    expect(ROUTES.map((r) => r.path)).toEqual(EXPECTED_ROUTES);
  });

  it('gives every page a title in both languages and one place in the site map', () => {
    for (const route of ROUTES) {
      for (const lang of LANGS)
        expect(route.label[lang].trim(), `${lang} ${route.path}`).not.toBe('');
      expect(routeFor(`${route.path}/`)?.path).toBe(route.path);
    }
    expect(SITE.map((e) => e.path)).toEqual(EXPECTED_ROUTES);
    for (const lang of LANGS) expect(NOT_FOUND.label[lang].trim()).not.toBe('');
  });

  it('opens each top menu item at the first page of its section', () => {
    for (const item of TOP_NAV) {
      expect(SITE.find((e) => e.section === item.section)?.path).toBe(item.path);
    }
  });

  it('loads a page module for every route', async () => {
    for (const route of ROUTES)
      expect(typeof (await route.load()).mount, route.path).toBe('function');
  }, 60000);
});

describe('addresses from before the redesign', () => {
  it('all lead to a page that exists', () => {
    expect(ROUTE_ALIASES).toEqual(EXPECTED_ALIASES);
    for (const target of Object.values(ROUTE_ALIASES)) {
      expect(matchRoute(target.split('#')[0] as string), target).not.toBeNull();
    }
  });

  it('keep the query, and the hash of the address wins over the hash of the new place', () => {
    expect(aliasTarget('/plugins/', '?safe=1', '')).toBe('/docs/plugins?safe=1');
    expect(aliasTarget('/table-editing', '', '')).toBe('/playground#table');
    expect(aliasTarget('/table-editing', '', '#x')).toBe('/playground#x');
    expect(aliasTarget('/docs', '', '')).toBeNull();
  });
});

describe('normalizePath', () => {
  it('drops trailing slashes but keeps the root', () => {
    expect(normalizePath('/engine-api/')).toBe('/engine-api');
    expect(normalizePath('/engine-api///')).toBe('/engine-api');
    expect(normalizePath('/')).toBe('/');
    expect(normalizePath('///')).toBe('/');
  });

  it('treats an empty path as the root and adds a missing leading slash', () => {
    expect(normalizePath('')).toBe('/');
    expect(normalizePath('react')).toBe('/react');
  });

  it('serves the entry document path as the home page', () => {
    expect(normalizePath('/index.html')).toBe('/');
  });
});

describe('matchRoute', () => {
  it('matches every page path, with or without a trailing slash', () => {
    for (const path of ROUTE_PATHS) {
      expect(matchRoute(path)).toBe(path);
      expect(matchRoute(`${path}/`)).toBe(path);
    }
  });

  it('returns null for an unknown path so the 404 page renders', () => {
    expect(matchRoute('/nope')).toBeNull();
    expect(matchRoute('/engine-api/extra')).toBeNull();
    expect(matchRoute('/Engine-API')).toBeNull();
  });
});

describe('internalLinkTarget', () => {
  const origin = 'https://erd.gs-soft.app';

  it('returns the path for a plain same-origin link', () => {
    expect(internalLinkTarget(plainClick, anchor(`${origin}/react`), origin)).toBe('/react');
    expect(internalLinkTarget(plainClick, anchor(`${origin}/db-ddl?x=1#top`), origin)).toBe(
      '/db-ddl?x=1#top',
    );
  });

  it('leaves modified or non-primary clicks to the browser', () => {
    const link = anchor(`${origin}/react`);
    expect(internalLinkTarget({ ...plainClick, metaKey: true }, link, origin)).toBeNull();
    expect(internalLinkTarget({ ...plainClick, ctrlKey: true }, link, origin)).toBeNull();
    expect(internalLinkTarget({ ...plainClick, shiftKey: true }, link, origin)).toBeNull();
    expect(internalLinkTarget({ ...plainClick, altKey: true }, link, origin)).toBeNull();
    expect(internalLinkTarget({ ...plainClick, button: 1 }, link, origin)).toBeNull();
    expect(internalLinkTarget({ ...plainClick, defaultPrevented: true }, link, origin)).toBeNull();
  });

  it('leaves external, new-tab, download and missing links to the browser', () => {
    expect(internalLinkTarget(plainClick, null, origin)).toBeNull();
    expect(internalLinkTarget(plainClick, anchor('https://github.com/x'), origin)).toBeNull();
    expect(
      internalLinkTarget(plainClick, anchor(`${origin}/react`, { target: '_blank' }), origin),
    ).toBeNull();
    expect(
      internalLinkTarget(plainClick, anchor(`${origin}/react`, { download: '' }), origin),
    ).toBeNull();
  });
});

describe('startRouter (history glue)', () => {
  let router: Router | undefined;

  afterEach(() => {
    router?.stop();
    router = undefined;
    document.body.replaceChildren();
    window.history.replaceState(null, '', '/');
  });

  it('reports the current page and rewrites a trailing slash in the address bar', () => {
    window.history.replaceState(null, '', '/integrations/');
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    expect(router.current()).toBe('/integrations');
    expect(window.location.pathname).toBe('/integrations');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('navigate() pushes a history entry and notifies with the normalized path', () => {
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    const before = window.history.length;
    router.navigate('/integrations/markdown/');
    expect(window.location.pathname).toBe('/integrations/markdown');
    expect(window.history.length).toBe(before + 1);
    expect(onNavigate).toHaveBeenLastCalledWith('/integrations/markdown');
  });

  it('moves an old address to its new place at the start, in navigate(), and in popstate', () => {
    window.history.replaceState(null, '', '/cli');
    const onNavigate = vi.fn();
    const before = window.history.length;
    router = startRouter({ window, onNavigate });
    expect(router.current()).toBe('/integrations/cli');
    expect(window.location.pathname).toBe('/integrations/cli');
    // 뒤로 가기 항목을 늘리지 않는다
    expect(window.history.length).toBe(before);
    router.navigate('/relationships');
    expect(window.location.pathname + window.location.hash).toBe('/playground#relationships');
    expect(onNavigate).toHaveBeenLastCalledWith('/playground');
    window.history.pushState(null, '', '/changes');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(window.location.pathname).toBe('/docs/changelog');
    expect(onNavigate).toHaveBeenLastCalledWith('/docs/changelog');
  });

  it('navigate() to the current path does not push a duplicate entry', () => {
    window.history.replaceState(null, '', '/integrations');
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    const before = window.history.length;
    router.navigate('/integrations');
    expect(window.history.length).toBe(before);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('intercepts plain clicks on internal links', () => {
    // happy-dom은 클릭이 a 요소를 지나는 버블 단계에서(문서에 닿기 전) 주소를 먼저 바꾼다. 라우터는 주소가 아니라
    // 자기가 마지막으로 알린 경로와 비교하므로, 이 순서 차이와 무관하게 이동을 알려야 한다.
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    const link = anchor('/docs');
    const label = document.createElement('span');
    link.append(label);
    document.body.append(link);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    label.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onNavigate).toHaveBeenLastCalledWith('/docs');
  });

  it('does not intercept external links', () => {
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    const link = anchor('https://github.com/Hyeong-jin/erd-js', { target: '_blank' });
    document.body.append(link);
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('follows back/forward through popstate', () => {
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    window.history.pushState(null, '', '/formats/ddl');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onNavigate).toHaveBeenLastCalledWith('/formats/ddl');
  });

  it('a hash-only move on the same page updates the hash without re-rendering', () => {
    window.history.replaceState(null, '', '/integrations');
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    router.navigate('/integrations#controlled');
    expect(window.location.hash).toBe('#controlled');
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('popstate within the same page does not re-render', () => {
    window.history.replaceState(null, '', '/integrations');
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    window.history.pushState(null, '', '/integrations#x');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('stop() removes the listeners', () => {
    const onNavigate = vi.fn();
    router = startRouter({ window, onNavigate });
    router.stop();
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(onNavigate).not.toHaveBeenCalled();
  });
});
