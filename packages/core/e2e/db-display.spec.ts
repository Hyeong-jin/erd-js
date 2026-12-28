// SPEC-DB-001 M3 — 표시 글자와 대상 DB 다시 그리기 (REQ-DB-002·014·015·018, design.md §6, acceptance.md AC-DB-002·003·009·010·014·018).
// 그린 글자는 GL 계측 래퍼로 읽는 글리프 인스턴스(window.erdHarness.drawnTypes)다. 브라우저 아틀라스의 공백은 빈 글리프라
// 인스턴스가 없으므로 기대 글자에서 공백을 뺀 값과 비교한다.
import type { Page } from '@playwright/test';
import { physicalTypeText } from '../src/dialects/index.js';
import { DATABASES, type DatabaseId } from '../src/model/data-types.js';
import type { Column, NameDisplay, Schema } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';

const col = (table: string, id: string, dataType: string, extra: Partial<Column> = {}): Column => ({
  id: `${table}.${id}`,
  physicalName: id,
  dataType,
  nullable: true,
  primaryKey: false,
  ...extra,
});

const schemaOf = (columns: Column[], extra: Partial<Schema> = {}): Schema => ({
  version: 1,
  tables: [{ id: 't', physicalName: 't', position: { x: 0, y: 0 }, columns }],
  relationships: [],
  groups: [],
  subjectAreas: [],
  ...extra,
});

const physicalView = { names: 'physical' as const, notation: 'ie' as const };
const noSpace = (s: string) => s.replace(/\s/g, '');
/** 표시 규칙(design.md §6.1): 논리 보기·지정 안 함은 저장 dataType, 아니면 그 DB의 물리 타입 글자(dialects, AC-DB-005로 확인한 함수) */
const expected = (c: Column, names: NameDisplay, target: DatabaseId | null): string =>
  names === 'logical' || target === null ? c.dataType : physicalTypeText(c, target);

async function mount(page: Page, schema: Schema): Promise<void> {
  // 모델 타입은 evaluate 인자 직렬화 타입 계산이 너무 깊어져 JSON 글자로 넘긴다
  await page.evaluate(async (text) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, schema: JSON.parse(text), viewport: { x: -40, y: -40, zoom: 1 } });
    await h.settle();
  }, JSON.stringify(schema));
}
const run = (page: Page, command: unknown) =>
  page.evaluate(async (c) => {
    const ok = window.erdHarness.execute(c as never);
    await window.erdHarness.settle();
    return ok;
  }, command);
const undo = (page: Page) =>
  page.evaluate(async () => {
    const ok = window.erdHarness.undo();
    await window.erdHarness.settle();
    return ok;
  });
const redo = (page: Page) =>
  page.evaluate(async () => {
    const ok = window.erdHarness.redo();
    await window.erdHarness.settle();
    return ok;
  });
const drawn = (page: Page, tableId = 't') =>
  page.evaluate((id) => window.erdHarness.drawnTypes(id), tableId);
const json = (page: Page) => page.evaluate(() => window.erdHarness.serialize('json'));
const changes = (page: Page) => page.evaluate(() => window.erdHarness.changeCount());

