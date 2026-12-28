// SPEC-REL-001 M1b 작업 7 — 참조 동작 표 단일 위치와 REL_ACTION_UNSUPPORTED (REQ-REL-003·004, design.md §5·§6, AC-REL-003 ⑤, AC-REL-004).
// 표는 core `dialects`에 하나만 있고, 검증 경고는 그 표만 읽는다. 속성 패널은 test/ui/relationship-inspector.test.ts, DDL 생성기는
// packages/ddl/test/actions.test.ts가 같은 표와 DB × 동작마다 맞는지 본다.
import { describe, expect, it } from 'vitest';
import {
  REFERENTIAL_ACTIONS,
  STANDARD_ACTIONS,
  actionSupported,
  normalizeAction,
} from '../../src/dialects/index.js';
import { DATABASES } from '../../src/model/data-types.js';
import {
  loadSchema,
  parseJsonSchema,
  serializeJsonSchema,
  validateSchema,
} from '../../src/model/index.js';
import type { Relationship, Schema } from '../../src/model/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';

const pk = { primaryKey: true, nullable: false } as const;
const OUTSIDE = 'CASCADE; DROP TABLE x';

function base(extra: Partial<Relationship>, target?: string): Schema {
  const s = schema(
    [
      table('p', [column('p', 'id', 'INT', pk)]),
      table('c', [column('c', 'cid', 'INT', pk), column('c', 'a', 'INT')]),
    ],
    [rel('p', ['p.id'], 'c', ['c.a'], { id: 'r1', parentCardinality: 'zeroOrOne', ...extra })],
  );
  return target === undefined ? s : { ...s, target };
}

const unsupported = (s: Schema): string[] =>
  validateSchema(s)
    .filter((f) => f.code === 'REL_ACTION_UNSUPPORTED')
    .map((f) => `${f.severity}:${f.elementId}`);

describe('참조 동작 표 (REQ-REL-004, design.md §6)', () => {
  it('다섯 DB의 표와 표준 다섯 동작이 core dialects에 있다(P0 E3 표 그대로)', () => {
    expect(REFERENTIAL_ACTIONS).toEqual({
      oracle: ['CASCADE', 'SET NULL'],
      mssql: ['NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
      postgresql: ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
      mysql: ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL'],
      sqlite: ['NO ACTION', 'RESTRICT', 'CASCADE', 'SET NULL', 'SET DEFAULT'],
    });
    expect(STANDARD_ACTIONS).toEqual([
      'NO ACTION',
      'RESTRICT',
      'CASCADE',
      'SET NULL',
      'SET DEFAULT',
    ]);
  });

  it('판정 모양은 앞뒤 공백 제거·공백 묶음 하나·대문자다', () => {
    expect(normalizeAction('  set   null ')).toBe('SET NULL');
    expect(actionSupported('mssql', ' no  action')).toBe(true);
    expect(actionSupported('mssql', 'restrict')).toBe(false);
    expect(actionSupported(null, 'Set Default')).toBe(true);
    expect(actionSupported(null, OUTSIDE)).toBe(false);
  });
});

describe('AC-REL-003 ⑤ REL_ACTION_UNSUPPORTED (design.md §5)', () => {
  it('⑤ mssql + onDelete RESTRICT: 경고 한 건, 불러오기 성공', () => {
    const s = base({ onDelete: 'RESTRICT' }, 'mssql');
    expect(unsupported(s)).toEqual(['warning:r1']);
    const loaded = loadSchema(serializeJsonSchema(s));
    expect(loaded.findings.filter((f) => f.code === 'REL_ACTION_UNSUPPORTED')).toHaveLength(1);
  });

  it('onDelete·onUpdate가 둘 다 표 밖이어도 관계마다 한 건이고, relatedIds는 비어 있다', () => {
    const s = base({ onDelete: 'RESTRICT', onUpdate: 'RESTRICT' }, 'oracle');
    const found = validateSchema(s).filter((f) => f.code === 'REL_ACTION_UNSUPPORTED');
    expect(found.map((f) => [f.elementId, f.relatedIds])).toEqual([['r1', []]]);
    expect(found[0]?.message).toContain('onDelete');
    expect(found[0]?.message).toContain('onUpdate');
  });

  it('지정 안 함·다섯 밖 대상은 표준 다섯 동작으로 판정한다(공백·대소문자 무시)', () => {
    for (const target of [undefined, 'mariadb']) {
      expect(unsupported(base({ onDelete: ' set  default ' }, target))).toEqual([]);
      expect(unsupported(base({ onUpdate: OUTSIDE }, target))).toEqual(['warning:r1']);
    }
  });

  it('표 밖 값은 모델과 JSON 직렬화에 그대로 남는다(REQ-REL-004 셋째 문장)', () => {
    const s = base({ onDelete: OUTSIDE }, 'postgresql');
    const json = serializeJsonSchema(s);
    expect(parseJsonSchema(json).relationships[0]?.onDelete).toBe(OUTSIDE);
    expect(loadSchema(json).schema.relationships[0]?.onDelete).toBe(OUTSIDE);
  });

  it('AC-REL-004 검증: DB × 동작마다 경고 여부가 core 표 밖 여부와 같다', () => {
    const rows: string[] = [];
    for (const db of DATABASES) {
      for (const action of [...STANDARD_ACTIONS, OUTSIDE]) {
        const warned = unsupported(base({ onDelete: action }, db)).length === 1;
        const inTable = REFERENTIAL_ACTIONS[db].includes(normalizeAction(action));
        if (warned === inTable) rows.push(`${db} ${action}`);
      }
    }
    expect(rows).toEqual([]);
  });
});
