import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

// AC-PLG2-021 자기 완결(SPEC-PLUGIN-002 design.md §9, SPEC-PLUGIN-001 AC-PLG-003의 방법). 빌드된 dist/web.mjs를 읽는다(pnpm build 뒤).
// 소스 src/web.ts도 타입만 import한다: 묶으면 입력 파일이 web.ts 하나다(core·도메인 core 모듈 코드를 묶지 않음, 연산은 context.exports로만)

const webDist = fileURLToPath(new URL('../dist/web.mjs', import.meta.url));
const webSrc = fileURLToPath(new URL('../src/web.ts', import.meta.url));

const metafileOf = async (entry: string) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      metafile: true,
      format: 'esm',
      platform: 'neutral',
      logLevel: 'silent',
    })
  ).metafile;

describe('AC-PLG2-021 web.mjs 자기 완결', () => {
  it('dist/web.mjs를 esbuild 메타파일로 보면 import가 0개다', async () => {
    expect(existsSync(webDist), 'run pnpm build first').toBe(true);
    const { inputs } = await metafileOf(webDist);
    expect(Object.keys(inputs)).toHaveLength(1);
    for (const input of Object.values(inputs)) expect(input.imports).toEqual([]);
  });

  it('글로 봐도 import( 0회, from 0회', () => {
    const text = readFileSync(webDist, 'utf8');
    expect(text.split('import(').length - 1).toBe(0);
    expect(text.split("from '").length - 1).toBe(0);
    expect(text.split('from "').length - 1).toBe(0);
    expect(text).not.toMatch(/^\s*import\s/m);
  });

  it('src/web.ts를 묶으면 입력 파일이 web.ts 하나다(core·도메인 core 코드 import 0)', async () => {
    const { inputs } = await metafileOf(webSrc);
    expect(Object.keys(inputs).map((p) => p.split('/').pop())).toEqual(['web.ts']);
    const source = readFileSync(webSrc, 'utf8');
    expect(source.match(/^import (?!type ).*$/gm) ?? []).toEqual([]);
  });

  it('dist/web.mjs는 core.mjs의 연산 코드를 담지 않는다(도메인 id 만들기·명령 합치기 없음)', () => {
    const text = readFileSync(webDist, 'utf8');
    expect(text).not.toContain('randomUUID');
    expect(text).not.toContain('commands(');
  });
});
