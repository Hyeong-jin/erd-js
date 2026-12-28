import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it } from 'vitest';

// AC-PLG-020 (c) (SPEC-PLUGIN-001 REQ-PLG-020, plan.md R2): VS Code 1.74 확장 호스트 설정(apps/vscode-common/src/build.ts
// HOST_TARGET = 'node16', format cjs, platform node)으로 묶은 싣기 스크립트가 같은 core.mjs를 파일 URL의 import()로 싣는다.
// 묶인 글에 `import(`가 남아야 한다(esbuild가 require로 바꾸면 ESM .mjs를 싣지 못함). 자식 Node에 표준 입력으로 준다(파일 쓰기 없음).
// 이 기기에 있는 판만 돈다: 지금 Node(22.20.0)와 nvm의 18.20.8. Node 16.14는 설치되어 있지 않아 progress.md §E.2에 미검증으로 적는다.

const entry = fileURLToPath(new URL('./fixtures/cjs-host/loader-entry.ts', import.meta.url));
const folder = fileURLToPath(new URL('./fixtures/local-ok', import.meta.url));
const NODE18 = `${homedir()}/.nvm/versions/node/v18.20.8/bin/node`;

const nodes = [process.execPath, ...(existsSync(NODE18) ? [NODE18] : [])];

let bundle = '';

beforeAll(async () => {
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    target: 'node16',
    logLevel: 'silent',
  });
  bundle = result.outputFiles[0]?.text ?? '';
});

describe('CJS 확장 호스트 모양 싣기 — AC-PLG-020 (c)', () => {
  it('묶인 글에 import( 가 남아 있고 require로 바뀌지 않았다', () => {
    expect(bundle.length).toBeGreaterThan(0);
    expect(bundle).toContain('import(');
    expect(bundle).not.toMatch(/require\(\s*\(0, import_node_url\.pathToFileURL\)/);
  });

  for (const node of nodes) {
    const version = spawnSync(node, ['--version'], { encoding: 'utf8' }).stdout.trim();
    it(`Node ${version}에서 실행 출력이 contribute ok, 종료 0`, () => {
      const run = spawnSync(node, ['-', folder], { input: bundle, encoding: 'utf8' });
      expect(run.stderr).toBe('');
      expect(run.stdout).toBe('contribute ok\n');
      expect(run.status).toBe(0);
    });
  }
});
