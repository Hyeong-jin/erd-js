// 시험 전 한 번: 자식 프로세스 시험(usage.test.ts)이 띄울 dist/cli.js를 지금 소스로 빌드한다.
// 오래된 빌드 결과를 시험하지 않도록 늘 다시 빌드한다(tsup 한 번, 셸 없이 node로 직접 띄운다).
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export default function setup(): void {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const require = createRequire(import.meta.url);
  const pkgPath = require.resolve('tsup/package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { bin: Record<string, string> };
  const bin = join(dirname(pkgPath), pkg.bin['tsup'] as string);
  execFileSync(process.execPath, [bin, '--silent'], { cwd: root, stdio: 'pipe' });
}
