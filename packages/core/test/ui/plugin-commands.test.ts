// @vitest-environment happy-dom
// AC-PLG2-009 (SPEC-PLUGIN-002 REQ-PLG2-009, design.md §5.3·§5.5): 명령 자리 셋. 툴바 "플러그인" 단추(공통 팝업 목록), 캔버스 메뉴 끝(구분선 뒤,
// 대상 종류에 맞는 것), 가져오기·내보내기 메뉴 형식 뒤(구분선 뒤). 부품이 꺼지거나 교체되면 그 자리만 빠지고, 읽기 전용이면 edits 명령이 숨는다.
// 첫 묶음은 파일 메뉴의 팝업 규칙을 뽑은 공통 함수(popup)를 고정한다(파일 메뉴 겉 동작은 edge-cases·overlay-parts 기존 시험이 지킨다).
import { afterEach, describe, expect, it } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { LABELS } from '../../src/ui/labels.js';
import { popup } from '../../src/ui/menu.js';
import type { UiOptions, UiPartFactory } from '../../src/ui/types.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { key, mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  document.body.replaceChildren();
});

type Target = { kind: string; id: string } | undefined;
type CommandCtx = {
  ui: {
    command(def: {
      name: string;
      label: string;
      placements: string[];
      targets?: string[];
      edits?: boolean;
      run(target?: Target): void;
    }): void;
  };
};

const runs: { one: Target[]; two: Target[] } = { one: [], two: [] };
const commandPlugin = {
  manifest: manifestOf('x.test', ['command'], { parts: { web: 'web.mjs' } }),
  module: {},
  web: {
    attach(context: CommandCtx) {
      context.ui.command({
        name: 'one',
        label: 'one',
        placements: ['toolbar', 'contextMenu', 'importExportMenu'],
        targets: ['column'],
        edits: true,
        run: (target) => void runs.one.push(target),
      });
      context.ui.command({
        name: 'two',
        label: 'two',
        placements: ['toolbar'],
        run: (target) => void runs.two.push(target),
      });
    },
  },
};

async function setup(options: { ui?: UiOptions; readOnly?: boolean } = {}) {
  runs.one = [];
  runs.two = [];
  const k = mountKit(options);
  kits.push(k);
  const runtime = await createPluginRuntime({ web: true, plugins: [commandPlugin] });
  runtime.attach(k.editor);
  await k.frame();
  return k;
}

const pluginButton = (k: Kit): HTMLButtonElement | null =>
  k.root.querySelector<HTMLButtonElement>('[data-erd-part="toolbar"] [data-erd-plugin-commands]');
const commandsIn = (el: Element): string[] =>
  [...el.querySelectorAll<HTMLElement>('[data-command]')].map((b) => b.dataset.command as string);
const openToolbarList = (k: Kit): HTMLElement => {
  const opener = pluginButton(k) as HTMLButtonElement;
  opener.click();
  return k.root.querySelector(`#${opener.getAttribute('aria-controls') as string}`) as HTMLElement;
};
const contextMenu = (k: Kit, id: string | null): HTMLElement => {
  k.emit('contextmenu', { id, x: 100, y: 100, source: 'pointer' });
  return k.root.querySelector('[data-erd-menu]') as HTMLElement;
};
const fileMenu = (k: Kit): HTMLElement => {
  const opener = k.part('toolbar').querySelector<HTMLElement>(`[title="${LABELS.filePanel}"]`);
  opener?.click();
  return k.part('importExportMenu');
};

