// AC-CLI-015 — 검사 결과 줄 찾기(REQ-CLI-013, design.md §5, 사용자 결정 D8).
import { loadSchema, erdAdapter } from '@erd-js/core/model';
import type { LoadFinding } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { locateErdFinding, locateObjectFinding, readName, scanSource } from '../src/locate.js';
import { lines, runCli, runJson } from './helpers.js';

const SAMPLES: Record<string, string> = {
  't3.erd': lines(
    'erd 1',
    'table a {',
    '  id INT [pk]',
    '}',
    'table a {',
    '  id INT [pk]',
    '}',
    'rel a ||..o{ a',
  ),
  'c24.erd': lines('erd 1', 'table a {', '  id INT [pk]', '  id INT', '}'),
  'r7.erd': lines(
    'erd 1',
    'table p {',
    '  a INT [pk]',
    '  b INT [pk]',
    '}',
    'table c {',
    '  pa INT',
    '}',
    'rel p(a, b) ||..o{ c(pa)',
  ),
  'rel2.erd': lines(
    'erd 1',
    'table a {',
    '  id INT [pk]',
    '}',
    'table b {',
    '  id INT [pk]',
    '  a_k INT [nn]',
    '  a_id INT',
    '}',
    'rel a(id) ||..o{ b(a_k)',
    'rel a(id) ||..o{ b(a_id)',
  ),
  'named.erd': lines(
    'erd 1',
    'table x {',
    '  id INT [pk]',
    '}',
    'table a "A" [name: "x", color: "#fff"] {',
    '  id INT [pk]',
    '}',
  ),
};

const findings = (name: string) =>
  runJson([name], SAMPLES).doc.files[0]?.diagnostics.map((d) => [d.code, d.line]) ?? [];

