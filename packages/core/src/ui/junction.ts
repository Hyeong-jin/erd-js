// 다대다 관계를 매개 테이블로 풀기(2026-12-31 사용자 요청). 캔버스 메뉴와 속성 패널이 같은 명령을 낸다.
// 관계 A }o--o{ B 하나를 지우고, 매개 테이블 하나와 식별 관계 둘(A → 매개, B → 매개)을 넣는다. 실행 취소 한 단계다.
// FK 컬럼(매개 테이블의 PK)과 그 이름은 관계 만들기 규칙(REQ-CORE-013)이 정한다.
import type { ErdEditor } from '../editor/types.js';
import type { Command, NewRelationship } from '../model/commands/types.js';
import { freeId } from '../model/new-names.js';
import { isManyEnd } from '../model/relationship-columns.js';
import type { Relationship, Table } from '../model/types.js';
import { readModel } from './model.js';

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Box extends Point {
  readonly w: number;
  readonly h: number;
}

/** 새 테이블의 어림 크기와 이웃과 띄울 거리(월드 px). 자리 후보는 STEP 간격으로 본다 */
const SIZE = { w: 260, h: 110 };
const GAP = 40;
const STEP = 40;
const RINGS = 40;

/** 양 끝이 모두 여럿인 관계인가 */
export const isManyToMany = (rel: Relationship): boolean =>
  isManyEnd(rel.parentCardinality) && isManyEnd(rel.childCardinality);

/** 두 테이블 가까이에서 어느 테이블과도 겹치지 않는 자리: 먼 쪽 테이블까지의 거리가 가장 짧은 곳. 없으면 두 테이블의 가운데 */
export function freeSpot(a: Box, b: Box, boxes: readonly Box[]): { x: number; y: number } {
  const [ca, cb] = [a, b].map((r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })) as [Point, Point];
  const home = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  const free = ({ x, y }: Point): boolean =>
    boxes.every(
      (r) =>
        x - SIZE.w / 2 >= r.x + r.w + GAP ||
        x + SIZE.w / 2 + GAP <= r.x ||
        y - SIZE.h / 2 >= r.y + r.h + GAP ||
        y + SIZE.h / 2 + GAP <= r.y,
    );
  let best = Infinity;
  let found = home;
  // 가운데에서 ring만큼 떨어진 자리의 거리는 ring * STEP보다 짧을 수 없다: 더 볼 것이 없으면 멈춘다
  for (let ring = 0; ring <= RINGS && ring * STEP < best; ring++) {
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue;
        const at = { x: home.x + i * STEP, y: home.y + j * STEP };
        const far = Math.max(
          Math.hypot(at.x - ca.x, at.y - ca.y),
          Math.hypot(at.x - cb.x, at.y - cb.y),
        );
        if (far >= best || !free(at)) continue;
        best = far;
        found = at;
      }
    }
  }
  return { x: Math.round(found.x - SIZE.w / 2), y: Math.round(found.y - SIZE.h / 2) };
}

/** 다대다 관계를 푸는 명령과 새 테이블 ID. 다대다가 아니면 null */
export function junctionCommand(
  editor: ErdEditor,
  relationshipId: string,
): { command: Command; tableId: string } | null {
  const schema = readModel(editor);
  const at = schema.relationships.findIndex((r) => r.id === relationshipId);
  const rel = schema.relationships[at];
  const tableOf = (id?: string) => schema.tables.find((t) => t.id === id);
  const [a, b] = [tableOf(rel?.parentTableId), tableOf(rel?.childTableId)];
  if (!rel || !a || !b || !isManyToMany(rel)) return null;

  const names = new Set(schema.tables.map((t) => t.physicalName.toLowerCase()));
  const base = `${a.physicalName}_${b.physicalName}`;
  let physicalName = base;
  for (let n = 2; names.has(physicalName.toLowerCase()); n++) physicalName = `${base}_${n}`;
  const id = freeId(schema, physicalName);

  // 화면이 없으면(headless) 위치 없이 넣어 자동 배치에 맡긴다
  const { x, y, zoom } = editor.getViewport();
  const boxes = new Map<string, Box>();
  for (const t of schema.tables) {
    const r = editor.getElementRect(t.id);
    if (r) {
      const [w, h] = [r.width / zoom, r.height / zoom];
      boxes.set(t.id, { x: x + r.x / zoom, y: y + r.y / zoom, w, h });
    }
  }
  const [p, q] = [boxes.get(a.id), boxes.get(b.id)];
  const position = p && q ? freeSpot(p, q, [...boxes.values()]) : undefined;

  // 두 테이블이 같은 그룹이면 그 그룹 안에 둔다
  const table: Table = {
    id,
    physicalName,
    ...(a.logicalName || b.logicalName
      ? { logicalName: `${a.logicalName || a.physicalName} ${b.logicalName || b.physicalName}` }
      : {}),
    columns: [],
    ...(position ? { position } : {}),
    ...(a.groupId !== undefined && a.groupId === b.groupId ? { groupId: a.groupId } : {}),
  };
  const link = (
    parent: Table,
    childCardinality: Relationship['childCardinality'],
    phrase: string | undefined,
    index: number,
  ): Command => {
    // 자기 자신과의 다대다는 두 FK가 같은 키를 가리켜도 컬럼을 따로 둔다
    const relationship: NewRelationship = {
      parentTableId: parent.id,
      childTableId: id,
      identifying: true,
      parentCardinality: 'one',
      childCardinality,
      ...(a === b
        ? { childColumnIds: parent.columns.filter((c) => c.primaryKey).map(() => null) }
        : {}),
      ...(phrase === undefined ? {} : { phrase: { parent: phrase } }),
      ...(index === at && rel.name !== undefined ? { name: rel.name } : {}),
    };
    return { type: 'addRelationship', relationship, index };
  };
  const tab = editor.getView().subjectAreaId;
  // 배열·객체 안의 주석은 esbuild가 결과물에 남기므로 문장 밖에 둔다(test:node가 본다).
  // A 한 건에 붙는 매개 행의 수는 A에서 본 B의 수와 같고, B 쪽도 마찬가지다
  // 두 테이블이 함께 든 주제 영역에는 매개 테이블도 넣는다
  const commands: Command[] = [
    { type: 'removeRelationship', relationshipId },
    { type: 'addTable', table },
    link(a, rel.childCardinality, rel.phrase?.parent, at),
    link(b, rel.parentCardinality, rel.phrase?.child, at + 1),
    ...schema.subjectAreas
      .filter((area) => area.tableIds.includes(a.id) && area.tableIds.includes(b.id))
      .map((area): Command => ({
        type: 'updateSubjectArea',
        subjectAreaId: area.id,
        set: {
          tableIds: [...area.tableIds, id],
          ...(area.id === tab && position
            ? { positions: { ...area.positions, [id]: { ...position } } }
            : {}),
        },
      })),
  ];
  return { command: { type: 'batch', commands }, tableId: id };
}
