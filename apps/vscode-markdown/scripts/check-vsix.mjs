// .vsix 파일 목록 검사 (SPEC-MDVIEW-001 AC-MDV-022, apps/vscode-extension/scripts/check-vsix.mjs와 같은 방식).
// 로컬 CI와 GitHub vscode-extension 작업이 부른다.
//
// 사용: node scripts/check-vsix.mjs [.vsix 경로]
//   경로가 없으면 `vsce package`가 패키지 폴더에 만드는 `<name>-<version>.vsix`를 본다.
// 항목 목록과 크기를 출력하고, 허용 목록 밖 항목이나 없는 필수 항목이 있으면 종료 코드 1로 끝난다.
// 허용 목록은 src/logic/vsix-files.ts, 비교 규칙은 @erd-js/vscode-common/vsix-check에 있고 각각 단위 시험한다.
import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVsixCheck } from '@erd-js/vscode-common/vsix-check';
import { VSIX_FILES } from '../src/logic/vsix-files.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
const path = process.argv[2] ?? join(root, `${manifest.name}-${manifest.version}.vsix`);

if (!(await runVsixCheck(relative(process.cwd(), path) || path, VSIX_FILES))) process.exit(1);
