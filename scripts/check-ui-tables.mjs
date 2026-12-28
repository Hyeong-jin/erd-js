// 내장 UI 표 데이터 검사. scripts/ui-tables/의 JSON 세 개가 원본이고 손으로 고친다.
//   action-map.json       동작 대응표(U-행): UI 조작 하나와 그 조작이 부르는 엔진 공개 API. E2E(ui-action-map.spec.ts)가 읽는다
//   feature-surfaces.json 기능 표면표(F-행): 기능과 그 기능을 쓰는 자리. check-e2e-features.mjs가 읽는다
//   engine-api.json       엔진 공개 함수와 알림 이름의 닫힌 목록. public-api-closed-list.test.ts가 실제 에디터와 비교한다
//
// @MX:NOTE: [AUTO] 규칙 — (1) 행 ID가 U-01·F-01부터 빠짐없이 이어진다 (2) U-행의 함수는 닫힌 목록에 있다
// (3) execute 행에는 명령 이름이 있다 (4) 종류·관찰 경로·부품·표면이 아는 값이다 (5) 시작 상태가 비지 않는다("없음" 포함)
// (6) UI 부품마다 U-행이 하나 이상 있다.
//
// 사용: node scripts/check-ui-tables.mjs   (루트: pnpm check:ui-tables)
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TABLES = join(dirname(fileURLToPath(import.meta.url)), 'ui-tables');
export const ACTION_MAP_JSON = join(TABLES, 'action-map.json');
export const FEATURE_SURFACES_JSON = join(TABLES, 'feature-surfaces.json');
export const ENGINE_API_JSON = join(TABLES, 'engine-api.json');

/** 아홉 UI 부품 (packages/core/src/ui/types.ts UI_PART_NAMES와 같은 이름) */
export const UI_PARTS = [
  'toolbar',
  'importExportMenu',
  'inspector',
  'zoomButtons',
  'minimap',
  'editTools',
  'tooltip',
  'inlineEditor',
  'contextMenu',
];

/** 부품이 아니지만 U-행이 가리킬 수 있는 자리 */
const OTHER_PARTS = ['canvas', 'liveRegion', 'pluginPanels', 'dialogLayer'];
const ACTION_PARTS = [...UI_PARTS, ...OTHER_PARTS];
const SURFACES = [
  ...UI_PARTS,
  'canvas',
  'browserWindow',
  'hostOption',
  'automatic',
  'pluginPanels',
  'dialogLayer',
  'toast',
  'checksPanel',
];
const KINDS = ['change', 'read'];
const OBSERVE_PATHS = [
  'serialization',
  'viewState',
  'focusId',
  'domValue',
  'framePixels',
  'clipboard',
];

export const readTable = (file) => JSON.parse(readFileSync(file, 'utf8'));

function sequenceFailures(rows, prefix) {
  if (rows.length === 0) return [`no ${prefix} rows`];
  return rows.flatMap((row, i) => {
    const want = `${prefix}-${String(i + 1).padStart(2, '0')}`;
    return row.id === want ? [] : [`row ${i + 1}: expected ${want}, found ${row.id}`];
  });
}

/** engineFunctions = 엔진 공개 함수의 닫힌 목록 */
export function validateActionRows(rows, engineFunctions) {
  const failures = sequenceFailures(rows, 'U');
  for (const r of rows) {
    if (!engineFunctions.includes(r.function)) {
      failures.push(`${r.id}: "${r.function}" is not a public engine function`);
    }
    if (r.function === 'execute' && !r.command) failures.push(`${r.id}: execute has no command`);
    if (!KINDS.includes(r.kind)) failures.push(`${r.id}: unknown kind "${r.kind}"`);
    if (!r.start) failures.push(`${r.id}: start state is empty (write "없음" for none)`);
    if (!OBSERVE_PATHS.includes(r.observePath)) {
      failures.push(`${r.id}: unknown observation path "${r.observePath}"`);
    }
    if (!ACTION_PARTS.includes(r.part)) failures.push(`${r.id}: unknown UI part "${r.part}"`);
  }
  for (const part of UI_PARTS) {
    if (!rows.some((r) => r.part === part)) failures.push(`no row for UI part ${part}`);
  }
  return failures;
}

export function validateFeatureRows(rows) {
  const failures = sequenceFailures(rows, 'F');
  for (const r of rows) {
    if (r.surfaces.length === 0) failures.push(`${r.id}: no surface`);
    for (const s of r.surfaces) {
      if (!SURFACES.includes(s)) failures.push(`${r.id}: unknown surface "${s}"`);
    }
  }
  return failures;
}

function main() {
  const actions = readTable(ACTION_MAP_JSON).rows;
  const features = readTable(FEATURE_SURFACES_JSON).rows;
  const engine = readTable(ENGINE_API_JSON);
  const failures = [
    ...validateActionRows(actions, engine.functions).map((f) => `action map: ${f}`),
    ...validateFeatureRows(features).map((f) => `feature surfaces: ${f}`),
  ];
  console.log(
    `check-ui-tables: ${actions.length} action rows, ${features.length} feature rows, ` +
      `${engine.functions.length} engine functions, ${engine.events.length} events`,
  );
  for (const f of failures) console.error(`check-ui-tables: ${f}`);
  if (failures.length > 0) return 1;
  console.log('check-ui-tables: every row is valid and uses only the public engine API');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
