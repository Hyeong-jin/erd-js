// SPEC-STYLE-001 M1 — 컬럼 꾸밈의 형식 운반: `.erd` `@ext` 승격·쓰기, JSON·YAML, 옛 빌드 호환, 호스트 객체 승격, DDL
// (REQ-STY-003·004·005, design.md §4, AC-STY-003·004·005 DDL).
import { describe, expect, it } from 'vitest';
import {
  createStore,
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Column, Schema } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';
import { columnOf, s0, s0Styled } from '../support/style-schema.js';

const memo = (schema: Schema): Column => columnOf(schema, 'orders', 'orders.memo');

/** S0의 `.erd` 글 끝에 줄을 더한다 */
function erdWith(...lines: string[]): string {
  return serializeErd(s0()) + lines.map((l) => `${l}\n`).join('');
}

/** 한 줄의 줄 번호(1부터) */
function lineNo(text: string, line: string): number {
  return text.split('\n').indexOf(line) + 1;
}

describe('위험 R3 — 중첩 style.extra가 .erd 승격·쓰기에서 살아남는다', () => {
  it('style 안의 모르는 키는 style.extra로 오고, 다시 쓴 @ext 줄에 같은 키로 남는다', () => {
    const line = '@ext orders.memo {"style":{"bold":true,"zz":{"k":[1,2]}}}';
    const read = parseErd(erdWith(line));
    expect(read.errors).toEqual([]);
    expect(memo(read.schema).style).toEqual({ bold: true, extra: { zz: { k: [1, 2] } } });
    const again = serializeErd(read.schema);
    expect(again.split('\n')).toContain(line);
    expect(serializeErd(parseErd(again).schema)).toBe(again);
    expect(deepDiff(parseJsonSchema(serializeJsonSchema(read.schema)), read.schema)).toEqual([]);
  });
});

describe('AC-STY-003 .erd 승격·쓰기·바이트 동일 (REQ-STY-003)', () => {
  it('(1) S0-꾸밈을 쓰면 컬럼마다 @ext 줄 하나(키 사전 순), 컬럼 줄은 꾸밈 없는 S0와 같다', () => {
    const text = serializeErd(s0Styled());
    const lines = text.split('\n');
    expect(lines).toContain(
      '@ext orders.memo {"style":{"bold":true,"color":"blue","fill":"yellow","italic":true,"strike":true,"underline":true}}',
    );
    expect(lines).toContain('@ext member.email {"style":{"fill":"red"}}');
    const plain = serializeErd(s0()).split('\n');
    expect(lines.filter((l) => !l.startsWith('@ext '))).toEqual(plain);
    expect(lines[0]).toBe('erd 1');
  });

  it('(2) 쓴 글을 다시 읽으면 S0-꾸밈과 같다', () => {
    const read = parseErd(serializeErd(s0Styled()));
    expect(read.errors).toEqual([]);
    expect(deepDiff(read.schema, s0Styled())).toEqual([]);
  });

  it('(3) style은 필드로 승격(style.extra.zz === 1), note는 extra에 남고 다시 쓴 줄이 같은 키를 가진다', () => {
    const line = '@ext orders.memo {"note":"x","style":{"bold":true,"zz":1}}';
    const read = parseErd(erdWith(line));
    expect(read.errors).toEqual([]);
    expect(memo(read.schema).style).toEqual({ bold: true, extra: { zz: 1 } });
    expect(memo(read.schema).extra).toEqual({ note: 'x' });
    expect(serializeErd(read.schema).split('\n')).toContain(line);
  });

  it('(4) 모양이 틀린 style은 오류 71 하나(그 줄, 키 style), style 없음, note는 extra', () => {
    const line = '@ext orders.memo {"style":{"bold":"yes"},"note":"x"}';
    const text = erdWith(line);
    const read = parseErd(text);
    expect(read.errors).toHaveLength(1);
    expect(read.errors[0]).toMatchObject({ code: 71, line: lineNo(text, line), detail: ['style'] });
    expect('style' in memo(read.schema)).toBe(false);
    expect(memo(read.schema).extra?.['note']).toBe('x');
  });

  it('(5) style이 객체가 아니면 오류 71 하나, style 없음', () => {
    const read = parseErd(erdWith('@ext orders.memo {"style":7}'));
    expect(read.errors).toHaveLength(1);
    expect(read.errors[0]?.code).toBe(71);
    expect('style' in memo(read.schema)).toBe(false);
    expect(memo(read.schema).extra).toBeUndefined();
  });

  it('(7) 꾸밈 없는 S0를 쓰면 컬럼 @ext 줄이 없고, 다시 읽으면 오류 0건', () => {
    const text = serializeErd(s0());
    expect(text).not.toMatch(/^@ext (member|orders)\./m);
    expect(parseErd(text).errors).toEqual([]);
  });

  it('승격 뒤 정규형: false 플래그와 빈 색은 지우고, 남는 것이 없으면 style 없음', () => {
    const read = parseErd(
      erdWith('@ext orders.memo {"style":{"bold":false,"color":"","fill":"red"}}'),
    );
    expect(memo(read.schema).style).toEqual({ fill: 'red' });
    const empty = parseErd(erdWith('@ext orders.memo {"style":{"italic":false}}'));
    expect(empty.errors).toEqual([]);
    expect('style' in memo(empty.schema)).toBe(false);
    expect(serializeErd(empty.schema)).toBe(serializeErd(s0()));
  });
});

