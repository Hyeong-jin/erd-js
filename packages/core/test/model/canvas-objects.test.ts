// 캔버스 물건 모델 규칙 (SPEC-CANVAS-001 REQ-CAN-001·002, design.md §2.1·§2.3.2, AC-CAN-001·002).
// 물건 없는 문서는 이 SPEC 전과 바이트까지 같고, 물건 0개는 키 없음, ID 공간은 하나, 종류별 필드·값 범위를 지킨다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  canonicalCanvasObject,
  canonicalCanvasObjects,
  canvasAlignOf,
  canvasLayerOf,
  checkCanvasReferences,
  lineEndShape,
  lineTargetVisible,
  sameLineEnds,
} from '../../src/model/canvas-objects.js';
import {
  createStore,
  ErdError,
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { CanvasObject, ChangeEvent, Command, Schema } from '../../src/model/index.js';
import { canvasFixture, commandSteps, isCanonical } from '../support/canvas-fixture.js';

const repoRoot = new URL('../../../../', import.meta.url);
const baseline = JSON.parse(
  readFileSync(new URL('../formats/fixtures/erd-bytes-baseline.json', import.meta.url), 'utf8'),
) as { files: Record<string, { erd: string; json: string }> };
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const SHOP = 'examples/erd/01-shop.erd';
const shopText = (): string => readFileSync(new URL(SHOP, repoRoot), 'utf8');

const NOTE: CanvasObject = { id: 'note_9', kind: 'note', x: 0, y: 0, w: 100, h: 60 };

/** 어떤 함수가 INVALID_SCHEMA를 그 경로와 함께 던지는지 */
function expectInvalid(fn: () => unknown, path: string): void {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(ErdError);
    expect((error as ErdError).code).toBe('INVALID_SCHEMA');
    expect((error as ErdError).message).toContain(path);
    return;
  }
  throw new Error(`expected INVALID_SCHEMA at ${path}`);
}

describe('AC-CAN-001 물건 없는 문서 바이트, ID 공간', () => {
  it('(1) 기준 .erd를 다시 쓰면 이 SPEC 전 빌드 출력과 바이트까지 같고 JSON에 canvasObjects 키가 없다', () => {
    const { schema } = parseErd(shopText());
    expect(sha256(serializeErd(schema))).toBe(baseline.files[SHOP]?.erd);
    const json = serializeJsonSchema(schema);
    expect(sha256(json)).toBe(baseline.files[SHOP]?.json);
    expect(json).not.toContain('canvasObjects');
  });

  it('(2)(3) 테이블 ID나 다른 물건 ID와 같은 ID의 물건은 거부된다', () => {
    const store = createStore(canvasFixture());
    const before = store.getSchema();
    for (const id of ['customer', 'customer.id', 'orders_customer', 'g1', 'sales', 'shape_1']) {
      const result = store.execute({ type: 'addCanvasObject', object: { ...NOTE, id } });
      expect(result.ok).toBe(false);
    }
    expect(store.getSchema()).toBe(before);
  });

  it('(5) 메모를 넣고 지우거나, 넣고 되돌리면 모델에 canvasObjects 키가 없고 출력이 기준과 같다', () => {
    const { schema } = parseErd(shopText());
    const store = createStore(schema);
    expect(store.execute({ type: 'addCanvasObject', object: NOTE }).ok).toBe(true);
    expect(store.getSchema().canvasObjects).toHaveLength(1);
    expect(store.execute({ type: 'removeCanvasObject', objectId: 'note_9' }).ok).toBe(true);
    const removed = store.getSchema();
    expect(Object.hasOwn(removed, 'canvasObjects')).toBe(false);
    expect(sha256(serializeErd(removed))).toBe(baseline.files[SHOP]?.erd);
    expect(sha256(serializeJsonSchema(removed))).toBe(baseline.files[SHOP]?.json);
    expect(store.execute({ type: 'addCanvasObject', object: NOTE }).ok).toBe(true);
    store.undo();
    const undone = store.getSchema();
    expect(Object.hasOwn(undone, 'canvasObjects')).toBe(false);
    expect(sha256(serializeErd(undone))).toBe(baseline.files[SHOP]?.erd);
  });

  it('(6) 기준 JSON에 "canvasObjects": []를 더해 읽어도 키가 없고 출력이 기준 JSON과 같다', () => {
    const json = serializeJsonSchema(parseErd(shopText()).schema);
    const withEmpty = json.replace(/\n}\n?$/, ',\n  "canvasObjects": []\n}\n');
    expect(withEmpty).toContain('"canvasObjects": []');
    const read = parseJsonSchema(withEmpty);
    expect(Object.hasOwn(read, 'canvasObjects')).toBe(false);
    expect(serializeJsonSchema(read)).toBe(json);
  });

  it('여러 물건을 한 번에 다 지우는 영역 지우기도 키를 없앤다', () => {
    const schema = canvasFixture();
    schema.canvasObjects = [{ ...NOTE, area: 'sales' }];
    const store = createStore(schema);
    expect(store.execute({ type: 'removeSubjectArea', subjectAreaId: 'sales' }).ok).toBe(true);
    expect(Object.hasOwn(store.getSchema(), 'canvasObjects')).toBe(false);
    store.undo();
    expect(store.getSchema().canvasObjects).toHaveLength(1);
  });
});

