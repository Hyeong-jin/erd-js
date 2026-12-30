// 매니페스트 시험 (SPEC-VSCODE-001 AC-VSC-002, AC-VSC-001의 package.json 부분).
// package.json을 읽어 사용자 지정 편집기 기여·선택자 우선순위·engines·활성화 사건·의존성 모양을 확인한다.
// Marketplace 게시 정보는 세 패키지를 함께 보는 apps/vscode-common/test/manifests.test.ts에 있다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EDITOR_ACTIONS } from '../src/logic/actions.ts';

interface Selector {
  readonly filenamePattern: string;
}
interface CustomEditor {
  readonly viewType: string;
  readonly displayName: string;
  readonly selector: readonly Selector[];
  readonly priority?: string;
}
interface Manifest {
  readonly name: string;
  readonly private?: boolean;
  readonly publisher?: string;
  readonly main?: string;
  readonly engines?: Readonly<Record<string, string>>;
  readonly activationEvents?: readonly string[];
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly devDependencies?: Readonly<Record<string, string>>;
  readonly contributes?: {
    readonly customEditors?: readonly CustomEditor[];
    readonly commands?: readonly Command[];
    readonly menus?: Readonly<Record<string, readonly MenuItem[]>>;
    readonly keybindings?: readonly Keybinding[];
    readonly 'markdown.markdownItPlugins'?: unknown;
    readonly 'markdown.previewScripts'?: unknown;
  };
}
interface Command {
  readonly command: string;
  readonly title: string;
  readonly category?: string;
  readonly icon?: string;
}
interface Keybinding {
  readonly command: string;
  readonly key: string;
  readonly mac?: string;
  readonly when?: string;
}
interface MenuItem {
  readonly command: string;
  readonly when?: string;
  readonly group?: string;
}

const manifest = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as Manifest;

/** '^1.74.0'·'>=1.74.0' 같은 범위의 하한 [주, 부] */
function lowerBound(range: string): [number, number] {
  const match = /(\d+)\.(\d+)/.exec(range);
  if (!match) throw new Error(`no version in ${range}`);
  return [Number(match[1]), Number(match[2])];
}

const patterns = (editor: CustomEditor | undefined): string[] =>
  (editor?.selector ?? []).map((s) => s.filenamePattern).sort();

describe('package.json custom editor contribution (AC-VSC-002)', () => {
  const editors = manifest.contributes?.customEditors ?? [];
  const main = editors.find((e) => e.viewType === 'erdJs.erdEditor');
  const option = editors.find((e) => e.viewType === 'erdJs.erdEditorOption');

  it('claims the compound ERD extensions with priority default under erdJs.erdEditor', () => {
    expect(main).toBeDefined();
    expect(main?.priority).toBe('default');
    expect(patterns(main)).toEqual([
      '*.erd',
      '*.erd.json',
      '*.erd.yaml',
      '*.erd.yml',
      '*.mermaid',
      '*.mmd',
    ]);
  });

  // VS Code는 우선순위를 선택자마다가 아니라 기여 하나에 하나만 받고(선택자 항목은 filenamePattern만 허용),
  // 같은 viewType을 두 번 기여하면 뒤의 것을 버린다(M1 스파이크 관찰, progress.md §E.2 M1).
  // 그래서 일반 JSON·YAML의 option 우선순위는 같은 공급자를 쓰는 두 번째 viewType으로 기여한다.
  it('offers plain JSON and YAML only as an option under a second view type', () => {
    expect(option).toBeDefined();
    expect(option?.priority).toBe('option');
    expect(patterns(option)).toEqual(['*.json', '*.yaml', '*.yml']);
    expect(editors).toHaveLength(2);
  });

  it('gives every selector only a filenamePattern (VS Code rejects other keys)', () => {
    for (const editor of editors) {
      for (const selector of editor.selector)
        expect(Object.keys(selector)).toEqual(['filenamePattern']);
    }
  });

  it('activates implicitly: engines.vscode at least 1.74 and no activation events', () => {
    const [major, minor] = lowerBound(manifest.engines?.vscode ?? '');
    expect(major > 1 || (major === 1 && minor >= 74)).toBe(true);
    expect(manifest.activationEvents ?? []).toEqual([]);
  });
});

