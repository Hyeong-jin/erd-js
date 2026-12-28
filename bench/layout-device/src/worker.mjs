// 측정 워커 (Node worker_threads). 빌드한 JavaScript의 core 배치 진입점(layout.js)으로 배치 한 번을 실행하고 지표를 보낸다.
// TypeScript 로더 없이 도는 평범한 ESM이다. M2 키트는 워커 안에서 .ts를 불러오다 Windows·Node 20에서 실패했다(b1da499).
// workerData.coreDir = device.ts가 core 소스를 esbuild로 빌드한 디렉터리(layout.js, model.js).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import { countOverlaps, meanRelationshipLength } from './metrics.mjs';

const port = parentPort;
if (!port) throw new Error('worker.mjs must run inside worker_threads');

const load = (file) => import(pathToFileURL(join(workerData.coreDir, file)).href);
const { buildLayoutInput, baselineGridLayout, layoutSchema } = await load('layout.js');
const { parseJsonSchema } = await load('model.js');

const schema = parseJsonSchema(readFileSync(workerData.dataPath, 'utf8'));
port.postMessage({ type: 'parsed' });

// 제품 기본값 그대로(기본 예산, 추정 크기). 시간은 배치 함수가 직접 잰 값(입력 준비 시작부터 끝까지)이다.
const result = layoutSchema(schema);
const stages = { layer: 0, crossing: 0, coordinate: 0, grid: 0 };
const paths = { A: 0, B: 0, C: 0 };
let budgetExceeded = 0;
for (const component of result.components) {
  for (const key of Object.keys(stages)) stages[key] += component.stages[key];
  paths[component.path]++;
  if (component.reason === 'budgetExceeded') budgetExceeded++;
}

// 판정 지표는 배치와 따로 계산한다(입력 준비를 한 번 더 하지만 시간에는 넣지 않는다).
const input = buildLayoutInput(schema);
const grid = baselineGridLayout(input);
port.postMessage({
  type: 'result',
  totalMs: result.timings.total,
  prepareMs: result.timings.prepare,
  splitMs: result.timings.split,
  adjacencyMs: result.timings.adjacency,
  packMs: result.timings.pack,
  stages,
  paths,
  budgetExceeded,
  components: result.components.length,
  overlaps: countOverlaps(result.positions, input.width, input.height),
  lengthRatio:
    meanRelationshipLength(result.positions, input) / meanRelationshipLength(grid, input),
});
