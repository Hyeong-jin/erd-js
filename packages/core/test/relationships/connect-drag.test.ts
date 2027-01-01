import { describe, expect, it } from 'vitest';
import {
  CONNECT_HANDLE_PX,
  connectCenterY,
  connectHandleRect,
} from '../../src/interaction/connect.js';
import { transition, type InputState } from '../../src/interaction/state-machine.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/index.js';
import type { Schema } from '../../src/model/types.js';
import { rel013Schema, s0Schema, setupInteraction } from '../support/rel-m2.js';

// SPEC-REL-001 M2 작업 1·3·5 (REQ-REL-011·013, design.md §9.1·§9.2·§9.4): 연결 문턱, 원본 테이블을 벗어났음 상태,
// 바깥 손잡이(24×24 CSS px, 절반이 옆면 바깥), 놓는 곳의 뜻, 만든 뒤 선택·초점. DOM 없이 정규화한 입력을 넣는다.
// 화면 상태 x = y = -100, 배율 1 → 화면 좌표 = 월드 좌표 + 100.

describe('AC-REL-011 연결 문턱 (상태 기계)', () => {
  const connecting: InputState = {
    mode: 'connecting',
    origin: { x: 10, y: 10 },
    current: { x: 10, y: 10 },
    target: { kind: 'connect', tableId: 'c', side: 1 },
    started: false,
  };

  it('문턱(3 CSS px) 안에서 놓으면 connectEnd 효과가 없다(명령 없음, U-B1)', () => {
    const moved = transition(
      connecting,
      { type: 'move', point: { x: 12, y: 10 } },
      {
        emptyAreaDrag: 'marquee',
      },
    );
    const up = transition(
      moved.state,
      { type: 'up', point: { x: 12, y: 10 } },
      {
        emptyAreaDrag: 'marquee',
      },
    );
    expect(up.state.mode).toBe('idle');
    expect(up.effects).toEqual([]);
  });

  it('문턱을 넘은 뒤 놓으면 connectEnd 효과 하나다', () => {
    const o = { emptyAreaDrag: 'marquee' } as const;
    const moved = transition(connecting, { type: 'move', point: { x: 20, y: 10 } }, o);
    const up = transition(moved.state, { type: 'up', point: { x: 20, y: 10 } }, o);
    expect(up.effects.map((e) => e.type)).toEqual(['connectEnd']);
  });
});

