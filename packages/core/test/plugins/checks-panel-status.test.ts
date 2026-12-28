// @vitest-environment happy-dom
// AC-PLG2-017·019 (SPEC-PLUGIN-002 REQ-PLG2-017·019, design.md §7.1): 점검 패널 머리의 상태 줄.
// 폴더에서 실은 플러그인마다 "검토 안 됨: <id>" 한 줄(코드 등록은 없음), 싣기 실패마다 "<id> 싣기 실패(<code>)" 한 줄,
// 안전 모드면 "안전 모드: 플러그인을 싣지 않았습니다(N개 건너뜀)". 점검 기여가 없어도 이 중 하나가 있으면 패널이 생긴다.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { createPluginRuntime, type PluginRuntimeOptions } from '../../src/plugins/index.js';
import { mountKit, type Kit } from '../ui/kit.js';
import { manifestOf } from './runtime-support.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

// happy-dom 환경에서는 import.meta.url이 file: 주소가 아니다. 시험은 packages/core에서 돈다
const fixture = (name: string): string => resolve(`test/plugins/fixtures/${name}`);
const host = {
  readText: (path: string) => readFile(path, 'utf8'),
  importModule: (path: string): Promise<unknown> => import(pathToFileURL(path).href),
};

async function statusLines(options: Omit<PluginRuntimeOptions, 'web' | 'host'>) {
  const k = mountKit();
  kits.push(k);
  const runtime = await createPluginRuntime({ ...options, web: true, host });
  runtime.attach(k.editor);
  await k.frame();
  const panel = k.root.querySelector('[data-erd-plugin-panel="/erd:checks"]');
  const lines = [...(panel?.querySelectorAll('[data-erd-checks-status] p') ?? [])].map(
    (p) => p.textContent,
  );
  return { runtime, panel, lines };
}

describe('점검 패널 상태 줄 — AC-PLG2-017', () => {
  it('코드 등록 성공·폴더 성공·기여가 던짐: 검토 안 됨 1줄(폴더), 싣기 실패 1줄, loaded() 둘', async () => {
    const { runtime, panel, lines } = await statusLines({
      plugins: [
        { manifest: manifestOf('code.ok', ['data']), module: { contribute: () => ({}) } },
        { folder: fixture('local-ok') },
        {
          manifest: manifestOf('code.throws', ['data']),
          module: {
            contribute: () => {
              throw new Error('boom');
            },
          },
        },
      ],
    });
    expect(panel).not.toBeNull();
    expect(lines.filter((l) => l?.startsWith('검토 안 됨'))).toEqual(['검토 안 됨: local-ok']);
    expect(lines.filter((l) => l?.includes('싣기 실패'))).toEqual([
      'code.throws 싣기 실패(contribute-threw)',
    ]);
    expect(lines).not.toContain('검토 안 됨: code.ok');
    expect(runtime.loaded().map((p) => [p.id, p.source, p.reviewed])).toEqual([
      ['code.ok', 'code', false],
      ['local-ok', 'local', false],
    ]);
  });
});

describe('안전 모드 상태 줄 — AC-PLG2-019', () => {
  it('폴더 플러그인 둘 + safeMode: "안전 모드: 플러그인을 싣지 않았습니다(2개 건너뜀)", 실패 줄 없음', async () => {
    const { panel, lines } = await statusLines({
      plugins: [{ folder: fixture('safe-a') }, { folder: fixture('safe-b') }],
      safeMode: true,
    });
    expect(panel).not.toBeNull();
    expect(lines).toEqual(['안전 모드: 플러그인을 싣지 않았습니다(2개 건너뜀)']);
  });
});
