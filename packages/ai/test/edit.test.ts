import { parseErd, serializeErd, validateSchema, type Schema } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import {
  applyEdit,
  changesBetween,
  parseEdit,
  targetsOf,
  unseenIn,
  type DiagramEdit,
} from '../src/edit.ts';
import { EXAMPLE, instructions, TOOLS } from '../src/prompt.ts';

/** 시험에서 있어야 하는 값 */
const must = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
};

const DOC = `erd 1
@target postgresql
table member "회원" [color: "#3b82f6"] {
  id "번호" BIGINT [pk, auto]
  name "이름" VARCHAR(100) [nn]
}
table post "게시글" {
  id "번호" BIGINT [pk, auto]
  author_id "작성자" BIGINT [nn]
}
rel member(id) ||..o{ post(author_id) "쓴다"
group users "사용자" { member, post }
area main "기본" { member, post }
note memo "참고"
---
@dbtype member.name oracle CLOB
@pos member 100 200
@pos post 500 200
@apos main member 1 2
@apos main post 400 2
@box memo 0 0 100 100
`;
const read = (text: string): Schema => {
  const { schema, errors } = parseErd(text);
  expect(errors).toEqual([]);
  return schema;
};
const edit = (part: Partial<DiagramEdit>): DiagramEdit => ({
  put: '',
  columns: [],
  remove: [],
  rename: [],
  ...part,
});
const apply = (schema: Schema, part: Partial<DiagramEdit>): Schema => {
  const outcome = applyEdit(schema, edit(part));
  if (!outcome.ok) throw new Error(outcome.reason);
  return outcome.schema;
};

describe('applyEdit', () => {
  it('changes nothing for an empty edit', () => {
    const doc = read(DOC);
    const after = apply(doc, {});
    expect(serializeErd(after)).toBe(serializeErd(doc));
    expect(changesBetween(doc, after)).toEqual([]);
  });

  it('draws a draft into an empty diagram and places every table', () => {
    const empty = read('erd 1\n');
    const after = apply(empty, {
      put: '```erd\ntable a "가" {\n  id "번호" BIGINT [pk]\n}\ntable b "나" {\n  id "번호" BIGINT [pk]\n  a_id "가" BIGINT [nn]\n}\nrel a(id) ||..o{ b(a_id)\n```',
    });
    expect(after.tables.map((t) => t.position !== undefined)).toEqual([true, true]);
    expect(changesBetween(empty, after).map((c) => [c.kind, c.label])).toEqual([
      ['added', '가 (a)'],
      ['added', '나 (b)'],
      ['added', '가 → 나'],
    ]);
  });

  it('replaces a table and keeps its position, type override and the other elements', () => {
    const doc = read(DOC);
    const after = apply(doc, {
      put: 'table member "회원" [color: "#3b82f6"] {\n  id "번호" BIGINT [pk, auto]\n  name "이름" VARCHAR(100) [nn]\n  email "이메일" VARCHAR(255) [nn]\n}',
    });
    const text = serializeErd(after);
    for (const line of must(DOC.split('---\n')[1]).trim().split('\n')) expect(text).toContain(line);
    expect(changesBetween(doc, after)).toEqual([
      { kind: 'changed', label: '회원 (member)', id: 'member' },
    ]);
  });

  it('deletes a table with its relationships, memberships and leftover lines', () => {
    const doc = read(DOC);
    const after = apply(doc, { remove: ['table member'] });
    const text = serializeErd(after);
    expect(text).not.toContain('member');
    expect(text).toContain('group users "사용자" { post }');
    expect(text).toContain('@box memo 0 0 100 100');
    expect(changesBetween(doc, after).map((c) => [c.kind, c.label])).toEqual([
      ['removed', '회원 (member)'],
      ['removed', '회원 → 게시글'],
      ['changed', '사용자'],
      ['changed', '기본'],
    ]);
  });

  it('accepts bare names, whole relationship lines and groups to delete, and reports the unknown ones', () => {
    const outcome = applyEdit(
      read(DOC),
      edit({ remove: ['rel member(id) ||..o{ post(author_id)', 'group users', 'nope'] }),
    );
    expect(outcome.ok && outcome.schema.relationships).toEqual([]);
    expect(outcome.ok && outcome.schema.groups).toEqual([]);
    expect(outcome.ok && outcome.notes).toContain('nothing to remove: nope');
    expect(apply(read(DOC), { remove: ['post'] }).tables).toHaveLength(1);
  });

  it('renames a table and carries its relationships and position along', () => {
    const after = apply(read(DOC), { rename: [{ table: 'member', to: 'account' }] });
    const text = serializeErd(after);
    expect(text).toContain('rel account(id) ||..o{ post(author_id) "쓴다"');
    expect(text).toContain('@pos account 100 200');
    // ID는 그대로다: 화면의 선택과 그룹 소속이 이어진다
    expect(after.tables[0]?.id).toBe('member');
    expect(text).toContain('group users "사용자" { account, post }');
  });

  it('refuses a wrong statement and says which line', () => {
    const outcome = applyEdit(read(DOC), edit({ put: 'rel ghost(id) ||..o{ post(author_id)' }));
    expect(outcome).toEqual({
      ok: false,
      reason: expect.stringContaining('unknown table "ghost"') as string,
    });
    for (const rename of [[{ table: 'ghost', to: 'x' }], [{ table: 'member', to: 'post' }]]) {
      expect(applyEdit(read(DOC), edit({ rename })).ok).toBe(false);
    }
  });

  it('passes new check findings back as notes but not the ones that were there before', () => {
    const wrongNull =
      'table post "게시글" {\n  id "번호" BIGINT [pk, auto]\n  author_id "작성자" BIGINT\n}';
    const outcome = applyEdit(read(DOC), edit({ put: wrongNull }));
    expect(outcome.ok && outcome.notes.length).toBe(1);
    const again = outcome.ok ? applyEdit(outcome.schema, edit({})) : outcome;
    expect(again.ok && again.notes).toEqual([]);
  });
});

