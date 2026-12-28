#!/usr/bin/env node
// erd 실행 진입점(SPEC-CLI-001 design.md §1.2). 인자를 run에 넘기고 그 종료 코드를 둔다. 얇게 둔다(plan.md §B R8).
import { renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { run } from './run.js';

// @MX:WARN: [AUTO] 사용자 파일을 바꾸는 유일한 곳(SPEC-LAYOUT-001 design.md §8.2, erd layout --write).
// @MX:REASON: 같은 디렉터리 임시 파일에 다 쓴 뒤 이름을 바꿔야 중간에 실패해도 원래 파일이 반쯤 쓰인 채 남지 않는다.
// 실패하면 임시 파일을 지우고 오류를 다시 던진다(호출자가 종료 3). 다른 디렉터리에 임시 파일을 두면 이름 바꾸기가 장치를 넘어 실패한다.
function writeFileReplacing(path: string, text: string): void {
  const tmp = join(dirname(path), `.${basename(path)}.${process.pid}.erd-tmp`);
  const mode = statSync(path).mode & 0o777;
  try {
    writeFileSync(tmp, text, { encoding: 'utf8', flag: 'wx', mode });
    renameSync(tmp, path);
  } catch (error) {
    try {
      rmSync(tmp, { force: true });
    } catch {
      // 지우기 실패보다 처음 오류가 더 쓸모 있다
    }
    throw error;
  }
}

process.exitCode = run(process.argv.slice(2), {
  stdout: (text) => process.stdout.write(text),
  stderr: (text) => process.stderr.write(text),
  writeFile: writeFileReplacing,
});
