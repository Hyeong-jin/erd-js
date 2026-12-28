// M7b 공개 API 행별 동작 확인 시험 페이지 조각 (SPEC-ENGINE-001 T-062, AC-ENG-021). harness-entry.ts가 window.erdApi에 건다.
// 내장 UI 없이 만든 에디터 하나(1280×800)와 작은 모델: 회원(member, 컬럼 12개)이 부모인 관계 3개(주문·쿠폰·리뷰).
// 시험은 공개 API(editor())와 실제 포인터 입력만 쓰고, 알림은 마운트 때부터 모두 기록한다.
// 판정용 측정(테이블의 그린 사각형)만 개발 빌드 내부 연결로 읽는다(공개 API가 아님, design.md §9.1).
import {
  createErd,
  type EditorInternals,
  type ErdEditor,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Column, Relationship, Schema, Table } from '../../src/model/types.js';
import type { ApiEventLog, ErdApiHarness } from './harness-types.js';

const col = (id: string, name: string, extra: Partial<Column> = {}): Column => ({
  id,
  physicalName: name,
  dataType: 'INT',
  nullable: false,
  primaryKey: false,
  ...extra,
});

function apiSchema(): Schema {
  const memberColumns: Column[] = [
    col('member.id', 'member_id', { primaryKey: true, logicalName: '회원 번호' }),
    col('member.email', 'email', {
      dataType: 'VARCHAR(255)',
      comment: '로그인 이메일',
      logicalName: '이메일',
    }),
    ...Array.from({ length: 10 }, (_, k) =>
      col(`member.f${k}`, `field_${k}`, { nullable: k % 2 === 0, dataType: 'VARCHAR(20)' }),
    ),
  ];
  const child = (id: string, physicalName: string, logicalName: string, x: number): Table => ({
    id,
    physicalName,
    logicalName,
    position: { x, y: 420 },
    columns: [
      col(`${id}.id`, `${physicalName}_id`, { primaryKey: true }),
      col(`${id}.member_id`, 'member_id', { nullable: true }),
    ],
  });
  const rel = (id: string, childId: string, extra: Partial<Relationship> = {}): Relationship => ({
    id,
    parentTableId: 'member',
    parentColumnIds: ['member.id'],
    childTableId: childId,
    childColumnIds: [`${childId}.member_id`],
    identifying: false,
    parentCardinality: 'zeroOrOne',
    childCardinality: 'zeroOrMany',
    ...extra,
  });
  return {
    version: 1,
    tables: [
      {
        id: 'member',
        physicalName: 'member',
        logicalName: '회원',
        position: { x: 0, y: 0 },
        columns: memberColumns,
      },
      child('orders', 'orders', '주문', -320),
      child('coupon', 'coupon', '쿠폰', 0),
      child('review', 'review', '리뷰', 320),
    ],
    relationships: [
      rel('r_orders', 'orders', { name: '주문자', childCardinality: 'oneOrMany' }),
      rel('r_coupon', 'coupon'),
      rel('r_review', 'review', { identifying: true, parentCardinality: 'one' }),
    ],
    groups: [],
    subjectAreas: [],
  };
}

let editor: ErdEditor | null = null;
let internals: EditorInternals | null = null;
let container: HTMLDivElement | null = null;
let log: ApiEventLog = emptyLog();

function emptyLog(): ApiEventLog {
  return { selectionchange: [], hover: [], focuschange: [], viewportchange: [], change: [] };
}

export const apiHarness: ErdApiHarness = {
  mount() {
    apiHarness.release();
    container = document.createElement('div');
    container.style.cssText =
      'position:fixed;left:0;top:0;width:1280px;height:800px;overflow:hidden';
    document.body.appendChild(container);
    const e = createErd(container, {
      schema: apiSchema(),
      fonts: { webFonts: [] },
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    editor = e;
    log = emptyLog();
    e.on('selectionchange', (ids) => log.selectionchange.push([...ids]));
    e.on('hover', (t) => log.hover.push(t ? t.id : null));
    e.on('focuschange', (f) => log.focuschange.push(f ? f.id : null));
    e.on('viewportchange', (v) => log.viewportchange.push({ ...v }));
    e.on('change', (c) => log.change.push(c.cause));
  },
  editor() {
    if (!editor) throw new Error('erdApi.mount first');
    return editor;
  },
  events: () => JSON.parse(JSON.stringify(log)) as ApiEventLog,
  pagePoint(elementId) {
    const r = apiHarness.editor().getNameRect(elementId);
    const box = container?.querySelector('canvas')?.getBoundingClientRect();
    if (!r || !box) return null;
    return { x: box.left + r.x + r.width / 2, y: box.top + r.y + r.height / 2 };
  },
  tableScreenRect(tableId) {
    const e = apiHarness.editor();
    const rd = internals?.renderData;
    const i = rd ? rd.tables.indexOf(tableId) : -1;
    if (!rd || i < 0) return null;
    const r = rd.tables.rect(i);
    const v = e.getViewport();
    return {
      x: (r.x - v.x) * v.zoom,
      y: (r.y - v.y) * v.zoom,
      width: r.w * v.zoom,
      height: r.h * v.zoom,
    };
  },
  release() {
    editor?.release();
    container?.remove();
    editor = null;
    internals = null;
    container = null;
  },
};
