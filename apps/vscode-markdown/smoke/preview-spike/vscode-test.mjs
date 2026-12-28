// 스파이크 S6 스모크 설정 (SPEC-MDVIEW-001 plan.md §F M3 S6, R10). 기본 스모크 설정(.vscode-test.mjs)과 따로 둔다.
// 실행: apps/vscode-markdown에서 `node scripts/build-preview-spike.mjs && vscode-test --config smoke/preview-spike/vscode-test.mjs`
// (이 스파이크는 erd-js-vscode에서 마크다운 미리보기를 나눌 때 이 확장으로 함께 옮겼다)
// (내려받은 VS Code 사본은 현재 폴더의 .vscode-test/를 같이 쓴다). 확장 개발 경로는 스파이크 확장(out/preview-spike/)이다.
//   1. s6-disable-extensions: 기본 스모크와 같은 --disable-extensions에서 markdown.api.render와 기여 플러그인을 본다
//   2. s6-isolated: 그게 안 되면 쓸 대체안 — --disable-extensions 없이, 격리한 사용자·확장 폴더(설치 확장 0개)
// 사용자 데이터 폴더는 IPC 소켓 경로 상한(103자) 때문에 홈 아래 짧은 경로를 쓴다(.vscode-test.mjs와 같은 사정).
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

const VSCODE_VERSION = '1.146.0';
const app = fileURLToPath(new URL('../..', import.meta.url));
const scratch = join(homedir(), '.erd-js-preview-spike-s6');
const common = {
  // 절대 경로는 glob으로 펼치지 않으므로 이 파일 기준 상대 경로를 쓴다
  files: '../../out/preview-spike-smoke/*.test.js',
  version: VSCODE_VERSION,
  extensionDevelopmentPath: join(app, 'out/preview-spike'),
  mocha: { ui: 'tdd', timeout: 60_000 },
};

export default defineConfig([
  {
    ...common,
    label: 's6-disable-extensions',
    launchArgs: [
      '--disable-extensions',
      '--skip-welcome',
      '--skip-release-notes',
      `--user-data-dir=${join(scratch, 'ud-a')}`,
    ],
    env: { ERD_S6_LABEL: 's6-disable-extensions' },
  },
  {
    ...common,
    label: 's6-isolated',
    launchArgs: [
      '--skip-welcome',
      '--skip-release-notes',
      `--user-data-dir=${join(scratch, 'ud-b')}`,
      `--extensions-dir=${join(scratch, 'ext-b')}`,
    ],
    env: { ERD_S6_LABEL: 's6-isolated' },
  },
]);
