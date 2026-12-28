// 스모크 시험 설정 (SPEC-VSCODE-001 design.md §7.2, @vscode/test-cli).
// 고정한 VS Code 안정판 하나를 .vscode-test/에 내려받아 이 확장을 개발 모드로 띄우고 out/smoke/*.test.js(scripts/build.mjs --smoke)를
// mocha(tdd)로 돌린다. 리눅스 CI에서는 xvfb-run -a를 앞에 붙인다. 두 번째 구성은 GPU를 끈 환경의 WebGL2 관찰(스파이크 M1-1)이다.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@vscode/test-cli';

/** 스모크 시험이 쓰는 VS Code 버전(2026-11-11 안정판). CI 캐시 키와 같은 값을 쓴다 */
const VSCODE_VERSION = '1.146.0';
// 기본 사용자 데이터 폴더(.vscode-test/user-data)의 IPC 소켓 경로가 길면(유닉스 소켓 103자 상한) VS Code가 뜨지 않는다.
// 저장소가 깊은 곳에 있으면 홈 폴더 아래 짧은 경로를 쓴다
const defaultUserData = join(
  fileURLToPath(new URL('.', import.meta.url)),
  '.vscode-test/user-data',
);
const userDataArgs =
  `${defaultUserData}/1.146-main.sock`.length > 103
    ? [`--user-data-dir=${join(homedir(), '.erd-js-vscode-test')}`]
    : [];
// 리눅스 CI에는 GPU가 없어 WebGL2를 만들지 못한다. 소프트웨어로 그리게 한다(packages/core/playwright.config.ts와 같은 값)
const softwareGl =
  process.platform === 'linux'
    ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist']
    : [];
const launchArgs = [
  '--disable-extensions',
  '--skip-welcome',
  '--skip-release-notes',
  ...userDataArgs,
];

export default defineConfig([
  {
    label: 'smoke',
    files: 'out/smoke/**/*.test.js',
    version: VSCODE_VERSION,
    workspaceFolder: './smoke/fixtures',
    launchArgs: [...launchArgs, ...softwareGl],
    env: { ERD_SMOKE_GPU: 'default' },
    mocha: { ui: 'tdd', timeout: 60_000 },
  },
  {
    label: 'disable-gpu',
    files: 'out/smoke/spike.test.js',
    version: VSCODE_VERSION,
    workspaceFolder: './smoke/fixtures',
    launchArgs: [...launchArgs, '--disable-gpu'],
    env: { ERD_SMOKE_GPU: 'disabled' },
    mocha: { ui: 'tdd', timeout: 60_000 },
  },
]);
