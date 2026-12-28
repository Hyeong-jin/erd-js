import { describe, expect, it } from 'vitest';
import { erdAdapter, ErdError, parseErd, serializeErd } from '../../src/model/index.js';
import type { Column, Relationship, Schema, Table } from '../../src/model/index.js';
import { createRng, randomSchema } from '../support/random-schema.js';

function table(schema: Schema, physicalName: string): Table {
  const found = schema.tables.find((t) => t.physicalName === physicalName);
  if (found === undefined) throw new Error(`no table ${physicalName}`);
  return found;
}

function column(t: Table, physicalName: string): Column {
  const found = t.columns.find((c) => c.physicalName === physicalName);
  if (found === undefined) throw new Error(`no column ${t.physicalName}.${physicalName}`);
  return found;
}

function lines(...rows: string[]): string {
  return `${rows.join('\n')}\n`;
}

describe('AC-CORE-004 문법 오류 보고와 부분 결과', () => {
  const text = lines(
    'erd 1', // 1
    '', // 2
    'table t1 {', // 3
    '  a INT [pk]', // 4
    '}', // 5
    'table t2 {', // 6
    '  b INT [pk]', // 7
    '  a INT [nn]', // 8
    '}', // 9
    'table t3 "세번째" {', // 10
    '  c INT [pk]', // 11
    '  broken "깨짐" INT [nn', // 12 — 닫는 괄호 없음
    '  b INT', // 13
    '}', // 14
    'table t4 {', // 15
    '  d INT [pk]', // 16
    '  c INT', // 17
    '}', // 18
    'table t5 {', // 19
    '  e INT [pk]', // 20
    '  d INT', // 21
    '}', // 22
    '', // 23
    'rel t1(a) ||..o{ t2(a)', // 24
    'rel t2(b) |o..o{ t3(b)', // 25
    'rel t3(c) |o..o{ t4(c)', // 26
    'rel t4(d) |o..o{ t5(d)', // 27
    '// 주석은 무시한다', // 28
    '', // 29
    'rel t1(a) ||..o{ t5((', // 30 — 깨진 관계
    '---', // 31
    '@pos t1 0 0', // 32
  );

  it('오류가 정확히 2개이고 줄 번호가 12와 30이다', () => {
    const result = parseErd(text);
    expect(result.errors.map((e) => e.line)).toEqual([12, 30]);
    for (const e of result.errors) {
      expect(e.column).toBeGreaterThanOrEqual(1);
      expect(e.message.length).toBeGreaterThan(0);
    }
  });

  it('결과 스키마에 테이블 5개가 모두 있고 깨진 컬럼만 빠졌으며 깨지지 않은 관계는 모두 있다', () => {
    const { schema } = parseErd(text);
    expect(schema.tables.map((t) => t.physicalName)).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(table(schema, 't3').columns.map((c) => c.physicalName)).toEqual(['c', 'b']);
    expect(schema.relationships.map((r) => r.id)).toEqual([
      't1(t1.a)-t2(t2.a)',
      't2(t2.b)-t3(t3.b)',
      't3(t3.c)-t4(t4.c)',
      't4(t4.d)-t5(t5.d)',
    ]);
    expect(table(schema, 't1').position).toEqual({ x: 0, y: 0 });
  });

  it('파서는 어떤 입력에도 예외를 던지지 않는다 (무작위로 깨뜨린 텍스트 2,000개)', () => {
    const rng = createRng(0xbad);
    const alphabet = ' \n\t"`[](){},:#@-|o.{}\\ab한🍣';
    for (let i = 0; i < 2000; i++) {
      const base = serializeErd(randomSchema(i, { duplicateTableNames: true }));
      let broken = base;
      const edits = rng.int(1, 6);
      for (let k = 0; k < edits; k++) {
        const at = rng.int(0, broken.length);
        broken = rng.bool()
          ? broken.slice(0, at) + rng.pick([...alphabet]) + broken.slice(at)
          : broken.slice(0, at) + broken.slice(at + rng.int(1, 5));
      }
      const lineCount = broken.split('\n').length;
      const result = parseErd(broken);
      for (const e of result.errors) {
        expect(e.line).toBeGreaterThanOrEqual(1);
        expect(e.line).toBeLessThanOrEqual(lineCount);
      }
    }
  });
});

