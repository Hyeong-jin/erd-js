// AC-AG2-021 — 루트 README의 에이전트 블록(SPEC-AGENT-002 REQ-AG2-021, design.md §6.3).
// 첫 `## ` 제목 앞에 문법 요약·검사 명령(npx와 저장소 명령)이 있고, `.erd` 문법 안내가 SPEC 경로를 가리키지 않으며,
// 블록의 저장소 명령이 실제로 요약 첫 줄을 낸다. dist/cli.js는 test/global-setup.ts가 시험 전에 빌드한다.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const ROOT_README = readFileSync(`${ROOT}README.md`, 'utf8');
const CLI_README = readFileSync(`${ROOT}packages/cli/README.md`, 'utf8');
const SUMMARY_FIRST = readFileSync(`${ROOT}packages/cli/erd-syntax.txt`, 'utf8').split('\n')[0];

/** 첫 `## ` 제목 앞까지 */
const head = (text: string): string => {
  const at = text.search(/^## /m);
  return at < 0 ? text : text.slice(0, at);
};

describe('AC-AG2-021 README 에이전트 블록', () => {
  it('(1) 첫 ## 제목 앞에 erd syntax, erd check, npx @erd-js/cli, node packages/cli/dist/cli.js가 있다', () => {
    const top = head(ROOT_README);
    for (const piece of [
      'erd syntax',
      'erd check',
      'npx @erd-js/cli',
      'node packages/cli/dist/cli.js',
    ]) {
      expect(top, piece).toContain(piece);
    }
  });

  it('(2) 두 README 모두 저장소에 없는 내부 문서를 가리키지 않는다', () => {
    expect(`${ROOT_README}\n${CLI_README}`).not.toMatch(/\.moai\//);
  });

  it('(3) 저장소 명령 node packages/cli/dist/cli.js syntax는 요약 첫 줄을 내고 종료 0', () => {
    const result = spawnSync(process.execPath, ['packages/cli/dist/cli.js', 'syntax'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')[0]).toBe(SUMMARY_FIRST);
  });
});