test('AC-DB-010 대상·재정의 변경과 실행 취소·다시 실행마다 다음 프레임의 그린 타입 글자가 그 시점의 표시 글자다', async ({
  harness: page,
}) => {
  const c = col('t', 'c', 'VARCHAR', { length: 40 });
  await mount(page, schemaOf([c], { view: physicalView }));
  // 그 시점의 대상·재정의로 만든 표시 글자
  const want = async (): Promise<string> => {
    const s = JSON.parse(await json(page)) as Schema;
    const now = s.tables[0]?.columns[0] as Column;
    const target = DATABASES.find((d) => d === s.target) ?? null;
    return noSpace(expected(now, 'physical', target));
  };
  expect((await drawn(page))['t.c']).toBe('VARCHAR');
  const steps: { label: string; command: unknown; text: string }[] = [
    {
      label: '(1) oracle',
      command: { type: 'updateSchema', set: { target: 'oracle' } },
      text: 'VARCHAR2(40)',
    },
    {
      label: '(2) postgresql',
      command: { type: 'updateSchema', set: { target: 'postgresql' } },
      text: 'varchar(40)',
    },
    {
      label: '(3) 지우기',
      command: { type: 'updateSchema', set: { target: undefined } },
      text: 'VARCHAR',
    },
    {
      label: '(4) oracle 재정의',
      command: {
        type: 'updateColumn',
        tableId: 't',
        columnId: 't.c',
        set: { physicalTypes: { oracle: 'CLOB' } },
      },
      text: 'VARCHAR',
    },
    {
      label: '(5) 재정의 바꾸기',
      command: {
        type: 'updateColumn',
        tableId: 't',
        columnId: 't.c',
        set: { physicalTypes: { oracle: 'NCLOB' } },
      },
      text: 'VARCHAR',
    },
    {
      label: '(6) 마지막 재정의 지우기',
      command: {
        type: 'updateColumn',
        tableId: 't',
        columnId: 't.c',
        set: { physicalTypes: undefined },
      },
      text: 'VARCHAR',
    },
    // (6') 다시 더한 뒤 빈 묶음으로 지운다
    {
      label: "(6') 다시 더하기",
      command: {
        type: 'updateColumn',
        tableId: 't',
        columnId: 't.c',
        set: { physicalTypes: { oracle: 'CLOB' } },
      },
      text: 'VARCHAR',
    },
    {
      label: "(6') 빈 묶음으로 지우기",
      command: { type: 'updateColumn', tableId: 't', columnId: 't.c', set: { physicalTypes: {} } },
      text: 'VARCHAR',
    },
    // 덧붙인 확인: 대상이 있을 때 재정의 더하기·지우기가 바로 그림에 반영된다
    {
      label: '(+) oracle 다시',
      command: { type: 'updateSchema', set: { target: 'oracle' } },
      text: 'VARCHAR2(40)',
    },
    {
      label: '(+) oracle 재정의 CLOB',
      command: {
        type: 'updateColumn',
        tableId: 't',
        columnId: 't.c',
        set: { physicalTypes: { oracle: 'CLOB' } },
      },
      text: 'CLOB',
    },
  ];
  const jsonAfter: Record<string, string> = {};
  for (const step of steps) {
    const before = await json(page);
    const drawnBefore = (await drawn(page))['t.c'];
    const n = await changes(page);
    expect(await run(page, step.command), step.label).toBe(true);
    expect(await changes(page), `${step.label} change events`).toBe(n + 1);
    const after = await json(page);
    jsonAfter[step.label] = after;
    expect((await drawn(page))['t.c'], `${step.label} drawn`).toBe(step.text);
    expect(step.text, `${step.label} = display text`).toBe(await want());
    expect(await undo(page), `${step.label} undo`).toBe(true);
    expect(await json(page), `${step.label} undo json`).toBe(before);
    expect((await drawn(page))['t.c'], `${step.label} undo drawn`).toBe(drawnBefore);
    expect(await redo(page), `${step.label} redo`).toBe(true);
    expect(await json(page), `${step.label} redo json`).toBe(after);
    expect((await drawn(page))['t.c'], `${step.label} redo drawn`).toBe(step.text);
  }
  // (3) 지우기 뒤 target 키 없음, (6)·(6') 뒤 physicalTypes 키 없음이고 두 JSON이 같다
  expect(JSON.parse(jsonAfter['(3) 지우기'] as string)).not.toHaveProperty('target');
  expect(jsonAfter['(6) 마지막 재정의 지우기']).not.toContain('physicalTypes');
  expect(jsonAfter["(6') 빈 묶음으로 지우기"]).toBe(jsonAfter['(6) 마지막 재정의 지우기']);
});

/** AC-DB-004의 컬럼 + 별칭·문자열 인자·필드 인자만·선택기 표준 이름 k */
const COLUMNS: Column[] = [
  col('t', 'c', 'VARCHAR', {
    length: 255,
    physicalTypes: { oracle: 'VARCHAR2(255 CHAR)', mssql: 'nvarchar(255)' },
  }),
  col('t', 'r', 'CLOB_X', { length: 10 }),
  col('t', 'r2', 'TINYINT(4)'),
  col('t', 'r3', 'MONEY_X', { precision: 9 }),
  col('t', 'a1', 'int'),
  col('t', 'a2', 'NUMBER'),
  col('t', 'a3', 'DOUBLE PRECISION'),
  col('t', 's', 'VARCHAR(40)'),
  col('t', 'f', 'VARCHAR', { length: 255 }),
  col('t', 'k', 'INTEGER'),
];