describe('AC-CORE-005 자식 컬럼을 생략한 관계 줄', () => {
  // 새 FK 이름은 <부모 테이블>_<부모 컬럼>(REQ-CORE-013 개정): member.id → orders.member_id
  const base = ['erd 1', 'table member {', '  id BIGINT [pk]', '}'];

  it('자식에 같은 컬럼이 없으면 NOT NULL FK 컬럼을 만들고 관계의 소유로 기록한다', () => {
    const { schema, errors } = parseErd(
      lines(...base, 'table orders {', '}', 'rel member ||..o{ orders'),
    );
    expect(errors).toEqual([]);
    const orders = table(schema, 'orders');
    const fk = column(orders, 'member_id');
    expect(fk).toMatchObject({ dataType: 'BIGINT', nullable: false, primaryKey: false });
    const rel = schema.relationships[0];
    expect(rel?.childColumnIds).toEqual([fk.id]);
    // 정규화된 모양: 자식 컬럼 전부 소유이면 필드를 생략한다(design.md §3.3).
    expect(rel !== undefined && !('ownedChildColumnIds' in rel)).toBe(true);
    expect(serializeErd(schema)).toContain('\nrel member(id) ||..o{ orders(member_id)\n');
  });

  it('자식에 이름과 타입이 같은 컬럼이 이미 있으면 연결하고 [linked: …]로 다시 쓴다', () => {
    const { schema, errors } = parseErd(
      lines(...base, 'table orders {', '  member_id BIGINT', '}', 'rel member ||..o{ orders'),
    );
    expect(errors).toEqual([]);
    const orders = table(schema, 'orders');
    expect(orders.columns).toHaveLength(1);
    expect(schema.relationships[0]?.ownedChildColumnIds).toEqual([]);
    expect(serializeErd(schema)).toContain(
      '\nrel member(id) ||..o{ orders(member_id) [linked: member_id]\n',
    );
  });
});

describe('REQ-CORE-009 / design.md §6.1 관계 만들기 규칙의 나머지 경우', () => {
  it('식별 관계는 새 FK 컬럼을 자식 PK에 넣는다', () => {
    const { schema } = parseErd(
      lines(
        'erd 1',
        'table p {',
        '  id INT [pk]',
        '}',
        'table c {',
        '  line_no INT [pk]',
        '  memo TEXT',
        '}',
        'rel p ||--|{ c',
      ),
    );
    const c = table(schema, 'c');
    expect(c.columns.map((x) => x.physicalName)).toEqual(['line_no', 'p_id', 'memo']);
    expect(column(c, 'p_id')).toMatchObject({ primaryKey: true, nullable: false });
  });

  it('선택 비식별 관계는 NULL 허용 FK를 만든다', () => {
    const { schema } = parseErd(
      lines('erd 1', 'table p {', '  id INT [pk]', '}', 'table c {', '}', 'rel p |o..o{ c'),
    );
    expect(column(table(schema, 'c'), 'p_id').nullable).toBe(true);
  });

  it('이름은 같은데 타입이 다르면 비어 있는 가장 작은 _N 이름으로 새로 만든다', () => {
    const { schema } = parseErd(
      lines(
        'erd 1',
        'table p {',
        '  id BIGINT [pk]',
        '}',
        'table c {',
        '  p_id VARCHAR(10)',
        '  p_id_2 TEXT',
        '}',
        'rel p ||..o{ c',
      ),
    );
    const c = table(schema, 'c');
    expect(c.columns.map((x) => x.physicalName)).toEqual(['p_id', 'p_id_2', 'p_id_3']);
    expect(column(c, 'p_id_3').dataType).toBe('BIGINT');
  });

  it('자기 참조 관계는 롤네임 parent_<PK 이름>으로 만든다', () => {
    const { schema } = parseErd(
      lines('erd 1', 'table emp {', '  emp_id INT [pk]', '}', 'rel emp |o..o{ emp'),
    );
    const emp = table(schema, 'emp');
    expect(emp.columns.map((x) => x.physicalName)).toEqual(['emp_id', 'parent_emp_id']);
    expect(schema.relationships[0]?.childColumnIds).toEqual(['emp.parent_emp_id']);
  });

  it('부모 컬럼을 생략하면 부모 PK 컬럼 전부를 쓴다', () => {
    const { schema } = parseErd(
      lines(
        'erd 1',
        'table p {',
        '  a INT [pk]',
        '  b DECIMAL(10,2) [pk]',
        '  c TEXT',
        '}',
        'table c {',
        '}',
        'rel p ||..o{ c',
      ),
    );
    const rel = schema.relationships[0];
    expect(rel?.parentColumnIds).toEqual(['p.a', 'p.b']);
    expect(column(table(schema, 'c'), 'p_b')).toMatchObject({ precision: 10, scale: 2 });
  });
});