describe('AC-REL-011 테이블 옆 연결 손잡이 (REQ-REL-011 개정 2026-12-22, design.md §9.2)', () => {
  it('(1) 상자는 28×28 CSS px이고 3분의 1이 테이블에 겹치며 세로 중심에 있다(배율 1·2)', () => {
    const r = { x: 100, y: 50, w: 200, h: 94 };
    expect(CONNECT_HANDLE_PX).toBe(28);
    for (const zoom of [1, 2]) {
      const right = connectHandleRect(r, 97, 1, zoom);
      expect([right.w * zoom, right.h * zoom]).toEqual([28, 28]);
      expect(right.x).toBe(r.x + r.w - 9 / zoom);
      expect(right.y).toBe(97 - 14 / zoom);
      const left = connectHandleRect(r, 97, -1, zoom);
      expect(left.x + left.w).toBe(r.x + 9 / zoom);
    }
  });

  it('(1) 세로 중심은 테이블에서 화면에 보이는 부분의 가운데다', () => {
    expect(connectCenterY(100, 300, 0, 900)).toBe(200);
    expect(connectCenterY(-500, 1500, 0, 900)).toBe(450);
    expect(connectCenterY(600, 1500, 0, 900)).toBe(750);
    expect(connectCenterY(1000, 1200, 0, 900)).toBe(1100);
  });

  it('(1) 테이블에 올리면 좌우 하나씩이고 컬럼을 옮겨도 그 자리다. 손잡이로 가는 사이에 사라지지 않고, 올리면 hot이다', () => {
    const m = setupInteraction(s0Schema());
    expect(m.ui.connectHandles()).toEqual([]);
    const before = m.invalidations();
    m.ui.pointerMove(m.p(m.rowPoint('c', 1, 40)));
    const handles = m.ui.connectHandles();
    expect(handles.map((h) => [h.tableId, h.side, h.hot])).toEqual([
      ['c', -1, false],
      ['c', 1, false],
    ]);
    const c = m.rect('c');
    expect((handles[1]?.rect.y ?? 0) + 14).toBe(c.y + c.h / 2);
    expect(m.invalidations()).toBeGreaterThan(before);
    m.ui.pointerMove(m.p(m.rowPoint('c', 0, 40)));
    expect(m.ui.connectHandles()).toEqual(handles);
    m.ui.pointerMove(m.p(m.s(c.x + c.w - 12, c.y + c.h / 2)));
    expect(m.ui.connectHandles()).toEqual(handles);
    m.ui.pointerMove(m.p(m.s(c.x + c.w + 5, c.y + c.h / 2)));
    expect(m.ui.connectHandles().map((h) => h.hot)).toEqual([false, true]);
    m.ui.pointerMove(m.p(m.s(-60, -60)));
    expect(m.ui.connectHandles()).toEqual([]);
  });

  it('테이블 머리의 접기·펴기 단추: 올린 테이블에만 있고, 누르면 접고 다시 누르면 편다. 선택·끌기는 없다', () => {
    const m = setupInteraction(s0Schema());
    const collapsed = () => m.store.getSchema().tables.find((t) => t.id === 'c')?.collapsed;
    const before = JSON.stringify(m.store.getSchema());
    const over = () => m.ui.pointerMove(m.p(m.rowPoint('c', 0, 40)));
    over();
    // 그리는 쪽이 없으면 단추도 없다
    expect(m.ui.foldButton()).toBeNull();
    m.ui.setHandlesPainted(true);
    const press = () => {
      over();
      const b = m.ui.foldButton();
      if (!b) throw new Error('no fold button');
      m.ui.pointerMove(m.p(b));
      expect(m.ui.foldButton()?.hot).toBe(true);
      m.ui.pointerDown(m.p(b));
      m.ui.pointerMove(m.p({ x: b.x + 30, y: b.y + 30 }));
      m.ui.pointerUp(m.p({ x: b.x + 30, y: b.y + 30 }));
    };
    press();
    expect(collapsed()).toBe(true);
    expect(m.ui.selection.ids()).toEqual([]);
    over();
    expect(m.ui.foldButton()?.collapsed).toBe(true);
    m.ui.pointerMove(m.p(m.s(-60, -60)));
    press();
    expect(JSON.stringify(m.store.getSchema())).toBe(before);
    m.ui.pointerMove(m.p(m.s(-60, -60)));
    expect(m.ui.foldButton()).toBeNull();
  });

  it('접어서 폭이 줄어 포인터가 테이블을 벗어나면 단추와 손잡이가 바로 사라지고, 테이블에 다시 올리면 새 자리에 나온다', () => {
    const base = s0Schema();
    // 넓어진 테이블을 덮지 않게 c만 둔다
    const m = setupInteraction({
      ...base,
      relationships: [],
      tables: base.tables
        .filter((t) => t.id === 'c')
        .map((t) => ({
          ...t,
          columns: t.columns.map((c) =>
            c.primaryKey ? c : { ...c, physicalName: 'x'.repeat(40), logicalName: 'x'.repeat(40) },
          ),
        })),
    });
    const collapsed = () => m.store.getSchema().tables.find((t) => t.id === 'c')?.collapsed;
    m.ui.setHandlesPainted(true);
    m.ui.pointerMove(m.p(m.rowPoint('c', 0, 40)));
    const b = m.ui.foldButton();
    if (!b) throw new Error('no fold button');
    const wide = m.rect('c').w;
    const click = () => {
      m.ui.pointerMove(m.p(b));
      m.ui.pointerDown(m.p(b));
      m.ui.pointerUp(m.p(b));
    };
    click();
    expect(collapsed()).toBe(true);
    expect(m.rect('c').w).toBeLessThan(wide - 30);
    expect(m.ui.foldButton()).toBeNull();
    expect(m.ui.connectHandles()).toEqual([]);
    m.ui.pointerMove(m.p(m.rowPoint('c', 0, 40)));
    expect(m.ui.foldButton()?.x).toBeLessThan(b.x - 30);
  });

  it('올린 채 테이블 머리를 눌렀다 떼면 누르는 동안 숨긴 단추와 손잡이를 다시 그린다', () => {
    const m = setupInteraction(s0Schema());
    m.ui.setHandlesPainted(true);
    const c = m.rect('c');
    const head = m.p(m.s(c.x + 20, c.y + 10));
    // 두 번째 누름은 이미 고른 테이블이라 선택 변화로는 다시 그리지 않는다
    for (let k = 0; k < 2; k++) {
      m.ui.pointerMove(head);
      m.ui.pointerDown(head);
      expect(m.ui.foldButton()).toBeNull();
      const before = m.invalidations();
      m.ui.pointerUp(head);
      expect(m.ui.foldButton()).not.toBeNull();
      expect(m.ui.connectHandles()).toHaveLength(2);
      expect(m.invalidations()).toBeGreaterThan(before);
    }
  });

  it('(1) 고르기만 한 테이블에는 없다(2026-12-23 사용자 결정)', () => {
    const m = setupInteraction(s0Schema());
    m.ui.selection.replace([{ kind: 'table', id: 'c' }]);
    expect(m.ui.connectHandles()).toEqual([]);
  });

  it('(1) 양쪽 손잡이를 끌면 연결 드래그다. 멀리 단계와 읽기 전용에는 손잡이가 없다', () => {
    const m = setupInteraction(s0Schema());
    for (const side of [1, -1] as const) {
      m.ui.pointerDown(m.p(m.grab('c', side)));
      expect(m.ui.state.mode).toBe('connecting');
      m.ui.cancel();
    }
    const middle = setupInteraction(s0Schema(), {}, { x: -100, y: -100, zoom: 0.45 });
    middle.ui.pointerMove(middle.p(middle.rowPoint('c', 1, 40)));
    expect(middle.ui.connectHandles()).toHaveLength(2);
    const far = setupInteraction(s0Schema(), {}, { x: -100, y: -100, zoom: 0.2 });
    far.ui.pointerMove(far.p(far.rowPoint('c', 1, 40)));
    expect(far.ui.connectHandles()).toEqual([]);
    const ro = setupInteraction(s0Schema(), { readOnly: true });
    ro.ui.pointerMove(ro.p(ro.rowPoint('c', 1, 40)));
    expect(ro.ui.connectHandles()).toEqual([]);
  });

  it('(5) 컬럼 행의 양 끝을 끌면 테이블이 움직이고, 순서 손잡이(왼쪽 12~24px)는 순서 변경 그대로다', () => {
    const m = setupInteraction(s0Schema());
    for (const [dx, mode] of [
      [3, 'dragging'],
      [m.rect('c').w - 3, 'dragging'],
      [18, 'reordering'],
    ] as const) {
      m.ui.pointerDown(m.p(m.rowPoint('c', 1, dx)));
      expect(m.ui.state.mode).toBe(mode);
      m.ui.cancel();
    }
  });
});

