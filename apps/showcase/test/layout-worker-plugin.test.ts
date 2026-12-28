import { describe, expect, it } from 'vitest';
import {
  LAYOUT_CLIENT_SUFFIX,
  LAYOUT_WORKER_URL,
  erdLayoutWorker,
  rewriteLayoutWorkerUrl,
} from '../vite-plugins/layout-worker';

const CLIENT_ID = `/repo${LAYOUT_CLIENT_SUFFIX}`;
const CLIENT_CODE = [
  'export function defaultLayoutWorkerFactory(win) {',
  '  return () => new win.Worker(new URL(\'./layout-worker.js\', import.meta.url), { type: "module" });',
  '}',
].join('\n');

describe('rewriteLayoutWorkerUrl (auto-layout worker in vite dev and build)', () => {
  it('leaves every module other than the core layout client alone', () => {
    expect(rewriteLayoutWorkerUrl(CLIENT_CODE, '/repo/packages/core/src/render/renderer.ts')).toBe(
      null,
    );
    expect(rewriteLayoutWorkerUrl(CLIENT_CODE, '/repo/apps/showcase/src/main.ts')).toBe(null);
  });

  it('points the worker URL at the bundled worker entry instead of the missing layout-worker.js', () => {
    const out = rewriteLayoutWorkerUrl(CLIENT_CODE, CLIENT_ID);
    expect(out).not.toBe(null);
    expect(out).not.toContain(LAYOUT_WORKER_URL);
    expect(out).toContain("from './layout-worker-entry.ts?worker&url'");
    expect(out).toContain('new URL(__erdLayoutWorkerUrl, import.meta.url)');
    // 나머지 코드는 그대로다
    expect(out).toContain('{ type: "module" }');
  });

  it('matches Windows paths and ids with a query string', () => {
    const windowsId = 'C:\\repo\\packages\\core\\src\\render\\layout-client.ts?v=1';
    expect(rewriteLayoutWorkerUrl(CLIENT_CODE, windowsId)).toContain('__erdLayoutWorkerUrl');
  });

  it('fails the build when core no longer contains the expected worker URL', () => {
    expect(() => rewriteLayoutWorkerUrl('export const x = 1;', CLIENT_ID)).toThrow(
      /layout-worker\.js/,
    );
  });

  it('is a pre-order plugin that stays out of vitest runs', () => {
    const plugin = erdLayoutWorker();
    expect(plugin.enforce).toBe('pre');
    const apply = plugin.apply as (config: object, env: { mode: string }) => boolean;
    expect(apply({}, { mode: 'test' })).toBe(false);
    expect(apply({}, { mode: 'development' })).toBe(true);
    expect(apply({}, { mode: 'production' })).toBe(true);
  });

  it('returns transformed code only for the layout client', () => {
    const plugin = erdLayoutWorker();
    const transform = plugin.transform as (
      code: string,
      id: string,
    ) => { code: string; map: null } | null;
    expect(transform(CLIENT_CODE, '/repo/apps/showcase/src/main.ts')).toBe(null);
    expect(transform(CLIENT_CODE, CLIENT_ID)?.code).toContain('__erdLayoutWorkerUrl');
  });
});
