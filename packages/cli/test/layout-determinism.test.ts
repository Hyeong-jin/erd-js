// AC-LAY-020 — erd layout 결정성(SPEC-LAYOUT-001 REQ-LAY-020). 같은 입력을 두 번, 그리고 매번 크게 뛰는 시계를
// 주입해 한 번 더 돌려 세 출력이 바이트까지 같음을 본다. 시계가 뛰어도 같다는 것은 CLI가 core에 무제한 예산을 넘긴다는 뜻이다.
// 기본 예산에 같은 시계를 주면 결과가 달라짐(대체 경로)도 보여 시험이 헛돌지 않음을 확인한다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { layoutDocument } from '@erd-js/core/layout';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { LAYOUT_UNLIMITED_BUDGETS } from '../src/layout-command.js';
import { run } from '../src/run.js';

const ASPECT = fileURLToPath(new URL('../../core/test/layout/fixtures/aspect/', import.meta.url));
const FIXTURES = ['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog'];

/** 테이블 2,000개 합성 파일: 50개씩 사슬 40묶음, 묶음 안에 가지 관계를 더한다 */
function synthetic(): string {
  const rows = ['erd 1'];
  const rels: string[] = [];
  for (let i = 0; i < 2000; i++) {
    const parent = i % 50 === 0 ? -1 : i % 7 === 0 ? i - 3 : i - 1;
    rows.push(`table t${i} {`, `  id INT [pk]`);
    if (parent >= 0) rows.push(`  p INT`);
    rows.push(`  name VARCHAR(${(i % 9) + 10})`, '}');
    if (parent >= 0) rels.push(`rel t${parent}(id) ||--o{ t${i}(p)`);
  }
  return `${[...rows, ...rels].join('\n')}\n`;
}

const FILES: Record<string, string> = {
  ...Object.fromEntries(
    FIXTURES.map((name) => [`${name}.erd`, readFileSync(`${ASPECT}${name}.erd`, 'utf8')]),
  ),
  'synthetic-2000.erd': synthetic(),
};

function layoutOut(file: string, all: boolean): string {
  let stdout = '';
  let stderr = '';
  const code = run(['layout', ...(all ? ['--all'] : []), file], {
    stdout: (t) => (stdout += t),
    stderr: (t) => (stderr += t),
    readFile: (path) => FILES[path] as string,
  });
  expect(code, `${file}: ${stderr}`).toBe(0);
  return stdout;
}

/** performance.now를 부를 때마다 10초씩 뛰게 한다 */
function jumpClock(): void {
  let t = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (t += 10_000));
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('AC-LAY-020 결정성', () => {
  it('CLI가 넘기는 예산은 다섯 값 모두 Infinity다', () => {
    expect(Object.keys(LAYOUT_UNLIMITED_BUDGETS).sort()).toEqual(
      ['coordinate', 'crossing', 'layer', 'reserve', 'total'].sort(),
    );
    for (const value of Object.values(LAYOUT_UNLIMITED_BUDGETS)) expect(value).toBe(Infinity);
  });

  for (const file of Object.keys(FILES)) {
    for (const all of [false, true]) {
      it(`${file}${all ? ' --all' : ''}: 두 번과 뛰는 시계 한 번, 세 출력이 바이트까지 같다`, () => {
        const first = layoutOut(file, all);
        const second = layoutOut(file, all);
        jumpClock();
        const third = layoutOut(file, all);
        vi.restoreAllMocks();
        expect(second).toBe(first);
        expect(third).toBe(first);
        expect(first).not.toBe(FILES[file]);
      });
    }
  }

  it('대조: 기본 예산에 뛰는 시계를 주면 합성 파일의 결과가 달라진다(시험이 시계를 실제로 느낀다)', () => {
    const schema = loadSchema(FILES['synthetic-2000.erd'] as string, erdAdapter).schema;
    const positions = (s: typeof schema) => s.tables.map((t) => t.position);
    const calm = layoutDocument(schema, { scope: 'all' }).schema;
    jumpClock();
    const rushed = layoutDocument(schema, { scope: 'all' }).schema;
    vi.restoreAllMocks();
    expect(positions(rushed)).not.toEqual(positions(calm));
  });
});
