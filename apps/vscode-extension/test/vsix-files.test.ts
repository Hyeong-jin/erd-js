// 이 확장 .vsix 허용 목록 시험 (SPEC-VSCODE-001 AC-VSC-025 (2), design.md §7.3). zip 읽기와 비교 규칙은
// @erd-js/vscode-common의 시험(apps/vscode-common/test/vsix-check.test.ts)이 본다. 마크다운 미리보기 스크립트는 더 들지 않는다.
import { checkVsixEntries } from '@erd-js/vscode-common/vsix-check';
import { describe, expect, it } from 'vitest';
import { VSIX_FILES } from '../src/logic/vsix-files.ts';

describe('erd-js-vscode .vsix allow list (AC-VSC-025 (2))', () => {
  it('allows exactly the manifest, readme, license, icon, both bundles and the notices', () => {
    expect([...VSIX_FILES.allowed].sort()).toEqual([
      '[Content_Types].xml',
      'extension.vsixmanifest',
      'extension/LICENSE.txt',
      'extension/dist/ThirdPartyNotices.txt',
      'extension/dist/extension.js',
      'extension/dist/webview.js',
      'extension/images/icon.png',
      'extension/package.json',
      'extension/readme.md',
    ]);
  });

  it('requires every extension/ entry, including the third-party notices for js-yaml', () => {
    expect([...VSIX_FILES.required].sort()).toEqual([
      'extension/LICENSE.txt',
      'extension/dist/ThirdPartyNotices.txt',
      'extension/dist/extension.js',
      'extension/dist/webview.js',
      'extension/images/icon.png',
      'extension/package.json',
      'extension/readme.md',
    ]);
  });

  it('rejects the markdown preview script and source files', () => {
    const result = checkVsixEntries(
      [...VSIX_FILES.allowed, 'extension/dist/preview.js', 'extension/src/logic/format.ts'],
      VSIX_FILES,
    );
    expect(result.unexpected).toEqual([
      'extension/dist/preview.js',
      'extension/src/logic/format.ts',
    ]);
  });
});
