// 확장 팩 .vsix 파일 목록 검사. 로컬 CI와 GitHub vscode-extension 작업이 부른다.
//
// 사용: node scripts/check-vsix.mjs [.vsix 경로]
//   경로가 없으면 `vsce package`가 패키지 폴더에 만드는 `<name>-<version>.vsix`를 본다.
// 팩에는 코드가 없다: 공통 항목(package.json, README, LICENSE, 아이콘)만 들어야 하고 그 밖의 항목이 있으면 종료 코드 1로 끝난다.
// 비교 규칙과 공통 항목은 @erd-js/vscode-common/vsix-check에 있고 단위 시험한다(apps/vscode-common/test/vsix-check.test.ts).
import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVsixCheck, vsixFileList } from '@erd-js/vscode-common/vsix-check';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const path = process.argv[2] ?? join(root, `${manifest.name}-${manifest.version}.vsix`);

if (!(await runVsixCheck(relative(process.cwd(), path) || path, vsixFileList({})))) process.exit(1);
