// 제3자 소프트웨어 고지문 시험. 번들 입력 경로에서 node_modules 패키지를 찾는 규칙, 라이선스 파일 고르기, 고지문 모양을 본다.
import { describe, expect, it } from 'vitest';
import { licenseFileName, noticesText, thirdPartyPackageDirs } from '../src/notices.ts';

describe('thirdPartyPackageDirs', () => {
  it('finds the package folder after the last node_modules/ in pnpm and flat layouts', () => {
    expect(
      thirdPartyPackageDirs([
        'node_modules/.pnpm/js-yaml@5.5.0/node_modules/js-yaml/dist/js-yaml.mjs',
        'node_modules/.pnpm/js-yaml@5.5.0/node_modules/js-yaml/dist/other.mjs',
        'packages/core/node_modules/tiny/index.js',
      ]),
    ).toEqual([
      'node_modules/.pnpm/js-yaml@5.5.0/node_modules/js-yaml',
      'packages/core/node_modules/tiny',
    ]);
  });

  it('keeps both segments of a scoped package name', () => {
    expect(
      thirdPartyPackageDirs(['node_modules/.pnpm/@a+b@1.0.0/node_modules/@a/b/lib/index.js']),
    ).toEqual(['node_modules/.pnpm/@a+b@1.0.0/node_modules/@a/b']);
  });

  it('drops repository sources, esbuild virtual inputs and malformed paths', () => {
    expect(
      thirdPartyPackageDirs([
        'packages/core/src/index.ts',
        'apps/vscode-extension/src/webview/main.ts',
        '<define:__ERD_DEV__>',
        'my_node_modules/x/index.js',
        'node_modules/.bin/tool',
        'node_modules/@scope',
        'node_modules/',
      ]),
    ).toEqual([]);
  });

  it('accepts Windows separators', () => {
    expect(thirdPartyPackageDirs(['node_modules\\js-yaml\\index.js'])).toEqual([
      'node_modules/js-yaml',
    ]);
  });
});

describe('licenseFileName', () => {
  it('picks a license file in the usual spellings', () => {
    expect(licenseFileName(['README.md', 'LICENSE', 'package.json'])).toBe('LICENSE');
    expect(licenseFileName(['license.md'])).toBe('license.md');
    expect(licenseFileName(['LICENCE.txt'])).toBe('LICENCE.txt');
    expect(licenseFileName(['LICENSE-MIT', 'LICENSE-APACHE'])).toBe('LICENSE-APACHE');
    expect(licenseFileName(['COPYING'])).toBe('COPYING');
  });

  it('returns null when the package has no license file', () => {
    expect(licenseFileName(['README.md', 'licenses.json.bak2', 'dist'])).toBe(null);
    expect(licenseFileName([])).toBe(null);
  });
});

describe('noticesText', () => {
  it('lists every package and reproduces each license text in name order', () => {
    const text = noticesText('erd-js-vscode', [
      { name: 'zeta', version: '2.0.0', license: 'ISC', text: 'ISC text\n\n' },
      { name: 'js-yaml', version: '5.5.0', license: 'MIT', text: '(The MIT License)\nCopyright' },
    ]);
    expect(
      text.startsWith('erd-js-vscode - 제3자 소프트웨어 고지 / Third-party software notices\n'),
    ).toBe(true);
    expect(text).toContain('- js-yaml 5.5.0 (MIT)\n- zeta 2.0.0 (ISC)\n');
    expect(text.indexOf('(The MIT License)')).toBeLessThan(text.indexOf('ISC text'));
    expect(text).toContain(`${'-'.repeat(80)}\n(The MIT License)\nCopyright\n`);
    expect(text).toContain('LICENSE.txt');
    expect(text.endsWith('ISC text\n')).toBe(true);
  });
});
