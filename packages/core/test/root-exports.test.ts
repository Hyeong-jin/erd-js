import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
// 루트가 다시 내보내는 /layout 타입 16개. 하나라도 빠지면 타입 검사가 실패한다 (SPEC-LAYOUT-001 AC-LAY-013).
import type {
  AutoLayoutOutcome,
  BudgetName,
  ComponentRecord,
  LayoutBudgets,
  LayoutInput,
  LayoutInputOptions,
  LayoutOptions,
  LayoutPath,
  LayoutReason,
  LayoutResult,
  LayoutTimings,
  SchemaLayoutOptions,
  StageBudgetName,
  StageTimes,
  TableSize,
  TableSizeProvider,
} from '../src/index.js';

// 타입 이름을 값 자리에서 한 번씩 써서, 쓰지 않는 import로 지워지지 않게 한다.
type RootLayoutTypes = [
  AutoLayoutOutcome,
  BudgetName,
  ComponentRecord,
  LayoutBudgets,
  LayoutInput,
  LayoutInputOptions,
  LayoutOptions,
  LayoutPath,
  LayoutReason,
  LayoutResult,
  LayoutTimings,
  SchemaLayoutOptions,
  StageBudgetName,
  StageTimes,
  TableSize,
  TableSizeProvider,
];

// 기준 커밋(9582454)의 루트 값 내보내기 이름. 루트 공개 API를 고정한다 (REQ-LAY-013).
const baseline = JSON.parse(
  readFileSync(new URL('./fixtures/root-exports.json', import.meta.url), 'utf8'),
) as string[];

describe('루트 진입점 내보내기 목록 (AC-LAY-013)', () => {
  it('루트 값 내보내기 이름은 기준 커밋 목록과 같다', async () => {
    const mod: Record<string, unknown> = await import('../src/index.js');
    expect(Object.keys(mod).sort()).toEqual(baseline);
  });

  it('새 /layout 함수(layoutDocument, patchErdPositions)는 루트에 없고 /layout에 있다', async () => {
    const root: Record<string, unknown> = await import('../src/index.js');
    const layout: Record<string, unknown> = await import('../src/layout/index.js');
    for (const name of ['layoutDocument', 'patchErdPositions']) {
      expect(root[name], name).toBeUndefined();
      expect(typeof layout[name], name).toBe('function');
    }
  });

  it('루트 /layout 타입 16개를 가져올 수 있다', () => {
    const count: RootLayoutTypes['length'] = 16;
    expect(count).toBe(16);
  });
});
