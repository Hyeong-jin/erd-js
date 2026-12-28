// 엔진 버전 문자열 계산 시험 (SPEC-MDVIEW-001 AC-MDV-022 단위 부분, REQ-MDV-023, design.md §7.2, 결정 D8).
// 형식 `<확장 버전>+<16진 소문자 12자>`. 정렬한 입력 파일의 경로와 내용을 해시하므로 엔진 소스나 미리보기 옵션 모듈 한 글자가
// 바뀌면 문자열이 바뀌고, 입력 순서만 바뀌면 그대로다.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  ENGINE_VERSION_PATTERN,
  engineVersion,
  isVersionSource,
  type VersionSource,
} from '../src/logic/engine-version.ts';

const SOURCES: readonly VersionSource[] = [
  { path: 'packages/core/src/render/layout-client.ts', content: 'export const a = 1;\n' },
  { path: 'packages/markdown/src/render-blocks.ts', content: 'export const b = 2;\n' },
  {
    path: 'apps/vscode-markdown/src/logic/preview-options.ts',
    content: "export const theme = 'dark';\n",
  },
  { path: 'apps/vscode-markdown/src/preview/main.ts', content: 'start();\n' },
];

const change = (path: string): VersionSource[] =>
  SOURCES.map((s) => (s.path === path ? { path, content: `${String(s.content)}x` } : s));

describe('engineVersion (AC-MDV-022, design.md §7.2)', () => {
  it('(가) gives the same string for the same version and the same inputs, in the documented format', () => {
    const first = engineVersion('0.1.0', SOURCES);
    expect(engineVersion('0.1.0', [...SOURCES])).toBe(first);
    expect(first).toMatch(/^0\.1\.0\+[0-9a-f]{12}$/);
    expect(first).toMatch(ENGINE_VERSION_PATTERN);
  });

  it('(나)·(다) changes when one character of a core source or of the preview options module changes', () => {
    const base = engineVersion('0.1.0', SOURCES);
    const core = engineVersion('0.1.0', change('packages/core/src/render/layout-client.ts'));
    const options = engineVersion(
      '0.1.0',
      change('apps/vscode-markdown/src/logic/preview-options.ts'),
    );
    expect(core).not.toBe(base);
    expect(options).not.toBe(base);
    expect(core).not.toBe(options);
  });

  it('(라) ignores the order of the inputs (paths are sorted before hashing)', () => {
    expect(engineVersion('0.1.0', [...SOURCES].reverse())).toBe(engineVersion('0.1.0', SOURCES));
  });

  it('hashes "<path>\\0<content>\\0" of every input in path order with SHA-256', () => {
    const one: VersionSource[] = [
      { path: 'b.ts', content: 'B' },
      { path: 'a.ts', content: new TextEncoder().encode('A') },
    ];
    const digest = createHash('sha256').update('a.ts\0A\0b.ts\0B\0').digest('hex');
    expect(engineVersion('1.2.3', one)).toBe(`1.2.3+${digest.slice(0, 12)}`);
  });

  it('changes with the extension version and with a renamed input', () => {
    expect(engineVersion('0.1.1', SOURCES)).not.toBe(engineVersion('0.1.0', SOURCES));
    const renamed = SOURCES.map((s, i) => (i === 0 ? { ...s, path: `${s.path}.bak` } : s));
    expect(engineVersion('0.1.0', renamed)).not.toBe(engineVersion('0.1.0', SOURCES));
  });

  it('rejects an extension version that is not x.y.z', () => {
    expect(() => engineVersion('0.1', SOURCES)).toThrow(/version/);
  });
});

describe('isVersionSource', () => {
  it('keeps repository sources under packages/ and the extension src/, drops node_modules and other inputs', () => {
    expect(isVersionSource('packages/core/src/index.ts')).toBe(true);
    expect(isVersionSource('packages/markdown/src/activation.ts')).toBe(true);
    expect(isVersionSource('apps/vscode-markdown/src/preview/main.ts')).toBe(true);
    expect(isVersionSource('apps/vscode-markdown/src/logic/image-store.ts')).toBe(true);
    expect(isVersionSource('node_modules/.pnpm/yaml@2/node_modules/yaml/dist/index.js')).toBe(
      false,
    );
    expect(isVersionSource('packages/core/node_modules/x/index.js')).toBe(false);
    expect(isVersionSource('apps/showcase/src/main.ts')).toBe(false);
    expect(isVersionSource('<define:__ERD_DEV__>')).toBe(false);
    expect(isVersionSource('apps\\vscode-markdown\\src\\preview\\main.ts')).toBe(true);
  });

  it('keeps the shared VS Code modules and drops the ERD editor extension sources', () => {
    expect(isVersionSource('apps/vscode-common/src/theme.ts')).toBe(true);
    expect(isVersionSource('apps/vscode-common/test/theme.test.ts')).toBe(false);
    expect(isVersionSource('apps/vscode-extension/src/logic/panel-controller.ts')).toBe(false);
  });
});
