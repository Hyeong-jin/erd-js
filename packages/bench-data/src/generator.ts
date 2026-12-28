// 벤치마크 데이터 생성기 (REQ-CORE-023, design.md §10, plan.md §C.2).
//
// 규모: 테이블 10,000개, 컬럼 100,000개(테이블당 1~60개, 평균 10), 관계 12,000개.
// 비율: 식별 관계 30%(3,600개), 복합 FK 약 5%(600개 목표), 비식별 자기 참조 1%(120개).
// 프로필(연결 구조): islands(묶음 크기 50 이하, 고립 테이블 포함), giant(묶음 1개),
//   mixed(가장 큰 묶음 4,000개 = 40%, 나머지는 거듭제곱 분포).
//
// 유효성: 테이블 물리명 중복 없음, 같은 테이블 안 컬럼 물리명 중복 없음, 관계가 가리키는 테이블·컬럼이 모두 있음,
//   FK 컬럼은 관계 하나에만 속하고 그 관계가 소유(ownedChildColumnIds 생략 = 정규화된 모양),
//   식별 관계의 자식 컬럼은 PK·NOT NULL, 식별 자기 참조 없음.
// 고리 없음: 묶음 안 테이블에 순번(rank)을 매기고 모든 관계를 순번이 앞선 쪽 → 뒤쪽(부모 → 자식)으로 둔다.
//   자기 참조를 빼면 전체 그래프가 방향 비순환이므로 식별 관계만의 그래프에도 고리가 없다 (plan.md P3).
// ID: design.md §4.3 기본 규칙(테이블 ID = 물리명, 컬럼 ID = 테이블ID.물리명, 관계 ID = 부모(컬럼)-자식(컬럼)).
// 테이블이 어느 묶음에 들어갈지는 무작위 순열로 정하므로 ID 순서와 연결 구조는 서로 관계가 없다.
import type { Column, Relationship, Schema, Table } from '@erd-js/core/model';
import { createXorshift32 } from './rng.js';
import type { Rng } from './rng.js';
import { ATTRIBUTES, DOMAINS, ENTITIES, SUFFIXES } from './words.js';

export type BenchmarkProfile = 'islands' | 'giant' | 'mixed';
export const BENCHMARK_PROFILES: readonly BenchmarkProfile[] = ['islands', 'giant', 'mixed'];
export const DEFAULT_SEED = 20261105;

export interface BenchmarkOptions {
  /** 기본값 mixed */
  profile?: BenchmarkProfile;
  /** 기본값 DEFAULT_SEED */
  seed?: number;
}

export const BENCHMARK_SIZE = {
  tables: 10_000,
  columns: 100_000,
  relationships: 12_000,
  maxColumnsPerTable: 60,
} as const;

const SELF_REFERENCES = 120;
const IDENTIFYING = 3_600;
const COMPOSITE_TARGET = 600;
const ISLAND_MAX = 50;
const MIXED_LARGEST = 4_000;
const MIXED_TAIL_CAP = 800;

interface Edge {
  parent: number;
  child: number;
}

interface KeyColumn {
  column: Column;
  /** FK 논리명을 만들 때 쓰는 꼬리 ("번호" / "순번") */
  role: string;
}

const at = <T>(items: readonly T[], i: number): T => items[i] as T;

/** 프로필별 연결 묶음 크기 목록. 합은 테이블 수와 같다. */
function componentSizes(profile: BenchmarkProfile, rng: Rng, total: number): number[] {
  const sizes: number[] = [];
  let remaining = total;
  if (profile === 'giant') return [total];
  if (profile === 'mixed') {
    sizes.push(MIXED_LARGEST);
    remaining -= MIXED_LARGEST;
  }
  while (remaining > 0) {
    let size: number;
    if (profile === 'islands') {
      size = rng.bool(0.15) ? 1 : rng.int(2, ISLAND_MAX);
    } else {
      // 지수 1.1의 파레토 분포 (P(S ≥ s) = s^-1.1)
      size = Math.min(MIXED_TAIL_CAP, Math.floor((1 - rng.next()) ** (-1 / 1.1)));
    }
    size = Math.min(size, remaining);
    sizes.push(size);
    remaining -= size;
  }
  return sizes;
}