describe('AC-CAN-004 명령, 되돌리기, 변경 이벤트', () => {
  it('AC-CAN-004 넣기·고치기·지우기가 각각 한 단계이고 이벤트가 그 ID를 담으며, 세 번 되돌리면 C0다', () => {
    const store = createStore(canvasFixture());
    const events: ChangeEvent[] = [];
    store.subscribe((e) => events.push(e));
    const c0 = store.getSchema();
    const commands: Array<[Command, 'added' | 'updated' | 'removed']> = [
      [{ type: 'addCanvasObject', object: NOTE }, 'added'],
      [{ type: 'updateCanvasObject', objectId: 'note_9', set: { fill: 'blue' } }, 'updated'],
      [{ type: 'removeCanvasObject', objectId: 'note_9' }, 'removed'],
    ];
    commands.forEach(([command, kind], i) => {
      expect(store.execute(command).ok).toBe(true);
      expect(commandSteps(store)).toBe(i + 1);
      const last = events[events.length - 1] as ChangeEvent;
      expect(last.canvasObjects[kind]).toEqual(['note_9']);
    });
    store.undo();
    store.undo();
    store.undo();
    expect(store.getSchema()).toEqual(c0);
  });

  it('AC-CAN-004 (5) 범위 밖 글 크기는 거부되고 모델과 쌓임이 그대로다', () => {
    const store = createStore(canvasFixture());
    const before = store.getSchema();
    const result = store.execute({
      type: 'updateCanvasObject',
      objectId: 'note_1',
      set: { fontSize: 15 as never },
    });
    expect(result.ok).toBe(false);
    expect(store.getSchema()).toBe(before);
    expect(commandSteps(store)).toBe(0);
  });

  it('없는 물건 고치기·지우기, 없는 영역에 넣기는 거부된다', () => {
    const store = createStore(canvasFixture());
    expect(store.execute({ type: 'updateCanvasObject', objectId: 'ghost', set: { x: 1 } }).ok).toBe(
      false,
    );
    expect(store.execute({ type: 'removeCanvasObject', objectId: 'ghost' }).ok).toBe(false);
    expect(store.execute({ type: 'addCanvasObject', object: { ...NOTE, area: 'zz' } }).ok).toBe(
      false,
    );
    expect(
      store.execute({ type: 'updateCanvasObject', objectId: 'note_1', set: { area: 'zz' } }).ok,
    ).toBe(false);
    expect(store.execute({ type: 'addCanvasObject', object: NOTE, index: 99 }).ok).toBe(false);
  });

  it('index를 주면 그 자리에 넣는다', () => {
    const store = createStore(canvasFixture());
    expect(store.execute({ type: 'addCanvasObject', object: NOTE, index: 1 }).ok).toBe(true);
    expect(store.getSchema().canvasObjects?.map((o) => o.id)).toEqual([
      'note_1',
      'note_9',
      'shape_1',
      'text_1',
      'line_1',
    ]);
  });
});

describe('AC-CAN-005 영역 지우기 연쇄', () => {
  it('AC-CAN-005 영역 sales 물건 셋이 한 단계로 지워지고 되돌리면 배열 차례까지 같다', () => {
    const schema = canvasFixture();
    const objects = schema.canvasObjects ?? [];
    // 배열 사이사이: note_1, m1(sales), shape_1, text_1(sales), line_1, m2(sales)
    objects.splice(1, 0, { ...NOTE, id: 'm1', area: 'sales' });
    objects.push({ ...NOTE, id: 'm2', area: 'sales' });
    const store = createStore(schema);
    const events: ChangeEvent[] = [];
    store.subscribe((e) => events.push(e));
    const before = store.getSchema();
    expect(store.execute({ type: 'removeSubjectArea', subjectAreaId: 'sales' }).ok).toBe(true);
    expect(commandSteps(store)).toBe(1);
    const after = store.getSchema().canvasObjects ?? [];
    expect(after.filter((o) => o.area === 'sales')).toEqual([]);
    expect(after.map((o) => o.id)).toEqual(['note_1', 'shape_1', 'line_1']);
    expect([...(events[0]?.canvasObjects.removed ?? [])].sort()).toEqual(['m1', 'm2', 'text_1']);
    store.undo();
    expect(store.getSchema()).toEqual(before);
  });
});

