// 스모크 시험 설정 (@vscode/test-cli, apps/vscode-extension/.vscode-test.mjs와 같은 방식).
// 고정한 VS Code 안정판 하나를 .vscode-test/에 내려받아 이 확장을 개발 모드로 띄우고 out/smoke/*.test.js(scripts/build.mjs --smoke)를
// mocha(tdd)로 돌린다. 리눅스 CI에서는 xvfb-run -a를 앞에 붙인다.
// --disable-extensions에서도 내장 마크다운 확장은 켜져 있고 기여한 markdown-it 플러그인을 거친다(SPEC-MDVIEW-001 스파이크 S6).
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

/** 스모크 시험이 쓰는 VS Code 버전(2026-11-11 안정판). ERD 편집기 스모크·CI 캐시 키와 같은 값을 쓴다 */
const VSCODE_VERSION = '1.146.0';
// 기본 사용자 데이터 폴더(.vscode-test/user-data)의 IPC 소켓 경로가 길면(유닉스 소켓 103자 상한) VS Code가 뜨지 않는다.
// 저장소가 깊은 곳에 있으면 홈 폴더 아래 짧은 경로를 쓴다(ERD 편집기 스모크와 다른 폴더)
const defaultUserData = join(
  fileURLToPath(new URL('.', import.meta.url)),
  '.vscode-test/user-data',
);
const userDataArgs =
  `${defaultUserData}/1.146-main.sock`.length > 103
    ? [`--user-data-dir=${join(homedir(), '.erd-js-markdown-test')}`]
    : [];

export default defineConfig([
  {
    label: 'smoke',
    files: 'out/smoke/**/*.test.js',
    version: VSCODE_VERSION,
    workspaceFolder: './smoke/fixtures',
    launchArgs: ['--disable-extensions', '--skip-welcome', '--skip-release-notes', ...userDataArgs],
    mocha: { ui: 'tdd', timeout: 60_000 },
  },
]);