describe('parseEdit', () => {
  it('fills in the missing parts and refuses wrong shapes', () => {
    expect(parseEdit({})).toEqual(edit({}));
    expect(parseEdit({ rename: [{ table: 'a', to: 'b' }] })?.rename).toEqual([
      { table: 'a', to: 'b' },
    ]);
    for (const wrong of [
      null,
      'x',
      { put: 1 },
      { remove: 'a' },
      { remove: [1] },
      { rename: {} },
      { rename: [null] },
    ]) {
      expect(parseEdit(wrong)).toBeNull();
    }
  });
});

describe('targetsOf', () => {
  it('names tables, columns, relationships, groups and notes, and skips unknown ids', () => {
    const doc = read(DOC);
    const [member] = doc.tables;
    const ids = [
      must(member).id,
      must(must(member).columns[1]).id,
      must(doc.relationships[0]).id,
      'users',
      'memo',
      'nope',
    ];
    expect(targetsOf(doc, ids)).toEqual([
      { label: '회원 (member)', key: 'table member' },
      { label: '회원.이름', key: 'column member.name' },
      { label: '회원 → 게시글', key: 'rel member(id)>post(author_id)' },
      { label: '사용자', key: 'group users' },
      { label: 'memo', key: 'note memo' },
    ]);
  });
});

describe('changes inside a table', () => {
  it('adds, replaces and removes lines and keeps the other columns, their ids and the order', () => {
    const before = read(DOC);
    const after = apply(before, {
      columns: [
        {
          table: 'member',
          put: 'name "성명" VARCHAR(50) [nn]\n  index ix_name (name)\n  email "이메일" VARCHAR(255)',
          remove: [],
        },
      ],
    });
    const [old] = before.tables;
    const [member] = after.tables;
    expect(must(member).columns.map((c) => [c.physicalName, c.logicalName])).toEqual([
      ['id', '번호'],
      ['name', '성명'],
      ['email', '이메일'],
    ]);
    expect(must(member).columns[1]?.id).toBe(must(old).columns[1]?.id);
    expect(must(member).indexes).toHaveLength(1);
    expect(must(member).color).toBe('#3b82f6');
    const less = apply(after, {
      columns: [{ table: 'table member', put: '', remove: ['email', 'index ix_name'] }],
    });
    expect(must(less.tables[0]).columns).toHaveLength(2);
    expect(must(less.tables[0]).indexes ?? []).toHaveLength(0);
  });

  it('explains an unknown table and names what was not there', () => {
    const unknown = applyEdit(read(DOC), edit({ columns: [{ table: 'x', put: '', remove: [] }] }));
    expect(unknown).toEqual({ ok: false, reason: 'columns: unknown table "x"' });
    const outcome = applyEdit(
      read(DOC),
      edit({ columns: [{ table: 'member', put: '', remove: ['no'] }] }),
    );
    expect(outcome).toMatchObject({ ok: true, notes: ['nothing to remove: member.no'] });
    expect(parseEdit({ columns: [{ table: 'a', remove: ['b'] }] })?.columns).toEqual([
      { table: 'a', put: '', remove: ['b'] },
    ]);
    expect(parseEdit({ columns: [{ put: 'a INT' }] })).toBeNull();
    expect(parseEdit({ columns: [{ table: 'a', put: 1 }] })).toBeNull();
  });

  it('finds replacements of things that were not shown', () => {
    const put =
      'table member "회원" {\n  id INT [pk]\n}\ntable fresh {\n  id INT [pk]\n}\ngroup users "x" { member }';
    const columns = [
      { table: 'post', put: 'author_id "글쓴이" BIGINT', remove: [] },
      { table: 'member', put: 'email "이메일" TEXT', remove: [] },
    ];
    expect(unseenIn(read(DOC), edit({ put, columns }), new Set(['group users']))).toEqual([
      'table member',
      'table post',
    ]);
    expect(unseenIn(read(DOC), edit({ columns }), new Set(['table post']))).toEqual([]);
  });
});

describe('instructions', () => {
  it('teach a grammar that the parser accepts, in few words', () => {
    const others =
      'table member {\n  id BIGINT [pk, auto]\n}\ntable payment {\n  id BIGINT [pk]\n}';
    const schema = read(`erd 1\n${others}\n${EXAMPLE}\n`);
    expect(validateSchema(schema)).toEqual([]);
    expect(schema.relationships).toHaveLength(1);
    expect(instructions()).toContain(EXAMPLE);
    // 부를 때마다 나가는 글이다. 늘릴 때는 그만한 값을 하는지 본다
    expect(instructions().length + JSON.stringify(TOOLS).length).toBeLessThan(6_500);
  });
});