describe('JSON 읽기의 물건 규칙(design.md §2.2·§2.3.2)', () => {
  it('(3) J1: 빈 글·거짓 깃발·shape 없는 도형·-0은 읽을 때 바른 꼴이 된다', () => {
    const j1 = JSON.stringify({
      version: 1,
      tables: [],
      relationships: [],
      groups: [],
      subjectAreas: [],
      canvasObjects: [
        {
          id: 'n',
          kind: 'note',
          x: -0,
          y: 120.0,
          w: 100,
          h: 60,
          text: '',
          bold: false,
          locked: false,
        },
        { id: 's', kind: 'shape', x: 0, y: 0, w: 100, h: 60, dashed: false },
        { id: 'l', kind: 'line', from: { x: -0, y: 5 }, to: { x: 9, y: 9 }, route: 'straight' },
      ],
    });
    const a = parseJsonSchema(j1);
    expect(isCanonical(a)).toBe(true);
    expect(a.canvasObjects).toEqual([
      { id: 'n', kind: 'note', x: 0, y: 120, w: 100, h: 60 },
      { id: 's', kind: 'shape', shape: 'rect', x: 0, y: 0, w: 100, h: 60 },
      { id: 'l', kind: 'line', from: { x: 0, y: 5 }, to: { x: 9, y: 9 } },
    ]);
    const b = parseJsonSchema(serializeJsonSchema(a));
    expect(b).toEqual(a);
  });

  const BASE = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
  const json = (objects: unknown[], extra: Record<string, unknown> = {}): string =>
    JSON.stringify({ ...BASE, ...extra, canvasObjects: objects });

  it('(6) J2: 종류가 받지 않는 필드는 INVALID_SCHEMA이고 경로가 그 필드를 가리킨다', () => {
    expectInvalid(
      () =>
        parseJsonSchema(
          json([{ id: 'l', kind: 'line', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, text: 'a' }]),
        ),
      '$.canvasObjects[0].text',
    );
    expectInvalid(
      () =>
        parseJsonSchema(
          json([{ id: 'n', kind: 'note', x: 0, y: 0, w: 100, h: 60, from: { x: 0, y: 0 } }]),
        ),
      '$.canvasObjects[0].from',
    );
    expectInvalid(
      () => parseJsonSchema(json([{ id: 't', kind: 'text', x: 0, y: 0, w: 100, h: 40 }])),
      '$.canvasObjects[0].h',
    );
  });

  it('(6) 명령으로 받지 않는 필드를 주면 거부되고 모델·쌓임이 그대로다', () => {
    const store = createStore(canvasFixture());
    const before = store.getSchema();
    expect(
      store.execute({ type: 'updateCanvasObject', objectId: 'text_1', set: { h: 40 } }).ok,
    ).toBe(false);
    expect(
      store.execute({ type: 'updateCanvasObject', objectId: 'line_1', set: { text: 'a' } as never })
        .ok,
    ).toBe(false);
    expect(store.getSchema()).toBe(before);
    expect(store.canUndo()).toBe(false);
  });

  it('값 범위: 크기·글 크기·테두리·선 끝 모양을 어기면 INVALID_SCHEMA', () => {
    const box = { id: 'n', kind: 'note', x: 0, y: 0, w: 100, h: 60 };
    expectInvalid(() => parseJsonSchema(json([{ ...box, w: 39 }])), '$.canvasObjects[0].w');
    expectInvalid(() => parseJsonSchema(json([{ ...box, h: 23 }])), '$.canvasObjects[0].h');
    expectInvalid(
      () => parseJsonSchema(json([{ ...box, fontSize: 15 }])),
      '$.canvasObjects[0].fontSize',
    );
    expectInvalid(
      () => parseJsonSchema(json([{ ...box, borderWidth: 3 }])),
      '$.canvasObjects[0].borderWidth',
    );
    const lineOf = (from: unknown, to: unknown) => ({ id: 'l', kind: 'line', from, to });
    expectInvalid(
      () => parseJsonSchema(json([lineOf({ x: 0 }, { x: 1, y: 1 })])),
      '$.canvasObjects[0].from',
    );
    expectInvalid(
      () => parseJsonSchema(json([lineOf({ x: 1, y: 1 }, { x: 1, y: 1 })])),
      '$.canvasObjects[0].to',
    );
    expectInvalid(
      () => parseJsonSchema(json([lineOf({ ref: 'a' }, 'nope')])),
      '$.canvasObjects[0].to',
    );
  });

  it('참조: 겹친 ID·없는 영역·안 보이는 선 끝 대상은 INVALID_SCHEMA', () => {
    const box = { kind: 'note', x: 0, y: 0, w: 100, h: 60 };
    expectInvalid(
      () =>
        parseJsonSchema(
          json([
            { id: 'a', ...box },
            { id: 'a', ...box },
          ]),
        ),
      '$.canvasObjects[1].id',
    );
    expectInvalid(
      () => parseJsonSchema(json([{ id: 'a', area: 'zz', ...box }])),
      '$.canvasObjects[0].area',
    );
    expectInvalid(
      () =>
        parseJsonSchema(
          json([{ id: 'l', kind: 'line', from: { ref: 'ghost' }, to: { x: 1, y: 1 } }]),
        ),
      '$.canvasObjects[0].from.ref',
    );
  });
});

