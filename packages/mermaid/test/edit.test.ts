// 고쳐 쓰기: 바뀐 곳만 고치고 나머지는 원문 그대로다. 고친 글을 다시 읽으면 고친 모델과 같은 그림이다.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createStore, type Cardinality, type Command, type Schema } from './edit-support.js';
import { mermaidAdapter } from '../src/index.js';
import { diagram, randomCommand, random } from './edit-support.js';
import { must, read } from './support.js';

const SOURCE = `---
title: 수강 신청
---
%% 학사 시스템 v2
erDiagram
    direction LR
    accTitle: 수강

    %% 핵심 테이블
    STUDENT["학생"] {
        int     id    PK   "학번"
        string  name
    }
    COURSE {
        int id PK
    }

    STUDENT }o--o{ COURSE : "수강한다"
    STUDENT ||--o{ GRADE : has
    subgraph S [학사]
        GRADE
    end
    classDef hot fill:#f96
    class STUDENT hot
`;

const lines = (text: string): string[] => text.split(/\r?\n/);
/** 명령을 하나씩 실행하며 고친 글 */
function edit(text: string, ...commands: Command[]): string {
  const store = createStore(read(text).schema);
  let out = text;
  for (const c of commands) {
    expect(store.execute(c).ok).toBe(true);
    out = mermaidAdapter.serialize(store.getSchema(), out);
  }
  expect(read(out).errors).toEqual([]);
  expect(diagram(read(out).schema)).toEqual(diagram(store.getSchema()));
  return out;
}
/** 원문에서 빠진 줄과 더해진 줄 */
const diff = (before: string, after: string): { gone: string[]; added: string[] } => {
  const [a, b] = [lines(before), lines(after)];
  return { gone: a.filter((l) => !b.includes(l)), added: b.filter((l) => !a.includes(l)) };
};
const relationship = (
  parentTableId: string,
  childTableId: string,
  parentCardinality: Cardinality,
  childCardinality: Cardinality,
): Command => ({
  type: 'addRelationship',
  relationship: {
    parentTableId,
    childTableId,
    identifying: false,
    parentCardinality,
    childCardinality,
  },
});

describe('바뀐 곳만 고친다', () => {
  it('고치지 않으면 그대로다(LF·CRLF)', () => {
    for (const text of [SOURCE, SOURCE.replaceAll('\n', '\r\n')])
      expect(mermaidAdapter.serialize(read(text).schema, text)).toBe(text);
  });

  it('위치·접힘·인덱스는 글을 바꾸지 않는다', () => {
    const { schema } = read(SOURCE);
    const moved: Schema = {
      ...schema,
      tables: schema.tables.map((t, i) => ({ ...t, position: { x: i, y: i }, collapsed: true })),
    };
    expect(mermaidAdapter.serialize(moved, SOURCE)).toBe(SOURCE);
  });

  it('이름을 바꾸면 나온 자리를 모두 고친다', () => {
    const out = edit(SOURCE, {
      type: 'updateTable',
      tableId: 'STUDENT',
      set: { physicalName: 'LEARNER' },
    });
    expect(out).toBe(SOURCE.replaceAll('STUDENT', 'LEARNER'));
  });

  it('컬럼 하나를 고치면 그 줄만 바뀌고 줄 안의 띄어쓰기도 남는다', () => {
    const out = edit(SOURCE, {
      type: 'updateColumn',
      tableId: 'STUDENT',
      columnId: 'STUDENT.id',
      set: { dataType: 'bigint' },
    });
    expect(diff(SOURCE, out)).toEqual({
      gone: ['        int     id    PK   "학번"'],
      added: ['        bigint     id    PK   "학번"'],
    });
  });

  it('컬럼을 더하고 옮기고 지운다', () => {
    const column = {
      id: 'n',
      physicalName: 'email',
      dataType: 'varchar(80)',
      nullable: true,
      primaryKey: false,
      unique: true,
    };
    const added = edit(SOURCE, { type: 'addColumn', tableId: 'STUDENT', column });
    expect(diff(SOURCE, added)).toEqual({ gone: [], added: ['        varchar(80) email UK'] });
    const moved = edit(
      SOURCE,
      { type: 'addColumn', tableId: 'STUDENT', column },
      { type: 'moveColumn', tableId: 'STUDENT', columnId: 'n', index: 0 },
    );
    expect(lines(moved)[10]).toBe('        varchar(80) email UK');
    const removed = edit(
      SOURCE,
      { type: 'addColumn', tableId: 'STUDENT', column },
      { type: 'removeColumn', tableId: 'STUDENT', columnId: 'n' },
    );
    expect(removed).toBe(SOURCE);
  });

  it('다대다 관계를 더하면 한 줄이고 테이블이 생기지 않는다', () => {
    const out = edit(SOURCE, relationship('COURSE', 'GRADE', 'zeroOrMany', 'oneOrMany'));
    expect(diff(SOURCE, out)).toEqual({ gone: [], added: ['    COURSE }o..|{ GRADE : ""'] });
  });

  it('관계의 끝과 라벨을 고쳐도 원문의 좌우를 지킨다', () => {
    const text = 'erDiagram\n  ORDER }o--|| CUSTOMER : placed\n';
    const id = must(read(text).schema.relationships[0]).id;
    expect(
      edit(text, {
        type: 'updateRelationship',
        relationshipId: id,
        set: { childCardinality: 'oneOrMany', name: 'placed by' },
      }),
    ).toBe('erDiagram\n  ORDER }|--|| CUSTOMER : "placed by"\n');
  });

  it('테이블을 지우면 그 관계와 꾸밈도 지우고, 관계에만 나오던 이웃은 남긴다', () => {
    const text = 'erDiagram\n  A ||--o{ B : x\n  class A hot\n  classDef hot fill:#f96\n';
    expect(edit(text, { type: 'removeTable', tableId: 'A' })).toBe(
      'erDiagram\n  B\n  classDef hot fill:#f96\n',
    );
  });

  it('그룹에 넣고 빼면 subgraph 안팎으로 옮긴다', () => {
    const { groups } = read(SOURCE).schema;
    const groupId = must(groups[0]).id;
    const out = edit(SOURCE, { type: 'updateTable', tableId: 'COURSE', set: { groupId } });
    expect(out).toContain(
      '    subgraph S [학사]\n        GRADE\n        COURSE {\n            int id PK\n        }\n    end\n',
    );
    const back = edit(out, { type: 'updateTable', tableId: 'GRADE', set: { groupId: undefined } });
    expect(read(back).schema.tables.find((t) => t.id === 'GRADE')?.groupId).toBeUndefined();
  });

  it('색은 style 문장으로 적고, 지우면 문장도 사라진다', () => {
    const color = (value?: string): Command => ({
      type: 'updateTable',
      tableId: 'COURSE',
      set: { color: value },
    });
    const out = edit(SOURCE, color('#112233'));
    expect(diff(SOURCE, out)).toEqual({ gone: [], added: ['    style COURSE fill:#112233'] });
    expect(edit(SOURCE, color('#112233'), color())).toBe(SOURCE);
  });

  it('CRLF 글에는 CRLF로 쓴다', () => {
    const text = 'erDiagram\r\n  A {\r\n    int id PK\r\n  }\r\n';
    const out = edit(text, relationship('A', 'A', 'zeroOrMany', 'zeroOrMany'));
    expect(out).toBe(`${text}  A }o..o{ A : ""\r\n`);
  });
});

