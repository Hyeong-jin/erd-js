// 크기 출처 하나 (SPEC-LAYOUT-001 AC-LAY-025, REQ-LAY-025, design.md §10).
// 배치 입력(buildLayoutInput)·estimateTableSize·렌더러 layoutTable이 같은 글자 폭 함수로 표마다 같은 너비·높이를 낸다.
// erd check 겹침 사각형(tableRect)과의 비교는 CLI 시험(packages/cli/test/layout-check.test.ts)에 있다.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BENCHMARK_PROFILES, DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import { parseErd } from '../../src/formats/erd/parse.js';
import {
  buildLayoutInput,
  estimateTableSize,
  headlessTextMeasure,
  layoutSchema,
} from '../../src/layout/index.js';
import { countOverlaps } from '../support/layout-metrics.js';
import type { Column, Schema, Table } from '../../src/model/types.js';
import { NOTATION } from '../../src/render/notation.config.js';
import { sizeViewOf } from '../../src/render/table-metrics.js';
import { layoutTable } from '../../src/render/table-size.js';
import { resolveView } from '../../src/render/view-settings.js';

const col = (id: string, extra: Partial<Column> = {}): Column => ({
  id,
  physicalName: id,
  dataType: 'BIGINT',
  nullable: true,
  primaryKey: false,
  ...extra,
});

/** 표 여섯: 보통, 긴 이름, 컬럼 0개, 접힌 표(PK 둘·보통 셋), 물리명 보기에서 폭이 바뀌는 표, 한글 이름 */
const TABLES: readonly Table[] = [
  {
    id: 'plain',
    physicalName: 'member',
    columns: [
      col('id', { primaryKey: true, nullable: false }),
      col('email', { dataType: 'VARCHAR(255)', defaultValue: "''" }),
      col('note', { comment: 'free text' }),
    ],
  },
  {
    id: 'long',
    physicalName: 'customer_subscription_billing_history_archive_snapshot',
    columns: [col('a_rather_long_column_name_for_width', { dataType: 'TIMESTAMP WITH TIME ZONE' })],
  },
  { id: 'empty', physicalName: 'empty_table', columns: [] },
  {
    id: 'folded',
    physicalName: 'order_item',
    collapsed: true,
    columns: [
      col('order_id', { primaryKey: true, nullable: false }),
      col('line_no', { primaryKey: true, nullable: false, dataType: 'INT' }),
      col('qty', { dataType: 'INT' }),
      col('price', { dataType: 'DECIMAL(10,2)' }),
      col('memo'),
    ],
  },
  {
    id: 'named',
    physicalName: 'tb_prod',
    logicalName: 'Product',
    columns: [
      col('prod_cd', { logicalName: 'Code', primaryKey: true }),
      col('prod_nm_full_text', { logicalName: 'Name' }),
    ],
  },
  {
    id: 'korean',
    physicalName: 'member_point',
    logicalName: '회원 포인트 적립 내역',
    columns: [
      col('member_no', { logicalName: '회원번호', primaryKey: true }),
      col('point', { logicalName: '적립 포인트', dataType: 'INT' }),
    ],
  },
];

const schemaWith = (names?: 'logical' | 'physical' | 'both'): Schema => ({
  version: 1,
  tables: [...TABLES],
  relationships: [],
  groups: [],
  subjectAreas: [],
  ...(names === undefined ? {} : { view: { names, notation: 'ie' as const } }),
});

/** 네 경로로 잰 [너비, 높이]: 배치 입력, estimateTableSize(보기 줌), 렌더러 layoutTable */
function sizes(schema: Schema) {
  const measure = headlessTextMeasure;
  const input = buildLayoutInput(schema, { measure });
  const view = sizeViewOf(schema);
  return schema.tables.map((table, i) => ({
    id: table.id,
    input: [input.width[i], input.height[i]],
    estimate: (({ width, height }) => [width, height])(estimateTableSize(table, { measure, view })),
    renderer: (({ width, height }) => [width, height])(
      layoutTable(table, resolveView(schema), measure),
    ),
  }));
}

