// @erd-js/cli 빌드 결과물 검사 (SPEC-CLI-001 M2, REQ-CLI-023, AC-CLI-010). 실행: pnpm --filter @erd-js/cli test:node (루트: pnpm test:node)
// 빌드한 실행 파일 dist/cli.js를 자식 프로세스로 띄운다(셸 없음). 검사마다 `ok` 또는 `FAIL` 한 줄을 쓰고, 하나라도 실패하면 종료 1.
// 실행 권한 검사와 shebang으로 직접 띄우기는 POSIX에서만 한다(Windows는 npm이 bin 감싸기를 만든다, plan.md §B R17).
import { spawnSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const cli = `${root}dist/cli.js`;
const fixtures = `${root}test/fixtures/`;
const posix = process.platform !== 'win32';

const failures = [];
const check = (ok, message) => {
  if (ok) console.log(`ok   ${message}`);
  else {
    failures.push(message);
    console.log(`FAIL ${message}`);
  }
};
const erd = (args, direct = false) => {
  const result = direct
    ? spawnSync(cli, args, { encoding: 'utf8' })
    : spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
};

const pkg = JSON.parse(readFileSync(`${root}package.json`, 'utf8'));
const firstLine = readFileSync(cli, 'utf8').split('\n')[0];
check(
  firstLine === '#!/usr/bin/env node',
  `dist/cli.js first line is ${JSON.stringify(firstLine)}`,
);
if (posix) {
  const mode = statSync(cli).mode;
  check((mode & 0o111) !== 0, `dist/cli.js is executable (mode ${(mode & 0o777).toString(8)})`);
  const direct = erd(['--version'], true);
  check(
    direct.code === 0 && direct.stdout === `${pkg.version}\n`,
    'dist/cli.js runs through its shebang',
  );
} else {
  check(true, 'executable bit and shebang run skipped (not POSIX)');
}
check(pkg.bin?.erd === './dist/cli.js', `package.json bin.erd is ${JSON.stringify(pkg.bin?.erd)}`);
check(
  pkg.engines?.node === '>=20.19.0',
  `package.json engines.node is ${JSON.stringify(pkg.engines?.node)}`,
);
check(
  pkg.dependencies?.['@erd-js/core'] !== undefined,
  'package.json dependencies has @erd-js/core',
);

const version = erd(['--version']);
check(
  version.code === 0 && version.stdout === `${pkg.version}\n`,
  `erd --version prints ${pkg.version}`,
);

const clean = erd(['check', `${fixtures}clean.erd`]);
check(clean.code === 0, `erd check fixtures/clean.erd exits 0 (got ${clean.code})`);

const broken = erd(['check', `${fixtures}i2-unique-index.erd`]);
check(
  broken.code === 2 && broken.stdout.includes('ERD20'),
  `erd check fixtures/i2-unique-index.erd exits 2 with ERD20 (got ${broken.code})`,
);

const json = erd(['check', '--json', `${fixtures}clean.erd`]);
let version1;
try {
  version1 = JSON.parse(json.stdout).version === 1;
} catch {
  version1 = false;
}
check(
  json.code === 0 && version1,
  'erd check --json fixtures/clean.erd prints JSON with version 1',
);

const missing = erd(['check', 'missing.erd']);
check(missing.code === 3, `erd check missing.erd exits 3 (got ${missing.code})`);

if (failures.length > 0) {
  for (const f of failures) console.error(`node-smoke: ${f}`);
  process.exitCode = 1;
} else {
  console.log('node-smoke: @erd-js/cli ok');
}