/** 옛 빌드 흉내: COLUMN·PROMOTED_FIELDS에 style이 없는 코덱은 style을 모르는 키로 읽어 extra에 두고,
 * 쓸 때 알려진 필드 뒤에 모르는 키를 사전 순으로, 값은 키를 사전 순으로 다시 쓴다(object-codec encodeObject·canonicalJson) */
function oldBuildRewrite(json: string): string {
  const sorted = (value: unknown): unknown =>
    Array.isArray(value)
      ? value.map(sorted)
      : value !== null && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
          )
        : value;
  const doc = JSON.parse(json) as { tables: { columns: Record<string, unknown>[] }[] };
  for (const table of doc.tables) {
    table.columns = table.columns.map((column) => {
      const { style, ...known } = column;
      if (style === undefined) return column;
      const unknown = Object.keys(known).filter((k) => !OLD_COLUMN_KEYS.has(k));
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(known)) if (OLD_COLUMN_KEYS.has(k)) out[k] = known[k];
      const extras: Record<string, unknown> = { style };
      for (const k of unknown) extras[k] = known[k];
      for (const k of Object.keys(extras).sort()) out[k] = sorted(extras[k]);
      return out;
    });
  }
  return JSON.stringify(doc, null, 2) + '\n';
}

const OLD_COLUMN_KEYS = new Set([
  'id',
  'logicalName',
  'physicalName',
  'dataType',
  'length',
  'precision',
  'scale',
  'physicalTypes',
  'nullable',
  'primaryKey',
  'unique',
  'autoIncrement',
  'defaultValue',
  'comment',
]);

