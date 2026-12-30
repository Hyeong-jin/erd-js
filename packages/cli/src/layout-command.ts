// erd layout 명령(SPEC-LAYOUT-001 design.md §8.1, REQ-LAY-015~021, plan.md §I).
// 흐름: 인자 읽기 → 파일 읽기 → 진단(오류 하나라도 있으면 거절) → 스키마 읽기 → layoutDocument(무제한 예산)
// → 출력 글(.erd는 자리 줄만 고침, json·yaml은 어댑터 직렬화) → 표준 출력 또는 --write.
// 종료 코드: 0 배치함(바뀐 것 없음 포함), 2 오류 있는 파일, 3 사용법·읽기·쓰기 실패. 1(경고)은 쓰지 않는다.
import {
  foldedAs,
  headlessTextMeasure,
  layoutDocument,
  overlappingTables,
  patchErdPositions,
  resolveOverlaps,
  sizeViewOf,
} from '@erd-js/core/layout';
import type { LayoutBudgets } from '@erd-js/core/layout';
import { erdAdapter, jsonAdapter, loadSchema } from '@erd-js/core/model';
import type { FormatAdapter, Position, Schema, SubjectArea, Table } from '@erd-js/core/model';
import { yamlAdapter } from '@erd-js/core/yaml';
import { HelpRequest, ioFailure, parseCommandArgs, UsageError } from './args.js';
import { inspectText } from './read.js';
import type { Format } from './read.js';
import { escapeControl } from './render-text.js';
import { obstaclesOf, ownPosition, tableSize, tabObjects, tabPosition } from './tabs.js';

export const LAYOUT_USAGE =
  'erd layout [--all | --fix-overlaps] [--write] [--format erd|json|yaml] <file>';

// @MX:NOTE: [AUTO] 무제한 예산(design.md §8.1 5단계, REQ-LAY-020). 시계와 기계 속도에 따라 대체 경로(격자)로 가면
// 같은 파일이 실행마다 다른 자리를 얻는다. CLI는 한 번 쓰고 끝나는 작업이라 시간 예산 대신 결정성을 고른다.
export const LAYOUT_UNLIMITED_BUDGETS: Readonly<LayoutBudgets> = Object.freeze({
  layer: Infinity,
  crossing: Infinity,
  coordinate: Infinity,
  total: Infinity,
  reserve: Infinity,
});

const ADAPTERS: Readonly<Record<Format, FormatAdapter>> = {
  erd: erdAdapter,
  json: jsonAdapter,
  yaml: yamlAdapter,
};

export interface LayoutIo {
  stdout(text: string): void;
  stderr(text: string): void;
  writeFile?(path: string, text: string): void;
}

/** 파일 읽기 결과. 실패 문장은 `erd check`와 같은 함수가 만든다(plan.md §I) */
export type ReadOutcome =
  | { readonly ok: true; readonly text: string; readonly format: Format }
  | { readonly ok: false; readonly error: string };

export interface LayoutDeps {
  /** 파일 하나를 읽고 형식을 정한다(run.ts, erd check와 같은 문구) */
  read(file: string, forced: Format | null): ReadOutcome;
  /** --help: 도움말을 쓰고 종료 코드를 돌려준다 */
  help(): number;
}

interface LayoutOptions {
  readonly all: boolean;
  readonly fixOverlaps: boolean;
  readonly write: boolean;
  readonly format: Format | null;
  readonly file: string;
}

function parseLayout(args: readonly string[]): LayoutOptions {
  const { flags, format, positionals } = parseCommandArgs(args, ['all', 'fix-overlaps', 'write']);
  // 자리 없는 표를 놓는 --all과 겹친 표만 옮기는 --fix-overlaps는 함께 쓰지 않는다(D12)
  if (flags.has('all') && flags.has('fix-overlaps')) {
    throw new UsageError('--all and --fix-overlaps cannot be used together');
  }
  if (positionals.length === 0) throw new UsageError('layout needs one file');
  if (positionals.length > 1) {
    throw new UsageError(`layout takes one file, got ${positionals.length}`);
  }
  return {
    all: flags.has('all'),
    fixOverlaps: flags.has('fix-overlaps'),
    write: flags.has('write'),
    format,
    file: positionals[0] as string,
  };
}

const samePosition = (a: Position | undefined, b: Position | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y);

