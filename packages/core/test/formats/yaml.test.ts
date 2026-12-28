// YAML 어댑터 (REQ-CORE-003·004·005·006, plan.md P5 / NC-08, design.md §2·§3.1).
// JSON 어댑터와 같은 규칙: 알려진 필드는 정해진 순서, 모르는 필드는 사전 순, 프로토타입 오염 방지, 모르는 열거값 거부.
// YAML 해석은 js-yaml CORE 스키마만 쓴다(사용자 정의 태그 없음).
import { describe, expect, it } from 'vitest';
import {
  createFormatRegistry,
  ErdError,
  loadSchema,
  parseJsonSchema,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema, yamlAdapter } from '../../src/yaml/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';

const SCHEMA_COUNT = 1000;
const SEEDS = Array.from({ length: SCHEMA_COUNT }, (_, i) => 0x9a410000 + i);

function failingSeeds(check: (seed: number) => void): string[] {
  const failures: string[] = [];
  for (const seed of SEEDS) {
    try {
      check(seed);
    } catch (error) {
      failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message.split('\n')[0]}`);
    }
  }
  return failures;
}

function caught(fn: () => unknown): ErdError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErdError) return error;
    throw error;
  }
  throw new Error('expected the call to throw');
}

const EMPTY: Schema = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };

describe('AC-CORE-001 무손실 왕복 (M6 부분: JSON → YAML → JSON 경로)', () => {
  it(`무작위 스키마 ${SCHEMA_COUNT}개를 JSON → YAML → JSON으로 바꾸면 원본과 깊은 비교로 같다 (실패 0)`, () => {
    const failures = failingSeeds((seed) => {
      const original = randomSchema(seed, { duplicateTableNames: seed % 2 === 0 });
      const fromJson = parseJsonSchema(serializeJsonSchema(original));
      const restored = parseJsonSchema(
        serializeJsonSchema(parseYamlSchema(serializeYamlSchema(fromJson))),
      );
      const differences = deepDiff(restored, original);
      if (differences.length > 0) throw new Error(differences.slice(0, 3).join('; '));
    });
    expect(failures).toEqual([]);
  });

  it('빈 스키마도 왕복하고 출력이 결정적이다', () => {
    const text = serializeYamlSchema(EMPTY);
    expect(text).toBe('version: 1\ntables: []\nrelationships: []\ngroups: []\nsubjectAreas: []\n');
    expect(deepDiff(parseYamlSchema(text), EMPTY)).toEqual([]);
  });

  it('등록부에 등록한 YAML 어댑터로도 같은 왕복이 된다', () => {
    const registry = createFormatRegistry();
    registry.register(yamlAdapter);
    const adapter = registry.get('yaml');
    const original = randomSchema(0x9a41ffff);
    expect(deepDiff(adapter.parse(adapter.serialize(original)), original)).toEqual([]);
  });
});

describe('AC-CORE-002 결정적 표준 모양 (YAML 형식)', () => {
  it(`무작위 스키마 ${SCHEMA_COUNT}개를 YAML로 두 번 쓰면 바이트 단위로 같고, 다시 읽어 쓴 텍스트도 같다`, () => {
    const failures = failingSeeds((seed) => {
      const schema = randomSchema(seed);
      const first = serializeYamlSchema(schema);
      if (serializeYamlSchema(schema) !== first) throw new Error('second serialization differs');
      if (serializeYamlSchema(parseYamlSchema(first)) !== first)
        throw new Error('not a fixed point');
      if (first.includes('\r') || !first.endsWith('\n') || first.endsWith('\n\n')) {
        throw new Error('line endings are not LF with a single trailing newline');
      }
    });
    expect(failures).toEqual([]);
  });

  it('키를 넣은 순서가 달라도 같은 모델이면 같은 텍스트를 낸다', () => {
    const a: Schema = {
      ...EMPTY,
      meta: { b: 1, a: { d: 2, c: 3 } },
      extra: { 'x-z': 1, 'x-a': 2 },
    };
    const b: Schema = {
      extra: { 'x-a': 2, 'x-z': 1 },
      meta: { a: { c: 3, d: 2 }, b: 1 },
      subjectAreas: [],
      groups: [],
      relationships: [],
      tables: [],
      version: 1,
    };
    expect(serializeYamlSchema(a)).toBe(serializeYamlSchema(b));
  });

  it('알려진 필드는 정해진 순서로, 모르는 필드는 사전 순으로 같은 매핑 안에 쓴다', () => {
    const text = serializeYamlSchema({
      ...EMPTY,
      tables: [
        {
          extra: { 'x-b': true, 'x-a': 'keep' },
          columns: [],
          physicalName: 'member',
          id: 'member',
        },
      ],
    });
    expect(text).toBe(
      [
        'version: 1',
        'tables:',
        '  - id: member',
        '    physicalName: member',
        '    columns: []',
        '    x-a: keep',
        '    x-b: true',
        'relationships: []',
        'groups: []',
        'subjectAreas: []',
        '',
      ].join('\n'),
    );
  });

  it('YAML에서 다른 뜻으로 읽힐 문자열(yes, null, 1e3, ~, 앞 공백)을 문자열 그대로 되읽는다', () => {
    const tricky = [
      'yes',
      'No',
      'null',
      '~',
      '1e3',
      '0x1F',
      '.5',
      '12:30',
      'a: b',
      '- x',
      '  lead',
      '',
    ];
    const schema: Schema = {
      ...EMPTY,
      meta: Object.fromEntries(tricky.map((v, i) => [`k${i}`, v])),
    };
    expect(deepDiff(parseYamlSchema(serializeYamlSchema(schema)), schema)).toEqual([]);
  });
});

describe('YAML 어댑터 — 불러오기 규칙 (JSON 어댑터와 같음)', () => {
  it('ownedChildColumnIds를 정규화된 모양으로 읽는다', () => {
    const schema = parseYamlSchema(
      [
        'version: 1',
        'tables: []',
        'relationships:',
        '  - id: r',
        '    parentTableId: p',
        '    parentColumnIds: [p.a, p.b]',
        '    childTableId: c',
        '    childColumnIds: [c.a, c.b]',
        '    ownedChildColumnIds: [c.b, c.a]',
        '    identifying: false',
        '    parentCardinality: one',
        '    childCardinality: zeroOrMany',
        'groups: []',
        'subjectAreas: []',
        '',
      ].join('\n'),
    );
    expect('ownedChildColumnIds' in (schema.relationships[0] ?? {})).toBe(false);
  });

  it('모르는 열거값은 위치를 담은 INVALID_SCHEMA 오류로 거부한다(사용자 결정: 보존하지 않음)', () => {
    const error = caught(() =>
      parseYamlSchema(
        [
          'version: 1',
          'tables: []',
          'relationships:',
          '  - {id: r, parentTableId: p, parentColumnIds: [], childTableId: c, childColumnIds: [],',
          '     identifying: false, parentCardinality: many, childCardinality: one}',
          'groups: []',
          'subjectAreas: []',
        ].join('\n'),
      ),
    );
    expect(error.code).toBe('INVALID_SCHEMA');
    expect(error.message).toMatch(
      /\$\.relationships\[0\]\.parentCardinality: expected one of one, zeroOrOne/,
    );
  });

  it.each([
    ['문서가 객체가 아님', '- 1\n- 2\n', /\$: expected object/],
    ['버전 다름', 'version: 2\n', /\$\.version: expected 1/],
    [
      'YAML 1.1 날짜는 문자열이라 버전 숫자가 아님',
      'version: 2001-12-14\n',
      /\$\.version: expected 1/,
    ],
    [
      '숫자가 아닌 무한대',
      'version: 1\ntables: []\nrelationships: []\ngroups: []\nsubjectAreas: []\nmeta: {x: .inf}\n',
      /\$\["meta"\]\["x"\]: expected finite number/,
    ],
    [
      'NaN',
      'version: 1\ntables: []\nrelationships: []\ngroups: []\nsubjectAreas: []\nx-n: .nan\n',
      /expected finite number/,
    ],
  ])(
    '구조가 틀린 입력(%s)은 위치를 담은 INVALID_SCHEMA 오류로 거부한다',
    (_label, input, message) => {
      const error = caught(() => parseYamlSchema(input));
      expect(error.code).toBe('INVALID_SCHEMA');
      expect(error.message).toMatch(message);
    },
  );

  it.each([
    ['닫히지 않은 흐름 시퀀스', 'version: 1\ntables: [\n', 3, 1],
    ['잘못된 들여쓰기', 'version: 1\n  tables: []\n', 2, 9],
    ['중복 키', 'version: 1\nversion: 1\n', 2, 1],
    ['js 함수 태그(사용자 정의 태그 없음)', 'version: !!js/function "x"\n', 1, 10],
    ['binary 태그(CORE 스키마 밖)', 'version: !!binary aGk=\n', 1, 10],
    ['별칭(펼치기 공격 방지)', 'a: &x {k: 1}\nb: *x\n', 2, 5],
    ['빈 입력', '', 1, 1],
    ['문서 둘', 'version: 1\n---\nversion: 1\n', 1, 1],
  ])(
    'YAML 문법 오류(%s)는 1부터 센 줄·열을 담은 INVALID_YAML 오류로 거부한다',
    (_label, input, line, column) => {
      const error = caught(() => parseYamlSchema(input));
      expect(error.code).toBe('INVALID_YAML');
      expect(error.message).toContain(`line ${line}, column ${column}`);
    },
  );

  it('신뢰할 수 없는 입력의 __proto__·constructor·prototype 키를 모르는 필드로 보관하고 프로토타입을 바꾸지 않는다', () => {
    const text = [
      'version: 1',
      'tables:',
      '  - id: t',
      '    physicalName: t',
      '    columns: []',
      '    __proto__: {polluted: table}',
      '    constructor: {prototype: {polluted: ctor}}',
      '    prototype: {polluted: proto}',
      'relationships: []',
      'groups: []',
      'subjectAreas: []',
      'meta:',
      '  __proto__: {polluted: meta}',
      '  nested: {__proto__: {polluted: nested}}',
      '__proto__: {polluted: schema}',
      '',
    ].join('\n');
    const schema = parseYamlSchema(text);
    const table = schema.tables[0];

    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(schema)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(table)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(table?.extra)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(schema.meta)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(schema.meta?.['nested'])).toBe(Object.prototype);
    expect(Object.getOwnPropertyNames(table?.extra).sort()).toEqual([
      '__proto__',
      'constructor',
      'prototype',
    ]);
    expect(Object.getOwnPropertyDescriptor(schema.extra, '__proto__')?.value).toEqual({
      polluted: 'schema',
    });

    // 다시 쓴 텍스트에 키가 그대로 남고, JSON 왕복과 같은 모델이다.
    const again = serializeYamlSchema(schema);
    expect(again).toContain('__proto__:');
    expect(serializeYamlSchema(parseYamlSchema(again))).toBe(again);
    expect(deepDiff(parseJsonSchema(serializeJsonSchema(schema)), schema)).toEqual([]);
  });
});

describe('YAML 어댑터 — 등록 (plan.md P5: 호스트가 등록, 기본 등록부에는 없음)', () => {
  it('기본 등록부에는 yaml이 없고, 등록하지 않고 찾으면 ADAPTER_NOT_REGISTERED 오류를 던진다', () => {
    const registry = createFormatRegistry();
    expect(registry.has('yaml')).toBe(false);
    expect(caught(() => registry.get('yaml')).code).toBe('ADAPTER_NOT_REGISTERED');
  });

  it('호스트가 등록하면 이름 yaml로 찾을 수 있고 목록 끝에 붙는다', () => {
    const registry = createFormatRegistry();
    registry.register(yamlAdapter);
    expect(registry.get('yaml')).toBe(yamlAdapter);
    expect(registry.list()).toEqual(['json', 'erd', 'yaml']);
    expect(caught(() => registry.register(yamlAdapter)).code).toBe('ADAPTER_ALREADY_REGISTERED');
  });
});

describe('YAML 불러오기 경로 — loadSchema(text, yamlAdapter) (REQ-CORE-020, M5 검사)', () => {
  it('YAML 문법 오류는 던지지 않고 errors에 1부터 센 줄·열로 돌려준다. 스키마는 빈 스키마다', () => {
    const loaded = loadSchema('version: 1\ntables: [\n', yamlAdapter);
    expect(loaded.errors).toHaveLength(1);
    expect(loaded.errors[0]).toMatchObject({ line: 3, column: 1 });
    expect(loaded.errors[0]?.message).toMatch(/indentation/);
    expect(deepDiff(loaded.schema, EMPTY)).toEqual([]);
    expect(loaded.findings).toEqual([]);
  });

  it('구조가 틀린 YAML(모르는 열거값)은 JSON과 같이 INVALID_SCHEMA 오류를 던진다', () => {
    const text =
      'version: 1\ntables: []\nrelationships: []\ngroups: []\nsubjectAreas: []\nview: {names: all, notation: ie, visibleFields: []}\n';
    expect(caught(() => loadSchema(text, yamlAdapter)).code).toBe('INVALID_SCHEMA');
  });

  it('불러오기 검사 열 종류를 JSON과 똑같이 돌린다: 같은 스키마의 JSON·YAML 결과가 같다', () => {
    const broken: Schema = {
      ...EMPTY,
      tables: [
        {
          id: 'a',
          physicalName: 'a',
          columns: [
            { id: 'a.id', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
          ],
        },
        {
          id: 'b',
          physicalName: 'b',
          groupId: 'missing-group',
          columns: [
            {
              id: 'b.a_id',
              physicalName: 'a_id',
              dataType: 'BIGINT',
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [
        {
          id: 'r',
          parentTableId: 'a',
          parentColumnIds: ['a.id'],
          childTableId: 'b',
          childColumnIds: ['b.a_id'],
          identifying: false,
          parentCardinality: 'zeroOrOne',
          childCardinality: 'zeroOrMany',
        },
      ],
    };
    const fromYaml = loadSchema(serializeYamlSchema(broken), yamlAdapter);
    const fromJson = loadSchema(serializeJsonSchema(broken));
    expect(fromYaml.errors).toEqual([]);
    expect(fromYaml.findings.map((f) => `${f.code}:${f.severity}`)).toEqual([
      'FK_TYPE_MISMATCH:warning',
      'GROUP_MISSING_REF:invalid',
    ]);
    expect(fromYaml.findings).toEqual(fromJson.findings);
    expect(deepDiff(fromYaml.schema, fromJson.schema)).toEqual([]);
  });
});
