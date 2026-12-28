// 플러그인 점검 실행(SPEC-PLUGIN-001 REQ-PLG-010, design.md §7, §6.1 점검 행).
// 편집기 없이 스키마 하나로 돈다. 실패한 플러그인은 그 실행의 결과만 버리고 실패 목록에 남긴다. 떼지 않고 다음 런타임에서도 건너뛰지 않는다.
import type { Command } from '../model/commands/types.js';
import { compareIds, type PluginFailureReason } from './data.js';
import { isPlainObject } from './manifest.js';
import type { SchemaSnapshot } from './snapshot.js';

/** 점검 결과 하나. `code`는 `<플러그인 id>:<이름>` 꼴이다 */
export interface PluginFinding {
  readonly code: string;
  readonly severity: 'error' | 'warning' | 'info';
  readonly target?: { readonly kind: 'table' | 'column' | 'relationship'; readonly id: string };
  readonly message: string;
  readonly fix?: { readonly label: string; readonly commands: readonly Command[] };
}

/** 점검을 기여한 플러그인 하나: id, 점검 함수, 점검 함수에 넘길 context */
export interface PluginCheckEntry<C = unknown> {
  readonly pluginId: string;
  readonly check: (schema: SchemaSnapshot, context: C) => readonly PluginFinding[];
  readonly context: C;
}

/** 실패한 점검 하나 */
export interface PluginCheckFailure {
  readonly pluginId: string;
  readonly reason: PluginFailureReason;
}

/** 점검 실행 옵션 */
export interface PluginCheckOptions {
  /** 플러그인마다 한 번 실행의 시간 한도(ms). 기본 500 */
  readonly timeLimitMs?: number | undefined;
  /** 시계(ms). 기본 `performance.now`(없으면 `Date.now`) */
  readonly now?: (() => number) | undefined;
}

/** 점검 실행 결과: 통과한 플러그인의 결과(플러그인 id 차례)와 실패 목록 */
export interface PluginCheckRun {
  readonly findings: PluginFinding[];
  readonly failures: PluginCheckFailure[];
}

// @MX:NOTE: [AUTO] 점검 시간 한도 500 ms(plan.md §I) — 끝난 뒤 판정이다. 무한 반복·긴 동기 작업을 멈추게 하지는 못하고 결과만 버린다(plan.md R8, design.md §6.1)
/** 점검 시간 한도 기본값(ms) */
export const CHECK_TIME_LIMIT_MS = 500;

/**
 * 브라우저·Web Worker·Node(16+)의 단조 시계. 모듈 최상위에서 읽지 않는다(REQ-CORE-024).
 * layout/budget.ts defaultNow를 쓰지 않는 것은 배치 모듈을 이 청크에 끌어오지 않으려는 것이다
 */
declare const performance: { now(): number } | undefined;
const defaultNow = (): number =>
  typeof performance === 'undefined' ? Date.now() : performance.now();

/** 결과 배열의 모든 항목이 객체이고 `code`가 `<id>:`로 시작하는가 */
function prefixed(findings: unknown, pluginId: string): findings is PluginFinding[] {
  return (
    Array.isArray(findings) &&
    findings.every(
      (f) =>
        isPlainObject(f) && typeof f['code'] === 'string' && f['code'].startsWith(`${pluginId}:`),
    )
  );
}

/**
 * 점검을 플러그인 id 차례(UTF-16 코드 단위)로 돌린다. 던지면 `check-threw`, 한도를 넘으면 `check-timeout`,
 * 결과가 배열이 아니거나 접두어가 틀린 항목이 하나라도 있으면 `check-code`로 그 플러그인의 그 실행 결과를 모두 버린다
 */
export function runPluginChecks<C>(
  schema: SchemaSnapshot,
  entries: readonly PluginCheckEntry<C>[],
  options: PluginCheckOptions = {},
): PluginCheckRun {
  const limit = options.timeLimitMs ?? CHECK_TIME_LIMIT_MS;
  const now = options.now ?? defaultNow;
  const findings: PluginFinding[] = [];
  const failures: PluginCheckFailure[] = [];
  const failed = (pluginId: string, code: PluginFailureReason['code'], message: string): void => {
    failures.push({ pluginId, reason: { code, message } });
  };
  for (const entry of [...entries].sort((a, b) => compareIds(a.pluginId, b.pluginId))) {
    const { pluginId } = entry;
    const start = now();
    let result: unknown;
    try {
      result = entry.check(schema, entry.context);
    } catch (error) {
      failed(
        pluginId,
        'check-threw',
        `check threw: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }
    const elapsed = now() - start;
    if (elapsed > limit) {
      failed(
        pluginId,
        'check-timeout',
        `check took ${Math.round(elapsed)} ms, over the ${limit} ms limit`,
      );
    } else if (!prefixed(result, pluginId)) {
      failed(
        pluginId,
        'check-code',
        `check must return findings whose code starts with "${pluginId}:"`,
      );
    } else {
      findings.push(...result);
    }
  }
  return { findings, failures };
}