/** 바탕 자리나 영역 탭 자리가 하나라도 달라졌는가(design.md §5.3: 바뀐 것이 없으면 입력 그대로) */
function positionsChanged(before: Schema, after: Schema): boolean {
  if (before.tables.some((t, i) => !samePosition(t.position, after.tables[i]?.position))) {
    return true;
  }
  return before.subjectAreas.some((area, i) => {
    const next = after.subjectAreas[i];
    if (next === undefined) return true;
    return area.tableIds.some(
      (id) => !samePosition(ownPosition(area.positions, id), ownPosition(next.positions, id)),
    );
  });
}

/** 겹침 풀기 결과: 새 스키마와 옮긴 바탕 자리·영역 자리 수 */
interface FixOutcome {
  readonly schema: Schema;
  readonly movedTables: number;
  readonly movedAreaPositions: number;
}

// @MX:NOTE: [AUTO] erd layout --fix-overlaps(SPEC-LAYOUT-001 REQ-LAY-031, design.md §13.2). 탭마다(전체 탭, 그다음 영역을 모델 차례로)
// erd check 겹침 판정과 같은 사각형(tabs.ts: 공유 표 크기 모듈 + 물건 사각형·층 규칙)으로 겹친 표를 골라 빼내기로 옮긴다. 자리 없는 표는 그대로 둔다.
// 접힌 그룹 소속은 검사와 같이 건너뛰고(제목 상자 NaN), 그룹 번호는 schema.groups 차례다. 전체 탭이 옮긴 바탕 자리는 그 표의 탭 자리가
// 없는 영역에도 보이므로 영역 탭은 앞 탭 결과 위에서 푼다. 영역 탭에서 옮긴 표는 그 영역의 탭 자리(@apos)로만 쓴다
function fixOverlapsDocument(schema: Schema): FixOutcome {
  const view = sizeViewOf(schema);
  const groupIndex = new Map(schema.groups.map((g, i) => [g.id, i]));
  const groupTitle = new Float64Array(schema.groups.length * 4).fill(Number.NaN);
  let tables: Table[] = schema.tables.map((t) => ({ ...t }));
  let areas: SubjectArea[] = schema.subjectAreas.map((a) => ({ ...a }));
  let movedTables = 0;
  let movedAreaPositions = 0;
  // 탭 k: 0은 전체 탭, k ≥ 1은 영역 k-1(앞 탭 결과를 반영한 사본)
  for (let k = 0; k <= schema.subjectAreas.length; k++) {
    const area = k === 0 ? undefined : (areas[k - 1] as SubjectArea);
    const members = area ? new Set(area.tableIds) : null;
    const inTab = tables
      .filter((t) => members === null || members.has(t.id))
      .map((t) => foldedAs('table', t, area));
    const groupCollapsed = Uint8Array.from(schema.groups, (g) =>
      foldedAs('group', g, area).collapsed === true ? 1 : 0,
    );
    if (inTab.length === 0) continue;
    const n = inTab.length;
    const positions = new Float64Array(2 * n);
    const width = new Float64Array(n);
    const height = new Float64Array(n);
    const group = new Int32Array(n);
    inTab.forEach((t, i) => {
      const p = tabPosition(t, area);
      positions[2 * i] = p?.x ?? Number.NaN;
      positions[2 * i + 1] = p?.y ?? Number.NaN;
      const size = tableSize(t, view);
      width[i] = size.width;
      height[i] = size.height;
      group[i] = t.groupId === undefined ? -1 : (groupIndex.get(t.groupId) ?? -1);
    });
    const context = { ...obstaclesOf(tabObjects(schema, area)), groupCollapsed, groupTitle };
    const movable = overlappingTables(positions, width, height, group, context);
    if (!movable.some((m) => m === 1)) continue;
    const result = resolveOverlaps({
      positions,
      width,
      height,
      group,
      movable,
      mode: 'extract',
      ...context,
    }).positions;
    const moved = new Map<string, Position>();
    inTab.forEach((t, i) => {
      const x = result[2 * i] as number;
      const y = result[2 * i + 1] as number;
      if (Number.isFinite(x) && (x !== positions[2 * i] || y !== positions[2 * i + 1])) {
        moved.set(t.id, { x, y });
      }
    });
    if (moved.size === 0) continue;
    if (area === undefined) {
      tables = tables.map((t) => {
        const p = moved.get(t.id);
        return p ? { ...t, position: p } : t;
      });
      movedTables += moved.size;
    } else {
      areas = areas.map((a, i) =>
        i === k - 1 ? { ...a, positions: { ...a.positions, ...Object.fromEntries(moved) } } : a,
      );
      movedAreaPositions += moved.size;
    }
  }
  return { schema: { ...schema, tables, subjectAreas: areas }, movedTables, movedAreaPositions };
}

