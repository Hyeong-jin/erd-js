import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import { manifest } from './support.js';

// AC-PLG-003 (SPEC-PLUGIN-001 REQ-PLG-003) · AC-PLG-023 폴더 모양. 빌드된 dist/를 읽는다(pnpm build 뒤)

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const core = `${dist}core.mjs`;

describe('AC-PLG-003 자기 완결 부분 파일', () => {
  it('dist/core.mjs를 esbuild 메타파일로 보면 import가 0개다', async () => {
    expect(existsSync(core), 'run pnpm build first').toBe(true);
    const result = await build({
      entryPoints: [core],
      bundle: true,
      write: false,
      metafile: true,
      format: 'esm',
      platform: 'neutral',
      logLevel: 'silent',
    });
    const inputs = result.metafile.inputs;
    expect(Object.keys(inputs)).toHaveLength(1);
    for (const input of Object.values(inputs)) expect(input.imports).toEqual([]);
  });

  it('글로 봐도 import( 0회, from \' 0회, from " 0회', () => {
    const text = readFileSync(core, 'utf8');
    expect(text.split('import(').length - 1).toBe(0);
    expect(text.split("from '").length - 1).toBe(0);
    expect(text.split('from "').length - 1).toBe(0);
    expect(text).not.toMatch(/^\s*import\s/m);
    expect(text).not.toMatch(/export\s*\*\s*from/);
  });

  // [MODIFY] SPEC-PLUGIN-002 REQ-PLG2-020·021(M5): web 부분 web.mjs가 더해져 폴더 파일과 parts에 web이 들어간다
  it('AC-PLG-023 플러그인 폴더에는 선언 파일과 core.mjs·web.mjs만 있고, parts에는 core·web이 있다', () => {
    expect(readdirSync(dist).sort()).toEqual(['core.mjs', 'erd-plugin.json', 'web.mjs']);
    const built = JSON.parse(readFileSync(`${dist}erd-plugin.json`, 'utf8')) as Record<
      string,
      unknown
    >;
    expect(built).toEqual(manifest);
    expect(built['parts']).toEqual({ core: 'core.mjs', web: 'web.mjs' });
  });
});
