// 배치 결과를 저장소에 넣는 길 (design.md §9.3, REQ-CORE-012).
// 배치 모듈은 결과만 만들고 모델을 직접 바꾸지 않는다(design.md §1). 저장소 API만 부르며 model 코드를 import하지 않는다.
import type { Command, Store } from '../model/commands/types.js';
import { setOwn } from '../model/own-property.js';
import { defaultNow } from './budget.js';
import { buildLayoutInput } from './input.js';
import type { LayoutInput } from './input.js';
import { layoutPending } from './layout.js';
import type { LayoutResult, SchemaLayoutOptions } from './layout.js';

export interface AutoLayoutOutcome {
  /** 자동 위치를 넣은 테이블 ID (저장소 `setAutoPositions`가 돌려준 목록) */
  readonly applied: string[];
  /** 배치 결과. 위치 없는 테이블이 없어 배치하지 않았으면 null */
  readonly result: LayoutResult | null;
}

/**
 * 위치가 없는 테이블을 배치해 저장소의 자동 위치 경로(`setAutoPositions`)로 넣는다.
 * 변경 이벤트와 실행 취소 기록이 생기지 않는다(REQ-CORE-012). 위치가 있는 테이블은 건드리지 않고,
 * 새로 놓는 테이블은 그 테이블들 아래에 둔다. 전체 예산 시계는 입력 준비 시작부터 잰다.
 */
export function applyAutoLayout(
  store: Store,
  options: SchemaLayoutOptions = {},
): AutoLayoutOutcome {
  const now = options.now ?? defaultNow;
  const startedAt = options.startedAt ?? now();
  const schema = store.getSchema();
  const pending: number[] = [];
  const positions = new Float64Array(2 * schema.tables.length);
  schema.tables.forEach((table, i) => {
    positions[2 * i] = table.position?.x ?? NaN;
    positions[2 * i + 1] = table.position?.y ?? NaN;
    if (table.position === undefined) pending.push(i);
  });
  if (pending.length === 0) return { applied: [], result: null };
  const input = buildLayoutInput(schema, options);
  const result = layoutPending(input, pending, positions, { ...options, now, startedAt });
  const applied = store.setAutoPositions(
    pending.map((i) => ({
      tableId: input.ids[i] as string,
      x: result.positions[2 * i] as number,
      y: result.positions[2 * i + 1] as number,
    })),
  );
  return { applied, result };
}

/**
 * 사용자가 요청한 다시 배치를 명령 하나로 만든다. 저장소에 실행하면 변경 이벤트 하나, 실행 취소 한 단계가 된다.
 * `tables`를 주면 그 테이블만(선택 다시 배치), 없으면 모든 테이블의 위치를 바꾼다.
 */
export function relayoutCommand(
  input: Pick<LayoutInput, 'ids'>,
  positions: ArrayLike<number>,
  tables?: readonly number[],
): Command {
  const targets = tables ?? input.ids.map((_, i) => i);
  return {
    type: 'batch',
    commands: targets.map((i) => ({
      type: 'updateTable',
      tableId: input.ids[i] as string,
      set: { position: { x: positions[2 * i] as number, y: positions[2 * i + 1] as number } },
    })),
  };
}

/**
 * 영역 탭의 다시 배치 명령(SPEC-AREA-001 REQ-AREA-007, design.md §3.3): 결과를 그 영역의 탭 자리로 쓰는 updateSubjectArea 하나.
 * 바탕 자리와 다른 영역은 그대로다. `area`는 실행할 때의 영역(ID·소속·탭 자리)이며 소속이 아닌 테이블의 결과는 버린다
 */
export function areaRelayoutCommand(
  input: Pick<LayoutInput, 'ids'>,
  positions: ArrayLike<number>,
  tables: readonly number[],
  area: {
    readonly id: string;
    readonly tableIds: readonly string[];
    readonly positions?: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
  },
): Command {
  const members = new Set(area.tableIds);
  const next: Record<string, { x: number; y: number }> = { ...area.positions };
  for (const i of tables) {
    const id = input.ids[i] as string;
    // 자기 속성으로 쓴다(테이블 이름이 __proto__여도, SPEC-AREA-001 감사 F1)
    if (members.has(id))
      setOwn(next, id, { x: positions[2 * i] as number, y: positions[2 * i + 1] as number });
  }
  return { type: 'updateSubjectArea', subjectAreaId: area.id, set: { positions: next } };
}
