// 린트 경계 시험 (SPEC-VSCODE-001 AC-VSC-024, design.md §1.4 규칙).
// 저장소 eslint.config.js를 ESLint Node API로 불러 메모리 안의 코드 조각을 검사한다(파일을 만들지 않는다).
// src/logic/**와 src/webview/**에서 vscode를 import하면 no-restricted-imports 오류가 나고, src/host/**에서는 나지 않아야 한다.
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });

async function restrictedImportMessages(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  if (result === undefined) throw new Error(`no lint result for ${filePath}`);
  return result.messages
    .filter((m) => m.ruleId === 'no-restricted-imports')
    .map((m) => `${m.severity}:${m.message}`);
}

describe('vscode import boundary (AC-VSC-024)', () => {
  const valueImport = "import * as vscode from 'vscode';\nexport const x = vscode;\n";
  const typeImport = "import type { Uri } from 'vscode';\nexport type U = Uri;\n";

  it.each([
    'apps/vscode-extension/src/logic/probe.ts',
    'apps/vscode-extension/src/logic/nested/probe.ts',
    'apps/vscode-extension/src/webview/probe.ts',
    // 마크다운 미리보기 스크립트는 erd-js-markdown 확장으로 옮겼다(apps/vscode-markdown/test/lint-boundary.test.ts)
  ])(
    'fails lint for a vscode import in %s',
    async (filePath) => {
      const messages = await restrictedImportMessages(valueImport, filePath);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatch(/^2:.*vscode/);
    },
    30_000,
  );

  it('fails lint for a type-only vscode import in src/logic', async () => {
    const messages = await restrictedImportMessages(
      typeImport,
      'apps/vscode-extension/src/logic/probe.ts',
    );
    expect(messages).toHaveLength(1);
  }, 30_000);

  it('allows a vscode import in the host glue (src/host)', async () => {
    const messages = await restrictedImportMessages(
      valueImport,
      'apps/vscode-extension/src/host/probe.ts',
    );
    expect(messages).toEqual([]);
  }, 30_000);
});
