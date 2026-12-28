import { describe, expect, it } from 'vitest';
import {
  ErdError,
  jsonAdapter,
  parseJsonSchema,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';

const SCHEMA_COUNT = 1000;
const SEEDS = Array.from({ length: SCHEMA_COUNT }, (_, i) => 0x5eed0000 + i);

function caught(fn: () => unknown): ErdError {
  try {
    fn();
  } catch (error) {
    if (error instanceof ErdError) return error;
    throw error;
  }
  throw new Error('expected the call to throw');
}

/** 실패한 시드와 이유를 모은다. 실패 시 시드를 출력하기 위해서다(acceptance.md 공통 조건). */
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

describe('AC-CORE-001 무손실 왕복 — 생성기 전제 조건', () => {
  it(`무작위 스키마 ${SCHEMA_COUNT}개가 요구한 요소를 모두 포함한다`, () => {
    const seen = new Set<string>();
    const mark = (cond: boolean, label: string): void => {
      if (cond) seen.add(label);
    };
    const hasProto = (o: object | undefined): boolean =>
      o !== undefined && Object.prototype.hasOwnProperty.call(o, '__proto__');

    for (const seed of SEEDS) {
      const s = randomSchema(seed);
      mark(s.view !== undefined, 'view');
      mark(s.view?.viewport !== undefined, 'view.viewport');
      mark(s.view?.subjectAreaId !== undefined, 'view.subjectAreaId');
      mark(s.view?.extra !== undefined, 'view.extra');
      mark(s.view?.viewport?.extra !== undefined, 'viewport.extra');
      mark(s.meta !== undefined, 'meta');
      mark(s.extra !== undefined, 'schema.extra');
      mark(hasProto(s.extra), 'extra.__proto__');
      for (const t of s.tables) {
        mark(t.logicalName !== undefined, 'table.logicalName');
        mark(t.comment !== undefined, 'table.comment');
        mark(t.indexes !== undefined, 'table.indexes');
        mark(t.position !== undefined, 'table.position');
        mark(t.position?.extra !== undefined, 'position.extra');
        mark(t.color !== undefined, 'table.color');
        mark(t.collapsed !== undefined, 'table.collapsed');
        mark(t.groupId !== undefined, 'table.groupId');
        mark(t.extra !== undefined, 'table.extra');
        mark(hasProto(t.extra), 'extra.__proto__');
        mark(t.id !== t.physicalName, 'table.nonDefaultId');
        mark(/[가-힣]/.test(t.physicalName), 'name.korean');
        mark(/\p{Extended_Pictographic}/u.test(t.physicalName), 'name.emoji');
        mark(t.physicalName.includes('"'), 'name.quote');
        mark(t.physicalName.includes('`'), 'name.backtick');
        for (const c of t.columns) {
          for (const key of [
            'logicalName',
            'length',
            'precision',
            'scale',
            'unique',
            'autoIncrement',
            'defaultValue',
            'comment',
            'extra',
          ] as const) {
            mark(c[key] !== undefined, `column.${key}`);
          }
          mark(c.id !== `${t.id}.${c.physicalName}`, 'column.nonDefaultId');
          mark(/[가-힣]/.test(c.logicalName ?? ''), 'name.korean');
          mark(/\p{Extended_Pictographic}/u.test(c.logicalName ?? ''), 'name.emoji');
        }
        for (const ix of t.indexes ?? []) {
          mark(ix.unique !== undefined, 'index.unique');
          mark(ix.extra !== undefined, 'index.extra');
          mark(ix.id !== `${t.id}:ix:${ix.name}`, 'index.nonDefaultId');
        }
      }
      for (const r of s.relationships) {
        mark(r.name !== undefined, 'rel.name');
        mark(r.onDelete !== undefined, 'rel.onDelete');
        mark(r.onUpdate !== undefined, 'rel.onUpdate');
        mark(r.extra !== undefined, 'rel.extra');
        mark(r.parentTableId === r.childTableId, 'rel.selfReference');
        mark(r.ownedChildColumnIds === undefined, 'rel.ownedOmitted');
        mark(
          r.ownedChildColumnIds !== undefined &&
            r.ownedChildColumnIds.length < r.childColumnIds.length,
          'rel.linkedColumns',
        );
        mark(r.ownedChildColumnIds?.length === 0, 'rel.allLinked');
        mark(!r.id.includes('(') || !r.id.includes(')-'), 'rel.nonDefaultId');
      }
      for (const g of s.groups) {
        mark(g.color !== undefined, 'group.color');
        mark(g.collapsed !== undefined, 'group.collapsed');
        mark(g.extra !== undefined, 'group.extra');
        mark(g.id.startsWith('grp-'), 'group.nonDefaultId');
      }
      for (const a of s.subjectAreas) {
        mark(a.extra !== undefined, 'area.extra');
        mark(a.id.startsWith('area-'), 'area.nonDefaultId');
      }
    }

    const required = [
      'view',
      'view.viewport',
      'view.subjectAreaId',
      'view.extra',
      'viewport.extra',
      'meta',
      'schema.extra',
      'extra.__proto__',
      'table.logicalName',
      'table.comment',
      'table.indexes',
      'table.position',
      'position.extra',
      'table.color',
      'table.collapsed',
      'table.groupId',
      'table.extra',
      'table.nonDefaultId',
      'column.logicalName',
      'column.length',
      'column.precision',
      'column.scale',
      'column.unique',
      'column.autoIncrement',
      'column.defaultValue',
      'column.comment',
      'column.extra',
      'column.nonDefaultId',
      'index.unique',
      'index.extra',
      'index.nonDefaultId',
      'rel.name',
      'rel.onDelete',
      'rel.onUpdate',
      'rel.extra',
      'rel.selfReference',
      'rel.ownedOmitted',
      'rel.linkedColumns',
      'rel.allLinked',
      'rel.nonDefaultId',
      'group.color',
      'group.collapsed',
      'group.extra',
      'group.nonDefaultId',
      'area.extra',
      'area.nonDefaultId',
      'name.korean',
      'name.emoji',
      'name.quote',
      'name.backtick',
    ];
    expect(required.filter((label) => !seen.has(label))).toEqual([]);
  });

  it('같은 시드는 같은 스키마를 만든다', () => {
    expect(deepDiff(randomSchema(42), randomSchema(42))).toEqual([]);
  });
});

describe('AC-CORE-001 무손실 왕복 (M1 부분: JSON → JSON 경로)', () => {
  it(`무작위 스키마 ${SCHEMA_COUNT}개를 JSON으로 썼다 읽으면 원본과 깊은 비교로 같다 (실패 0)`, () => {
    const failures = failingSeeds((seed) => {
      const original = randomSchema(seed);
      const restored = jsonAdapter.parse(jsonAdapter.serialize(original));
      const differences = deepDiff(restored, original);
      if (differences.length > 0) throw new Error(differences.slice(0, 3).join('; '));
    });
    expect(failures).toEqual([]);
  });

  it(`무작위 스키마 ${SCHEMA_COUNT}개를 두 번 직렬화하면 바이트 단위로 같다`, () => {
    const failures = failingSeeds((seed) => {
      const schema = randomSchema(seed);
      const first = serializeJsonSchema(schema);
      expect(serializeJsonSchema(schema)).toBe(first);
      // 다시 읽어 쓴 텍스트도 같다(고정점).
      expect(serializeJsonSchema(parseJsonSchema(first))).toBe(first);
    });
    expect(failures).toEqual([]);
  });
});

describe('JSON 어댑터 — 결정적 출력', () => {
  it('키를 넣은 순서가 달라도 같은 모델이면 같은 텍스트를 낸다', () => {
    const a: Schema = {
      version: 1,
      tables: [],
      relationships: [],
      groups: [],
      subjectAreas: [],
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
    expect(serializeJsonSchema(a)).toBe(serializeJsonSchema(b));
  });

  it('알려진 필드는 정해진 순서로, 모르는 필드는 사전 순으로 같은 객체 안에 쓴다', () => {
    const text = serializeJsonSchema({
      version: 1,
      tables: [
        {
          extra: { 'x-b': true, 'x-a': 'keep' },
          columns: [],
          physicalName: 'member',
          id: 'member',
        },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    });
    expect(text).toBe(
      [
        '{',
        '  "version": 1,',
        '  "tables": [',
        '    {',
        '      "id": "member",',
        '      "physicalName": "member",',
        '      "columns": [],',
        '      "x-a": "keep",',
        '      "x-b": true',
        '    }',
        '  ],',
        '  "relationships": [],',
        '  "groups": [],',
        '  "subjectAreas": []',
        '}',
        '',
      ].join('\n'),
    );
  });
});

describe('JSON 어댑터 — 불러오기', () => {
  it('ownedChildColumnIds를 정규화된 모양으로 읽는다', () => {
    const schema = parseJsonSchema(
      JSON.stringify({
        version: 1,
        tables: [],
        relationships: [
          {
            id: 'r',
            parentTableId: 'p',
            parentColumnIds: ['p.a', 'p.b'],
            childTableId: 'c',
            childColumnIds: ['c.a', 'c.b'],
            ownedChildColumnIds: ['c.b', 'c.a'],
            identifying: false,
            parentCardinality: 'one',
            childCardinality: 'zeroOrMany',
          },
        ],
        groups: [],
        subjectAreas: [],
      }),
    );
    expect('ownedChildColumnIds' in (schema.relationships[0] ?? {})).toBe(false);
  });

  it('유효하지 않은 스키마(관계가 없는 컬럼을 가리킴)도 그대로 보존한다', () => {
    const invalid: Schema = {
      version: 1,
      tables: [],
      relationships: [
        {
          id: 'r',
          parentTableId: 'missing',
          parentColumnIds: ['missing.a'],
          childTableId: 'gone',
          childColumnIds: ['gone.a'],
          ownedChildColumnIds: ['not-a-child'],
          identifying: true,
          parentCardinality: 'zeroOrOne',
          childCardinality: 'one',
        },
      ],
      groups: [],
      subjectAreas: [],
    };
    expect(parseJsonSchema(serializeJsonSchema(invalid))).toStrictEqual(invalid);
  });

  it.each([
    ['JSON 문법 오류', '{', 'INVALID_JSON', /Invalid JSON/],
    ['배열', '[]', 'INVALID_SCHEMA', /\$: expected object/],
    ['버전 다름', '{"version":2}', 'INVALID_SCHEMA', /\$\.version: expected 1/],
    [
      '필수 배열 누락',
      '{"version":1,"relationships":[],"groups":[],"subjectAreas":[]}',
      'INVALID_SCHEMA',
      /\$\.tables: expected array/,
    ],
    [
      '컬럼 타입 오류',
      '{"version":1,"tables":[{"id":"t","physicalName":"t","columns":[{"id":"c","physicalName":"c","dataType":"INT","nullable":"no","primaryKey":false}]}],"relationships":[],"groups":[],"subjectAreas":[]}',
      'INVALID_SCHEMA',
      /\$\.tables\[0\]\.columns\[0\]\.nullable: expected boolean/,
    ],
    [
      '열거값 오류',
      '{"version":1,"tables":[],"relationships":[{"id":"r","parentTableId":"p","parentColumnIds":[],"childTableId":"c","childColumnIds":[],"identifying":false,"parentCardinality":"many","childCardinality":"one"}],"groups":[],"subjectAreas":[]}',
      'INVALID_SCHEMA',
      /\$\.relationships\[0\]\.parentCardinality: expected one of one, zeroOrOne/,
    ],
    [
      '문자열 배열 오류',
      '{"version":1,"tables":[],"relationships":[],"groups":[],"subjectAreas":[{"id":"a","name":"a","tableIds":[1]}]}',
      'INVALID_SCHEMA',
      /\$\.subjectAreas\[0\]\.tableIds\[0\]: expected string/,
    ],
    [
      '위치 숫자 오류',
      '{"version":1,"tables":[{"id":"t","physicalName":"t","columns":[],"position":{"x":"1","y":2}}],"relationships":[],"groups":[],"subjectAreas":[]}',
      'INVALID_SCHEMA',
      /\$\.tables\[0\]\.position\.x: expected number/,
    ],
    [
      'meta가 객체가 아님',
      '{"version":1,"tables":[],"relationships":[],"groups":[],"subjectAreas":[],"meta":[]}',
      'INVALID_SCHEMA',
      /\$\.meta: expected object/,
    ],
    [
      '필수 문자열 누락',
      '{"version":1,"tables":[{"physicalName":"t","columns":[]}],"relationships":[],"groups":[],"subjectAreas":[]}',
      'INVALID_SCHEMA',
      /\$\.tables\[0\]\.id: expected string/,
    ],
  ])('구조가 틀린 입력(%s)은 위치를 담은 오류로 거부한다', (_label, input, code, message) => {
    const error = caught(() => parseJsonSchema(input));
    expect(error.code).toBe(code);
    expect(error.message).toMatch(message);
  });
});

describe('JSON 어댑터 — 신뢰할 수 없는 입력의 프로토타입 오염 방지', () => {
  it('__proto__·constructor·prototype 키를 모르는 필드로 보관하고 프로토타입을 바꾸지 않는다', () => {
    // JSON.stringify는 객체 리터럴의 __proto__를 키로 쓰지 않으므로 텍스트를 직접 만든다.
    const text =
      '{"version":1,"tables":[{"id":"t","physicalName":"t","columns":[],' +
      '"__proto__":{"polluted":"table"},"constructor":{"prototype":{"polluted":"ctor"}},' +
      '"prototype":{"polluted":"proto"}}],"relationships":[],"groups":[],"subjectAreas":[],' +
      '"meta":{"__proto__":{"polluted":"meta"},"nested":{"__proto__":{"polluted":"nested"}}},' +
      '"__proto__":{"polluted":"schema"}}';

    const schema = parseJsonSchema(text);
    const table = schema.tables[0];

    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(schema)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(table)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(table?.extra)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(schema.meta)).toBe(Object.prototype);
    expect(Object.getOwnPropertyNames(table?.extra).sort()).toEqual([
      '__proto__',
      'constructor',
      'prototype',
    ]);
    expect(Object.getOwnPropertyDescriptor(schema.extra, '__proto__')?.value).toEqual({
      polluted: 'schema',
    });

    // 다시 쓴 텍스트에 키가 그대로 남는다(왕복 보존).
    const again = serializeJsonSchema(schema);
    expect(again).toContain('"__proto__": {');
    expect(serializeJsonSchema(parseJsonSchema(again))).toBe(again);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
});

describe('JSON 어댑터 — 직렬화 입력 검사', () => {
  it('모르는 필드 이름이 알려진 필드와 겹치면 데이터를 덮어쓰지 않고 거부한다', () => {
    const error = caught(() =>
      serializeJsonSchema({
        version: 1,
        tables: [{ id: 't', physicalName: 't', columns: [], extra: { id: 'other' } }],
        relationships: [],
        groups: [],
        subjectAreas: [],
      }),
    );
    expect(error.code).toBe('INVALID_SCHEMA');
    expect(error.message).toMatch(/\$\.tables\[0\]: unknown field "id" collides/);
  });

  const empty: Schema = {
    version: 1,
    tables: [],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };

  it('필수 필드가 빠진 모델은 쓰지 않고 거부한다', () => {
    const error = caught(() =>
      serializeJsonSchema({
        ...empty,
        tables: [{ id: 't', columns: [] } as unknown as Schema['tables'][number]],
      }),
    );
    expect(error.code).toBe('INVALID_SCHEMA');
    expect(error.message).toMatch(/\$\.tables\[0\]\.physicalName: expected string/);
  });

  it.each([
    ['undefined', undefined, /expected JSON value/],
    ['NaN', Number.NaN, /expected finite number/],
    ['Infinity', Number.POSITIVE_INFINITY, /expected finite number/],
    ['함수', () => 1, /expected JSON value/],
    ['Date 객체', new Date(0), /expected JSON value/],
  ])(
    'JSON으로 표현할 수 없는 모르는 필드 값(%s)은 조용히 잃지 않고 거부한다',
    (_l, value, message) => {
      const error = caught(() =>
        serializeJsonSchema({ ...empty, extra: { 'x-bad': value as never } }),
      );
      expect(error.code).toBe('INVALID_SCHEMA');
      expect(error.message).toMatch(message);
      expect(error.message).toContain('$.extra["x-bad"]');
    },
  );

  it('meta 안 깊은 곳의 표현할 수 없는 값도 경로와 함께 거부한다', () => {
    const error = caught(() =>
      serializeJsonSchema({ ...empty, meta: { a: [1, { b: Number.NaN as never }] } }),
    );
    expect(error.message).toMatch(/\$\.meta\["a"\]\[1\]\["b"\]: expected finite number/);
  });
});
