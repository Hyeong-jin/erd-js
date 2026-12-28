// Marketplace 게시 준비 시험. 세 패키지(ERD 편집기 erd-js-vscode, 마크다운 미리보기 erd-js-markdown, 확장 팩 erd-js-pack)의
// package.json·LICENSE·README를 함께 읽어 게시 정보가 맞는지, 두 확장을 함께 설치해도 기여가 겹치지 않는지 본다.
// README는 Marketplace와 저장소 양쪽에서 읽으므로 상대 링크·이미지를 쓰지 않는다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

interface Manifest {
  readonly name: string;
  readonly displayName?: string;
  readonly description?: string;
  readonly version: string;
  readonly private?: boolean;
  readonly publisher?: string;
  readonly license?: string;
  readonly icon?: string;
  readonly repository?: { readonly url: string; readonly directory: string };
  readonly categories?: readonly string[];
  readonly keywords?: readonly string[];
  readonly engines?: Readonly<Record<string, string>>;
  readonly main?: string;
  readonly extensionPack?: readonly string[];
  readonly scripts?: Readonly<Record<string, string>>;
  readonly contributes?: Readonly<Record<string, unknown>> & {
    readonly commands?: readonly { readonly command: string }[];
    readonly customEditors?: readonly { readonly viewType: string }[];
  };
}

const repo = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const read = (path: string): string => readFileSync(repo(path), 'utf8');
const manifestOf = (dir: string): Manifest => JSON.parse(read(`${dir}/package.json`)) as Manifest;

const EDITOR = 'apps/vscode-extension';
const MARKDOWN = 'apps/vscode-markdown';
const PACK = 'apps/vscode-extension-pack';
const PACKAGES = [EDITOR, MARKDOWN, PACK];

/** Marketplace가 받는 분류 이름 중 이 패키지들이 쓰는 것 */
const CATEGORIES = new Set(['Visualization', 'Other', 'Extension Packs']);

describe.each(PACKAGES)('%s is ready for the Marketplace', (dir) => {
  const manifest = manifestOf(dir);

  it('is MIT licensed with a copy of the repository LICENSE next to package.json', () => {
    expect(manifest.license).toBe('MIT');
    expect(read(`${dir}/LICENSE`)).toBe(read('LICENSE'));
    expect(read('LICENSE')).toContain('Copyright (c) 2026 지에스소프트 (gs-soft.app)');
  });

  it('keeps publisher erd-js, stays private for npm and points at the repository folder', () => {
    expect(manifest.publisher).toBe('erd-js');
    expect(manifest.private).toBe(true);
    expect(manifest.repository).toMatchObject({
      url: 'git+https://github.com/Hyeong-jin/erd-js.git',
      directory: dir,
    });
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.engines?.vscode).toBe('^1.74.0');
  });

  it('has a Korean display name, a clean description, categories, keywords and a PNG icon', () => {
    expect(manifest.displayName).toMatch(/[가-힣]/);
    expect(manifest.description).toMatch(/[가-힣]/);
    // SPEC 번호나 "로컬 .vsix로만" 같은 저장소 안쪽 사정은 Marketplace 설명에 넣지 않는다
    expect(manifest.description).not.toMatch(/SPEC-|\.vsix|로컬/);
    expect(manifest.categories?.length).toBeGreaterThan(0);
    for (const category of manifest.categories ?? []) expect(CATEGORIES.has(category)).toBe(true);
    expect(manifest.keywords?.length).toBeGreaterThan(0);
    expect(manifest.keywords?.length).toBeLessThanOrEqual(30);
    expect(manifest.icon).toBe('images/icon.png');
  });

  it('packages with a license', () => {
    const script = manifest.scripts?.package ?? '';
    expect(script).toBe('vsce package --no-dependencies');
    expect(script).not.toContain('--skip-license');
  });

  it('has a Korean README without relative links or images', () => {
    const readme = read(`${dir}/README.md`);
    expect(readme).toMatch(/[가-힣]/);
    // vsce ReadmeProcessor와 같은 링크 모양: [글](주소), ![글](주소), <img src="주소">
    const links = [
      ...readme.matchAll(/!?\[[^\]]*\]\(([^)\s]+)[^)]*\)/g),
      ...readme.matchAll(/<(?:img|video)[^>]+src=["']([^"']+)["']/g),
    ].map((m) => m[1] ?? '');
    const relative = links.filter((link) => !/^(https?:|mailto:|#)/.test(link));
    expect(relative).toEqual([]);
    // 셋 모두 확장 팩을 가리킨다
    expect(readme).toContain('erd-js.erd-js-pack');
  });
});

describe('the extension pack', () => {
  const pack = manifestOf(PACK);

  it('lists the editor and the markdown extension by their Marketplace ids and contains no code', () => {
    const editor = manifestOf(EDITOR);
    const markdown = manifestOf(MARKDOWN);
    expect(pack.extensionPack).toEqual([
      `${editor.publisher}.${editor.name}`,
      `${markdown.publisher}.${markdown.name}`,
    ]);
    expect(pack.extensionPack).toEqual(['erd-js.erd-js-vscode', 'erd-js.erd-js-markdown']);
    expect(pack.categories).toEqual(['Extension Packs']);
    expect(pack).not.toHaveProperty('main');
    expect(pack).not.toHaveProperty('contributes');
  });
});

describe('the two extensions installed together', () => {
  const editor = manifestOf(EDITOR).contributes ?? {};
  const markdown = manifestOf(MARKDOWN).contributes ?? {};

  it('contribute disjoint keys: the editor owns custom editors and commands, markdown owns the preview', () => {
    const shared = Object.keys(editor).filter((key) => key in markdown);
    expect(shared).toEqual([]);
    expect(Object.keys(markdown).filter((k) => k.startsWith('markdown.'))).toHaveLength(2);
    expect(Object.keys(editor).filter((k) => k.startsWith('markdown.'))).toEqual([]);
  });

  it('keeps every editor command and view type under erdJs.*', () => {
    for (const command of editor.commands ?? []) expect(command.command).toMatch(/^erdJs\./);
    for (const view of editor.customEditors ?? []) expect(view.viewType).toMatch(/^erdJs\./);
  });

  it('uses separate IndexedDB and output channel names in the sources', () => {
    // 미리보기 이미지 캐시는 마크다운 확장만, 출력 채널은 ERD 편집기만 쓴다
    expect(read(`${MARKDOWN}/src/preview/idb.ts`)).toContain("const DB_NAME = 'erd-js-preview';");
    expect(read(`${EDITOR}/src/host/extension.ts`)).toContain("createOutputChannel('erd-js')");
    expect(read(`${MARKDOWN}/src/host/extension.ts`)).not.toContain('createOutputChannel');
  });
});