describe('AC-REL-011 문턱·원본 테이블 벗어남·자기 참조 (design.md §9.1)', () => {
  /** g를 c의 오른쪽 옆면에서 2px 떨어뜨려, g의 헤더 세로 중심이 c의 세로 중심과 같게 놓은 S0 */
  const adjacentSchema = (): Schema => {
    const probe = setupInteraction(s0Schema());
    const c = probe.rect('c');
    const schema = s0Schema();
    const g = schema.tables.find((t) => t.id === 'g');
    if (!g) throw new Error('no g');
    g.position = { x: c.x + c.w + 2, y: c.y + c.h / 2 - HEADER_HEIGHT / 2 };
    return schema;
  };

  it('(2) 손잡이를 누르고 2px만 움직여 놓으면 놓은 곳이 다른 테이블 헤더여도 명령이 없다(문턱 3 CSS px, U-B1 재현)', () => {
    const m = setupInteraction(adjacentSchema());
    const before = m.json();
    const from = m.grab('c');
    m.gesture([from, { x: from.x + 2, y: from.y }]);
    expect(m.json()).toBe(before);
    // 같은 곳에서 문턱을 넘겨 끌면 c → g 관계가 생긴다(놓는 곳이 g 헤더라 규칙)
    m.gesture([from, { x: from.x + 6, y: from.y }, { x: from.x + 4, y: from.y }]);
    expect(m.relationships().map((r) => [r.parentTableId, r.childTableId])).toEqual([['c', 'g']]);
  });

  it('(2) 바깥 손잡이를 누르고 2px 움직여 놓으면 명령이 없고 모델 그대로다', () => {
    const m = setupInteraction(s0Schema());
    const before = m.json();
    const from = m.grab('c');
    m.gesture([from, { x: from.x + 2, y: from.y }]);
    expect(m.json()).toBe(before);
    expect(m.rejections).toEqual([]);
  });

  it('(3) 원본 테이블 밖으로 나가지 않고 c.id 행에 놓으면 명령이 없다', () => {
    const m = setupInteraction(s0Schema());
    const before = m.json();
    m.gesture([m.grab('c'), m.rowPoint('c', 1, 30), m.rowPoint('c', 1, 20)]);
    expect(m.json()).toBe(before);
  });

  it('(3) 손잡이에서 눌러 손잡이 띠(40px) 안에만 머물다 원본에 놓아도 벗어난 것이 아니다', () => {
    const m = setupInteraction(s0Schema());
    const before = m.json();
    m.gesture([m.grab('c'), m.rightSide('c', 1, 4), m.rowPoint('c', 1, 20)]);
    expect(m.json()).toBe(before);
  });

  const outAndBack = (m: ReturnType<typeof setupInteraction>, drop: { x: number; y: number }) => {
    const from = m.grab('c');
    m.gesture([from, m.rightSide('c', 1, 120), m.rightSide('c', 1, 60), drop]);
  };

  it('(4가) 밖으로 나갔다 돌아와 c 헤더에 놓으면 비식별 자기 참조 c → c 하나, 새 소유 컬럼 c.parent_cid', () => {
    const m = setupInteraction(s0Schema());
    outAndBack(m, m.headerPoint('c'));
    const rels = m.relationships();
    expect(rels).toHaveLength(1);
    expect(rels[0]).toMatchObject({
      parentTableId: 'c',
      childTableId: 'c',
      identifying: false,
      parentColumnIds: ['c.cid'],
      childColumnIds: ['c.parent_cid'],
    });
    // 소유 목록이 없으면 자식 컬럼 전부를 소유한다(모델 규칙)
    expect(rels[0]?.ownedChildColumnIds).toBeUndefined();
    expect(m.columnsOf('c')).toEqual(['c.cid', 'c.id', 'c.parent_cid']);
  });

  it('(4나) 밖으로 나갔다 돌아와 c.id 행에 놓으면 자기 참조의 자식 컬럼이 c.id(연결, 새 컬럼 없음, NOT NULL 그대로)', () => {
    const m = setupInteraction(s0Schema());
    outAndBack(m, m.rowPoint('c', 1, 40));
    const rels = m.relationships();
    expect(rels).toHaveLength(1);
    expect(rels[0]).toMatchObject({
      parentTableId: 'c',
      childTableId: 'c',
      childColumnIds: ['c.id'],
    });
    expect(rels[0]?.ownedChildColumnIds ?? []).toEqual([]);
    expect(m.columnsOf('c')).toEqual(['c.cid', 'c.id']);
    const cid = m.store.getSchema().tables.find((t) => t.id === 'c')?.columns[1];
    expect(cid?.nullable).toBe(false);
  });

  it('(4다) 밖으로 나갔다 돌아와 c.cid 행(부모 키 컬럼 자신)에 놓으면 헤더에 놓은 것과 같은 자기 참조다', () => {
    const m = setupInteraction(s0Schema());
    outAndBack(m, m.rowPoint('c', 0, 40));
    const onHeader = setupInteraction(s0Schema());
    outAndBack(onHeader, onHeader.headerPoint('c'));
    expect(m.relationships()).toHaveLength(1);
    expect(m.json()).toBe(onHeader.json());
  });
});