describe('모델 규칙 도우미', () => {
  it('lineEndShape: 자유 점·붙은 끝만 받는다', () => {
    expect(lineEndShape({ ref: 'a' })).toEqual({ ref: 'a' });
    expect(lineEndShape({ x: 1, y: 2 })).toEqual({ x: 1, y: 2 });
    for (const bad of [
      null,
      1,
      { ref: '' },
      { ref: 'a', x: 1 },
      { x: 1, y: Infinity },
      { x: '1', y: 2 },
      {},
    ]) {
      expect(lineEndShape(bad)).toBeNull();
    }
  });

  it('sameLineEnds: 같은 점·같은 대상만 같다', () => {
    expect(sameLineEnds({ ref: 'a' }, { ref: 'a' })).toBe(true);
    expect(sameLineEnds({ ref: 'a' }, { ref: 'b' })).toBe(false);
    expect(sameLineEnds({ ref: 'a' }, { x: 0, y: 0 })).toBe(false);
    expect(sameLineEnds({ x: 0, y: 0 }, { x: 0, y: 1 })).toBe(false);
  });

  it('층·맞춤 기본값: 도형은 뒤·가운데, 메모·글자는 앞·왼쪽', () => {
    expect(canvasLayerOf({ kind: 'shape' })).toBe('back');
    expect(canvasLayerOf({ kind: 'note' })).toBe('front');
    expect(canvasLayerOf({ kind: 'line', layer: 'back' })).toBe('back');
    expect(canvasAlignOf({ kind: 'shape' })).toBe('center');
    expect(canvasAlignOf({ kind: 'text' })).toBe('left');
    expect(canvasAlignOf({ kind: 'shape', align: 'left' })).toBe('left');
  });

  it('canonicalCanvasObject: 바뀐 것이 없으면 같은 객체, 선 끝 -0은 0', () => {
    const c0 = canvasFixture();
    for (const o of c0.canvasObjects ?? []) expect(canonicalCanvasObject(o)).toBe(o);
    const line: CanvasObject = { id: 'l', kind: 'line', from: { x: -0, y: -0 }, to: { ref: 'a' } };
    const next = canonicalCanvasObject(line);
    expect(Object.is((next as { from: { x: number } }).from.x, 0)).toBe(true);
    expect(canonicalCanvasObjects(c0)).toBe(c0);
    const empty: Schema = { ...c0, canvasObjects: [] };
    expect(Object.hasOwn(canonicalCanvasObjects(empty), 'canvasObjects')).toBe(false);
    const noKey: Schema = { ...c0 };
    delete noKey.canvasObjects;
    expect(canonicalCanvasObjects(noKey)).toBe(noKey);
  });

  it('lineTargetVisible: 전체 탭은 모든 테이블과 area 없는 메모·도형, 영역 탭은 그 영역 것만', () => {
    const c0 = canvasFixture();
    expect(lineTargetVisible(c0, undefined, 'item')).toBe(true);
    expect(lineTargetVisible(c0, 'sales', 'item')).toBe(false);
    expect(lineTargetVisible(c0, 'sales', 'customer')).toBe(true);
    expect(lineTargetVisible(c0, 'gone', 'customer')).toBe(false);
    expect(lineTargetVisible(c0, undefined, 'note_1')).toBe(true);
    expect(lineTargetVisible(c0, 'sales', 'note_1')).toBe(false);
    expect(lineTargetVisible(c0, 'sales', 'text_1')).toBe(false);
    expect(lineTargetVisible(c0, undefined, 'nope')).toBe(false);
  });

  it('checkCanvasReferences: 물건이 없으면 통과, C0는 통과', () => {
    const c0 = canvasFixture();
    expect(() => checkCanvasReferences(c0)).not.toThrow();
    const none: Schema = { ...c0 };
    delete none.canvasObjects;
    expect(() => checkCanvasReferences(none)).not.toThrow();
  });
});