describe('AC-CORE-006 NULL 표시 기본값', () => {
  const text = lines('erd 1', 'table t {', '  a INT', '  b INT [nn]', '  c INT [pk]', '}');

  it('표시가 없으면 NULL 허용, nn은 NOT NULL, pk는 PK이면서 NOT NULL이다', () => {
    const { schema, errors } = parseErd(text);
    expect(errors).toEqual([]);
    const t = table(schema, 't');
    expect(column(t, 'a').nullable).toBe(true);
    expect(column(t, 'b').nullable).toBe(false);
    expect(column(t, 'c').nullable).toBe(false);
    expect(column(t, 'c').primaryKey).toBe(true);
  });

  it('다시 직렬화하면 세 컬럼 줄이 입력과 같다', () => {
    const out = serializeErd(parseErd(text).schema);
    expect(out.split('\n').slice(1, 6)).toEqual([
      'table t {',
      '  a INT',
      '  b INT [nn]',
      '  c INT [pk]',
      '}',
    ]);
  });
});

describe('plan.md §C.1 손으로 쓴 예시', () => {
  const example = lines(
    'erd 1',
    '',
    '// 손으로 쓴 주석. 화면에서 편집하면 표준 모양으로 다시 쓰면서 사라진다.',
    '',
    'table member "회원" [note: "서비스에 가입한 회원"] {',
    '  member_id    "회원번호"   BIGINT         [pk, auto]',
    '  email        "이메일"     VARCHAR(255)   [nn, unique]',
    '  name         "이름"       VARCHAR(50)    [nn]',
    '  joined_at    "가입일시"   TIMESTAMP      [nn, default: "CURRENT_TIMESTAMP"]',
    '  memo         "메모"       TEXT',
    '}',
    '',
    'table orders "주문" [color: "#2F5D8A"] {',
    '  order_id     "주문번호"   BIGINT         [pk, auto]',
    '  member_id    "회원번호"   BIGINT         [nn]',
    '  referrer_id  "추천회원"   BIGINT',
    '  ordered_at   "주문일시"   TIMESTAMP      [nn]',
    '  total        "합계금액"   DECIMAL(12,2)  [nn, default: "0"]',
    '  index ix_orders_member (member_id)',
    '}',
    '',
    'table order_item "주문상품" {',
    '  order_id     "주문번호"   BIGINT         [pk]',
    '  line_no      "행번호"     INT            [pk]',
    '  product_id   "상품번호"   BIGINT         [nn]',
    '  qty          "수량"       INT            [nn, default: "1"]',
    '}',
    '',
    'table product "상품" [collapsed] {',
    '  product_id   "상품번호"   BIGINT         [pk, auto]',
    '  name         "상품명"     VARCHAR(100)   [nn]',
    '}',
    '',
    'rel member(member_id)    ||..o{ orders(member_id)       "주문한다"   [on_delete: restrict]',
    'rel member(member_id)    |o..o{ orders(referrer_id)     "추천한다"',
    'rel orders(order_id)     ||--|{ order_item(order_id)    "포함한다"   [on_delete: cascade]',
    'rel product(product_id)  ||..o{ order_item(product_id)  "주문된다"',
    '',
    'group order_domain "주문 도메인" { orders, order_item }',
    '',
    'area sales "판매 분석" { member, orders, product }',
    '',
    '---',
    '@pos member 40 40',
    '@pos orders 360 40',
    '@pos order_item 680 40',
    '@pos product 680 320',
    '@id product tbl_7f3a',
    '@view names=both notation=ie',
    '@meta {"owner":"platform-team"}',
  );

  it('오류 없이 읽고 모든 필드를 모델로 옮긴다', () => {
    const { schema, errors } = parseErd(example);
    expect(errors).toEqual([]);
    const member = table(schema, 'member');
    expect(member).toMatchObject({
      id: 'member',
      logicalName: '회원',
      comment: '서비스에 가입한 회원',
      position: { x: 40, y: 40 },
    });
    expect(column(member, 'member_id')).toMatchObject({
      id: 'member.member_id',
      logicalName: '회원번호',
      dataType: 'BIGINT',
      primaryKey: true,
      nullable: false,
      autoIncrement: true,
    });
    expect(column(member, 'email')).toMatchObject({ length: 255, unique: true, nullable: false });
    expect(column(member, 'joined_at').defaultValue).toBe('CURRENT_TIMESTAMP');
    expect(column(member, 'memo').nullable).toBe(true);

    const orders = table(schema, 'orders');
    expect(orders.color).toBe('#2F5D8A');
    expect(orders.groupId).toBe('order_domain');
    expect(column(orders, 'total')).toMatchObject({ precision: 12, scale: 2, defaultValue: '0' });
    expect(orders.indexes).toEqual([
      {
        id: 'orders:ix:ix_orders_member',
        name: 'ix_orders_member',
        columnIds: ['orders.member_id'],
      },
    ]);

    const product = table(schema, 'product');
    expect(product).toMatchObject({ id: 'tbl_7f3a', collapsed: true });
    expect(column(product, 'product_id').id).toBe('tbl_7f3a.product_id');

    const [r1, r2, r3, r4] = schema.relationships;
    expect(r1).toMatchObject({
      id: 'member(member.member_id)-orders(orders.member_id)',
      name: '주문한다',
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
      onDelete: 'restrict',
    });
    expect(r2).toMatchObject({
      parentCardinality: 'zeroOrOne',
      childColumnIds: ['orders.referrer_id'],
    });
    expect(r3).toMatchObject({
      identifying: true,
      childCardinality: 'oneOrMany',
      onDelete: 'cascade',
    });
    expect(r4?.parentTableId).toBe('tbl_7f3a');

    expect(schema.groups).toEqual([{ id: 'order_domain', name: '주문 도메인' }]);
    expect(schema.subjectAreas).toEqual([
      { id: 'sales', name: '판매 분석', tableIds: ['member', 'orders', 'tbl_7f3a'] },
    ]);
    // fields= 없는 @view는 항목 목록을 정하지 않은 상태(키 없음)다(SPEC-ENGINE-001 M6c)
    expect(schema.view).toEqual({ names: 'both', notation: 'ie' });
    expect(schema.meta).toEqual({ owner: 'platform-team' });
  });

  it('표준 모양으로 다시 쓰면 줄 맞춤 공백과 주석이 사라진다', () => {
    const out = serializeErd(parseErd(example).schema);
    expect(out).toContain('\n  member_id "회원번호" BIGINT [pk, auto]\n');
    expect(out).toContain('\n  total "합계금액" DECIMAL(12,2) [nn, default: "0"]\n');
    expect(out).toContain(
      '\nrel member(member_id) ||..o{ orders(member_id) "주문한다" [on_delete: "restrict"]\n',
    );
    expect(out).toContain('\ngroup order_domain "주문 도메인" { orders, order_item }\n');
    expect(out).toContain('\n@id product tbl_7f3a\n');
    expect(out).not.toContain('//');
    expect(parseErd(out).errors).toEqual([]);
  });

  it('그룹 바탕색(fill)을 읽고 color 다음 자리에 다시 쓴다', () => {
    const text =
      'erd 1\ntable a {\n  id INT [pk]\n}\ngroup g "영역" [color: "#336699", fill: "#FFF3B0"] { a }\n';
    const { schema, errors } = parseErd(text);
    expect(errors).toEqual([]);
    expect(schema.groups[0]).toEqual({ id: 'g', name: '영역', color: '#336699', fill: '#FFF3B0' });
    expect(serializeErd(schema)).toContain(
      'group g "영역" [color: "#336699", fill: "#FFF3B0"] { a }',
    );
  });
});