/** 관계 끝점 목록. 묶음마다 신장 트리를 만들고, 남은 수만큼 묶음 안에 관계를 더하고, 자기 참조를 더한다. */
function buildEdges(profile: BenchmarkProfile, rng: Rng, tableCount: number): Edge[] {
  const order = rng.shuffle(Array.from({ length: tableCount }, (_, i) => i));
  const rank = new Int32Array(tableCount);
  const componentOf = new Int32Array(tableCount);
  const components: number[][] = [];
  let offset = 0;
  for (const size of componentSizes(profile, rng, tableCount)) {
    const members = order.slice(offset, offset + size);
    members.forEach((table, k) => {
      rank[table] = k;
      componentOf[table] = components.length;
    });
    components.push(members);
    offset += size;
  }

  const edges: Edge[] = [];
  // 신장 트리: 절반은 연결 수에 비례해 부모를 고르고(중심 테이블이 생긴다), 절반은 앞선 테이블 중 고르게 고른다.
  for (const members of components) {
    const targets = [at(members, 0)];
    for (let k = 1; k < members.length; k++) {
      const child = at(members, k);
      const parent = rng.bool(0.5) ? rng.pick(targets) : at(members, rng.int(0, k - 1));
      edges.push({ parent, child });
      targets.push(parent, child);
    }
  }

  const extra = BENCHMARK_SIZE.relationships - SELF_REFERENCES - edges.length;
  if (extra < 0) throw new Error(`profile ${profile}: spanning edges exceed relationship budget`);
  // 묶음 크기에 비례해 묶음을 고르도록, 크기 2 이상 묶음의 테이블 중에서 끝점 하나를 고른다.
  const eligible = components.filter((m) => m.length >= 2).flat();
  for (let i = 0; i < extra; i++) {
    const a = rng.pick(eligible);
    const members = at(components, componentOf[a] as number);
    let b = a;
    while (b === a) b = rng.pick(members);
    const [parent, child] = (rank[a] as number) < (rank[b] as number) ? [a, b] : [b, a];
    edges.push({ parent, child });
  }
  for (let i = 0; i < SELF_REFERENCES; i++) {
    const table = rng.int(0, tableCount - 1);
    edges.push({ parent: table, child: table });
  }
  return rng.shuffle(edges);
}

function uniqueName(used: Set<string>, base: string): { name: string; n: number } {
  if (!used.has(base)) {
    used.add(base);
    return { name: base, n: 1 };
  }
  let n = 2;
  while (used.has(`${base}_${n}`)) n++;
  const name = `${base}_${n}`;
  used.add(name);
  return { name, n };
}

const withNumber = (logical: string, n: number): string => (n === 1 ? logical : `${logical} ${n}`);

