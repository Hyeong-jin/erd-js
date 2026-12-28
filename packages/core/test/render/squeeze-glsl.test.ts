// 배포 빌드의 셰이더 줄이기(scripts/squeeze-glsl.ts): 낱말의 차례는 그대로이고 빈칸·줄바꿈·주석만 빠진다
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SHADER_SOURCES, squeezeGlsl } from '../../scripts/squeeze-glsl.js';

const render = fileURLToPath(new URL('../../src/render/', import.meta.url));
const files = [
  ...readdirSync(render),
  ...readdirSync(`${render}pipelines`).map((f) => `pipelines/${f}`),
]
  .map((f) => render + f)
  .filter((f) => f.endsWith('.ts'));
const templates = (source: string): string[] => source.match(/`[^`]*`/g) ?? [];
/** 낱말과 기호의 차례. `--`·`++`는 한 기호로 읽어 `- -`와 가른다 */
const tokens = (text: string): string[] =>
  text.replace(/\/\/.*$/gm, '').match(/--|\+\+|[\w.#$]+|[^\s\w]/g) ?? [];

describe('셰이더 줄이기', () => {
  it('모든 셰이더 소스에서 낱말의 차례가 그대로이고 길이는 줄어든다', () => {
    const shaders = files.filter((f) => SHADER_SOURCES.test(f));
    expect(shaders.length).toBeGreaterThan(10);
    for (const file of shaders) {
      const source = readFileSync(file, 'utf8');
      const out = squeezeGlsl(source);
      expect(templates(out).map(tokens), file).toEqual(templates(source).map(tokens));
      expect(out.length).toBeLessThanOrEqual(source.length);
    }
  });

  it('GLSL 정점·조각 셰이더가 든 파일은 모두 줄이는 대상이다', () => {
    for (const file of files) {
      if (
        /gl_Position|precision (?:mediump|highp)/.test(templates(readFileSync(file, 'utf8')).join())
      )
        expect(SHADER_SOURCES.test(file), file).toBe(true);
    }
  });

  it('부호가 붙은 값과 # 줄은 붙여 쓰지 않고, 셰이더가 아닌 문자열은 건드리지 않는다', () => {
    const shader = '`#version 300 es\nfloat a = b - -c; // 설명\n  a = b - ${n};\n`';
    expect(squeezeGlsl(shader)).toBe('`#version 300 es\nfloat a=b - -c;a=b - ${n};`');
    const text = '`첫 줄 = 값;\n  둘째 줄`';
    expect(squeezeGlsl(text)).toBe(text);
  });
});
