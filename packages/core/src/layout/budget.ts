// 시간 예산 (design.md §9.1 확정값, §9.5 주입 방식).

/** 예산 이름. 단계 예산 셋(A 경로의 묶음별)과 배치 한 번 전체에 두는 예산 */
export type BudgetName = 'layer' | 'crossing' | 'coordinate' | 'total';

/** 단계 예산 이름 (A 경로) */
export type StageBudgetName = Exclude<BudgetName, 'total'>;

export interface LayoutBudgets {
  /** 층 배정(고리 끊기 포함) 단계 예산, ms */
  readonly layer: number;
  /** 교차 줄이기 단계 예산, ms */
  readonly crossing: number;
  /** 좌표 배정 단계 예산, ms */
  readonly coordinate: number;
  /** 전체 예산, ms. 입력 준비 시작부터 잰다 */
  readonly total: number;
  /** 여유, ms. 남은 전체 예산이 이 값 아래면 아직 배치하지 않은 묶음은 모두 격자 배치(C)로 간다 */
  readonly reserve: number;
}

/** design.md §9.1 확정값 (2026-11-06) */
export const DEFAULT_LAYOUT_BUDGETS: Readonly<LayoutBudgets> = Object.freeze({
  layer: 500,
  crossing: 1_000,
  coordinate: 500,
  total: 10_000,
  reserve: 1_000,
});

/** 기본값을 채우고 검사한다. 예산은 0 이상의 수(Infinity 허용)여야 한다. */
export function resolveBudgets(partial: Partial<LayoutBudgets> | undefined): LayoutBudgets {
  const budgets = { ...DEFAULT_LAYOUT_BUDGETS, ...partial };
  for (const [name, value] of Object.entries(budgets)) {
    if (typeof value !== 'number' || Number.isNaN(value) || value < 0) {
      throw new RangeError(`layout budget ${name} must be a number >= 0`);
    }
  }
  return budgets;
}

/** 단조 증가 시계(ms). 브라우저, Web Worker, Node 모두 전역 `performance`가 있다. */
declare const performance: { now(): number };

export const defaultNow = (): number => performance.now();
