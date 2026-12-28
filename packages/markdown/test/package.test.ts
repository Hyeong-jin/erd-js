// 패키지 선언과 어댑터 런타임 import 검사 (SPEC-UI-001 M2, REQ-UI-017·018, AC-UI-017, design.md §6.5·§7).
// 빌드 결과물 검사(Node import, 결과물의 import 문)는 scripts/check-dist.mjs가 맡는다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const pkg = JSON.parse(read('../package.json')) as {
  sideEffects: unknown;
  exports: Record<string, string | Record<string, string>>;
  dependencies?: Record<string, string>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
};

/** 주석을 뺀 소스에서 런타임 import(`import type` 제외)와 require·동적 import를 찾는다 */
function runtimeImports(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const found: string[] = [];
  for (const m of code.matchAll(
    /^\s*(import|export)\s+(?!type\b)[^;]*?\bfrom\s+['"]([^'"]+)['"]/gm,
  )) {
    found.push(m[2] ?? '');
  }
  for (const m of code.matchAll(/^\s*import\s+['"]([^'"]+)['"]/gm)) found.push(m[1] ?? '');
  for (const m of code.matchAll(/\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]/g)) {
    found.push(m[1] ?? '');
  }
  return found;
}

describe('어댑터 소스 (AC-UI-017 "어댑터 소스의 런타임 import는 0개")', () => {
  for (const file of ['markdown-it.ts', 'remark.ts']) {
    it(`src/${file}에 런타임 import가 없다`, () => {
      expect(runtimeImports(read(`../src/${file}`))).toEqual([]);
    });
  }

  it('검사 함수는 런타임 import를 실제로 찾는다(눈먼 검사 방지)', () => {
    expect(
      runtimeImports(
        "import type { A } from 'a';\nimport b from 'b';\nexport { c } from 'c';\nimport 'd';\nconst e = await import('e');\n",
      ),
    ).toEqual(['b', 'c', 'd', 'e']);
  });
});

describe('package.json (REQ-UI-017·018, design.md §7)', () => {
  it('sideEffects: false, 런타임 dependencies 없음', () => {
    expect(pkg.sideEffects).toBe(false);
    expect(Object.keys(pkg.dependencies ?? {})).toEqual([]);
  });

  it('exports는 ., ./markdown-it, ./remark이고 조건은 types로 시작해 default로 끝난다', () => {
    expect(Object.keys(pkg.exports)).toEqual(['.', './markdown-it', './remark', './package.json']);
    for (const [path, target] of Object.entries(pkg.exports)) {
      if (typeof target === 'string') continue;
      const keys = Object.keys(target);
      expect(keys[0], path).toBe('types');
      expect(keys[keys.length - 1], path).toBe('default');
    }
  });

  it('@erd-js/core는 peer이고, markdown-it와 remark 관련 패키지는 optional peer다', () => {
    expect(pkg.peerDependencies['@erd-js/core']).toBeDefined();
    expect(pkg.peerDependenciesMeta['@erd-js/core']).toBeUndefined();
    for (const name of ['markdown-it', '@types/markdown-it', '@types/mdast', 'unified']) {
      expect(pkg.peerDependencies[name], name).toBeDefined();
      expect(pkg.peerDependenciesMeta[name]?.optional, name).toBe(true);
    }
  });
});
