import { describe, expect, it } from 'vitest';
import { createFormatRegistry, ErdError } from '@erd-js/core/model';
import type { FormatAdapter, Schema } from '@erd-js/core/model';
import { dummyAdapter } from '../src/index.js';

// AC-CORE-007: 저장소 안의 별도 패키지(이 패키지)가 core 소스를 고치지 않고 형식 어댑터를 등록한다.
// 이 패키지는 core의 공개 진입점(@erd-js/core/model)만 쓴다. core는 이 패키지에 의존하지 않는다.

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

describe('AC-CORE-007 별도 패키지의 형식 어댑터 등록', () => {
  it('더미 어댑터를 등록하면 목록에 json, erd, 더미 형식이 함께 있다', () => {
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

  it('더미 형식 머리줄이 없는 문서는 거부한다', () => {
    expect(() => dummyAdapter.parse('{"version":1}')).toThrow('not a dummy document');
  });

  it('yaml 어댑터를 등록하지 않은 상태에서 yaml을 요청하면 "등록되지 않음" 오류가 나고, 등록 뒤에는 변환된다', () => {
    const registry = createFormatRegistry();
    registry.register(dummyAdapter);
    const error = caught(() => registry.get('yaml'));
    expect(error).toBeInstanceOf(ErdError);
    expect((error as ErdError).code).toBe('ADAPTER_NOT_REGISTERED');
    expect((error as ErdError).message).toBe('Format adapter "yaml" is not registered');

    const fakeYaml: FormatAdapter = { ...dummyAdapter, name: 'yaml' };
    registry.register(fakeYaml);
    expect(registry.get('yaml').parse(registry.get('yaml').serialize(schema))).toStrictEqual(
      schema,
    );
  });
});