describe('FK 표시', () => {
  const text = `erDiagram
    CAR {
        string registrationNumber PK
    }
    NAMED-DRIVER {
        string carRegistrationNumber PK, FK
        string driverLicence PK, FK
    }
    CAR ||--o{ NAMED-DRIVER : allows
`;
  it('이름으로 이을 수 있으면 관계의 컬럼 쌍이 되고, 잇지 못한 표시도 남는다', () => {
    const { schema } = read(text);
    expect(schema.relationships[0]).toMatchObject({
      parentColumnIds: ['CAR.registrationNumber'],
      childColumnIds: ['NAMED-DRIVER.carRegistrationNumber'],
      ownedChildColumnIds: [],
    });
    expect(mermaidAdapter.serialize(schema).match(/PK, FK/g)).toHaveLength(2);
  });

  it('부모 키의 타입이 다르면 잇지 않는다. 컬럼을 짓지도 않는다', () => {
    const { schema } = read(
      'erDiagram\n A {\n int id PK\n }\n B {\n string A_id FK\n }\n A ||--o{ B : x\n',
    );
    expect(schema.relationships[0]?.childColumnIds).toEqual([]);
    expect(schema.tables.map((t) => t.columns.length)).toEqual([1, 1]);
  });
});

describe('무작위 편집', () => {
  const dir = new URL('./conformance/', import.meta.url);
  const inputs = readdirSync(dir)
    .filter((f) => f.endsWith('.mmd'))
    .map((f) => readFileSync(new URL(f, dir), 'utf8'));

  it.each([1, 2, 3, 4, 5, 6])('씨앗 %i: 편집마다 다시 읽으면 고친 모델과 같다', (seed) => {
    const next = random(seed);
    let steps = 0;
    for (const input of [...inputs, SOURCE]) {
      let text = input;
      const store = createStore(read(input).schema);
      for (let i = 0; i < 10; i++) {
        const command = randomCommand(store.getSchema(), next);
        if (!store.execute(command).ok) continue;
        steps++;
        const schema = store.getSchema();
        const out = mermaidAdapter.serialize(schema, text);
        const back = read(out);
        const about = `${JSON.stringify(command)}\n${text}\n→\n${out}`;
        expect(back.errors, about).toEqual([]);
        const optional = /\w\? /.test(text) && /\w\? /.test(out);
        expect(diagram(back.schema, optional), about).toEqual(diagram(schema, optional));
        expect(mermaidAdapter.serialize(schema, out), about).toBe(out);
        text = out;
      }
    }
    expect(steps).toBeGreaterThan(500);
  });
});
