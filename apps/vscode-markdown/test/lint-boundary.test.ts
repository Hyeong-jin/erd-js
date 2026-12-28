// 린트 경계 시험 (SPEC-VSCODE-001 AC-VSC-024와 같은 규칙, SPEC-MDVIEW-001 AC-MDV-021, design.md §1.2).
// 저장소 eslint.config.js를 ESLint Node API로 불러 메모리 안의 코드 조각을 검사한다(파일을 만들지 않는다).
// 논리 모듈(src/logic/**)과 미리보기 스크립트(src/preview/**)에서 vscode를 import하면 no-restricted-imports 오류가 나고,
// 확장 진입점(src/host/**)에서는 나지 않아야 한다.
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

describe('vscode import boundary (AC-VSC-024, AC-MDV-021)', () => {
  const valueImport = "import * as vscode from 'vscode';\nexport const x = vscode;\n";
  const typeImport = "import type { Uri } from 'vscode';\nexport type U = Uri;\n";

  it.each([
    'apps/vscode-markdown/src/logic/probe.ts',
    'apps/vscode-markdown/src/logic/nested/probe.ts',
    'apps/vscode-markdown/src/preview/probe.ts',
  ])(
    'fails lint for a vscode import in %s',
    async (filePath) => {
      const messages = await restrictedImportMessages(valueImport, filePath);
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatch(/^2:.*vscode/);
    },
    30_000,
  );

  it('fails lint for a type-only vscode import in src/preview', async () => {
    const messages = await restrictedImportMessages(
      typeImport,
      'apps/vscode-markdown/src/preview/probe.ts',
    );
    expect(messages).toHaveLength(1);
  }, 30_000);

  it('allows a vscode import in the host glue (src/host)', async () => {
    const messages = await restrictedImportMessages(
      valueImport,
      'apps/vscode-markdown/src/host/probe.ts',
    );
    expect(messages).toEqual([]);
  }, 30_000);
});