test('AC-DB-014 18 조합: 그린 글자·displayType·툴팁 타입 줄·접근성 문구가 같은 표시 글자이고 타입 칸 너비는 가장 긴 표시 글자', async ({
  harness: page,
}) => {
  test.setTimeout(240_000);
  await mount(page, schemaOf(COLUMNS));
  const rows: string[] = [];
  for (const names of ['logical', 'physical', 'both'] as const) {
    for (const target of [null, ...DATABASES] as const) {
      await page.evaluate((n) => window.erdHarness.setView({ names: n }), names);
      await run(page, { type: 'updateSchema', set: { target: target ?? undefined } });
      const shown = await drawn(page);
      const cell = await page.evaluate(() => window.erdHarness.typeCell('t'));
      // 그린 타입 글자 하나의 너비 = 첫 글자 펜 위치 ~ 마지막 글자 진행 끝(공백 자리 포함, 엔진 글자 폭과 같은 아틀라스 진행 폭)
      const pens = await page.evaluate(() => window.erdHarness.rowPens('t'));
      const widest = Math.max(
        ...pens.filter((p) => p.role === 'type').map((p) => p.right - p.left),
      );
      for (const c of COLUMNS) {
        const text = expected(c, names, target);
        const label = `${names}/${target}/${c.id}`;
        // 논리 보기·지정 안 함은 저장 dataType 글자 그대로(결정 17)
        if (names === 'logical' || target === null) expect(text, label).toBe(c.dataType);
        expect(shown[c.id], `${label} drawn`).toBe(noSpace(text));
        const read = await page.evaluate((id) => {
          const h = window.erdHarness;
          h.focusElement(id);
          return {
            info: h.hoverInfo(id),
            tooltip: h.tooltipLines(id),
            describe: h.describeSelection(),
          };
        }, c.id);
        expect(read.info, label).toMatchObject({ dataType: c.dataType, displayType: text });
        expect(read.tooltip, `${label} tooltip`).toEqual([text, 'NULL']);
        expect(read.describe, `${label} describe`).toContain(`컬럼, ${text}, NULL 허용`);
      }
      expect(cell?.width ?? 0, `${names}/${target} type cell`).toBeCloseTo(widest, 2);
      rows.push(`${names}/${target ?? 'none'}: ${COLUMNS.map((c) => shown[c.id]).join(' | ')}`);
    }
  }
  console.log(`[AC-DB-014]\n${rows.join('\n')}`);
});

test('AC-DB-003·009 표시 부분: 대상 지정 안 함과 모르는 대상(mariadb)·모르는 DB 키(duckdb)는 물리 보기에서도 저장 dataType 글자', async ({
  harness: page,
}) => {
  const columns = [
    ...COLUMNS,
    col('t', 'email', 'VARCHAR', { physicalTypes: { duckdb: 'VARCHAR' } }),
  ];
  for (const extra of [{}, { target: 'mariadb' }] as Partial<Schema>[]) {
    await mount(page, schemaOf(columns, { ...extra, view: physicalView }));
    const shown = await drawn(page);
    for (const c of columns)
      expect(shown[c.id], `${extra.target ?? 'none'} ${c.id}`).toBe(noSpace(c.dataType));
    const s = JSON.parse(await json(page)) as Schema;
    expect(s.target).toBe(extra.target);
    expect(s.tables[0]?.columns.at(-1)?.physicalTypes).toEqual({ duckdb: 'VARCHAR' });
  }
});

/** 테이블 컬럼의 타입 필드(ID 없이, 붙여넣기로 ID가 바뀐 테이블과 비교) */
const storedTypes = (s: Schema, tableId: string) =>
  s.tables
    .find((t) => t.id === tableId)
    ?.columns.map(({ dataType, length, precision, scale, physicalTypes }) => ({
      dataType,
      length,
      precision,
      scale,
      physicalTypes,
    }));

/** 원래 테이블 컬럼의 타입 필드 */
const typeFields = (s: Schema, tableId: string) =>
  s.tables
    .find((t) => t.id === tableId)
    ?.columns.map(({ id, dataType, length, precision, scale, physicalTypes }) => ({
      id,
      dataType,
      length,
      precision,
      scale,
      physicalTypes,
    }));

