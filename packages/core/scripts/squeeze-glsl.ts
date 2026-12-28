// 셰이더 문자열(GLSL)에서 뜻 없는 빈칸·줄바꿈·주석을 빌드할 때 뺀다. 번들러는 문자열 안을 줄이지 않아 들여쓰기까지 그대로 실린다.
// 배포 빌드(tsup.config.ts)와 브라우저 시험 페이지(e2e/support/site.ts)가 같은 변환을 쓴다: 시험이 배포하는 셰이더를 그대로 돌린다
import { readFile } from 'node:fs/promises';
import type { Plugin } from 'esbuild';

/** 여러 줄이고 GLSL 낱말이 든 템플릿 문자열 */
const isShader = (text: string): boolean =>
  text.includes('\n') && /\b(?:vec[234]|float|uniform|precision)\b/.test(text);

// @MX:WARN: [AUTO] `+`와 `-` 둘레의 빈칸은 빼지 않는다. 줄바꿈은 `;` `{` `}` `,` 뒤에서만 뺀다
// @MX:REASON: `a - -b`가 `a--b`(감소 연산)로 바뀐다. `${값}`이 음수일 때도 같다. `#version`·`#define` 줄은 줄바꿈으로 끝나야 한다
const squeeze = (text: string): string =>
  text
    .replace(/\/\/.*$/gm, '')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/ *([*/=<>,;(){}?:&|]) */g, '$1')
    .replace(/([;{},])\n+/g, '$1');

/** 소스 글에서 셰이더 템플릿 문자열만 줄인다 */
export const squeezeGlsl = (source: string): string =>
  source.replace(/`[^`]*`/g, (text) => (isShader(text) ? squeeze(text) : text));

/** 셰이더 문자열이 든 소스(파이프라인과 공용 GLSL 조각) */
export const SHADER_SOURCES =
  /[\\/]src[\\/]render[\\/](?:pipelines[\\/][^\\/]+|gl-program|line-rule|dash-pattern)\.ts$/;

export const squeezeGlslPlugin: Plugin = {
  name: 'squeeze-glsl',
  setup(build) {
    build.onLoad({ filter: SHADER_SOURCES }, async ({ path }) => ({
      contents: squeezeGlsl(await readFile(path, 'utf8')),
      loader: 'ts',
    }));
  },
};