describe('AC-REL-013 놓는 곳의 뜻과 만든 뒤 (REQ-REL-013, design.md §9.4)', () => {
  /** p1 오른쪽 손잡이에서 시작해 drop에 놓는다 */
  const connect = (
    m: ReturnType<typeof setupInteraction>,
    from: string,
    drop: { x: number; y: number },
  ) => {
    const start = m.grab(from);
    m.gesture([start, { x: start.x + 40, y: start.y + 40 }, drop]);
  };

  it('(1) 가려진 c.memo 행 자리에서는 맨 위 테이블 cover의 v 행이 스냅 대상이다', () => {
    const m = setupInteraction(rel013Schema());
    const [c, cover] = [m.rect('c'), m.rect('cover')];
    // 장면 확인: cover가 c의 오른쪽 끝까지 덮고, v 행 세로 중심이 c.memo 행 세로 중심과 같다
    expect(cover.x + cover.w >= c.x + c.w).toBe(true);
    expect(cover.y + HEADER_HEIGHT + ROW_HEIGHT * 1.5).toBe(m.rowY('c', 2));
    const start = m.grab('p1');
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p({ x: start.x + 40, y: start.y + 40 }));
    const memo = m.rowPoint('c', 2, 100);
    m.ui.pointerMove(m.p(memo));
    expect(m.ui.connectDrop).toMatchObject({ tableId: 'cover', columnId: 'cover.v' });
    m.ui.pointerUp(m.p(memo));
    expect(m.relationships()[0]).toMatchObject({
      parentTableId: 'p1',
      childTableId: 'cover',
      childColumnIds: ['cover.v'],
    });
  });

  it('(4) p1에서 c.id 행에 놓으면 자식 컬럼이 c.id(연결)이고, 새 관계가 선택되고 키보드 초점이 그 관계에 있다', () => {
    const m = setupInteraction(rel013Schema());
    connect(m, 'p1', m.rowPoint('c', 1, 40));
    const rel = m.relationships()[0];
    expect(rel).toMatchObject({ parentTableId: 'p1', childTableId: 'c', childColumnIds: ['c.id'] });
    expect(m.ui.selection.ids()).toEqual([rel?.id]);
    expect(m.ui.focus).toEqual({ kind: 'relationship', id: rel?.id, level: 'inner', tableId: 'c' });
    expect(m.focusEvents.at(-1)).toEqual(m.ui.focus);
  });

  it('(5) 부모 키가 2컬럼이면 놓은 행과 무관하게 규칙 결과다(t.cp_a, t.cp_b 새 소유)', () => {
    const m = setupInteraction(rel013Schema());
    connect(m, 'cp', m.rowPoint('t', 0, 40));
    const rel = m.relationships()[0];
    expect(rel).toMatchObject({
      parentTableId: 'cp',
      childTableId: 't',
      childColumnIds: ['t.cp_a', 't.cp_b'],
    });
    expect(rel?.ownedChildColumnIds).toBeUndefined();
    expect(m.columnsOf('t')).toEqual(['t.tid', 't.name', 't.cp_a', 't.cp_b']);
    expect(m.ui.selection.ids()).toEqual([rel?.id]);
  });

  it('(6) 접힌 테이블에 놓으면 헤더와 같다(규칙: cz.p1_id 새 소유)', () => {
    const m = setupInteraction(rel013Schema());
    const r = m.rect('cz');
    connect(m, 'p1', m.s(r.x + r.w / 2, r.y + r.h - 4));
    const rel = m.relationships()[0];
    expect(rel).toMatchObject({
      parentTableId: 'p1',
      childTableId: 'cz',
      childColumnIds: ['cz.p1_id'],
    });
    expect(m.ui.focus?.id).toBe(rel?.id);
  });

  // 새 FK 이름 <부모 테이블>_<부모 컬럼>(REQ-CORE-013 개정): c.id는 이름이 p1_id와 달라 잇지 않고 새 소유 c.p1_id를 만든다
  it('헤더에 놓으면 규칙이다(새 소유 c.p1_id)', () => {
    const m = setupInteraction(rel013Schema());
    connect(m, 'p1', m.headerPoint('c'));
    const rel = m.relationships()[0];
    expect(rel).toMatchObject({ childTableId: 'c', childColumnIds: ['c.p1_id'] });
    expect(rel?.ownedChildColumnIds).toBeUndefined();
  });

  it('FK로 쓸 수 없는 행(t.name, 타입 다름)에 놓으면 헤더에 놓은 것과 같은 관계다', () => {
    const m = setupInteraction(rel013Schema());
    connect(m, 'p1', m.rowPoint('t', 1, 40));
    const onHeader = setupInteraction(rel013Schema());
    connect(onHeader, 'p1', onHeader.headerPoint('t'));
    expect(m.relationships()).toHaveLength(1);
    expect(m.json()).toBe(onHeader.json());
  });

  it('빈 곳에 놓으면 명령이 없다', () => {
    const m = setupInteraction(rel013Schema());
    const before = m.json();
    connect(m, 'p1', m.s(1500, 700));
    expect(m.json()).toBe(before);
  });

  it('만들기 명령이 거부되면(식별 고리) 이유를 띄우고 선택을 바꾸지 않는다', () => {
    const schema = rel013Schema();
    const m = setupInteraction(schema);
    m.store.execute({
      type: 'addRelationship',
      relationship: {
        parentTableId: 'cz',
        childTableId: 't',
        identifying: true,
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
      },
    });
    m.ui.setConnectPreset('identifying');
    const before = m.json();
    const start = m.grab('t');
    m.gesture([start, { x: start.x + 40, y: start.y + 200 }, m.headerPoint('cz')]);
    expect(m.json()).toBe(before);
    expect(m.rejections).toHaveLength(1);
    expect(m.ui.selection.ids()).toEqual([]);
  });
});