/** `erd layout <args>`를 처리하고 종료 코드를 돌려준다. 예외를 던지지 않는다 */
export function runLayout(args: readonly string[], io: LayoutIo, deps: LayoutDeps): number {
  // 1. 인자
  let options: LayoutOptions;
  try {
    options = parseLayout(args);
  } catch (error) {
    if (error instanceof HelpRequest) return deps.help();
    io.stderr(`erd: ${escapeControl((error as Error).message)} (usage: ${LAYOUT_USAGE})\n`);
    return 3;
  }
  const { file } = options;
  const shown = escapeControl(file);

  // 2. 읽기
  const input = deps.read(file, options.format);
  if (!input.ok) {
    io.stderr(`erd: ${input.error}\n`);
    return 3;
  }
  const { text, format } = input;

  // 3. 진단: 오류가 있는 파일은 배치하지 않는다(D2, REQ-LAY-018)
  const errors = inspectText(text, format).entries.filter(
    (e) => e.diagnostic.severity === 'error',
  ).length;
  if (errors > 0) {
    io.stderr(`erd: ${shown} has ${errors} error(s); run erd check ${shown} first\n`);
    return 2;
  }

  // 4~6. 스키마 → 배치 → 출력 글
  const adapter = ADAPTERS[format];
  const schema = loadSchema(text, adapter).schema;
  if (options.fixOverlaps) {
    const fixed = fixOverlapsDocument(schema);
    const moved = fixed.movedTables + fixed.movedAreaPositions > 0;
    const output = !moved
      ? text
      : format === 'erd'
        ? patchErdPositions(text, fixed.schema)
        : adapter.serialize(fixed.schema);
    const tally = `${fixed.movedTables} tables and ${fixed.movedAreaPositions} area positions`;
    if (!options.write) {
      io.stdout(output);
      io.stderr(moved ? `erd: moved ${tally} in ${shown}\n` : `erd: no overlaps in ${shown}\n`);
      return 0;
    }
    return writeResult(
      io,
      file,
      moved ? output : null,
      `${fixed.movedTables} tables, ${fixed.movedAreaPositions} area positions moved`,
    );
  }
  const placed = layoutDocument(schema, {
    scope: options.all ? 'all' : 'pending',
    budgets: LAYOUT_UNLIMITED_BUDGETS,
    // erd check 겹침 사각형과 같은 글자 폭(SPEC-LAYOUT-001 REQ-LAY-025·026)
    measure: headlessTextMeasure,
  });
  const changed = positionsChanged(schema, placed.schema);
  const output = !changed
    ? text
    : format === 'erd'
      ? patchErdPositions(text, placed.schema)
      : adapter.serialize(placed.schema);
  const counts = `${placed.placedTables} tables, ${placed.placedAreaPositions} area positions`;

  // 7. 출력
  if (!options.write) {
    io.stdout(output);
    io.stderr(
      changed
        ? `erd: placed ${placed.placedTables} tables and ${placed.placedAreaPositions} area positions in ${shown}\n`
        : `erd: no positions to add in ${shown}\n`,
    );
    return 0;
  }
  return writeResult(io, file, changed ? output : null, counts);
}

/** --write 마무리(배치·겹침 풀기 공통): 바뀐 글이 없으면 unchanged, 있으면 쓰고 요약 줄. 쓰기 실패는 종료 3 */
function writeResult(io: LayoutIo, file: string, output: string | null, counts: string): number {
  const shown = escapeControl(file);
  if (output === null) {
    io.stdout(`erd: ${shown} unchanged\n`);
    return 0;
  }
  try {
    if (io.writeFile === undefined) throw new Error('writing is not available');
    io.writeFile(file, output);
  } catch (error) {
    io.stderr(`erd: ${ioFailure('write', file, error)}\n`);
    return 3;
  }
  io.stdout(`erd: wrote ${shown} (${counts})\n`);
  return 0;
}