describe('AC-CLI-015 검사 결과 줄 찾기', () => {
  it('(1) T3: DUPLICATE_TABLE_ID·DUPLICATE_NAME 모두 줄 5', () => {
    expect(findings('t3.erd')).toEqual([
      ['DUPLICATE_TABLE_ID', 5],
      ['DUPLICATE_NAME', 5],
    ]);
  });

  it('(2) C24: DUPLICATE_NAME은 둘째 id 줄(4)', () => {
    expect(findings('c24.erd')).toEqual([['DUPLICATE_NAME', 4]]);
  });

  it('(3) R7: FK_NULL_RULE·REL_COLUMN_COUNT 모두 rel 줄(9)', () => {
    expect(findings('r7.erd')).toEqual([
      ['REL_COLUMN_COUNT', 9],
      ['FK_NULL_RULE', 9],
    ]);
  });

  it('(4) 같은 끝점 관계 둘 중 둘째만 경고: 둘째 rel 줄(11)', () => {
    expect(findings('rel2.erd')).toEqual([['FK_NULL_RULE', 11]]);
  });

  it('(5) [name: "x"]로 물리명을 바꾼 테이블: 그 table 줄(5)', () => {
    expect(findings('named.erd')).toEqual([
      ['DUPLICATE_TABLE_ID', 5],
      ['DUPLICATE_NAME', 5],
    ]);
  });

  it('(6) 원문에서 찾을 수 없는 요소: line null, element에 종류와 이름, 글 출력에 at: … (line not found)', () => {
    const text = lines('erd 1', 'table a {', '  id INT [pk]', '}');
    const schema = loadSchema(text, erdAdapter).schema;
    const scan = scanSource(text);
    const finding: LoadFinding = {
      code: 'DUPLICATE_NAME',
      severity: 'warning',
      elementKind: 'table',
      elementId: 'ghost',
      relatedIds: ['ghost'],
      message: 'Tables "ghost" share a physical name',
    };
    expect(locateErdFinding(finding, schema, scan)).toBeNull();
    for (const kind of ['column', 'index', 'relationship', 'subjectArea'] as const) {
      expect(
        locateErdFinding({ ...finding, elementKind: kind, tableId: 'a' }, schema, scan),
      ).toBeNull();
    }
    expect(
      locateErdFinding({ ...finding, elementKind: 'group' as never }, schema, scan),
    ).toBeNull();
    // 요소가 있어도 DUPLICATE_*인데 후보가 하나뿐이면 줄 없음
    expect(locateErdFinding({ ...finding, elementId: 'a' }, schema, scan)).toBeNull();
    expect(
      locateErdFinding({ ...finding, elementId: 'a', code: 'IDENTIFYING_CYCLE' }, schema, scan),
    ).toBe(2);
  });

  it('(6) 줄을 못 찾은 검사 결과의 글 출력과 JSON', () => {
    // 같은 이름 테이블 둘이 같은 [name:]을 쓰지만 원문의 name 값이 이스케이프로 달라 보이는 경우는 드물다.
    // 대신 JSON 형식에서 id 줄이 하나뿐인 DUPLICATE_*(후보 부족)를 만든다.
    const json = JSON.stringify({
      version: 1,
      tables: [
        { id: 'a', physicalName: 'a', columns: [] },
        { id: 'a', physicalName: 'a', columns: [] },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    });
    const extra = { 'one-line.erd.json': json };
    const doc = runJson(['one-line.erd.json'], extra).doc;
    const d = doc.files[0]?.diagnostics ?? [];
    expect(d.map((x) => [x.code, x.line, x.element])).toEqual([
      ['DUPLICATE_NAME', null, { kind: 'table', name: 'a' }],
      ['DUPLICATE_TABLE_ID', null, { kind: 'table', name: 'a' }],
    ]);
    expect(runCli(['check', 'one-line.erd.json'], extra).stdout).toContain(
      'one-line.erd.json: warning DUPLICATE_NAME: Tables "a", "a" share a physical name\n  at: table "a" (line not found)\n',
    );
  });

  it('(7) t3-duplicate.erd.yaml: DUPLICATE_TABLE_ID·DUPLICATE_NAME 모두 줄 11', () => {
    expect(findings('t3-duplicate.erd.yaml')).toEqual([
      ['DUPLICATE_TABLE_ID', 11],
      ['DUPLICATE_NAME', 11],
    ]);
  });

  it('인덱스와 영역 검사 결과는 그 줄을 가리킨다', () => {
    const text = lines(
      'erd 1',
      'table a {',
      '  id INT [pk]',
      '  index ix (id)',
      '}',
      'area s "S" { a }',
    );
    const schema = loadSchema(text, erdAdapter).schema;
    const scan = scanSource(text);
    const base = {
      code: 'INDEX_MISSING_REF',
      severity: 'invalid',
      relatedIds: [],
      message: 'm',
    } as const;
    const index = schema.tables[0]?.indexes?.[0];
    expect(
      locateErdFinding(
        { ...base, elementKind: 'index', elementId: index?.id ?? '', tableId: 'a' },
        schema,
        scan,
      ),
    ).toBe(4);
    expect(
      locateErdFinding({ ...base, elementKind: 'subjectArea', elementId: 's' }, schema, scan),
    ).toBe(6);
  });

  it('JSON·YAML 후보 줄 규칙: 값이 같아도 다른 키는 후보가 아니다, 따옴표 모양', () => {
    const finding: LoadFinding = {
      code: 'REL_MISSING_REF',
      severity: 'invalid',
      elementKind: 'table',
      elementId: 'a',
      relatedIds: [],
      message: 'm',
    };
    expect(
      locateObjectFinding(finding, ['{', '  "physicalName": "a",', '  "id":"a"', '}'], 'json'),
    ).toBe(3);
    expect(locateObjectFinding(finding, ['- physicalName: a', "  id: 'a'"], 'yaml')).toBe(2);
    expect(locateObjectFinding(finding, ['tables:', '  - id: "a"'], 'yaml')).toBe(2);
    expect(locateObjectFinding(finding, ['  "id": "a.id"'], 'json')).toBeNull();
  });
});

describe('원문 훑기', () => {
  it('줄 종류와 이름: 머리줄, 테이블, 컬럼, 인덱스, 관계, 그룹, 영역, @ 줄, 모르는 줄', () => {
    const scan = scanSource(
      [
        '// 주석',
        'erd 1',
        'table `회 원` "논리" [color: "#fff", name: "m\\"x"] {',
        '\tid INT [pk]',
        '  `index` INT',
        '',
        '  index ix_a (id)',
        '}',
        'rel `회 원`(id) ||..o{`b`',
        'rel',
        'group g "G" { a }',
        'area s "S" { a }',
        '---',
        '@pos a 0 0',
        'Ref: x',
        'table b [name: plain] {',
        '  x INT',
        'table c {}',
      ].join('\r\n'),
    );
    const at = (n: number) => scan.info.get(n);
    expect(at(1)).toBeUndefined();
    expect(at(2)?.kind).toBe('header');
    expect(at(3)).toEqual({ kind: 'table', name: '회 원' });
    expect(scan.tables[0]).toEqual({ line: 3, ref: '회 원', physical: 'm"x', body: [4, 5, 7] });
    expect(at(4)).toEqual({ kind: 'column', name: 'id', table: 3 });
    expect(at(5)).toEqual({ kind: 'column', name: 'index', table: 3 });
    expect(at(7)).toEqual({ kind: 'index', name: 'ix_a', table: 3 });
    expect(at(9)).toEqual({ kind: 'relationship', name: '회 원', child: 'b' });
    expect(at(10)).toEqual({ kind: 'relationship', name: null, child: null });
    expect(at(11)).toEqual({ kind: 'group', name: 'g' });
    expect(at(12)).toEqual({ kind: 'area', name: 's' });
    expect(at(14)).toEqual({ kind: 'tail', name: 'pos' });
    expect(at(15)).toEqual({ kind: 'other', name: null });
    // 따옴표 없는 name 값은 무시하고 참조 이름을 물리명으로 둔다. `}` 없이 다음 최상위 줄이 오면 블록이 닫힌다
    expect(scan.tables[1]).toEqual({ line: 16, ref: 'b', physical: 'b', body: [17] });
    expect(scan.tables[2]).toEqual({ line: 18, ref: 'c', physical: 'c', body: [] });
  });

  it('머리줄이 없으면 첫 줄을 보통 줄로 읽는다', () => {
    const scan = scanSource('table a {\n  id INT\n}\n');
    expect(scan.info.get(1)).toEqual({ kind: 'table', name: 'a' });
  });

  it('이름 읽기: 백틱 이스케이프, 닫히지 않은 백틱, 틀린 이스케이프, 느슨한 이름', () => {
    expect(readName('`a\\n\\t\\r\\\\\\`\\u0041`', 0)).toEqual({ name: 'a\n\t\r\\`A', end: 19 });
    expect(readName('`abc', 0)?.name).toBe('abc');
    expect(readName('`a\\qb`', 0)?.name).toBe('a');
    expect(readName('`a\\uZZZZ`', 0)?.name).toBe('a');
    expect(readName('  회원 {', 0)).toBeNull();
    expect(readName('  회원 {', 0, true)).toEqual({ name: '회원', end: 4 });
  });
});
