// 자동 배치 연동 시험용 모델과 가짜 배치 워커 (SPEC-ENGINE-001 M7b T-060·T-061, AC-ENG-020).
// 테이블 T1..Tn(컬럼 1~3개), 관계는 T1 → T2, T1 → T3, T2 → T4 …(앞 테이블이 부모). positioned면 위치가 있다.
// 가짜 워커는 받은 요청을 쌓아 두고, 시험이 respond(k)를 부를 때 실제 워커와 같은 계산(runLayoutRequest)으로 답한다
// (결과 전달 시점을 시험이 붙잡았다가 푸는 래퍼, T-061).
import type { Group, Relationship, Schema, Table } from '../../src/model/types.js';
import type { LayoutWorkerLike } from '../../src/render/layout-client.js';
import { runLayoutRequest } from '../../src/render/layout-runner.js';
import type { LayoutRequest } from '../../src/render/layout-worker.js';

export function relayoutSchema(
  count: number,
  options: { positioned?: boolean; group?: readonly number[] } = {},
): Schema {
  const tables: Table[] = [];
  for (let i = 1; i <= count; i++) {
    const columns = Array.from({ length: 1 + (i % 3) }, (_, c) => ({
      id: `T${i}.c${c}`,
      physicalName: `c${c}`,
      dataType: 'INT',
      nullable: c > 0,
      primaryKey: c === 0,
    }));
    tables.push({
      id: `T${i}`,
      physicalName: `t${i}`,
      columns,
      ...(options.positioned ? { position: { x: (i - 1) * 300, y: (i % 2) * 200 } } : {}),
      ...(options.group?.includes(i) ? { groupId: 'G1' } : {}),
    });
  }
  const relationships: Relationship[] = [];
  for (let i = 2; i <= count; i++) {
    const parent = Math.floor(i / 2);
    relationships.push({
      id: `r${i}`,
      parentTableId: `T${parent}`,
      parentColumnIds: [`T${parent}.c0`],
      childTableId: `T${i}`,
      childColumnIds: [`T${i}.c0`],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    });
  }
  const groups: Group[] = options.group ? [{ id: 'G1', name: 'g' }] : [];
  return { version: 1, tables, relationships, groups, subjectAreas: [] };
}

/** 위치를 뺀 테이블 사본 */
export function withoutPosition(table: Table): Table {
  const copy = { ...table };
  delete copy.position;
  return copy;
}

export interface FakeLayoutWorker extends LayoutWorkerLike {
  terminated: boolean;
  readonly transfers: Transferable[][];
}

/** 가짜 워커 공장. respond(k): k번째로 받은 요청에 답한다(실제 워커와 같은 계산) */
export function createFakeLayoutWorkers() {
  const workers: FakeLayoutWorker[] = [];
  const posted: { worker: FakeLayoutWorker; request: LayoutRequest }[] = [];
  const factory = (): FakeLayoutWorker => {
    const worker: FakeLayoutWorker = {
      onmessage: null,
      onerror: null,
      terminated: false,
      transfers: [],
      postMessage(message: LayoutRequest, transfer: Transferable[]) {
        worker.transfers.push(transfer);
        posted.push({ worker, request: message });
      },
      terminate() {
        worker.terminated = true;
      },
    };
    workers.push(worker);
    return worker;
  };
  return {
    factory,
    workers,
    posted,
    requests: () => posted.map((p) => p.request),
    /** k번째 요청의 결과 위치(답하지 않고 계산만) */
    resultOf: (k: number): Float32Array =>
      runLayoutRequest((posted[k] as (typeof posted)[number]).request),
    respond(k: number): Float32Array {
      const { worker, request } = posted[k] as (typeof posted)[number];
      const positions = runLayoutRequest(request);
      worker.onmessage?.({ data: { id: request.id, positions } });
      return positions;
    },
    fail(k: number): void {
      const { worker, request } = posted[k] as (typeof posted)[number];
      worker.onmessage?.({ data: { id: request.id, error: 'boom' } });
    },
  };
}