describe('erd 문법 세부 규칙', () => {
  it('식별자 규칙을 벗어난 이름과 예약어 이름은 백틱으로 감싸고, 문자열은 이스케이프한다', () => {
    const schema: Schema = {
      version: 1,
      tables: [
        {
          id: 'order item',
          physicalName: 'order item',
          logicalName: 'say "hi"\nnext\tline\u0001',
          columns: [
            {
              id: 'order item.index',
              physicalName: 'index',
              dataType: 'INT',
              nullable: true,
              primaryKey: false,
            },
            {
              id: 'order item.a`b',
              physicalName: 'a`b',
              dataType: 'DOUBLE PRECISION',
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [],
      groups: [],
      subjectAreas: [],
    };
    const text = serializeErd(schema);
    expect(text).toContain('table `order item` "say \\"hi\\"\\nnext\\tline\\u0001" {\n');
    expect(text).toContain('\n  `index` INT\n');
    expect(text).toContain('\n  `a\\`b` `DOUBLE PRECISION`\n');
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(back.schema).toEqual(schema);
  });

  it('pk인데 NULL 허용, 명시적 false 값, 길이·정밀도·소수 자릿수 조합을 모두 왕복한다', () => {
    const schema: Schema = {
      version: 1,
      tables: [
        {
          id: 't',
          physicalName: 't',
          collapsed: false,
          indexes: [],
          columns: [
            {
              id: 't.a',
              physicalName: 'a',
              dataType: 'INT',
              nullable: true,
              primaryKey: true,
              unique: false,
              autoIncrement: false,
            },
            {
              id: 't.b',
              physicalName: 'b',
              dataType: 'NUMBER',
              length: 5,
              precision: 3,
              scale: 1,
              nullable: false,
              primaryKey: false,
            },
            {
              id: 't.c',
              physicalName: 'c',
              dataType: 'NUMBER',
              precision: 7,
              nullable: true,
              primaryKey: false,
            },
            {
              id: 't.d',
              physicalName: 'd',
              dataType: 'NUMBER',
              scale: -2.5,
              nullable: true,
              primaryKey: false,
            },
            {
              id: 't.e',
              physicalName: 'e',
              dataType: 'X',
              length: 1e21,
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [],
      groups: [{ id: 'g', name: '', collapsed: false }],
      subjectAreas: [{ id: 'empty', name: 'e', tableIds: [] }],
    };
    const text = serializeErd(schema);
    expect(text).toContain('table t [collapsed: false, indexes: 0] {\n');
    expect(text).toContain('\n  a INT [pk, nn: false, unique: false, auto: false]\n');
    expect(text).toContain('\n  b NUMBER(5) [nn, precision: 3, scale: 1]\n');
    expect(text).toContain('\n  c NUMBER [precision: 7]\n');
    expect(text).toContain('\n  d NUMBER [scale: -2.5]\n');
    expect(text).toContain('\n  e X(1e+21)\n');
    expect(text).toContain('\ngroup g "" [collapsed: false] {}\n');
    expect(text).toContain('\narea empty "e" {}\n');
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(back.schema).toEqual(schema);
  });

  it('테이블 물리명 중복은 `이름#N` 참조 이름과 [name: …]으로 쓰고 되돌린다 (design.md §4.4)', () => {
    const schema: Schema = {
      version: 1,
      tables: [
        {
          id: 'm',
          physicalName: 'm',
          columns: [
            { id: 'm.id', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
          ],
        },
        {
          id: 'm-2',
          physicalName: 'm',
          columns: [
            {
              id: 'm-2.id',
              physicalName: 'id',
              dataType: 'INT',
              nullable: false,
              primaryKey: true,
            },
          ],
        },
        { id: 'x', physicalName: 'm#2', columns: [] },
      ],
      relationships: [
        {
          id: 'm-2(m-2.id)-m(m.id)',
          parentTableId: 'm-2',
          parentColumnIds: ['m-2.id'],
          childTableId: 'm',
          childColumnIds: ['m.id'],
          identifying: false,
          parentCardinality: 'one',
          childCardinality: 'zeroOrMany',
        },
      ],
      groups: [],
      subjectAreas: [{ id: 'a', name: 'a', tableIds: ['m-2', 'x'] }],
    };
    const text = serializeErd(schema);
    expect(text).toContain('\ntable `m#3` [name: "m"] {\n');
    expect(text).toContain('\ntable `m#2` {\n');
    expect(text).toContain('\nrel `m#3`(id) ||..o{ m(id)\n');
    expect(text).toContain('\narea a "a" { `m#3`, `m#2` }\n');
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(back.schema).toEqual(schema);
  });

  it('같은 끝점의 관계 여럿, 기본 규칙과 다른 ID, 모르는 필드를 끝 구역으로 왕복한다', () => {
    const rel: Omit<Relationship, 'id'> = {
      parentTableId: 'p',
      parentColumnIds: ['p.id'],
      childTableId: 'c',
      childColumnIds: ['c.pid'],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrMany',
    };
    const schema: Schema = {
      version: 1,
      tables: [
        {
          id: 'p',
          physicalName: 'p',
          position: { x: 1.5, y: -2, extra: { snap: true } },
          columns: [
            {
              id: 'p.id',
              physicalName: 'id',
              dataType: 'INT',
              nullable: false,
              primaryKey: true,
              extra: { 'x-note': 'keep' },
            },
          ],
          indexes: [{ id: 'ix-1', name: 'ix', columnIds: ['p.id'], unique: true, extra: { v: 1 } }],
        },
        {
          id: 'tbl-c',
          physicalName: 'c',
          columns: [
            {
              id: 'col-9',
              physicalName: 'pid',
              dataType: 'INT',
              nullable: true,
              primaryKey: false,
            },
          ],
        },
      ],
      relationships: [
        { ...rel, id: 'p(p.id)-c(c.pid)', childTableId: 'tbl-c', childColumnIds: ['col-9'] },
        {
          ...rel,
          id: 'r2',
          childTableId: 'tbl-c',
          childColumnIds: ['col-9'],
          extra: { k: [1, 'a'] },
        },
      ],
      groups: [{ id: 'g 1', name: 'G', extra: { z: null } }],
      subjectAreas: [{ id: 'sa', name: 'S', tableIds: ['tbl-c'], extra: { a: 'b' } }],
      view: {
        names: 'logical',
        notation: 'idef1x',
        visibleFields: ['type', 'a b'],
        viewport: { x: 0, y: 0, zoom: 1.25, extra: { q: 1 } },
        subjectAreaId: 'sa',
        extra: { w: 2 },
      },
      meta: { b: 1, a: { d: [], c: 'x' } },
      extra: { __proto__: 'own', top: 'level' },
    };
    Object.defineProperty(schema.extra, '__proto__', {
      value: 'own',
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const text = serializeErd(schema);
    expect(text).toContain('\n@id c `tbl-c` `col-9`\n');
    // `ix`는 끝 구역 대상 종류와 겹치는 예약어라 인덱스 이름이어도 백틱으로 감싼다.
    expect(text).toContain('\n@id ix p.`ix` `ix-1`\n');
    expect(text).toContain('\n@ext ix p.`ix` {"v":1}\n');
    expect(text).toContain('\n@id rel p(id)-c(pid)#2 r2\n');
    expect(text).toContain(
      '\n@view names=logical notation=idef1x fields=(type, `a b`) viewport=(0, 0, 1.25) area=sa\n',
    );
    expect(text).toContain('\n@meta {"a":{"c":"x","d":[]},"b":1}\n');
    expect(text).toContain('\n@ext pos p {"snap":true}\n');
    expect(text).toContain('\n@ext p.id {"x-note":"keep"}\n');
    expect(text).toContain('\n@ext rel p(id)-c(pid)#2 {"k":[1,"a"]}\n');
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(back.schema.relationships.map((r) => r.id)).toEqual(['p(p.id)-c(c.pid)', 'r2']);
    expect(Object.prototype.hasOwnProperty.call(back.schema.extra, '__proto__')).toBe(true);
    expect(serializeErd(back.schema)).toBe(text);
  });
});

describe('erd 파서 — 신뢰할 수 없는 입력', () => {
  it('@ext·@meta의 __proto__ 키는 프로토타입을 바꾸지 않고 보통 키로 남는다', () => {
    const { schema, errors } = parseErd(
      lines(
        'erd 1',
        'table t {',
        '}',
        '---',
        '@meta {"__proto__":{"polluted":1}}',
        '@ext t {"__proto__":{"polluted":2},"constructor":"c"}',
      ),
    );
    expect(errors).toEqual([]);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(schema.meta)).toBe(Object.prototype);
    expect(Object.keys(schema.tables[0]?.extra ?? {})).toEqual(['__proto__', 'constructor']);
  });

  it('알려진 필드와 이름이 겹치는 모르는 필드, 모르는 대상, JSON이 아닌 값은 오류로 보고한다', () => {
    const { errors } = parseErd(
      lines(
        'erd 1',
        'table t {',
        '}',
        '---',
        '@ext t {"physicalName":"x"}',
        '@ext nope {"a":1}',
        '@meta [1]',
        '@ext t {broken',
      ),
    );
    expect(errors.map((e) => e.line)).toEqual([5, 6, 7, 8]);
  });

  it('깊게 중첩된 JSON과 아주 많은 줄에서도 예외 없이 끝난다', () => {
    const deep = `${'['.repeat(200000)}${']'.repeat(200000)}`;
    const r1 = parseErd(lines('erd 1', '---', `@meta {"a":${deep}}`));
    expect(Array.isArray(r1.errors)).toBe(true);

    const rows = ['erd 1'];
    for (let i = 0; i < 20000; i++) rows.push(`table t${i} {`, `  c${i} INT [pk]`, '}');
    const r2 = parseErd(lines(...rows));
    expect(r2.errors).toEqual([]);
    expect(r2.schema.tables).toHaveLength(20000);
  });

  it('닫히지 않은 테이블은 다음 최상위 키워드에서 닫고 오류를 하나 보고한다', () => {
    const { schema, errors } = parseErd(
      lines('erd 1', 'table a {', '  x INT', 'table b {', '  y INT', '}'),
    );
    expect(errors.map((e) => e.line)).toEqual([2]);
    expect(schema.tables.map((t) => t.columns.length)).toEqual([1, 1]);
  });

  it('머리줄 누락, 지원하지 않는 버전, 모르는 키워드·속성·기호, 없는 테이블 참조를 줄마다 보고한다', () => {
    expect(parseErd('table a {\n}\n').errors.map((e) => e.line)).toEqual([1]);
    expect(parseErd('erd 2\n').errors.map((e) => e.line)).toEqual([1]);
    const { errors, schema } = parseErd(
      lines(
        'erd 1',
        'table a {',
        '  x INT [pk, shiny]',
        '  y INT',
        '}',
        'tabel b {',
        'rel a(y) ||~~o{ a(y)',
        'rel a(y) ||..o{ missing(y)',
        'rel a(nope) ||..o{ a(y)',
        'group g "G" { a, ghost }',
        '---',
        '@pos ghost 1 2',
        '@view names=sideways notation=ie',
        '@id a - - - extra',
        '@bogus',
      ),
    );
    expect(errors.map((e) => e.line)).toEqual([3, 6, 7, 8, 9, 10, 12, 13, 14, 15]);
    expect(schema.tables[0]?.columns.map((c) => c.physicalName)).toEqual(['y']);
    expect(schema.groups).toHaveLength(1);
    expect(schema.relationships).toHaveLength(0);
  });

  it('CRLF 줄바꿈도 읽는다', () => {
    const { errors, schema } = parseErd('erd 1\r\ntable a {\r\n  x INT [nn]\r\n}\r\n');
    expect(errors).toEqual([]);
    expect(schema.tables[0]?.columns[0]?.nullable).toBe(false);
  });
});

describe('erd 직렬화기 입력 검사', () => {
  it('JSON으로 표현할 수 없는 값은 INVALID_SCHEMA로 거부한다', () => {
    const schema: Schema = {
      version: 1,
      tables: [{ id: 't', physicalName: 't', columns: [], position: { x: Number.NaN, y: 0 } }],
      relationships: [],
      groups: [],
      subjectAreas: [],
    };
    expect(() => serializeErd(schema)).toThrow(ErdError);
  });
});

describe('erd 파서 — 줄마다 하나씩 보고하는 나머지 오류', () => {
  it('중복 설정, 그룹 충돌, 정밀도 두 번, linked 오용, 잘못된 이스케이프를 줄 번호와 함께 보고한다', () => {
    const { errors, schema } = parseErd(
      lines(
        'erd 1', // 1
        'table a {', // 2
        '  x DECIMAL(5,2) [precision: 3]', // 3
        '  y "bad \\q escape" INT', // 4
        '  z "bad \\u12 escape" INT', // 5
        '  w "unterminated INT', // 6
        '  ok "cr\\r" INT', // 7
        '}', // 8
        'table b {', // 9
        '  id INT [pk]', // 10
        '}', // 11
        'rel b ||..o{ a [linked: id]', // 12
        'group g1 "1" { a }', // 13
        'group g2 "2" { a }', // 14
        '---', // 15
        '@view names=both notation=ie', // 16
        '@view names=both notation=ie', // 17
        '@meta {}', // 18
        '@meta {}', // 19
      ),
    );
    expect(errors.map((e) => e.line)).toEqual([3, 4, 5, 6, 12, 14, 17, 19]);
    expect(schema.tables[0]?.columns.map((c) => c.logicalName)).toEqual(['cr\r']);
    expect(schema.tables[0]?.groupId).toBe('g1');
  });

  it('erd 어댑터 오류 메시지는 처음 5개만 보이고 나머지 수를 붙인다', () => {
    const text = lines('erd 1', 'x', 'x', 'x', 'x', 'x', 'x', 'x');
    expect(() => erdAdapter.parse(text)).toThrow(/line 6, column 1: .*\(\+2 more\)$/);
  });

  it('새 FK 컬럼의 기본 ID가 이미 있으면 #N을 붙여 겹치지 않게 한다', () => {
    const { schema, errors } = parseErd(
      lines(
        'erd 1',
        'table p {',
        '  id INT [pk]',
        '}',
        'table c {',
        '  other TEXT',
        '}',
        'rel p ||..o{ c',
        '---',
        '@id c - `c.p_id`',
      ),
    );
    expect(errors).toEqual([]);
    expect(schema.tables[1]?.columns.map((c) => c.id)).toEqual(['c.p_id', 'c.p_id#2']);
  });
});