/** 벤치마크 스키마를 만든다. 위치는 넣지 않는다(자동 배치 입력). */
export function generateBenchmarkSchema(options: BenchmarkOptions = {}): Schema {
  const profile = options.profile ?? 'mixed';
  const rng = createXorshift32(options.seed ?? DEFAULT_SEED);
  const tableCount = BENCHMARK_SIZE.tables;

  const edges = buildEdges(profile, rng, tableCount);
  const selfRef = (e: Edge): boolean => e.parent === e.child;

  // 식별 관계: 자기 참조가 아닌 관계에서 정확히 3,600개
  const identifying = new Uint8Array(edges.length);
  const candidates = rng.shuffle(edges.flatMap((e, i) => (selfRef(e) ? [] : [i])));
  for (const i of candidates.slice(0, IDENTIFYING)) identifying[i] = 1;

  // 복합 FK: 부모 PK가 두 컬럼인 테이블을 골라, 그 테이블을 부모로 쓰는 관계 수 합이 600에 가깝게 한다.
  const parentUse = new Int32Array(tableCount);
  for (const e of edges) parentUse[e.parent] = (parentUse[e.parent] as number) + 1;
  const composite = new Uint8Array(tableCount);
  let compositeUse = 0;
  for (const table of rng.shuffle(Array.from({ length: tableCount }, (_, i) => i))) {
    const use = parentUse[table] as number;
    if (use > 0 && compositeUse + use <= COMPOSITE_TARGET) {
      composite[table] = 1;
      compositeUse += use;
      if (compositeUse === COMPOSITE_TARGET) break;
    }
  }

  // 테이블 이름과 PK
  const tableNames = new Set<string>();
  const names: { physical: string; logical: string }[] = [];
  const keys: KeyColumn[][] = [];
  const usedColumnNames: Set<string>[] = [];
  for (let i = 0; i < tableCount; i++) {
    const [dp, dl] = rng.pick(DOMAINS);
    const [ep, el] = rng.pick(ENTITIES);
    const [sp, sl] = rng.pick(SUFFIXES);
    const base = [dp, ep, sp].filter(Boolean).join('_');
    const { name, n } = uniqueName(tableNames, base);
    const logical = withNumber([dl, el, sl].filter(Boolean).join(' '), n);
    names.push({ physical: name, logical });
    const used = new Set<string>();
    const pk: KeyColumn[] = [
      {
        role: '번호',
        column: {
          id: `${name}.${name}_id`,
          logicalName: `${logical} 번호`,
          physicalName: `${name}_id`,
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
          autoIncrement: true,
        },
      },
    ];
    if (composite[i]) {
      pk.push({
        role: '순번',
        column: {
          id: `${name}.${name}_seq`,
          logicalName: `${logical} 순번`,
          physicalName: `${name}_seq`,
          dataType: 'INT',
          nullable: false,
          primaryKey: true,
        },
      });
    }
    for (const k of pk) used.add(k.column.physicalName);
    keys.push(pk);
    usedColumnNames.push(used);
  }

  // 관계와 FK 컬럼
  const keyFks: Column[][] = Array.from({ length: tableCount }, () => []);
  const nonKeyFks: Column[][] = Array.from({ length: tableCount }, () => []);
  const relationshipIds = new Set<string>();
  const relationships: Relationship[] = edges.map((e, i) => {
    const parentName = at(names, e.parent);
    const childName = at(names, e.child);
    const parentKey = at(keys, e.parent);
    const isSelf = selfRef(e);
    const isIdentifying = identifying[i] === 1;
    const mandatory = isIdentifying || (!isSelf && rng.bool(0.5));
    const used = at(usedColumnNames, e.child);
    const childColumns = parentKey.map(({ column, role }) => {
      const base = isSelf ? `parent_${column.physicalName}` : column.physicalName;
      const { name, n } = uniqueName(used, base);
      const logical = isSelf
        ? `상위 ${parentName.logical} ${role}`
        : `${parentName.logical} ${role}`;
      const fk: Column = {
        id: `${childName.physical}.${name}`,
        logicalName: withNumber(logical, n),
        physicalName: name,
        dataType: column.dataType,
        nullable: !mandatory,
        primaryKey: isIdentifying,
      };
      (isIdentifying ? at(keyFks, e.child) : at(nonKeyFks, e.child)).push(fk);
      return fk;
    });
    const parentCols = parentKey.map((k) => k.column.physicalName).join(',');
    const childCols = childColumns.map((c) => c.physicalName).join(',');
    const { name: id } = uniqueName(
      relationshipIds,
      `${parentName.physical}(${parentCols})-${childName.physical}(${childCols})`,
    );
    const relationship: Relationship = {
      id,
      parentTableId: parentName.physical,
      parentColumnIds: parentKey.map((k) => k.column.id),
      childTableId: childName.physical,
      childColumnIds: childColumns.map((c) => c.id),
      identifying: isIdentifying,
      parentCardinality: mandatory ? 'one' : 'zeroOrOne',
      childCardinality: 'zeroOrMany',
    };
    if (isIdentifying) relationship.onDelete = 'cascade';
    return relationship;
  });

  // 테이블별 컬럼 수: 필수(PK + FK) 이상 60 이하, 합은 정확히 100,000
  const mandatoryCount = keys.map(
    (pk, i) => pk.length + at(keyFks, i).length + at(nonKeyFks, i).length,
  );
  const totals = mandatoryCount.map((m, i) => {
    if (m > BENCHMARK_SIZE.maxColumnsPerTable)
      throw new Error(`table ${at(names, i).physical} needs ${m} key/foreign-key columns`);
    // 평균 약 10의 지수 분포
    const wanted = 1 + Math.floor(-Math.log(1 - rng.next()) * 9);
    return Math.min(BENCHMARK_SIZE.maxColumnsPerTable, Math.max(m, wanted));
  });
  let diff = BENCHMARK_SIZE.columns - totals.reduce((a, b) => a + b, 0);
  while (diff !== 0) {
    const i = rng.int(0, tableCount - 1);
    const current = at(totals, i);
    if (diff > 0 && current < BENCHMARK_SIZE.maxColumnsPerTable) {
      totals[i] = current + 1;
      diff--;
    } else if (diff < 0 && current > at(mandatoryCount, i)) {
      totals[i] = current - 1;
      diff++;
    }
  }

  const tables: Table[] = names.map(({ physical, logical }, i) => {
    const used = at(usedColumnNames, i);
    const nonKey: Column[] = [...at(nonKeyFks, i)];
    for (let k = at(mandatoryCount, i); k < at(totals, i); k++) {
      const word = rng.pick(ATTRIBUTES);
      const { name, n } = uniqueName(used, word.name);
      const column: Column = {
        id: `${physical}.${name}`,
        logicalName: withNumber(word.logical, n),
        physicalName: name,
        dataType: word.dataType,
        nullable: rng.bool(0.6),
        primaryKey: false,
      };
      if (word.length !== undefined) column.length = word.length;
      if (word.precision !== undefined) column.precision = word.precision;
      if (word.scale !== undefined) column.scale = word.scale;
      nonKey.push(column);
    }
    return {
      id: physical,
      logicalName: logical,
      physicalName: physical,
      columns: [...at(keys, i).map((k) => k.column), ...at(keyFks, i), ...rng.shuffle(nonKey)],
    };
  });

  return { version: 1, tables, relationships, groups: [], subjectAreas: [] };
}
