// 이 확장 .vsix 허용 목록 시험 (SPEC-MDVIEW-001 REQ-MDV-023, AC-MDV-022). zip 읽기와 비교 규칙은
// @erd-js/vscode-common의 시험(apps/vscode-common/test/vsix-check.test.ts)이 본다.
import { checkVsixEntries } from '@erd-js/vscode-common/vsix-check';
import { describe, expect, it } from 'vitest';
import { VSIX_FILES } from '../src/logic/vsix-files.ts';

describe('erd-js-markdown .vsix allow list', () => {
  it('allows the manifest, readme, license, icon, the host bundle, the preview script and optional notices', () => {
    expect([...VSIX_FILES.allowed].sort()).toEqual([
      '[Content_Types].xml',
      'extension.vsixmanifest',
      'extension/LICENSE.txt',
      'extension/dist/ThirdPartyNotices.txt',
      'extension/dist/extension.js',
      'extension/dist/preview.js',
      'extension/images/icon.png',
      'extension/package.json',
      'extension/readme.md',
    ]);
  });

  // AC-MDV-022: 미리보기 스크립트가 들어가야 하고, 빠지면 실패한다
  it('requires the preview script and fails without it', () => {
    expect(VSIX_FILES.required).toContain('extension/dist/preview.js');
    const result = checkVsixEntries(
      VSIX_FILES.allowed.filter((n) => n !== 'extension/dist/preview.js'),
      VSIX_FILES,
    );
    expect(result).toEqual({ unexpected: [], missing: ['extension/dist/preview.js'] });
  });

  it('does not require the notices and rejects the ERD editor webview bundle', () => {
    expect(VSIX_FILES.required).not.toContain('extension/dist/ThirdPartyNotices.txt');
    const result = checkVsixEntries(
      [...VSIX_FILES.required, 'extension/dist/webview.js'],
      VSIX_FILES,
    );
    expect(result).toEqual({ unexpected: ['extension/dist/webview.js'], missing: [] });
  });
});