const COMMANDS = [
  'erdJs.newDiagram',
  'erdJs.openInErdEditor',
  'erdJs.reopenAsText',
  'erdJs.export',
  'erdJs.import',
];
/** ERD 편집기 제목 표시줄 버튼의 조건(design.md §5.1, 이 문자열 그대로) */
const ERD_EDITOR_ACTIVE =
  "activeCustomEditorId == 'erdJs.erdEditor' || activeCustomEditorId == 'erdJs.erdEditorOption'";

describe('package.json commands and menus (AC-VSC-004)', () => {
  const commands = manifest.contributes?.commands ?? [];
  const menus = manifest.contributes?.menus ?? {};
  const editorTitle = menus['editor/title'] ?? [];

  it('contributes the five commands plus one per editor action and the AI command, each with a Korean title', () => {
    const actions = EDITOR_ACTIONS.map((a) => `erdJs.${a}`);
    expect(commands.map((c) => c.command).sort()).toEqual(
      [...COMMANDS, 'erdJs.ai', ...actions].sort(),
    );
    for (const command of commands) expect(command.title).toMatch(/[가-힣]/);
  });

  it('shows reopenAsText, export and import in the title bar of either ERD editor contribution', () => {
    for (const id of ['erdJs.reopenAsText', 'erdJs.export', 'erdJs.import']) {
      const items = editorTitle.filter((item) => item.command === id);
      expect(items).toHaveLength(1);
      expect(items[0]?.when).toBe(ERD_EDITOR_ACTIVE);
    }
  });

  it('shows the AI command first in the title bar of either ERD editor contribution, with an icon', () => {
    const items = editorTitle.filter((item) => item.command === 'erdJs.ai');
    expect(items).toEqual([
      { command: 'erdJs.ai', when: ERD_EDITOR_ACTIVE, group: 'navigation@0' },
    ]);
    expect(commands.find((c) => c.command === 'erdJs.ai')?.icon).toBe('$(sparkle)');
  });

  describe('openInErdEditor in the text editor title bar', () => {
    const items = editorTitle.filter((item) => item.command === 'erdJs.openInErdEditor');
    const when = items[0]?.when ?? '';
    /** when 절의 `resourceFilename =~ /…/flags`에서 정규식을 꺼낸다 */
    const match = /resourceFilename\s*=~\s*\/(.+?)\/([a-z]*)(?:\s|$)/.exec(when);
    const regex = match ? new RegExp(match[1] ?? '', match[2]) : null;

    it('has exactly one entry whose condition is a resourceFilename regex', () => {
      expect(items).toHaveLength(1);
      expect(regex).not.toBe(null);
    });

    it('matches only the default-selector names', () => {
      for (const name of ['a.erd', 'A.ERD', 'a.erd.json', 'a.erd.yaml', 'a.erd.yml', 'a.mmd']) {
        expect(regex?.test(name), name).toBe(true);
      }
      for (const name of ['package.json', 'tsconfig.json', 'a.json', 'a.yaml', 'a.yml', 'a.sql']) {
        expect(regex?.test(name), name).toBe(false);
      }
    });

    it('is hidden while an ERD editor is active (resourceFilename is set in custom editors too)', () => {
      expect(when).toContain('!activeCustomEditorId');
    });
  });

  it('contributes no explorer context menu entry', () => {
    const explorer = menus['explorer/context'] ?? [];
    expect(explorer.filter((item) => item.command.startsWith('erdJs.'))).toEqual([]);
  });

  it('keeps the ERD editor commands out of the palette unless an ERD editor is active', () => {
    const palette = menus.commandPalette ?? [];
    const actions = EDITOR_ACTIONS.map((a) => `erdJs.${a}`);
    for (const id of ['erdJs.reopenAsText', 'erdJs.export', 'erdJs.import', ...actions]) {
      expect(palette.find((item) => item.command === id)?.when).toBe(ERD_EDITOR_ACTIVE);
    }
    // 새 다이어그램과 열기는 어디서나 부를 수 있다
    for (const id of ['erdJs.newDiagram', 'erdJs.openInErdEditor']) {
      expect(palette.find((item) => item.command === id)).toBeUndefined();
    }
  });
});

