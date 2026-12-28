// 내장 UI 표 데이터 검사 시험. 실행: pnpm test:scripts
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTION_MAP_JSON,
  ENGINE_API_JSON,
  FEATURE_SURFACES_JSON,
  readTable,
  validateActionRows,
  validateFeatureRows,
} from './check-ui-tables.mjs';

const actions = readTable(ACTION_MAP_JSON).rows;
const features = readTable(FEATURE_SURFACES_JSON).rows;
const engine = readTable(ENGINE_API_JSON).functions;

/** 첫 행 하나만 바꾼 표에서 나온 문제 */
const withFirst = (rows, patch) => [{ ...rows[0], ...patch }, ...rows.slice(1)];

describe('저장소의 표', () => {
  it('두 표 모두 문제가 없다', () => {
    assert.deepEqual(validateActionRows(actions, engine), []);
    assert.deepEqual(validateFeatureRows(features), []);
  });
});

describe('동작 대응표의 잘못을 찾는다', () => {
  const cases = [
    ['행 번호가 건너뜀', { id: 'U-02' }, /expected U-01, found U-02/],
    ['공개 목록에 없는 함수', { function: 'secret' }, /"secret" is not a public engine function/],
    ['명령 이름이 없는 execute', { function: 'execute', command: null }, /execute has no command/],
    ['모르는 종류', { kind: 'write' }, /unknown kind "write"/],
    ['빈 시작 상태', { start: '' }, /start state is empty/],
    ['모르는 관찰 경로', { observePath: 'log' }, /unknown observation path "log"/],
    ['모르는 부품', { part: 'sidebar' }, /unknown UI part "sidebar"/],
  ];
  for (const [name, patch, message] of cases) {
    it(name, () => {
      const failures = validateActionRows(withFirst(actions, patch), engine);
      assert.equal(failures.length, 1);
      assert.match(failures[0], message);
    });
  }
  it('행이 하나도 없는 부품', () => {
    const rows = actions.map((r) => (r.part === 'tooltip' ? { ...r, part: 'canvas' } : r));
    assert.deepEqual(validateActionRows(rows, engine), ['no row for UI part tooltip']);
  });
  it('빈 표', () => {
    assert.ok(validateActionRows([], engine).includes('no U rows'));
  });
});

describe('기능 표면표의 잘못을 찾는다', () => {
  it('표면이 없거나 모르는 표면이거나 번호가 건너뛴 행', () => {
    assert.deepEqual(validateFeatureRows(withFirst(features, { surfaces: [] })), [
      'F-01: no surface',
    ]);
    assert.deepEqual(validateFeatureRows(withFirst(features, { surfaces: ['wall'] })), [
      'F-01: unknown surface "wall"',
    ]);
    assert.match(validateFeatureRows(withFirst(features, { id: 'F-09' }))[0], /expected F-01/);
  });
});