describe('관계를 만든 뒤 캔버스에 남는 파란 상자가 없다(VS Code 편집기 버그 재현)', () => {
  // 포인터로 누르면 dom.ts가 컨테이너에 DOM 초점을 준다(focusIn). 만든 뒤 키보드 초점이 새 관계로 가는데(REQ-REL-013),
  // 그때 초점 링이 관계 선분의 경계 상자로 그려져 두 끝 사이에 사각형이 남았다. 연결 손잡이 점(8px 정사각형) 말고는 선 모양이 없어야 한다
  const strays = (m: ReturnType<typeof setupInteraction>) =>
    m.ui.overlay(1).filter((r) => !(r.w === 8 && r.h === 8));

  /** 컨테이너가 DOM 초점을 가진 채 from 테이블 오른쪽 손잡이에서 drop까지 끈다. 끄는 동안의 미리보기(3선분 이하)도 확인한다 */
  const drag = (
    m: ReturnType<typeof setupInteraction>,
    from: string,
    drop: { x: number; y: number },
  ) => {
    m.ui.focusIn();
    const start = m.grab(from);
    m.ui.pointerDown(m.p(start));
    m.ui.pointerMove(m.p({ x: start.x + 40, y: start.y + 40 }));
    m.ui.pointerMove(m.p(drop));
    const preview = m.ui.connectPreview?.segments ?? [];
    expect(preview.length).toBeGreaterThan(0);
    expect(preview.length).toBeLessThanOrEqual(3);
    expect(strays(m).length).toBeLessThanOrEqual(3);
    m.ui.pointerUp(m.p(drop));
  };

  it('관계 A를 만들고 관계 B를 만들어도 A·B 어디에도 상자가 없다(놓은 직후, 호스트가 같은 내용을 되돌려 준 뒤 모두)', () => {
    const m = setupInteraction(rel013Schema());
    drag(m, 'p1', m.rowPoint('c', 1, 40));
    const a = m.relationships()[0];
    expect(a).toMatchObject({ parentTableId: 'p1', childTableId: 'c', childColumnIds: ['c.id'] });
    // 키보드 초점은 그대로 새 관계로 간다(REQ-REL-013)
    expect(m.ui.focus?.id).toBe(a?.id);
    expect(m.ui.connectPreview).toBeNull();
    expect(strays(m)).toEqual([]);
    // VS Code: 웹뷰 → 호스트 문서 편집 → 같은 내용을 다시 받아 교체(cause 'replace')
    m.store.setSchema(JSON.parse(m.json()));
    expect(m.ui.focus?.id).toBe(a?.id);
    expect(strays(m)).toEqual([]);

    drag(m, 't', m.headerPoint('cz'));
    const b = m.relationships()[1];
    expect(b).toMatchObject({ parentTableId: 't', childTableId: 'cz' });
    expect(m.ui.focus?.id).toBe(b?.id);
    expect(strays(m)).toEqual([]);
    m.store.setSchema(JSON.parse(m.json()));
    expect(strays(m)).toEqual([]);
    // 포인터가 캔버스를 떠나도 선택한 관계 B의 재연결·통로 손잡이 점(8px 정사각형)만 남고, 초점 링 색(#1F5FBF)은 하나도 없다
    m.ui.pointerLeave();
    expect(strays(m)).toEqual([]);
    const focusColor = (c: readonly number[]) => c.slice(0, 3).map((v) => Math.round(v * 255));
    expect(m.ui.overlay(1).filter((r) => focusColor(r.color).join() === '31,95,191')).toEqual([]);
  });
});

