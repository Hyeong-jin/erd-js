// 매니페스트 시험 (SPEC-MDVIEW-001 REQ-MDV-018, AC-MDV-017, design.md §7.1).
// 내장 마크다운 미리보기에 markdown-it 플러그인과 고전 스크립트 하나만 기여하고, 편집기·명령·활성화 사건은 두지 않는다.
// Marketplace 게시 정보와 두 확장 사이 충돌은 세 패키지를 함께 보는 apps/vscode-common/test/manifests.test.ts에 있다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Manifest {
  readonly name: string;
  readonly private?: boolean;
  readonly publisher?: string;
  readonly main?: string;
  readonly engines?: Readonly<Record<string, string>>;
  readonly activationEvents?: readonly string[];
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly contributes?: Readonly<Record<string, unknown>>;
}

const manifest = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as Manifest;

describe('package.json markdown preview contribution (AC-MDV-017)', () => {
  const contributes = manifest.contributes ?? {};

  it('contributes the markdown-it plugin and exactly one classic preview script, nothing else', () => {
    expect(contributes['markdown.markdownItPlugins']).toBe(true);
    // 문자열 항목 = 고전 스크립트. { path, type: "module" }은 1.74에서 쓸 수 없다(research.md §5.2)
    expect(contributes['markdown.previewScripts']).toEqual(['./dist/preview.js']);
    expect(Object.keys(contributes).sort()).toEqual([
      'markdown.markdownItPlugins',
      'markdown.previewScripts',
    ]);
  });

  // 기여가 마크다운뿐이라 VS Code가 만드는 암묵 활성화 사건이 없다. vsce는 main이 있는데 activationEvents가 없으면 패키징을 거부하므로
  // 빈 배열을 적는다(사건 0개). 내장 마크다운 확장이 기여 확장을 직접 켠다(스파이크 S6 확장 매니페스트와 같은 모양)
  it('keeps engines.vscode at ^1.74.0 and an explicit empty activationEvents list', () => {
    expect(manifest.engines?.vscode).toBe('^1.74.0');
    expect(manifest.activationEvents).toEqual([]);
  });
});

describe('package.json package shape', () => {
  it('is a private package with a publisher and a CommonJS main in dist', () => {
    expect(manifest.name).toBe('erd-js-markdown');
    expect(manifest.private).toBe(true);
    expect(manifest.publisher).toBe('erd-js');
    expect(manifest.main).toBe('./dist/extension.js');
  });

  it('declares no runtime dependencies and bundles the workspace packages from devDependencies', () => {
    expect(Object.keys(manifest.dependencies ?? {})).toEqual([]);
    for (const name of [
      '@erd-js/core',
      '@erd-js/markdown',
      '@erd-js/mermaid',
      '@erd-js/vscode-common',
    ]) {
      expect(manifest.devDependencies?.[name]).toBe('workspace:*');
    }
    // 이 확장은 DDL을 쓰지 않는다
    expect(manifest.devDependencies).not.toHaveProperty('@erd-js/ddl');
  });

  it('pins @types/vscode to the engines.vscode floor (vsce rejects a newer one)', () => {
    expect(manifest.devDependencies?.['@types/vscode']).toBe('1.74.0');
  });
});