describe('AC-STY-004 JSON·YAML·옛 빌드·호스트 객체 (REQ-STY-004)', () => {
  it('(1) JSON 쓰기 → 읽기가 입력과 같다', () => {
    expect(deepDiff(parseJsonSchema(serializeJsonSchema(s0Styled())), s0Styled())).toEqual([]);
  });

  it('(2) YAML 쓰기 → 읽기가 입력과 같다', () => {
    expect(deepDiff(parseYamlSchema(serializeYamlSchema(s0Styled())), s0Styled())).toEqual([]);
  });

  it('(3) 옛 빌드가 다시 쓴 JSON(최상위 "style"이 모르는 키 자리)을 새 빌드가 읽으면 꾸밈을 잃지 않는다', () => {
    const old = oldBuildRewrite(serializeJsonSchema(s0Styled()));
    expect(old).toContain('"style"');
    const read = parseJsonSchema(old);
    expect(deepDiff(read, s0Styled())).toEqual([]);
    expect(memo(read).extra).toBeUndefined();
  });

  it('(3) 옛 빌드 .erd(@ext 줄에 style을 모르는 키로 씀)도 새 빌드가 승격한다', () => {
    // 옛 빌드는 style을 extra로 보관하고 `@ext <테이블>.<컬럼> <사전 순 JSON>`으로 쓴다(serialize.ts writeExtras) —
    // 새 빌드가 같은 꾸밈을 쓴 줄과 같은 모양이다
    const line = '@ext orders.memo {"style":{"bold":true,"fill":"yellow"}}';
    const modern = s0();
    columnOf(modern, 'orders', 'orders.memo').style = { bold: true, fill: 'yellow' };
    expect(serializeErd(modern).split('\n')).toContain(line);
    const read = parseErd(erdWith(line));
    expect(read.errors).toEqual([]);
    expect(memo(read.schema).style).toEqual({ bold: true, fill: 'yellow' });
    expect(memo(read.schema).extra).toBeUndefined();
    expect(deepDiff(read.schema, modern)).toEqual([]);
  });

  it('(4) 호스트가 extra에 둔 style을 createStore가 필드로 올린다', () => {
    const host = s0();
    columnOf(host, 'orders', 'orders.memo').extra = { style: { fill: 'red' } };
    const store = createStore(host);
    const after = memo(store.getSchema());
    expect(after.style?.fill).toBe('red');
    expect(after.extra?.['style']).toBeUndefined();
  });

  it('(4) 최상위 style이 이미 있으면 최상위 값을 쓰고, 모양이 틀린 extra.style은 INVALID_SCHEMA', () => {
    const both = s0();
    const c = columnOf(both, 'orders', 'orders.memo');
    c.style = { bold: true };
    c.extra = { style: { fill: 'red' }, keep: 1 };
    const after = memo(createStore(both).getSchema());
    expect(after.style).toEqual({ bold: true });
    expect(after.extra).toEqual({ keep: 1 });

    const bad = s0();
    columnOf(bad, 'orders', 'orders.memo').extra = { style: { bold: 'yes' } };
    expect(() => createStore(bad)).toThrow(/\$\.tables\[1\]\.columns\[1\]\.extra\.style/);
  });

  it('(5) 무작위 스키마 200개(꾸밈 포함)의 .erd·JSON·YAML 왕복이 모두 같다', () => {
    const failures: string[] = [];
    let styled = 0;
    for (let i = 0; i < 200; i++) {
      const seed = 0x57e1e000 + i;
      const s = parseJsonSchema(serializeJsonSchema(randomSchema(seed, { columnStyles: true })));
      if (s.tables.some((t) => t.columns.some((c) => c.style !== undefined))) styled++;
      try {
        expect(deepDiff(parseJsonSchema(serializeJsonSchema(s)), s)).toEqual([]);
        expect(deepDiff(parseYamlSchema(serializeYamlSchema(s)), s)).toEqual([]);
        const erd = parseErd(serializeErd(s));
        expect(erd.errors).toEqual([]);
        expect(deepDiff(erd.schema, s)).toEqual([]);
      } catch (error) {
        failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message.split('\n')[0]}`);
      }
    }
    expect(failures).toEqual([]);
    expect(styled).toBeGreaterThan(100);
  });
});

describe('AC-STY-005 DDL', () => {
  it('(4) S0-꾸밈의 DDL 다섯 방언이 꾸밈 없는 S0의 DDL과 바이트 같다', async () => {
    // ddl 소스는 @erd-js/core/dialects를 core 빌드 결과물로 읽는다(이 패키지 vitest 별칭 밖). 이 시험 하나만 빌드에 기대도록
    // 시험 안에서 가져온다 — 빌드 전에 돌려도 이 파일의 다른 시험은 돈다(로컬 CI는 빌드 뒤에 시험한다)
    const ddl = await import('../../../ddl/src/index.js');
    const adapters = [ddl.oracleDdl, ddl.mssqlDdl, ddl.postgresqlDdl, ddl.mysqlDdl, ddl.sqliteDdl];
    for (const adapter of adapters) {
      expect(adapter.serialize(s0Styled())).toBe(adapter.serialize(s0()));
    }
  });
});