describe('공통 팝업 규칙 popup() — 파일 메뉴에서 뽑음 (design.md §5.3)', () => {
  it('연 단추 아래 자리·aria-expanded·aria-controls·첫 컨트롤 초점, Esc는 닫고 연 단추로 돌려준다, 바깥 누름은 닫는다', () => {
    const root = document.createElement('div');
    root.style.position = 'relative';
    const opener = document.createElement('button');
    const box = document.createElement('div');
    box.id = 'pinned-popup';
    box.hidden = true;
    const outside = document.createElement('button');
    root.append(opener, box, outside);
    document.body.appendChild(root);
    let rendered = 0;
    let cleared = 0;
    const p = popup(
      box,
      box,
      () => {
        rendered++;
        box.replaceChildren(document.createElement('button'));
      },
      () => {
        cleared++;
        box.replaceChildren();
      },
    );
    p.open(opener);
    expect(rendered).toBe(1);
    expect(box.hidden).toBe(false);
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(opener.getAttribute('aria-controls')).toBe('pinned-popup');
    expect(document.activeElement).toBe(box.querySelector('button'));
    key(box.querySelector('button') as HTMLElement, 'Escape');
    expect(box.hidden).toBe(true);
    expect(cleared).toBe(1);
    expect(opener.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(opener);
    p.open(opener);
    outside.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(box.hidden).toBe(true);
    p.dispose();
  });
});

describe('명령 자리 셋 — AC-PLG2-009', () => {
  it('(1) 기본: 툴바 "플러그인" 단추 하나와 목록 둘, 컬럼 메뉴 끝(구분선 뒤)에 one, 테이블 메뉴에는 없음, 파일 메뉴 형식 뒤에 one. 누르면 run 1회', async () => {
    const k = await setup();
    const opener = pluginButton(k) as HTMLButtonElement;
    expect(k.root.querySelectorAll('[data-erd-plugin-commands]')).toHaveLength(1);
    expect(opener.textContent).toContain(LABELS.pluginCommands);
    expect(opener.getAttribute('aria-haspopup')).toBe('menu');
    const list = openToolbarList(k);
    expect(opener.getAttribute('aria-expanded')).toBe('true');
    expect(commandsIn(list)).toEqual(['x.test:one', 'x.test:two']);
    expect(document.activeElement).toBe(list.querySelector('[data-command="x.test:one"]'));
    k.select(['member']);
    (list.querySelector('[data-command="x.test:two"]') as HTMLButtonElement).click();
    expect(runs.two).toEqual([{ kind: 'table', id: 'member' }]);
    expect(list.hidden).toBe(true);
    expect(document.activeElement).toBe(opener);

    const columnMenu = contextMenu(k, 'member.email');
    const items = [...columnMenu.children];
    const at = items.findIndex((e) => e.getAttribute('data-command') === 'x.test:one');
    expect(at).toBeGreaterThan(1);
    expect(items[at - 1]?.getAttribute('role')).toBe('separator');
    expect(commandsIn(columnMenu)).toEqual(['x.test:one']);
    (columnMenu.querySelector('[data-command="x.test:one"]') as HTMLButtonElement).click();
    expect(runs.one).toEqual([{ kind: 'column', id: 'member.email' }]);
    expect(commandsIn(contextMenu(k, 'member'))).toEqual([]);

    const menu = fileMenu(k);
    const formats = menu.querySelector('ul') as HTMLElement;
    expect(formats.nextElementSibling?.getAttribute('role')).toBe('separator');
    expect(commandsIn(menu)).toEqual(['x.test:one']);
    k.select(['member.email']);
    (menu.querySelector('[data-command="x.test:one"]') as HTMLButtonElement).click();
    expect(runs.one).toHaveLength(2);
    expect(runs.one[1]).toEqual({ kind: 'column', id: 'member.email' });
  });

  it('(2) 툴바 false: 플러그인 단추가 없고 캔버스 메뉴의 one은 그대로다', async () => {
    const k = await setup({ ui: { toolbar: false } });
    expect(k.root.querySelector('[data-erd-plugin-commands]')).toBeNull();
    expect(commandsIn(contextMenu(k, 'member.email'))).toEqual(['x.test:one']);
  });

  it('(3) 캔버스 메뉴를 호스트 부품으로 바꾸면 그 자리 플러그인 항목만 없고 툴바·파일 메뉴는 그대로다', async () => {
    const host: UiPartFactory = (slot) => {
      const node = slot.ownerDocument.createElement('div');
      node.setAttribute('data-host-menu', '');
      slot.appendChild(node);
      return () => node.remove();
    };
    const k = await setup({ ui: { contextMenu: host } });
    k.emit('contextmenu', { id: 'member.email', x: 100, y: 100, source: 'pointer' });
    expect(k.root.querySelector('[data-erd-menu] [data-command]')).toBeNull();
    expect(commandsIn(openToolbarList(k))).toEqual(['x.test:one', 'x.test:two']);
    expect(commandsIn(fileMenu(k))).toEqual(['x.test:one']);
  });

  it('(4) 읽기 전용: edits 명령 one은 어디에도 없고 two는 툴바에 있다', async () => {
    const k = await setup({ readOnly: true });
    expect(commandsIn(openToolbarList(k))).toEqual(['x.test:two']);
    k.emit('contextmenu', { id: 'member.email', x: 100, y: 100, source: 'pointer' });
    expect(k.root.querySelector('[data-erd-menu] [data-command]')).toBeNull();
    expect(commandsIn(fileMenu(k))).toEqual([]);
  });

  it('명령이 없으면 툴바 단추가 없다. 플러그인을 떼면 단추와 항목이 사라진다', async () => {
    const empty = mountKit();
    kits.push(empty);
    expect(pluginButton(empty)).toBeNull();
    runs.one = [];
    const k = mountKit();
    kits.push(k);
    const runtime = await createPluginRuntime({ web: true, plugins: [commandPlugin] });
    const detach = runtime.attach(k.editor);
    await k.frame();
    expect(pluginButton(k)).not.toBeNull();
    detach();
    await k.frame();
    expect(pluginButton(k)).toBeNull();
    expect(commandsIn(contextMenu(k, 'member.email'))).toEqual([]);
  });
});
