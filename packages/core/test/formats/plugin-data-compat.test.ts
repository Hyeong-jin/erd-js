// AC-PLG-008(REQ-PLG-008): 플러그인 데이터를 가진 문서의 형식 왕복과 옛 빌드 읽기(design.md §4, S-5, S-19).
// 직렬화기는 바꾸지 않았다: `@meta`와 `@ext`가 이미 모르는 키를 쓰고 읽는다. 이 시험은 그 동작을 지킨다.
import { describe, expect, it } from 'vitest';
import {
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema, UnknownFields } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import { parseErd as parseOld } from './fixtures/parse-e9c0fbf/parse.js';

const pk = { primaryKey: true, nullable: false } as const;

/** 문서 수준 데이터 둘(a, b), 테이블·컬럼·관계마다 플러그인 데이터, style과 플러그인 데이터를 함께 가진 컬럼 하나 */
function doc(): Schema {
  const s = schema(
    [
      table(
        'member',
        [
          column('member', 'id', 'INT', {
            ...pk,
            extra: { plugins: { a: { version: 1, value: 'pk' } } },
          }),
          column('member', 'name', 'VARCHAR(50)', {
            style: { bold: true, color: 'red' },
            extra: { plugins: { b: { version: 2, value: { domain: 'd-0123456789abcdef' } } } },
          }),
        ],
        {
          position: { x: 0, y: 0 },
          extra: { plugins: { a: { version: 1, value: [1, 'two', null] } } },
        },
      ),
      table('orders', [column('orders', 'id', 'INT', pk), column('orders', 'member_id', 'INT')], {
        position: { x: 300, y: 0 },
      }),
    ],
    [
      rel('member', ['member.id'], 'orders', ['orders.member_id'], {
        extra: { plugins: { b: { version: 2, value: { note: "it's" } } } },
      }),
    ],
  );
  return {
    ...s,
    meta: {
      author: 'kim',
      plugins: {
        a: { version: 1, value: { list: ['x', 'y'] } },
        b: { version: 2, value: { domains: [{ id: 'd-0123456789abcdef', name: 'status' }] } },
      },
    },
  };
}

/** 플러그인 데이터만 뽑는다: 문서 meta.plugins와 요소마다 extra.plugins */
function pluginData(s: Schema): unknown {
  const of = (extra: UnknownFields | undefined): unknown => extra?.['plugins'];
  return {
    meta: s.meta?.['plugins'],
    tables: s.tables.map((t) => [t.id, of(t.extra), t.columns.map((c) => [c.id, of(c.extra)])]),
    relationships: s.relationships.map((r) => [r.id, of(r.extra)]),
  };
}

describe('AC-PLG-008 형식 왕복과 옛 빌드', () => {
  it('erd 왕복: 오류 0개, 플러그인 데이터 깊게 같음, style도 남음', () => {
    const { schema: back, errors } = parseErd(serializeErd(doc()));
    expect(errors).toEqual([]);
    expect(pluginData(back)).toEqual(pluginData(doc()));
    expect(back.tables[0]?.columns[1]?.style).toEqual({ bold: true, color: 'red' });
    expect(back.meta?.['author']).toBe('kim');
  });

  it('json·yaml 왕복: 플러그인 데이터 깊게 같음', () => {
    expect(pluginData(parseJsonSchema(serializeJsonSchema(doc())))).toEqual(pluginData(doc()));
    expect(pluginData(parseYamlSchema(serializeYamlSchema(doc())))).toEqual(pluginData(doc()));
  });

  it('erd 글: @meta 줄 정확히 1개, 요소마다 @ext 1개 이하, 새 @ 줄 종류 0개', () => {
    const text = serializeErd(doc());
    const lines = text.split('\n');
    expect(lines.filter((l) => l.startsWith('@meta')).length).toBe(1);
    const extTargets = lines
      .filter((l) => l.startsWith('@ext '))
      .map((l) => l.split(' ').slice(0, 3).join(' '));
    expect(extTargets.length).toBeGreaterThan(0);
    expect(new Set(extTargets).size).toBe(extTargets.length);
    // 플러그인 데이터가 없는 같은 문서가 쓰는 @ 줄 종류에 @meta·@ext 말고는 더해지지 않는다
    const kinds = (t: string): Set<string> =>
      new Set(
        t
          .split('\n')
          .flatMap((l) => (/^@(\w+)/.exec(l)?.[1] ? [/^@(\w+)/.exec(l)?.[1] as string] : [])),
      );
    const strip = <T extends { extra?: UnknownFields }>(o: T): T => {
      const copy = { ...o };
      delete copy.extra;
      return copy;
    };
    const plainTables = doc().tables.map((t) => ({ ...strip(t), columns: t.columns.map(strip) }));
    const plain = kinds(serializeErd(schema(plainTables, [])));
    const extra = [...kinds(text)].filter((k) => !plain.has(k) && k !== 'meta' && k !== 'ext');
    expect(extra).toEqual([]);
    expect(text).not.toMatch(/^@plugins?\b/m);
  });

  it('옛 빌드 파서: 오류 0개(53·54·55·14 없음), meta.plugins와 요소 extra.plugins가 깊게 같다', () => {
    const { schema: old, errors } = parseOld(serializeErd(doc()));
    expect(errors).toEqual([]);
    expect(pluginData(old)).toEqual(pluginData(doc()));
  });
});
