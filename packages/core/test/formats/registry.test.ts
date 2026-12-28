import { describe, expect, it } from 'vitest';
import { createFormatRegistry, erdAdapter, ErdError, jsonAdapter } from '../../src/model/index.js';
import type { FormatAdapter, Schema } from '../../src/model/index.js';

// 등록부 규칙 시험용 어댑터. 별도 패키지의 더미 어댑터 등록(AC-CORE-007)은
// packages/dummy-adapter/test/registry.test.ts가 판정한다(core는 그 패키지에 의존하지 않는다).
const HEADER = 'dummy 1\n';
const dummyAdapter: FormatAdapter = {
  name: 'dummy',
  parse: (text) => JSON.parse(text.slice(HEADER.length)) as Schema,
  serialize: (schema) => HEADER + JSON.stringify(schema),
};

const schema: Schema = {
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      columns: [
        {
          id: 'member.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

function caught(fn: () => unknown): unknown {
  try {
    fn();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
}

describe('AC-CORE-007 형식 어댑터 확장 지점 (core 쪽: json + erd 기본 등록, yaml 미등록 오류)', () => {
  it('기본 등록부에는 json과 erd 어댑터가 등록되어 있다', () => {
    const registry = createFormatRegistry();
    expect(registry.list()).toEqual(['json', 'erd']);
    expect(registry.get('json')).toBe(jsonAdapter);
    expect(registry.get('erd')).toBe(erdAdapter);
  });

  it('어댑터를 등록하면 목록에 json, erd 뒤로 그 형식이 함께 있다', () => {
    const registry = createFormatRegistry();
    registry.register(dummyAdapter);
    expect(registry.list()).toEqual(['json', 'erd', 'dummy']);
  });

  it('등록한 더미 형식으로 스키마를 변환하고 되돌릴 수 있다', () => {
    const registry = createFormatRegistry();
    registry.register(dummyAdapter);

    const adapter = registry.get('dummy');
    const text = adapter.serialize(schema);
    expect(text.startsWith('dummy 1\n')).toBe(true);
    expect(adapter.parse(text)).toStrictEqual(schema);
  });

  it('yaml 어댑터를 등록하지 않은 상태에서 yaml을 요청하면 "등록되지 않음" 오류가 난다', () => {
    const registry = createFormatRegistry();
    const error = caught(() => registry.get('yaml'));

    expect(error).toBeInstanceOf(ErdError);
    expect((error as ErdError).code).toBe('ADAPTER_NOT_REGISTERED');
    expect((error as ErdError).message).toBe('Format adapter "yaml" is not registered');
  });

  it('등록 뒤에는 그 형식으로 변환된다', () => {
    const registry = createFormatRegistry();
    const fakeYaml: FormatAdapter = { ...dummyAdapter, name: 'yaml' };
    expect(registry.has('yaml')).toBe(false);
    registry.register(fakeYaml);
    expect(registry.has('yaml')).toBe(true);
    expect(registry.get('yaml').parse(registry.get('yaml').serialize(schema))).toStrictEqual(
      schema,
    );
  });
});

describe('형식 어댑터 등록부 규칙', () => {
  it('등록부마다 상태가 따로다(전역 상태 없음)', () => {
    const a = createFormatRegistry();
    const b = createFormatRegistry();
    a.register(dummyAdapter);
    expect(b.list()).toEqual(['json', 'erd']);
  });

  it('어댑터 목록을 직접 넘기면 그 어댑터만 등록된다', () => {
    expect(createFormatRegistry([]).list()).toEqual([]);
    expect(createFormatRegistry([dummyAdapter, jsonAdapter]).list()).toEqual(['dummy', 'json']);
  });

  it('list()가 돌려준 배열을 바꿔도 등록부는 바뀌지 않는다', () => {
    const registry = createFormatRegistry();
    const names = registry.list() as string[];
    names.push('fake');
    expect(registry.list()).toEqual(['json', 'erd']);
  });

  it('같은 이름을 다시 등록하면 거부한다', () => {
    const registry = createFormatRegistry();
    const error = caught(() => registry.register({ ...dummyAdapter, name: 'json' }));
    expect((error as ErdError).code).toBe('ADAPTER_ALREADY_REGISTERED');
    expect(registry.get('json')).toBe(jsonAdapter);
  });

  it.each([
    ['이름이 빈 문자열', { ...dummyAdapter, name: '' }],
    ['parse가 함수가 아님', { ...dummyAdapter, parse: 'x' }],
    ['serialize가 없음', { name: 'x', parse: dummyAdapter.parse }],
    ['객체가 아님', null],
  ])('계약을 지키지 않는 어댑터(%s)는 거부한다', (_label, adapter) => {
    const registry = createFormatRegistry();
    const error = caught(() => registry.register(adapter as unknown as FormatAdapter));
    expect((error as ErdError).code).toBe('INVALID_ADAPTER');
    expect(registry.list()).toEqual(['json', 'erd']);
  });
});
