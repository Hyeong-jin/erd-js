// ChatGPT 연결 확장 빌드: src/host/extension.ts → dist/extension.js(CJS 하나, vscode만 외부).
// 설정은 @erd-js/vscode-common/build가 다른 확장과 같게 둔다. 아직 배포하지 않으므로 .vsix는 만들지 않는다
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hostBundle, writeThirdPartyNotices } from '@erd-js/vscode-common/build';

const root = fileURLToPath(new URL('..', import.meta.url));
const ctx = {
  label: 'erd-js-chatgpt',
  root,
  repoRoot: fileURLToPath(new URL('../../..', import.meta.url)),
  tsconfig: join(root, 'tsconfig.json'),
  define: { __ERD_DEV__: 'false' },
  minify: true,
};
await rm(join(root, 'dist'), { recursive: true, force: true });
const inputs = await hostBundle(ctx, {
  entry: 'src/host/extension.ts',
  outfile: join(root, 'dist/extension.js'),
});
const notices = await writeThirdPartyNotices(ctx, inputs, join(root, 'dist/ThirdPartyNotices.txt'));
console.log(
  `erd-js-chatgpt: built dist/extension.js (third-party ${notices.length === 0 ? 'none' : notices.join(' ')})`,
);
