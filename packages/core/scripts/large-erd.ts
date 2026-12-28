// 큰 ERD 예제 파일을 만든다: 엔진 벤치마크 데이터(mixed, 고정 시드)의 앞 n개 테이블을 .erd로 쓴다.
// VS Code 확장 등에서 테이블이 많은 문서를 직접 열어 보는 용도다(저장소에는 넣지 않는다 — 1만 개 파일은 수 MB).
// 사용(packages/core에서): ../bench-data/node_modules/.bin/tsx scripts/large-erd.ts <출력 폴더>
//   large-1000.erd / large-5000.erd / large-10000.erd: 자동 배치 위치 포함(바로 그려짐)
//   large-1000-unplaced.erd: 위치 없음(열 때 엔진이 자동 배치)
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serializeErd } from '../src/formats/erd/serialize.js';
import type { Schema } from '../src/model/types.js';
import { BENCH_TABLE_COUNTS, benchSchemaWithPositions } from '../test/support/bench-schema.js';

const out = resolve(process.argv[2] ?? 'large-erd');
mkdirSync(out, { recursive: true });

const write = (name: string, schema: Schema): void => {
  const text = serializeErd(schema);
  writeFileSync(join(out, name), text);
  console.log(
    `${name}: ${schema.tables.length} tables, ${schema.relationships.length} relationships, ${(Buffer.byteLength(text) / 1024).toFixed(0)} KB`,
  );
};

for (const n of BENCH_TABLE_COUNTS) write(`large-${n}.erd`, benchSchemaWithPositions(n));
const placed = benchSchemaWithPositions(1_000);
write('large-1000-unplaced.erd', {
  ...placed,
  tables: placed.tables.map((table) => {
    const copy = { ...table };
    delete copy.position;
    return copy;
  }),
});
