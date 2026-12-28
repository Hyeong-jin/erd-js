// AC-DB-009의 postgresql.sql 내보내기 부분(M2에서 넘어옴, REQ-DB-009): 모르는 대상(mariadb)과 모르는 DB 키(duckdb) 재정의가 있어도
// 내보내기는 그 어댑터의 DB 기본 대응으로 나오고 duckdb 재정의를 쓰지 않는다. erd 블록과 같은 값의 JSON 문서 둘 다 본다.
import { parseErd, parseJsonSchema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { postgresqlDdl } from '../src/index.js';

const BLOCK = [
  'erd 1',
  '@target mariadb',
  'table member {',
  '  email VARCHAR',
  '}',
  '---',
  '@dbtype member.email duckdb VARCHAR',
  '',
].join('\n');

const JSON_DOC = JSON.stringify({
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
});

const EXPECTED = [
  '-- erd-js ddl: postgresql',
  '',
  'CREATE TABLE member (',
  '  email varchar',
  ');',
  '',
].join('\n');

describe('AC-DB-009 모르는 대상·DB 키의 postgresql.sql 내보내기', () => {
  it('erd 블록: 오류 0건으로 읽고, 내보내기는 기본 대응(varchar)이며 duckdb 재정의 글자 VARCHAR를 쓰지 않는다', () => {
    const result = parseErd(BLOCK);
    expect(result.errors).toEqual([]);
    expect(result.schema.target).toBe('mariadb');
    expect(postgresqlDdl.serialize(result.schema)).toBe(EXPECTED);
  });

  it('같은 값의 JSON 문서도 같은 DDL이다', () => {
    const schema = parseJsonSchema(JSON_DOC);
    expect(schema.tables[0]?.columns[0]?.physicalTypes).toEqual({ duckdb: 'VARCHAR' });
    expect(postgresqlDdl.serialize(schema)).toBe(EXPECTED);
  });
});