describe('크기 출처 하나 (AC-LAY-025)', () => {
  it.each([undefined, 'physical', 'both'] as const)(
    '(1) 보기 %s: 배치 입력·estimateTableSize·렌더러가 표마다 같은 너비·높이',
    (names) => {
      for (const row of sizes(schemaWith(names))) {
        expect(row.input, row.id).toEqual(row.renderer);
        expect(row.estimate, row.id).toEqual(row.renderer);
      }
    },
  );

  it('(1) 접힌 표 높이 = 머리 + 행 × 2, 컬럼 0개 = 머리, 폭은 최소 폭 이상', () => {
    const byId = new Map(sizes(schemaWith()).map((r) => [r.id, r.input]));
    expect(byId.get('folded')?.[1]).toBe(NOTATION.headerHeight + 2 * NOTATION.rowHeight);
    expect(byId.get('empty')?.[1]).toBe(NOTATION.headerHeight);
    expect(byId.get('empty')?.[0]).toBeGreaterThanOrEqual(NOTATION.row.minWidth);
  });

  it('(1) 보기 설정을 따른다: 물리명 보기 폭이 논리명 보기 폭과 다르다', () => {
    const logical = new Map(sizes(schemaWith()).map((r) => [r.id, r.input[0]]));
    const physical = new Map(sizes(schemaWith('physical')).map((r) => [r.id, r.input[0]]));
    expect(physical.get('named')).not.toBe(logical.get('named'));
  });

  it('폭 상한이 없다: 아주 긴 이름은 420 px보다 넓다', () => {
    const table: Table = { id: 'x', physicalName: 'x'.repeat(200), columns: [] };
    expect(estimateTableSize(table, { measure: headlessTextMeasure }).width).toBeGreaterThan(420);
  });

  it('루트 호환: 한 인자 호출은 렌더러와 같은 기본 글자 폭(넓은 글자 1 em, 나머지 0.6 em)으로 같은 규칙을 쓴다', () => {
    const table = TABLES[0] as Table;
    const fallback = (text: string, size: number): number => {
      let w = 0;
      for (const ch of text) w += (ch.codePointAt(0) as number) > 0x2e7f ? size : size * 0.6;
      return w;
    };
    const { width, height } = layoutTable(table, resolveView(schemaWith()), fallback);
    expect(estimateTableSize(table)).toEqual({ width, height });
  });
});

describe('/layout은 dialects를 끌어오지 않는다 (AC-LAY-025 (2))', () => {
  const src = resolve(dirname(fileURLToPath(import.meta.url)), '../../src');

  /** 진입 파일에서 상대 import를 따라간 원본 파일 목록(타입만 가져오기는 뺌) */
  function reachable(entry: string): Set<string> {
    const seen = new Set<string>();
    const walk = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+'(\.[^']+)'/gms)) {
        walk(resolve(dirname(file), (m[1] as string).replace(/\.js$/, '.ts')));
      }
    };
    walk(entry);
    return seen;
  }

  it('src/layout/index.ts에서 닿는 원본에 src/dialects/가 없다', () => {
    const files = [...reachable(resolve(src, 'layout/index.ts'))].map((f) => f.slice(src.length));
    expect(files.filter((f) => f.startsWith('/dialects/'))).toEqual([]);
    expect(files).toContain('/render/table-metrics.ts');
  });

  it('layout/input.ts와 render/table-metrics.ts에 크기 수(28·22·420)가 없다', () => {
    for (const file of ['layout/input.ts', 'render/table-metrics.ts']) {
      const text = readFileSync(resolve(src, file), 'utf8');
      expect(text, file).not.toMatch(/\b(28|22|420)\b/);
    }
  });
});

// AC-LAY-025 (4): 픽스처 다섯과 1만 개 프로필 셋을 자리 없이 전체 배치(프로필은 무제한 예산)하고,
// 배치에 쓴 것과 같은 크기(Pretendard 폭 표, 스키마 보기 설정)로 겹침 쌍을 센다. 여덟 결과 모두 0이어야 한다.
describe('AC-LAY-025 (4) 새 크기로 전체 배치하면 겹침 0', () => {
  const UNLIMITED = { layer: Infinity, crossing: Infinity, coordinate: Infinity, total: Infinity };
  const MEASURED = { measure: headlessTextMeasure } as const;

  it.each(['syntax-example', 't1-order', 't2-academy', 't5-shop', 't7-blog'])(
    '픽스처 %s',
    (name) => {
      const text = readFileSync(new URL(`./fixtures/aspect/${name}.erd`, import.meta.url), 'utf8');
      const schema = parseErd(text).schema;
      const result = layoutSchema(schema, MEASURED);
      expect(countOverlaps(result.positions, buildLayoutInput(schema, MEASURED))).toBe(0);
    },
  );

  it.each(BENCHMARK_PROFILES)(
    '1만 개 프로필 %s(무제한 예산)',
    (profile) => {
      const schema = generateBenchmarkSchema({ profile, seed: DEFAULT_SEED });
      expect(schema.tables).toHaveLength(10_000);
      const result = layoutSchema(schema, { ...MEASURED, budgets: UNLIMITED });
      expect(countOverlaps(result.positions, buildLayoutInput(schema, MEASURED))).toBe(0);
    },
    120_000,
  );
});
