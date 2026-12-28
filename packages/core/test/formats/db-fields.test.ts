// AC-DB-007의 JSON·YAML 부분 (REQ-DB-007, design.md §5.1·§5.2), AC-DB-009의 JSON·YAML 부분 (REQ-DB-009).
// `erd`의 `@target`·`@dbtype`은 M2 몫이다(plan.md §F).
import { describe, expect, it } from 'vitest';
import {
  loadSchema,
  normalizeSchema,
  parseJsonSchema,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { column, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';

const SEEDS = 1000;

function sample(): Schema {
  return {
    ...schema([
      table('member', [
        column('member', 'email', 'VARCHAR', {
          length: 255,
          physicalTypes: { postgresql: 'VARCHAR(255)', mssql: 'nvarchar(255)', oracle: 'CLOB' },
        }),
      ]),
    ]),
    target: 'oracle',
  };
}

describe('AC-DB-007 JSON 필드 위치', () => {
  it('target은 version 바로 뒤, physicalTypes는 scale 바로 뒤이고 그 안의 키는 사전 순이다', () => {
    const s = sample();
    const c = s.tables[0]?.columns[0];
    if (c === undefined) throw new Error('fixture');
    c.scale = 2;
    c.comment = 'note';
    const value = JSON.parse(serializeJsonSchema(s)) as Record<string, unknown>;
    expect(Object.keys(value).slice(0, 2)).toEqual(['version', 'target']);
    const columnKeys = Object.keys(
      (value['tables'] as { columns: Record<string, unknown>[] }[])[0]?.columns[0] ?? {},
    );
    expect(columnKeys.indexOf('physicalTypes')).toBe(columnKeys.indexOf('scale') + 1);
    const json = serializeJsonSchema(s);
    expect(json).toContain(
      '"physicalTypes": {\n            "mssql": "nvarchar(255)",\n            "oracle": "CLOB",\n            "postgresql": "VARCHAR(255)"\n          }',
    );
  });

  it('대상·재정의가 없는 스키마의 출력에는 두 키가 없다', () => {
    const json = serializeJsonSchema(schema([table('t', [column('t', 'id', 'INT')])]));
    expect(json).not.toContain('"target"');
    expect(json).not.toContain('"physicalTypes"');
  });
});

describe('AC-DB-007 JSON·YAML 왕복 (무작위 스키마, target·overrides 선택)', () => {
  it(`시드 ${SEEDS}개: JSON·YAML로 쓰고 읽으면 깊은 비교로 같고, JSON → YAML → JSON 한 바퀴 뒤 JSON 텍스트가 바이트 단위로 같다`, () => {
    let withTarget = 0;
    let withOverrides = 0;
    for (let seed = 0; seed < SEEDS; seed++) {
      const s = randomSchema(seed, { target: true, overrides: true });
      if (s.target !== undefined) withTarget++;
      if (s.tables.some((t) => t.columns.some((c) => c.physicalTypes !== undefined)))
        withOverrides++;
      const json = serializeJsonSchema(s);
      expect(deepDiff(parseJsonSchema(json), s), `json seed ${seed}`).toEqual([]);
      const yaml = serializeYamlSchema(s);
      expect(deepDiff(parseYamlSchema(yaml), s), `yaml seed ${seed}`).toEqual([]);
      const lap = serializeJsonSchema(parseYamlSchema(serializeYamlSchema(parseJsonSchema(json))));
      expect(lap, `lap seed ${seed}`).toBe(json);
    }
    // 생성기가 실제로 두 필드를 만들었는지(빈 시험 방지)
    expect(withTarget).toBe(SEEDS);
    expect(withOverrides).toBeGreaterThan(SEEDS / 2);
  });
});

describe('AC-DB-007 빈 재정의 묶음 정규화 (읽기 경로)', () => {
  const doc = JSON.stringify({
    version: 1,
    tables: [
      {
        id: 't',
        physicalName: 't',
        columns: [
          {
            id: 't.c',
            physicalName: 'c',
            dataType: 'VARCHAR',
            physicalTypes: {},
            nullable: true,
            primaryKey: false,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  });

  it('JSON을 읽으면 그 컬럼에 physicalTypes 키가 없고, 다시 쓴 JSON에도 없다', () => {
    for (const read of [parseJsonSchema(doc), loadSchema(doc).schema]) {
      const c = read.tables[0]?.columns[0];
      expect(c !== undefined && Object.hasOwn(c, 'physicalTypes')).toBe(false);
      expect(serializeJsonSchema(read)).not.toContain('physicalTypes');
    }
  });

  it('같은 테이블의 다른 컬럼(재정의 있음·없음)은 그대로 두고, 빈 묶음이 없으면 같은 스키마 객체를 돌려준다', () => {
    const s = schema([
      table('t', [
        column('t', 'a', 'INT', { physicalTypes: {} }),
        column('t', 'b', 'INT', { physicalTypes: { oracle: 'NUMBER(9)' } }),
        column('t', 'c', 'INT'),
      ]),
    ]);
    const read = parseJsonSchema(serializeJsonSchema(s));
    expect(read.tables[0]?.columns.map((c) => c.physicalTypes)).toEqual([
      undefined,
      { oracle: 'NUMBER(9)' },
      undefined,
    ]);
    const plain = schema([table('t', [column('t', 'c', 'INT')])]);
    expect(normalizeSchema(plain)).toBe(plain);
  });

  it('YAML 경로도 같다', () => {
    const read = parseYamlSchema(serializeYamlSchema(JSON.parse(doc) as Schema));
    const c = read.tables[0]?.columns[0];
    expect(c !== undefined && Object.hasOwn(c, 'physicalTypes')).toBe(false);
  });
});

describe('AC-DB-009 모르는 대상·DB 키 보존 (JSON·YAML)', () => {
  const doc = JSON.stringify(
    {
      version: 1,
      target: 'mariadb',
      tables: [
        {
          id: 'member',
          physicalName: 'member',
          columns: [
            {
              id: 'member.email',
              physicalName: 'email',
              dataType: 'VARCHAR',
              physicalTypes: { duckdb: 'VARCHAR' },
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    },
    null,
    2,
  );

  it('오류 없이 읽고 같은 형식으로 다시 쓰면 값이 원래 자리에 그대로 있다', () => {
    const result = loadSchema(doc);
    expect(result.errors).toEqual([]);
    expect(result.schema.target).toBe('mariadb');
    expect(result.schema.tables[0]?.columns[0]?.physicalTypes).toEqual({ duckdb: 'VARCHAR' });
    expect(serializeJsonSchema(result.schema)).toBe(`${doc}\n`);
    const yaml = serializeYamlSchema(result.schema);
    expect(serializeYamlSchema(parseYamlSchema(yaml))).toBe(yaml);
    expect(parseYamlSchema(yaml).target).toBe('mariadb');
  });
});

describe('잘못된 모양은 INVALID_SCHEMA (관대한 문자열 코덱, design.md §5.2)', () => {
  const base = (patch: Record<string, unknown>, columnPatch: Record<string, unknown> = {}) =>
    JSON.stringify({
      version: 1,
      ...patch,
      tables: [
        {
          id: 't',
          physicalName: 't',
          columns: [
            {
              id: 't.c',
              physicalName: 'c',
              dataType: 'X',
              nullable: true,
              primaryKey: false,
              ...columnPatch,
            },
          ],
        },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    });

  it('문자열이 아닌 target, 문자열 값 객체가 아닌 physicalTypes는 위치를 담아 거부한다', () => {
    expect(() => parseJsonSchema(base({ target: 5 }))).toThrow(/\$\.target: expected string/);
    expect(() => parseJsonSchema(base({}, { physicalTypes: ['x'] }))).toThrow(
      /physicalTypes: expected object/,
    );
    expect(() => parseJsonSchema(base({}, { physicalTypes: { oracle: 1 } }))).toThrow(
      /physicalTypes\["oracle"\]: expected string/,
    );
  });

  it('`__proto__` 같은 DB 키도 자기 속성으로만 만든다', () => {
    const read = parseJsonSchema(base({}, { physicalTypes: { ['__proto__']: 'X' } }));
    const bundle = read.tables[0]?.columns[0]?.physicalTypes ?? {};
    expect(Object.getPrototypeOf(bundle)).toBe(Object.prototype);
    expect(Object.keys(bundle)).toEqual(['__proto__']);
  });
});