test('AC-DB-002 그리기·대상 변경과 실행 취소·복사 붙여넣기·직렬화 뒤에도 해석 결과나 물리 글자가 모델에 들어가지 않는다', async ({
  harness: page,
}) => {
  const s = schemaOf(
    [
      col('t', 'id', 'int', { primaryKey: true, nullable: false }),
      col('t', 'name', 'varchar2', { length: 80 }),
      col('t', 'amount', 'decimal(12,2)'),
      col('t', 'n', 'NUMBER'),
      col('t', 'x', 'MONEY_X', { precision: 9 }),
      col('t', 'o', 'VARCHAR', { length: 10, physicalTypes: { oracle: 'VARCHAR2(10 CHAR)' } }),
    ],
    { target: 'oracle' },
  );
  await mount(page, s);
  const loadedJson = await json(page);
  const loadedErd = await page.evaluate(() => window.erdHarness.serialize('erd'));
  const loaded = typeFields(JSON.parse(loadedJson) as Schema, 't');
  await page.evaluate(async () => {
    window.erdHarness.setView({ names: 'physical' });
    await window.erdHarness.settle();
  });
  expect((await drawn(page))['t.o']).toBe('VARCHAR2(10CHAR)');
  expect(await run(page, { type: 'updateSchema', set: { target: 'mysql' } })).toBe(true);
  expect((await drawn(page))['t.amount']).toBe('DECIMAL(12,2)');
  expect(await undo(page)).toBe(true);
  const copied = await page.evaluate(async () => {
    const h = window.erdHarness;
    h.selectTables(['t']);
    const text = h.copySelection();
    if (text) h.paste(text, { x: 600, y: 0 });
    await h.settle();
    return text;
  });
  expect(copied).not.toBeNull();
  const afterJson = JSON.parse(await json(page)) as Schema;
  const afterErd = await page.evaluate(() => window.erdHarness.serialize('erd'));
  expect(afterJson.tables).toHaveLength(2);
  expect(typeFields(afterJson, 't')).toEqual(loaded);
  // 원래 테이블 블록의 erd 컬럼 줄이 불러온 직후와 같다(논리 표준 이름이나 파생 물리 글자가 새로 나타나지 않음)
  const block = (erd: string) => {
    const from = erd.indexOf('table t {');
    return erd.slice(from, erd.indexOf('\n}', from) + 2);
  };
  expect(block(afterErd)).toBe(block(loadedErd));
  // 붙인 테이블도 같은 저장 값이다
  const pasted = afterJson.tables.find((t) => t.id !== 't')?.id as string;
  expect(storedTypes(afterJson, pasted)).toEqual(storedTypes(JSON.parse(loadedJson), 't'));
  const changedTypes = (afterJson.tables.flatMap((t) => t.columns) as Column[]).filter(
    (c) => !s.tables[0]?.columns.some((o) => o.dataType === c.dataType),
  );
  expect(changedTypes).toEqual([]);
});

test('AC-DB-018 대상이 다른 다이어그램 사이 붙여넣기: 저장 타입·재정의는 그대로, 대상은 받는 쪽 그대로, 표시는 받는 쪽 대상', async ({
  harness: page,
}) => {
  const tColumns = [
    col('t', 'id', 'BIGINT', { primaryKey: true, nullable: false }),
    col('t', 'o', 'VARCHAR', {
      length: 100,
      physicalTypes: { oracle: 'VARCHAR2(100 CHAR)', mysql: 'MEDIUMTEXT' },
    }),
    col('t', 'r', 'TINYINT(4)'),
    col('t', 's', 'VARCHAR(40)'),
    col('t', 'd', 'NUMBER', { precision: 12, scale: 2 }),
  ];
  await mount(page, schemaOf(tColumns, { target: 'oracle' }));
  const original = storedTypes(JSON.parse(await json(page)) as Schema, 't');
  const text = await page.evaluate(() => {
    window.erdHarness.selectTables(['t']);
    return window.erdHarness.copySelection();
  });
  if (!text) throw new Error('no fragment');
  const other = (id: string) => ({
    id,
    physicalName: id,
    position: { x: 0, y: 400 },
    columns: [col(id, 'id', 'INT', { primaryKey: true, nullable: false })],
  });
  for (const [label, target] of [
    ['B mysql', 'mysql'],
    ['C 지정 안 함', undefined],
  ] as const) {
    const base: Schema = {
      version: 1,
      tables: [other('b')],
      relationships: [],
      groups: [],
      subjectAreas: [],
      view: physicalView,
      ...(target ? { target } : {}),
    };
    await mount(page, base);
    await page.evaluate(async (t) => {
      window.erdHarness.paste(t, { x: 0, y: 0 });
      await window.erdHarness.settle();
    }, text);
    const after = JSON.parse(await json(page)) as Schema;
    const pasted = after.tables.find((t) => t.id !== 'b');
    if (!pasted) throw new Error(`${label}: nothing pasted`);
    expect(after.target, label).toBe(target);
    expect(storedTypes(after, pasted.id), label).toEqual(original);
    const shown = await drawn(page, pasted.id);
    for (const c of pasted.columns) {
      const want = target === undefined ? c.dataType : physicalTypeText(c, target);
      expect(shown[c.id], `${label} ${c.physicalName}`).toBe(noSpace(want));
    }
  }
});
