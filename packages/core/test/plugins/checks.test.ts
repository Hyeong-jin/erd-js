// AC-PLG-010(REQ-PLG-010): 편집기 없이 도는 구조화 점검. 실패한 플러그인 하나가 다른 결과를 막지 않는다(design.md §7).
import { describe, expect, it } from 'vitest';
import type { Schema } from '../../src/model/index.js';
import { runPluginChecks } from '../../src/plugins/checks.js';
import type { PluginCheckEntry } from '../../src/plugins/checks.js';
import { column, schema, table } from '../commands/fixtures.js';

const s: Schema = schema([table('t', [column('t', 'id', 'INT')])]);

/** 걸린 시간 동안 바쁘게 기다린다 */
function busy(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // 일부러 비움
  }
}

const ctx = { marker: 'ctx' };

const four: PluginCheckEntry[] = [
  {
    pluginId: 'ok',
    context: ctx,
    check: (schemaArg, context) => {
      expect(schemaArg).toBe(s);
      expect(context).toBe(ctx);
      return [
        {
          code: 'ok:one',
          severity: 'warning',
          message: 'first',
          target: { kind: 'table', id: 't' },
        },
        { code: 'ok:two', severity: 'info', message: 'second' },
      ];
    },
  },
  {
    pluginId: 'thrower',
    context: ctx,
    check: () => {
      throw new Error('boom');
    },
  },
  {
    pluginId: 'bad-code',
    context: ctx,
    check: () => [
      { code: 'bad-code:fine', severity: 'error', message: 'fine' },
      { code: 'nocolon', severity: 'error', message: 'wrong' },
    ],
  },
  {
    pluginId: 'slow',
    context: ctx,
    check: () => {
      busy(600);
      return [{ code: 'slow:late', severity: 'info', message: 'late' }];
    },
  },
];

describe('AC-PLG-010 구조화 점검', () => {
  it('기본 한도(500 ms): 정상 플러그인 결과 2개만, 실패 셋은 이유 코드와 함께', () => {
    const result = runPluginChecks(s, four);
    expect(result.findings.map((f) => f.code)).toEqual(['ok:one', 'ok:two']);
    for (const finding of result.findings) expect(finding.code.startsWith('ok:')).toBe(true);
    expect(result.failures.map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['bad-code', 'check-code'],
      ['slow', 'check-timeout'],
      ['thrower', 'check-threw'],
    ]);
    expect(result.failures.find((f) => f.pluginId === 'thrower')?.reason.message).toContain('boom');
  });

  it('한도를 1,000 ms로 주면 넷째 결과도 나온다', () => {
    const result = runPluginChecks(s, four, { timeLimitMs: 1_000 });
    expect(result.findings.map((f) => f.code)).toEqual(['ok:one', 'ok:two', 'slow:late']);
    expect(result.failures.map((f) => f.pluginId)).toEqual(['bad-code', 'thrower']);
  });

  it('플러그인 id 차례(코드 단위)로 부르고 결과도 그 차례다', () => {
    const order: string[] = [];
    const entry = (id: string): PluginCheckEntry => ({
      pluginId: id,
      context: ctx,
      check: () => {
        order.push(id);
        return [{ code: `${id}:x`, severity: 'info', message: id }];
      },
    });
    const result = runPluginChecks(s, [entry('b'), entry('B'), entry('a')]);
    expect(order).toEqual(['B', 'a', 'b']);
    expect(result.findings.map((f) => f.code)).toEqual(['B:x', 'a:x', 'b:x']);
  });

  it('결과 0개면 빈 배열, 실패 0', () => {
    expect(runPluginChecks(s, [])).toEqual({ findings: [], failures: [] });
    expect(runPluginChecks(s, [{ pluginId: 'e', context: ctx, check: () => [] }])).toEqual({
      findings: [],
      failures: [],
    });
  });

  it('배열이 아니거나 모양이 틀린 결과는 check-code', () => {
    const bad: PluginCheckEntry[] = [
      { pluginId: 'n', context: ctx, check: () => null as unknown as [] },
      { pluginId: 'o', context: ctx, check: () => [null] as unknown as [] },
      { pluginId: 'p', context: ctx, check: () => [{ code: 1 }] as unknown as [] },
    ];
    expect(runPluginChecks(s, bad).failures.map((f) => f.reason.code)).toEqual([
      'check-code',
      'check-code',
      'check-code',
    ]);
  });

  it('시계를 주입할 수 있다(경계: 한도와 같으면 통과, 넘으면 버림)', () => {
    let t = 0;
    const timed = (id: string, ms: number): PluginCheckEntry => ({
      pluginId: id,
      context: ctx,
      check: () => {
        t += ms;
        return [{ code: `${id}:x`, severity: 'info', message: id }];
      },
    });
    const result = runPluginChecks(s, [timed('eq', 100), timed('over', 101)], {
      timeLimitMs: 100,
      now: () => t,
    });
    expect(result.findings.map((f) => f.code)).toEqual(['eq:x']);
    expect(result.failures).toMatchObject([
      { pluginId: 'over', reason: { code: 'check-timeout' } },
    ]);
  });

  it('던진 값이 Error가 아니어도 글로 남긴다', () => {
    const result = runPluginChecks(s, [
      {
        pluginId: 'z',
        context: ctx,
        check: () => {
          throw 'plain';
        },
      },
    ]);
    expect(result.failures[0]?.reason).toMatchObject({ code: 'check-threw' });
    expect(result.failures[0]?.reason.message).toContain('plain');
  });
});