describe('package.json package shape (REQ-VSC-001)', () => {
  it('is a private package with a publisher and a CommonJS main in dist', () => {
    expect(manifest.name).toBe('erd-js-vscode');
    expect(manifest.private).toBe(true);
    expect(manifest.publisher).toBeTruthy();
    expect(manifest.main).toBe('./dist/extension.js');
  });

  it('declares no runtime dependencies and bundles the workspace packages from devDependencies', () => {
    expect(Object.keys(manifest.dependencies ?? {})).toEqual([]);
    expect(manifest.devDependencies?.['@erd-js/core']).toBe('workspace:*');
    expect(manifest.devDependencies?.['@erd-js/ddl']).toBe('workspace:*');
  });

  it('pins @types/vscode no newer than the engines.vscode floor (vsce rejects a newer one)', () => {
    const floor = lowerBound(manifest.engines?.vscode ?? '');
    const types = lowerBound(manifest.devDependencies?.['@types/vscode'] ?? '');
    expect(types[0] < floor[0] || (types[0] === floor[0] && types[1] <= floor[1])).toBe(true);
  });
});

// 마크다운 미리보기의 erd 블록(SPEC-MDVIEW-001)은 따로 나눈 확장 erd-js-markdown(apps/vscode-markdown)이 기여한다.
// 두 확장을 함께 설치해도 같은 기여가 두 번 들지 않게, 이 확장은 마크다운 기여와 그 의존성을 두지 않는다.
// 게시 정보(라이선스, 아이콘, repository 없음, 패키징 플래그)와 두 확장 사이 충돌은 apps/vscode-common/test/manifests.test.ts가 본다
describe('package.json without the markdown preview contribution', () => {
  const contributes = manifest.contributes ?? {};

  it('contributes no markdown-it plugin and no preview script', () => {
    expect(contributes).not.toHaveProperty('markdown.markdownItPlugins');
    expect(contributes).not.toHaveProperty('markdown.previewScripts');
    expect(contributes).not.toHaveProperty('markdown.previewStyles');
  });

  it('does not bundle @erd-js/markdown or markdown-it', () => {
    expect(manifest.devDependencies).not.toHaveProperty('@erd-js/markdown');
    expect(manifest.devDependencies).not.toHaveProperty('markdown-it');
    expect(manifest.devDependencies?.['@erd-js/vscode-common']).toBe('workspace:*');
  });
});

/** 편집기 동작 단축키 조건: 두 ERD 편집기 중 하나가 활성이고, 초점이 사이드바·패널 뷰나 워크벤치 입력칸이 아니다 */
const ERD_EDITOR_FOCUS =
  "activeCustomEditorId =~ /^erdJs\\.erdEditor(Option)?$/ && focusedView == '' && !inputFocus";

describe('package.json editor action keybindings', () => {
  const keybindings = manifest.contributes?.keybindings ?? [];

  it('binds only editor action commands and the AI command, all under the ERD editor focus condition', () => {
    const actions = new Set(['erdJs.ai', ...EDITOR_ACTIONS.map((a) => `erdJs.${a}`)]);
    expect(keybindings.length).toBeGreaterThan(0);
    for (const binding of keybindings) {
      expect(actions.has(binding.command), binding.command).toBe(true);
      expect(binding.when).toBe(ERD_EDITOR_FOCUS);
    }
  });

  it('the condition regex matches exactly the two view types', () => {
    const match = /=~ \/(.+?)\/ /.exec(ERD_EDITOR_FOCUS);
    const regex = new RegExp(match?.[1] ?? '$^');
    expect(regex.test('erdJs.erdEditor')).toBe(true);
    expect(regex.test('erdJs.erdEditorOption')).toBe(true);
    expect(regex.test('erdJs.erdEditorX')).toBe(false);
    expect(regex.test('erdJsXerdEditor')).toBe(false);
  });

  it('uses the engine default keys, leaving zoom unbound (window zoom owns Mod+= and Mod+-)', () => {
    const keys = keybindings.map((b) => [b.command, b.key, b.mac ?? b.key]);
    expect(keys).toEqual([
      ['erdJs.ai', 'ctrl+k', 'cmd+k'],
      ['erdJs.delete', 'delete', 'delete'],
      ['erdJs.delete', 'backspace', 'backspace'],
      ['erdJs.selectAll', 'ctrl+a', 'cmd+a'],
      ['erdJs.contextMenu', 'shift+f10', 'shift+f10'],
      ['erdJs.connect', 'r', 'r'],
      ['erdJs.fitAll', 'shift+1', 'shift+1'],
      ['erdJs.fitSelection', 'shift+2', 'shift+2'],
    ]);
  });
});
