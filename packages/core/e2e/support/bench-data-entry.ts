// 시험 페이지가 받을 벤치마크 데이터 파일을 만든다. global-setup.ts가 esbuild로 Node용으로 묶어 실행한다.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BENCH_TABLE_COUNTS, benchSchemaWithPositions } from '../../test/support/bench-schema.js';

export function writeBenchSchemas(dir: string): string[] {
  return BENCH_TABLE_COUNTS.map((n) => {
    const file = join(dir, `schema-${n}.json`);
    writeFileSync(file, JSON.stringify(benchSchemaWithPositions(n)));
    return file;
  });
}
