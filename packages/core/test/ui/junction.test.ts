// @vitest-environment happy-dom
// 다대다 관계를 매개 테이블로 풀기(2026-12-31 사용자 요청, ui/junction.ts)
import { afterEach, describe, expect, it } from 'vitest';
import type { Relationship, Schema, Table } from '../../src/model/types.js';
import { freeSpot, junctionCommand } from '../../src/ui/junction.js';
import { LABELS } from '../../src/ui/labels.js';
import { modelOf, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

const table = (id: string, x: number, extra: Partial<Table> = {}, key = true): Table => ({
  id,
  physicalName: id,
  position: { x, y: 0 },
  columns: [
    { id: `${id}.id`, physicalName: 'id', dataType: 'INT', nullable: !key, primaryKey: key },
  ],
  ...extra,
});
const many = (parentTableId: string, childTableId: string): Relationship => ({
  id: 'mn',
  parentTableId,
  childTableId,
  parentColumnIds: [],
  childColumnIds: [],
  identifying: false,
  parentCardinality: 'zeroOrMany',
  childCardinality: 'oneOrMany',
});
const scene = (tables: Table[], rel: Relationship, extra: Partial<Schema> = {}): Schema => ({
  version: 1,
  tables,
  relationships: [rel],
  groups: [],
  subjectAreas: [],
  ...extra,
});
const kit = (schema: Schema, readOnly = false): Kit => {
  const k = mountKit({ schema, readOnly });
  kits.push(k);
  return k;
};
const menuItem = (k: Kit) => {
  k.emit('contextmenu', { id: 'mn', x: 120, y: 80, source: 'pointer' });
  return k.root.querySelector<HTMLButtonElement>('[data-erd-menu] [data-action="junction"]');
};

describe('다대다를 매개 테이블로 풀기', () => {
  it('메뉴에서 고르면 매개 테이블과 식별 관계 둘이 되고, 실행 취소 한 번으로 돌아온다', () => {
    const rel = {
      ...many('student', 'course'),
      name: 'takes',
      phrase: { parent: 'a', child: 'b' },
    };
    const k = kit(scene([table('student', 0), table('course', 900)], rel));
    const before = modelOf(k.editor);
    const item = menuItem(k);
    expect(item?.textContent).toBe(LABELS.resolveManyToMany);
    item?.click();
    const after = modelOf(k.editor);
    const link = after.tables.find((t) => t.physicalName === 'student_course');
    expect(link?.columns.map((c) => [c.physicalName, c.primaryKey, c.nullable])).toEqual([
      ['student_id', true, false],
      ['course_id', true, false],
    ]);
    expect(
      after.relationships.map((r) => [
        r.parentTableId,
        r.childTableId,
        r.identifying,
        r.parentCardinality,
        r.childCardinality,
        r.name,
        r.phrase,
      ]),
    ).toEqual([
      ['student', link?.id, true, 'one', 'oneOrMany', 'takes', { parent: 'a' }],
      ['course', link?.id, true, 'one', 'zeroOrMany', undefined, { parent: 'b' }],
    ]);
    k.editor.undo();
    expect(modelOf(k.editor)).toEqual(before);
    expect(k.editor.undo()).toBe(false);
  });

  it('속성 패널의 단추도 같은 일을 하고, 읽기 전용이면 단추도 메뉴 항목도 없다', async () => {
    const schema = scene([table('a', 0), table('b', 900)], many('a', 'b'));
    const button = async (k: Kit) => {
      k.select(['mn']);
      await k.frame();
      return k.part('inspector').querySelector<HTMLButtonElement>('[data-action="junction"]');
    };
    const k = kit(schema);
    (await button(k))?.click();
    expect(modelOf(k.editor).tables.map((t) => t.physicalName)).toEqual(['a', 'b', 'a_b']);
    const locked = kit(schema, true);
    expect(await button(locked)).toBeNull();
    expect(menuItem(locked)).toBeNull();
  });

  it('다대다가 아닌 관계에는 없다', async () => {
    const k = kit(
      scene([table('a', 0), table('b', 900)], { ...many('a', 'b'), parentCardinality: 'one' }),
    );
    expect(menuItem(k)).toBeNull();
    expect(junctionCommand(k.editor, 'mn')).toBeNull();
    expect(junctionCommand(k.editor, 'none')).toBeNull();
    k.select(['mn']);
    await k.frame();
    expect(k.part('inspector').querySelector('[data-action="junction"]')).toBeNull();
  });

  it('자기 자신과의 다대다는 FK 컬럼을 둘 만든다', () => {
    const k = kit(scene([table('part', 0)], many('part', 'part')));
    menuItem(k)?.click();
    const { tables, relationships } = modelOf(k.editor);
    expect(tables[1]?.columns).toHaveLength(2);
    expect(new Set(relationships.map((r) => r.childColumnIds[0])).size).toBe(2);
  });

  it('PK가 없는 테이블이면 컬럼 없이 테이블과 관계만 만든다', () => {
    const k = kit(scene([table('a', 0, {}, false), table('b', 900)], many('a', 'b')));
    menuItem(k)?.click();
    const { tables, relationships } = modelOf(k.editor);
    expect(tables[2]?.columns.map((c) => c.physicalName)).toEqual(['b_id']);
    expect(relationships.map((r) => r.parentColumnIds.length)).toEqual([0, 1]);
  });

  it('이름이 겹치면 번호를 붙이고, 논리명·같은 그룹·함께 든 주제 영역을 이어받는다', () => {
    const k = kit(
      scene(
        [
          table('a', 0, { logicalName: '학생', groupId: 'g' }),
          table('b', 900, { logicalName: '과목', groupId: 'g' }),
          table('A_B', 1800),
        ],
        many('a', 'b'),
        {
          groups: [{ id: 'g', name: 'g' }],
          subjectAreas: [
            { id: 's1', name: 's1', tableIds: ['a', 'b'] },
            { id: 's2', name: 's2', tableIds: ['a'] },
          ],
        },
      ),
    );
    menuItem(k)?.click();
    const { tables, subjectAreas } = modelOf(k.editor);
    const link = tables[3];
    expect(link).toMatchObject({ physicalName: 'a_b_2', logicalName: '학생 과목', groupId: 'g' });
    expect(subjectAreas.map((s) => s.tableIds)).toEqual([['a', 'b', link?.id], ['a']]);
  });
});

describe('매개 테이블의 자리', () => {
  const box = (x: number, y: number) => ({ x, y, w: 200, h: 160 });
  it('사이가 넓으면 두 테이블의 가운데', () => {
    const [a, b] = [box(0, 0), box(900, 0)];
    expect(freeSpot(a, b, [a, b])).toEqual({ x: 420, y: 25 });
  });

  it('사이가 좁으면 두 테이블 모두에 가까운 옆자리이고, 아무 테이블과도 겹치지 않는다', () => {
    for (const [a, b] of [
      [box(0, 0), box(0, 260)],
      [box(0, 0), box(300, 0)],
    ] as const) {
      const others = [a, b, box(240, 150)];
      const at = freeSpot(a, b, others);
      for (const r of others)
        expect(
          at.x >= r.x + r.w || r.x >= at.x + 260 || at.y >= r.y + r.h || r.y >= at.y + 110,
        ).toBe(true);
      // 위아래로 놓인 둘이면 옆, 좌우로 놓인 둘이면 위나 아래다
      const middle = {
        x: at.x + 130 - (a.x + b.x + 200) / 2,
        y: at.y + 55 - (a.y + b.y + 160) / 2,
      };
      expect(Math.abs(middle.x) > Math.abs(middle.y)).toBe(a.x === b.x);
    }
  });
});