describe('연결 손잡이가 다른 테이블 안의 누름을 가로채지 않는다(AC-ENG-011 쌓기 순서 E2E 회귀 재현)', () => {
  it('겹친 위 테이블 B의 왼쪽 옆면 바깥 반이 아래 테이블 A 안에 걸쳐도, A 안을 누르면 A를 고른다(B에서 연결 드래그 아님)', () => {
    const schema = s0Schema();
    // c 오른쪽에 붙여 g를 놓되, g의 왼쪽 옆면이 c 안 본문에서 8px 오른쪽에 오게 겹친다(g는 뒤라 위 층)
    const probe = setupInteraction(schema);
    const c = probe.rect('c');
    const g = schema.tables.find((t) => t.id === 'g');
    if (!g) throw new Error('no g');
    g.position = { x: c.x + c.w - 30, y: probe.rowY('c', 1) - HEADER_HEIGHT - ROW_HEIGHT / 2 };
    const m = setupInteraction(schema);
    const at = m.s(m.rect('g').x - 8, m.rowY('c', 1));
    m.ui.pointerDown(m.p(at));
    expect(m.ui.state.mode).not.toBe('connecting');
    m.ui.pointerUp(m.p(at));
    expect(m.ui.selection.ids()).toEqual(['c.id']);
  });
});
