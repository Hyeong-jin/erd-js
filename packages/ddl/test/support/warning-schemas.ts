// AC-DB-021 경고 경우 W1~W13 스키마 열세 개와 판정 DB(design.md §7.4 표 "경고가 나는 DB" 열). 기대 출력은
// test/golden/warnings/<경우>-<db>.sql(모두 36개)이다. M5 왕복 시험(AC-DB-023)도 이 스키마를 쓴다.
import type { DatabaseId, Schema } from '@erd-js/core/model';
import { col, pk, rel, schema, table } from './build.js';

export interface WarningCase {
  readonly id: string;
  readonly dbs: readonly DatabaseId[];
  readonly schema: Schema;
}

const ALL: readonly DatabaseId[] = ['postgresql', 'oracle', 'mssql', 'mysql', 'sqlite'];

export const WARNING_CASES: readonly WarningCase[] = [
  {
    // VARCHAR·NVARCHAR 길이 없음 → §3.3 대체값
    id: 'W1',
    dbs: ['oracle', 'mssql', 'mysql'],
    schema: schema([table('t', [pk('id', 'INTEGER'), col('v', 'VARCHAR'), col('n', 'NVARCHAR')])]),
  },
  {
    // 상한 밖 길이·정밀도·소수 초, DECIMAL 소수 자릿수만, 정수가 아닌 길이(f, AC-DB-023 왕복에서는 뺀다)
    id: 'W2',
    dbs: ['postgresql', 'oracle', 'mssql', 'mysql'],
    schema: schema([
      table('t', [
        pk('id', 'INTEGER'),
        col('v', 'VARCHAR', { length: 20_000_000 }),
        col('d', 'DECIMAL', { precision: 1001, scale: 2 }),
        col('s', 'DECIMAL', { scale: 2 }),
        col('ts', 'TIMESTAMP', { length: 10 }),
        col('f', 'CHAR', { length: 1.5 }),
      ]),
    ]),
  },
  {
    // Oracle TIME → DATE
    id: 'W3',
    dbs: ['oracle'],
    schema: schema([table('t', [pk('id', 'INTEGER'), col('at', 'TIME')])]),
  },
  {
    // Oracle ON UPDATE
    id: 'W4',
    dbs: ['oracle'],
    schema: schema(
      [table('p', [pk('id', 'INTEGER')]), table('c', [pk('id', 'INTEGER'), col('pid', 'INTEGER')])],
      [rel('p', ['id'], 'c', ['pid'], { onDelete: 'CASCADE', onUpdate: 'CASCADE' })],
    ),
  },
  {
    // Oracle ON DELETE RESTRICT
    id: 'W5',
    dbs: ['oracle'],
    schema: schema(
      [table('p', [pk('id', 'INTEGER')]), table('c', [pk('id', 'INTEGER'), col('pid', 'INTEGER')])],
      [rel('p', ['id'], 'c', ['pid'], { onDelete: 'RESTRICT' })],
    ),
  },
  {
    // SQLite 자동 증가가 단일 INTEGER PK가 아님(복합 PK, PK 아닌 컬럼)
    id: 'W6',
    dbs: ['sqlite'],
    schema: schema([
      table('a', [pk('x', 'INTEGER', { autoIncrement: true }), pk('y', 'INTEGER')]),
      table('b', [pk('id', 'INTEGER'), col('n', 'INTEGER', { autoIncrement: true })]),
    ]),
  },
  {
    // 같은 테이블에 자동 증가 VARCHAR, 자동 증가 INTEGER 둘(이 순서). W10이 VARCHAR를 먼저 빼고 W7이 첫 INTEGER만 남긴다
    id: 'W7',
    dbs: ['oracle', 'mssql', 'mysql'],
    schema: schema([
      table('t', [
        col('v', 'VARCHAR', { length: 10, autoIncrement: true }),
        pk('a', 'INTEGER', { autoIncrement: true }),
        col('b', 'INTEGER', { autoIncrement: true, nullable: false }),
      ]),
    ]),
  },
  {
    // SQLite 테이블·컬럼 주석
    id: 'W8',
    dbs: ['sqlite'],
    schema: schema([
      table(
        't',
        [pk('id', 'INTEGER', { comment: 'key' }), col('v', 'TEXT', { comment: 'value' })],
        {
          comment: 'a table',
        },
      ),
      table('u', [pk('id', 'INTEGER')]),
    ]),
  },
  {
    // 자동 증가와 기본값이 함께 있는 컬럼
    id: 'W9',
    dbs: ALL,
    schema: schema([table('t', [pk('id', 'INTEGER', { autoIncrement: true, defaultValue: '1' })])]),
  },
  {
    // (가) 자동 증가 VARCHAR, (나) 단일 PK 자동 증가 BIGINT + mssql 재정의 nvarchar(max) — 서로 다른 테이블
    id: 'W10',
    dbs: ALL,
    schema: schema([
      table('a', [pk('id', 'INTEGER'), col('v', 'VARCHAR', { length: 20, autoIncrement: true })]),
      table('b', [
        pk('id', 'BIGINT', { autoIncrement: true, physicalTypes: { mssql: 'nvarchar(max)' } }),
      ]),
    ]),
  },
  {
    // Oracle 식별자의 " — 테이블·컬럼·색인마다 한 번, 뒤의 FK 문에서는 되풀이하지 않는다
    id: 'W11',
    dbs: ['oracle'],
    schema: schema(
      [
        table('p"x', [pk('i"d', 'INTEGER')], { indexes: [{ name: 'i"x', columnIds: ['i"d'] }] }),
        table('c', [pk('id', 'INTEGER'), col('pid', 'INTEGER')]),
      ],
      [rel('p"x', ['i"d'], 'c', ['pid'])],
    ),
  },
  {
    // 컬럼 없는 테이블과 컬럼 있는 테이블
    id: 'W12',
    dbs: ALL,
    schema: schema([table('e', []), table('t', [pk('id', 'INTEGER')])]),
  },
  {
    // 컬럼 목록이 빈 색인과 컬럼 있는 색인
    id: 'W13',
    dbs: ALL,
    schema: schema([
      table('t', [pk('id', 'INTEGER'), col('a', 'INTEGER')], {
        indexes: [
          { name: 'ix_empty', columnIds: [] },
          { name: 'ix_a', columnIds: ['a'] },
        ],
      }),
    ]),
  },
];
