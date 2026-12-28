// SPEC-CLI-001 특성 고정 파일 생성기 (design.md §7, AC-CLI-001·007).
//
// 바꾸기 전 파서(core 소스가 origin/main과 같은 트리의 빌드 결과 dist)로 다음을 erd-diagnostics.pinned.json에 남긴다.
// - corpus·coverage: 사례 id마다 { issues: [[줄, 열, 메시지], …], findings: [검사 결과 코드, …] }
// - clean: 이슈가 없는 묶음 사례마다 parseErd 결과(JSON.stringify)와 직렬화 글의 sha256
// - random: randomSchema(i)(i = 0~199)의 직렬화 글을 다시 읽은 결과와 다시 쓴 글의 sha256
// M1의 특성 커밋에서 한 번만 돌린다. 그 뒤 M1 동안 고정 파일은 고치지 않는다.
//
// 실행(저장소 루트, Node 22.18+ — 사례 파일과 무작위 생성기는 TypeScript라 타입만 지우고 읽는다):
//   pnpm --filter @erd-js/core build
//   node packages/core/test/formats/pin-diagnostics.mjs
//   pnpm exec prettier --write packages/core/test/formats/erd-diagnostics.pinned.json
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { erdAdapter, loadSchema, parseErd, serializeErd } from '../../dist/index.js';
import { corpus, coverageCases } from './erd-diagnostics.cases.ts';
import { randomSchema } from '../support/random-schema.ts';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

function pin(cases) {
  const out = {};
  for (const c of cases) {
    const { errors } = parseErd(c.input);
    out[c.id] = {
      issues: errors.map((e) => [e.line, e.column, e.message]),
      findings: loadSchema(c.input, erdAdapter).findings.map((f) => f.code),
    };
  }
  return out;
}

function digest(text) {
  const result = parseErd(text);
  return { result: sha256(JSON.stringify(result)), text: sha256(serializeErd(result.schema)) };
}

const clean = {};
for (const c of corpus) if (parseErd(c.input).errors.length === 0) clean[c.id] = digest(c.input);

const random = [];
for (let i = 0; i < 200; i++) random.push(digest(serializeErd(randomSchema(i))));

const pinned = {
  note: 'SPEC-CLI-001 특성 커밋에서 바꾸기 전 파서로 만든 값. M1 동안 고치지 않는다(pin-diagnostics.mjs).',
  corpus: pin(corpus),
  coverage: pin(coverageCases),
  clean,
  random,
};
const path = new URL('./erd-diagnostics.pinned.json', import.meta.url);
writeFileSync(path, `${JSON.stringify(pinned, null, 2)}\n`);
console.log(
  `pinned corpus=${corpus.length} coverage=${coverageCases.length} clean=${Object.keys(clean).length} random=${random.length}`,
);
