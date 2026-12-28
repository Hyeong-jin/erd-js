// SPEC-REL-001 M1a 작업 1·2 — 관계 새 필드(constraintName, phrase, route)의 모델·코덱·명령·형식 운반과 `extra` 승격
// (REQ-REL-006, REQ-REL-023 관계 필드 부분, design.md §1·§7, AC-REL-006, AC-REL-023).
import { describe, expect, it } from 'vitest';
import {
  createClipboardFragment,
  createStore,
  ErdError,
  parseErd,
  parseJsonSchema,
  pasteClipboard,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { ChangeEvent, Relationship, Schema } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import { deepDiff } from '../support/deep-diff.js';
import { randomSchema } from '../support/random-schema.js';

const pk = { primaryKey: true, nullable: false } as const;

/** 새 필드를 모두 가진 관계, 하나씩만 가진 관계를 섞은 스키마(AC-REL-006 Given) */
function mixed(): Schema {
  return schema(
    [
      table('p', [column('p', 'id', 'INT', pk)]),
      table('c', [
        column('c', 'cid', 'INT', pk),
        column('c', 'a', 'INT', { nullable: false }),
        column('c', 'b', 'INT', { nullable: false }),
        column('c', 'd', 'INT', { nullable: false }),
        column('c', 'e', 'INT', { nullable: false }),
        column('c', 'f', 'INT', { nullable: false }),
      ]),
    ],
    [
      rel('p', ['p.id'], 'c', ['c.a'], {
        id: 'all',
        constraintName: 'fk_c_p',
        phrase: { parent: '가진다', child: '속한다' },
        route: { parentSide: 'right', childSide: 'left', laneOffset: 40 },
        extra: { 'x-note': 1 },
      }),
      rel('p', ['p.id'], 'c', ['c.b'], { id: 'name', constraintName: 'fk_only' }),
      rel('p', ['p.id'], 'c', ['c.d'], { id: 'phrase', phrase: { child: '속한다' } }),
      rel('p', ['p.id'], 'c', ['c.e'], { id: 'route', route: { laneOffset: 12.5 } }),
      rel('p', ['p.id'], 'c', ['c.f'], {
        id: 'cross',
        route: {
          parentSide: 'left',
          childSide: 'right',
          laneOffset: 40,
          crossOffset: -120,
          childLaneOffset: 30,
        },
      }),
    ],
  );
}

function relById(s: Schema, id: string): Relationship {
  const found = s.relationships.find((r) => r.id === id);
  if (found === undefined) throw new Error(`no relationship ${id}`);
  return found;
}

describe('작업 1 — 모델 필드와 코덱 (REQ-REL-006)', () => {
  it('JSON은 세 필드를 알려진 필드로 읽고 쓴다(extra로 가지 않음)', () => {
    const text = serializeJsonSchema(mixed());
    const read = parseJsonSchema(text);
    expect(relById(read, 'all')).toMatchObject({
      constraintName: 'fk_c_p',
      phrase: { parent: '가진다', child: '속한다' },
      route: { parentSide: 'right', childSide: 'left', laneOffset: 40 },
    });
    expect(relById(read, 'all').extra).toEqual({ 'x-note': 1 });
    expect(deepDiff(read, mixed())).toEqual([]);
    // 출력 순서: onUpdate 뒤에 constraintName, phrase, route (design.md §1.2)
    const keys = Object.keys(JSON.parse(text).relationships[0]);
    expect(keys.slice(-4)).toEqual(['constraintName', 'phrase', 'route', 'x-note']);
  });

  it('모양이 틀린 값(laneOffset 문자열, phrase가 문자열)은 INVALID_SCHEMA다', () => {
    const bad = (patch: object): (() => void) => {
      const s = mixed();
      Object.assign(s.relationships[0] as object, patch);
      return () => parseJsonSchema(JSON.stringify(s));
    };
    expect(bad({ route: { laneOffset: 'wide' } })).toThrow(ErdError);
    expect(bad({ phrase: '속한다' })).toThrow(/phrase/);
    expect(bad({ constraintName: 3 })).toThrow(/constraintName/);
  });

  it('뜻이 틀린 값(top, -3)은 정리하지 않고 그대로 읽는다(검증 경고 몫, design.md §1.1)', () => {
    const s = mixed();
    (s.relationships[3] as Relationship).route = { parentSide: 'top', laneOffset: -3 };
    expect(relById(parseJsonSchema(serializeJsonSchema(s)), 'route').route).toEqual({
      parentSide: 'top',
      laneOffset: -3,
    });
  });

  it('읽기 경로의 빈 값 정리: 빈 constraintName·빈 phrase·빈 route는 키 없음, phrase의 빈 칸만 지운다', () => {
    const s = mixed();
    Object.assign(s.relationships[0] as object, {
      constraintName: '',
      phrase: { parent: '', child: '속한다' },
      route: {},
    });
    Object.assign(s.relationships[1] as object, { phrase: { parent: '', child: '' } });
    const read = parseJsonSchema(JSON.stringify(s));
    const all = relById(read, 'all');
    expect('constraintName' in all).toBe(false);
    expect(all.phrase).toEqual({ child: '속한다' });
    expect('route' in all).toBe(false);
    expect('phrase' in relById(read, 'name')).toBe(false);
    // 저장소 생성(호스트 객체 경로)도 같은 정리를 한다
    const store = createStore(s);
    expect(relById(store.getSchema(), 'all').phrase).toEqual({ child: '속한다' });
    expect('route' in relById(store.getSchema(), 'all')).toBe(false);
  });

  it('외부 교체: 필드만 바뀐 관계 객체만 새 객체이고 나머지 관계 객체는 같은 참조다(diff가 새 필드를 비교함)', () => {
    const store = createStore(mixed());
    const before = store.getSchema();
    const next = structuredClone(before);
    (next.relationships[3] as Relationship).route = { laneOffset: 99 };
    const event = store.setSchema(next);
    expect(event?.relationships.updated).toEqual(['route']);
    const after = store.getSchema();
    after.relationships.forEach((r, i) => {
      if (r.id === 'route') expect(r).not.toBe(before.relationships[i]);
      else expect(r).toBe(before.relationships[i]);
    });
    expect(relById(after, 'route').route).toEqual({ laneOffset: 99 });
  });
});

describe('작업 1 — updateRelationship 명령 (REQ-REL-006, AC-REL-006)', () => {
  function step(set: Record<string, unknown>): { after: Schema; events: ChangeEvent[] } {
    const store = createStore(mixed());
    const events: ChangeEvent[] = [];
    store.subscribe((e) => events.push(e));
    const before = store.getSchema();
    const result = store.execute({ type: 'updateRelationship', relationshipId: 'name', set });
    if (!result.ok) throw new Error(`rejected: ${result.reason.message}`);
    const after = store.getSchema();
    const commandEvents = events.slice();
    store.undo();
    expect(deepDiff(store.getSchema(), before)).toEqual([]);
    store.redo();
    expect(deepDiff(store.getSchema(), after)).toEqual([]);
    return { after, events: commandEvents };
  }

  it('세 필드 각각 설정·변경·지우기는 한 단계 되돌리기이고 변경 이벤트 하나다', () => {
    const cases: Record<string, unknown>[] = [
      { phrase: { parent: '가진다' } },
      { route: { childSide: 'right' } },
      { constraintName: 'fk_renamed' },
      { constraintName: undefined },
    ];
    for (const set of cases) {
      const { after, events } = step(set);
      expect(events).toHaveLength(1);
      expect(events[0]?.relationships.updated).toEqual(['name']);
      const key = Object.keys(set)[0] as keyof Relationship;
      if (set[key] === undefined) expect(key in relById(after, 'name')).toBe(false);
      else expect(relById(after, 'name')[key]).toEqual(set[key]);
    }
  });

  it('명령 경로의 빈 값 정리: 빈 문자열 이름·빈 phrase·빈 route는 키 삭제, phrase의 빈 칸만 지운다', () => {
    expect('constraintName' in relById(step({ constraintName: '' }).after, 'name')).toBe(false);
    expect(relById(step({ phrase: { parent: '', child: '속한다' } }).after, 'name').phrase).toEqual(
      { child: '속한다' },
    );
    const cleared = step({ phrase: { parent: '', child: '' }, route: {} }).after;
    expect('phrase' in relById(cleared, 'name')).toBe(false);
    expect('route' in relById(cleared, 'name')).toBe(false);
  });

  it('모양이 틀린 값은 INVALID_VALUE로 거부하고 모델 그대로다', () => {
    const store = createStore(mixed());
    const before = serializeJsonSchema(store.getSchema());
    const result = store.execute({
      type: 'updateRelationship',
      relationshipId: 'name',
      set: { route: { laneOffset: 'wide' as unknown as number } },
    });
    expect(result.ok ? '' : result.reason.code).toBe('INVALID_VALUE');
    expect(serializeJsonSchema(store.getSchema())).toBe(before);
  });
});

describe('작업 2 — .erd 쓰기 (REQ-REL-023, 결정 D1, AC-REL-023 (나))', () => {
  it('관계마다 @ext rel 줄 하나에 extra와 새 필드를 합쳐 쓰고, 머리줄과 rel 줄은 그대로다', () => {
    const text = serializeErd(mixed());
    const lines = text.split('\n');
    expect(lines[0]).toBe('erd 1');
    const ext = lines.filter((l) => l.startsWith('@ext rel '));
    expect(ext).toHaveLength(5);
    expect(ext[0]).toMatch(
      /^@ext rel .* \{"constraintName":"fk_c_p","phrase":\{"child":"속한다","parent":"가진다"\},"route":\{"childSide":"left","laneOffset":40,"parentSide":"right"\},"x-note":1\}$/,
    );
    for (const line of lines.filter((l) => l.startsWith('rel '))) {
      expect(line).not.toMatch(/constraint|phrase|route|laneOffset/);
    }
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(deepDiff(back.schema, mixed())).toEqual([]);
  });

  it('새 필드와 extra가 없는 관계는 @ext 줄을 쓰지 않는다(바이트 동일)', () => {
    const plain = schema(
      [table('p', [column('p', 'id', 'INT', pk)]), table('c', [column('c', 'id', 'INT', pk)])],
      [rel('p', ['p.id'], 'c', ['c.id'])],
    );
    expect(serializeErd(plain)).not.toContain('@ext');
  });

  it('YAML도 세 필드를 무손실로 오간다', () => {
    expect(deepDiff(parseYamlSchema(serializeYamlSchema(mixed())), mixed())).toEqual([]);
  });

  it('무작위 시드 500개(세 필드 선택 켬): JSON·YAML·erd 왕복이 정규화된 모양으로 같다', () => {
    const failures: string[] = [];
    let withFields = 0;
    for (let i = 0; i < 500; i++) {
      const seed = 0x5e1f0000 + i;
      const s = parseJsonSchema(
        serializeJsonSchema(randomSchema(seed, { relationshipFields: true })),
      );
      if (s.relationships.some((r) => r.constraintName ?? r.phrase ?? r.route)) withFields++;
      try {
        expect(deepDiff(parseJsonSchema(serializeJsonSchema(s)), s)).toEqual([]);
        expect(deepDiff(parseYamlSchema(serializeYamlSchema(s)), s)).toEqual([]);
        const erd = parseErd(serializeErd(s));
        expect(erd.errors).toEqual([]);
        expect(deepDiff(erd.schema, s)).toEqual([]);
      } catch (error) {
        failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message.split('\n')[0]}`);
      }
    }
    expect(failures).toEqual([]);
    expect(withFields).toBeGreaterThan(100);
  });
});

describe('작업 2 — .erd 승격 (REQ-REL-023, AC-REL-023 (다)·(라))', () => {
  const base = [
    'erd 1',
    '',
    'table p {',
    '  id INT [pk]',
    '}',
    'table c {',
    '  id INT [pk]',
    '  p_id INT [nn]',
    '}',
    '',
    'rel p(id) ||..o{ c(p_id)',
    '',
  ];

  it('(다) 옛 빌드가 extra로 쓴 constraintName은 필드로 올라오고 x는 extra에 남으며 JSON 쓰기가 성공한다', () => {
    const text = [...base, '@ext rel p(id)-c(p_id) {"constraintName":"fk_a","x":1}', ''].join('\n');
    const read = parseErd(text);
    expect(read.errors).toEqual([]);
    const r = read.schema.relationships[0] as Relationship;
    expect(r.constraintName).toBe('fk_a');
    expect(r.extra).toEqual({ x: 1 });
    expect(() => serializeJsonSchema(read.schema)).not.toThrow();
  });

  it('(라) 모양이 틀린 값은 그 줄 번호와 키를 담은 오류 하나를 남기고 그 키만 버린다', () => {
    const line =
      '@ext rel p(id)-c(p_id) {"route":{"laneOffset":"wide"},"constraintName":"fk_a","y":2}';
    const read = parseErd([...base, line, ''].join('\n'));
    expect(read.errors).toHaveLength(1);
    expect(read.errors[0]?.line).toBe(13);
    expect(read.errors[0]?.message).toContain('route');
    const r = read.schema.relationships[0] as Relationship;
    expect('route' in r).toBe(false);
    expect(r.constraintName).toBe('fk_a');
    expect(r.extra).toEqual({ y: 2 });
  });

  it('승격 대상이 아닌 알려진 키 충돌은 지금처럼 그 줄 전체 오류다', () => {
    const read = parseErd([...base, '@ext rel p(id)-c(p_id) {"identifying":true}', ''].join('\n'));
    expect(read.errors[0]?.message).toContain('collides');
  });

  it('옛 빌드 흉내: @ext rel 줄은 새 필드를 extra에 둔 옛 모델의 @ext 줄(사전 순 JSON)과 같다', () => {
    // 옛 빌드는 새 필드를 모르는 필드로 보관하고 `@ext rel <키> <사전 순 JSON>`으로 쓴다(serialize.ts writeExtras)
    const sorted = (value: unknown): unknown =>
      value !== null && typeof value === 'object'
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((k) => [k, sorted((value as Record<string, unknown>)[k])]),
          )
        : value;
    const modern = mixed();
    const ext = serializeErd(modern)
      .split('\n')
      .filter((l) => l.startsWith('@ext rel '));
    modern.relationships.forEach((r, i) => {
      const moved: Record<string, unknown> = { ...(r.extra ?? {}) };
      for (const key of ['constraintName', 'phrase', 'route'] as const) {
        if (r[key] !== undefined) moved[key] = r[key];
      }
      expect(ext[i]?.endsWith(` ${JSON.stringify(sorted(moved))}`)).toBe(true);
    });
  });
});

describe('작업 2 — 호스트 객체 승격 (REQ-REL-023, AC-REL-023 (마))', () => {
  it('X(무효 route)는 INVALID_SCHEMA를 던지고 모델·이벤트 그대로, Y(constraintName)는 승격된다', () => {
    const store = createStore(mixed());
    const s = store.getSchema();
    const events: ChangeEvent[] = [];
    store.subscribe((e) => events.push(e));

    const x = structuredClone(s);
    (x.relationships[1] as Relationship).extra = { route: { laneOffset: 'wide' } };
    expect(() => store.setSchema(x)).toThrow(ErdError);
    expect(() => store.setSchema(x)).toThrow(/\$\.relationships\[1\]\.extra\.route/);
    expect(store.getSchema()).toBe(s);
    expect(events).toHaveLength(0);

    const y = structuredClone(s);
    (y.relationships[2] as Relationship).extra = { constraintName: 'fk_a' };
    store.setSchema(y);
    const promoted = relById(store.getSchema(), 'phrase');
    expect(promoted.constraintName).toBe('fk_a');
    expect(promoted.extra).toBeUndefined();
    expect(() => serializeJsonSchema(store.getSchema())).not.toThrow();
  });

  it('X의 오류 코드는 INVALID_SCHEMA다', () => {
    const s = mixed();
    (s.relationships[1] as Relationship).extra = { route: { laneOffset: 'wide' } };
    expect(() => createStore(s)).toThrow(expect.objectContaining({ code: 'INVALID_SCHEMA' }));
  });

  it('최상위와 extra에 같은 필드가 있으면 최상위 값을 쓰고 extra 쪽 키를 버린다', () => {
    const s = mixed();
    (s.relationships[1] as Relationship).extra = { constraintName: 'from_extra', keep: true };
    const r = relById(createStore(s).getSchema(), 'name');
    expect(r.constraintName).toBe('fk_only');
    expect(r.extra).toEqual({ keep: true });
  });
});

describe('작업 1 — 클립보드 운반 (REQ-REL-006)', () => {
  it('관계를 포함한 두 테이블을 복사해 다른 저장소에 붙이면 세 필드가 있다', () => {
    const fragment = createClipboardFragment(mixed(), ['p', 'c']);
    for (const input of [{ json: fragment.json, text: fragment.text }, fragment.text]) {
      const target = createStore(schema([]));
      const pasted = pasteClipboard(target, input);
      expect(pasted.ok).toBe(true);
      const all = target.getSchema().relationships.find((r) => r.constraintName === 'fk_c_p');
      expect(all?.phrase).toEqual({ parent: '가진다', child: '속한다' });
      expect(all?.route).toEqual({ parentSide: 'right', childSide: 'left', laneOffset: 40 });
    }
  });
});
