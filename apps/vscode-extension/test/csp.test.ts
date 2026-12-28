// @vitest-environment happy-dom
// CSP와 HTML 틀 시험 (SPEC-VSCODE-001 AC-VSC-014, REQ-VSC-014, design.md §4.1).
// HTML은 happy-dom DOMParser로 읽어 meta CSP·script 요소를 문서 구조로 확인한다(정규식 대신).
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy, webviewHtml } from '../src/logic/csp.ts';
import { editorRegistrationOptions, panelWebviewOptions } from '../src/logic/host-sync.ts';

const SIX_DIRECTIVES = [
  "default-src 'none'",
  "script-src 'nonce-N0nce'",
  "style-src vscode-resource: 'unsafe-inline'",
  'img-src vscode-resource: data:',
  'font-src vscode-resource: data:',
  'worker-src blob:',
];

const SCRIPT_URI = 'vscode-resource:/ext/dist/webview.js';

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, 'text/html');
}

function cspOf(doc: Document): string[] {
  const meta = doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]');
  expect(meta).toHaveLength(1);
  return (meta[0]?.getAttribute('content') ?? '')
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive !== '');
}

describe('content security policy (AC-VSC-014, design.md §4.1)', () => {
  it('is exactly the six design directives for the given nonce and resource origin', () => {
    expect(
      contentSecurityPolicy('N0nce', 'vscode-resource:')
        .split(';')
        .map((d) => d.trim()),
    ).toEqual(SIX_DIRECTIVES);
  });

  it('puts exactly those six directives into the HTML meta tag', () => {
    const doc = parse(
      webviewHtml({ nonce: 'N0nce', cspSource: 'vscode-resource:', scriptUri: SCRIPT_URI }),
    );
    expect(cspOf(doc)).toEqual(SIX_DIRECTIVES);
  });

  it('gives every script the nonce and has no inline script (no script without src)', () => {
    const doc = parse(
      webviewHtml({ nonce: 'N0nce', cspSource: 'vscode-resource:', scriptUri: SCRIPT_URI }),
    );
    const scripts = [...doc.querySelectorAll('script')];
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.map((s) => s.getAttribute('nonce'))).toEqual(scripts.map(() => 'N0nce'));
    expect(scripts.filter((s) => !s.hasAttribute('src'))).toHaveLength(0);
    expect(scripts.map((s) => s.getAttribute('src'))).toEqual([SCRIPT_URI]);
    expect(doc.getElementById('erd')).not.toBe(null);
  });

  it('carries a different nonce when built with a different nonce', () => {
    const a = webviewHtml({ nonce: 'AAAA', cspSource: 'vscode-resource:', scriptUri: SCRIPT_URI });
    const b = webviewHtml({ nonce: 'BBBB', cspSource: 'vscode-resource:', scriptUri: SCRIPT_URI });
    expect(a).not.toBe(b);
    expect(cspOf(parse(a))).toContain("script-src 'nonce-AAAA'");
    expect(cspOf(parse(b))).toContain("script-src 'nonce-BBBB'");
    expect(parse(b).querySelector('script')?.getAttribute('nonce')).toBe('BBBB');
  });

  it('escapes attribute values so a hostile resource address cannot add markup or scripts', () => {
    const hostile = 'x"><script>alert(1)</script><a href="';
    const doc = parse(webviewHtml({ nonce: 'N0nce', cspSource: hostile, scriptUri: hostile }));
    const scripts = [...doc.querySelectorAll('script')];
    expect(scripts).toHaveLength(1);
    expect(scripts[0]?.getAttribute('src')).toBe(hostile);
    expect(doc.querySelectorAll('a')).toHaveLength(0);
    expect(doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')).toHaveLength(1);
  });
});

// M5b 합성 입력 점검에서 찾은 결함: #erd가 position:absolute라 DOM에서 앞에 있는 내장 툴바·가져오기/내보내기 자리를 덮었다.
// 쇼케이스 계약(apps/showcase/src/styles.css .erd-canvas, test/styles-contract.test.ts)과 같이 일반 블록이어야 한다
describe('canvas host style (M5b toolbar stacking defect)', () => {
  function erdRule(html: string): string {
    const css = [...parse(html).querySelectorAll('style')]
      .map((s) => s.textContent ?? '')
      .join('\n');
    const match = /#erd\s*\{([^}]*)\}/.exec(css);
    expect(match).not.toBe(null);
    return (match?.[1] ?? '').replace(/\s+/g, '');
  }

  it('does not make #erd a positioned element and gives it the full root size', () => {
    const rule = erdRule(
      webviewHtml({ nonce: 'N0nce', cspSource: 'vscode-resource:', scriptUri: SCRIPT_URI }),
    );
    expect(rule).not.toMatch(/(^|;)position:/);
    expect(rule).not.toMatch(/(^|;)inset:/);
    expect(rule).not.toMatch(/(^|;)z-index:/);
    expect(rule.split(';').filter((d) => d !== '')).toEqual(
      expect.arrayContaining(['width:100%', 'height:100%']),
    );
  });
});

describe('panel webview options (AC-VSC-014 resource scope, design.md §4.1·§2.6)', () => {
  it('enables scripts and allows local resources only from the extension dist directory', () => {
    const dist = { path: '/ext/dist' };
    const options = panelWebviewOptions(dist);
    expect(options.enableScripts).toBe(true);
    expect(options.localResourceRoots).toEqual([dist]);
    expect(options.localResourceRoots[0]).toBe(dist);
    expect(Object.keys(options).sort()).toEqual(['enableScripts', 'localResourceRoots']);
    expect('retainContextWhenHidden' in editorRegistrationOptions().webviewOptions).toBe(false);
  });
});
