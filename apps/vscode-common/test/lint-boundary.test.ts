// 린트 경계 시험 (SPEC-VSCODE-001 AC-VSC-024와 같은 규칙). 공용 모듈은 두 확장의 논리 모듈·브라우저 번들·빌드 스크립트가 함께
// 부르므로 vscode를 import하지 않는다. 저장소 eslint.config.js를 ESLint Node API로 불러 메모리 안의 코드 조각을 검사한다.
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const eslint = new ESLint({ cwd: repoRoot });

describe('vscode import boundary of the shared modules', () => {
  it.each([
    "import * as vscode from 'vscode';\nexport const x = vscode;\n",
    "import type { Uri } from 'vscode';\nexport type U = Uri;\n",
  ])(
    'fails lint for a vscode import in apps/vscode-common/src (%#)',
    async (code) => {
      const [result] = await eslint.lintText(code, {
        filePath: 'apps/vscode-common/src/probe.ts',
      });
      const messages = (result?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-imports');
      expect(messages).toHaveLength(1);
      expect(messages[0]?.severity).toBe(2);
    },
    30_000,
  );
});
