// @vitest-environment happy-dom
// SPEC-UI-002 M1: layout 옵션 검사·적기·되돌리기(AC-UIH-004, REQ-UIH-003, design.md §3.2·§3.3)와
// 호스트 계약 경고(AC-UIH-007 단위, REQ-UIH-006, design.md §5.2).
// happy-dom에는 WebGL2가 없어 createErd가 headless 에디터를 만든다. 캔버스 호스트와 루트는 같으므로 인라인 변수와 경고 호출을 여기서 본다.
// 자리 기하(계산된 위치)는 브라우저가 필요해 e2e/ui-layout.spec.ts가 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { mountUi, type UiLayout, type UiOptions } from '../../src/ui/index.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';

const schema: Schema = {
  version: 1,
  tables: [
    {
      id: 't1',
      physicalName: 'member',
      position: { x: 0, y: 0 },
      columns: [
        { id: 't1.id', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

/** design.md §3.2 표: layout 키 → 변수 이름(공개 계약) */
const KEY_TO_VAR: Readonly<Record<keyof UiLayout, string>> = {
  toolbarTop: '--erd-ui-toolbar-top',
  toolbarLeft: '--erd-ui-toolbar-left',
  toolbarRight: '--erd-ui-toolbar-right',
  menuTop: '--erd-ui-menu-top',
  menuLeft: '--erd-ui-menu-left',
  inspectorTop: '--erd-ui-inspector-top',
  inspectorRight: '--erd-ui-inspector-right',
  inspectorBottom: '--erd-ui-inspector-bottom',
  inspectorWidth: '--erd-ui-inspector-width',
  zoomRight: '--erd-ui-zoom-right',
  zoomBottom: '--erd-ui-zoom-bottom',
  minimapRight: '--erd-ui-minimap-right',
  minimapBottom: '--erd-ui-minimap-bottom',
  minimapWidth: '--erd-ui-minimap-width',
  minimapHeight: '--erd-ui-minimap-height',
  zIndex: '--erd-ui-z',
};

const WARNING =
  'erd-js: the canvas host is a positioned element, so it paints over the built-in UI slots placed before it. ' +
  'Keep the canvas host non-positioned, or set --erd-ui-z (for example 1) on the editor root.';

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

/** 에디터 루트(캔버스 호스트의 부모)와 캔버스 호스트를 만들고 엔진을 붙인다 */
function setup(): { root: HTMLElement; host: HTMLElement; editor: ErdEditor } {
  const root = document.createElement('div');
  const host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  const editor = createErd(host, { schema });
  cleanups.push(() => editor.release());
  return { root, host, editor };
}

/** 루트 인라인 스타일의 --erd-ui- 사용자 정의 속성(이름 → 값) */
function uiVars(el: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < el.style.length; i++) {
    const name = el.style.item(i);
    if (name.startsWith('--erd-ui-')) out[name] = el.style.getPropertyValue(name).trim();
  }
  return out;
}

describe('AC-UIH-004 layout 옵션 검사·적기·되돌리기 (design.md §3.3)', () => {
  it('AC-UIH-004: 아는 키의 유한한 0 이상 숫자만 px로 적고, 다른 에디터에는 적지 않으며, 해제하면 mount 전 인라인 값으로 되돌린다', () => {
    const a = setup();
    const b = setup();
    a.root.style.setProperty('--erd-ui-zoom-bottom', '30px');
    const layout = {
      toolbarRight: 8,
      inspectorWidth: 180.5,
      zoomBottom: 12,
      zIndex: 1,
      minimapWidth: -1,
      minimapHeight: Number.NaN,
      menuTop: '10px',
      nope: 3,
    };
    let uiA: ReturnType<typeof mountUi> | null = null;
    expect(() => {
      uiA = mountUi(a.editor, { layout } as unknown as UiOptions);
    }).not.toThrow();
    const uiB = mountUi(b.editor);
    cleanups.push(() => uiB.destroy());

    expect(uiVars(a.root)).toEqual({
      '--erd-ui-toolbar-right': '8px',
      '--erd-ui-inspector-width': '180.5px',
      '--erd-ui-zoom-bottom': '12px',
      '--erd-ui-z': '1',
    });
    expect(uiVars(b.root)).toEqual({});

    (uiA as unknown as ReturnType<typeof mountUi>).destroy();
    expect(uiVars(a.root)).toEqual({ '--erd-ui-zoom-bottom': '30px' });
  });

  it('AC-UIH-004: zIndex는 0 이상 정수만 적는다(1.5는 적지 않음, 0은 적음)', () => {
    const a = setup();
    const ui = mountUi(a.editor, { layout: { zIndex: 1.5 } });
    expect(uiVars(a.root)).toEqual({});
    ui.destroy();
    const ui2 = mountUi(a.editor, { layout: { zIndex: 0, minimapBottom: 0 } });
    cleanups.push(() => ui2.destroy());
    expect(uiVars(a.root)).toEqual({ '--erd-ui-z': '0', '--erd-ui-minimap-bottom': '0px' });
  });

  it('키 16개가 design.md §3.2 표의 변수에 1:1로 적힌다', () => {
    const a = setup();
    const layout = Object.fromEntries(
      Object.keys(KEY_TO_VAR).map((key, i) => [key, i + 1]),
    ) as unknown as UiLayout;
    const ui = mountUi(a.editor, { layout });
    cleanups.push(() => ui.destroy());
    const expected = Object.fromEntries(
      Object.entries(KEY_TO_VAR).map(([key, name], i) => [
        name,
        key === 'zIndex' ? String(i + 1) : `${i + 1}px`,
      ]),
    );
    expect(uiVars(a.root)).toEqual(expected);
  });

  it('객체가 아닌 layout(null, 숫자, 문자열, 배열)은 아무것도 적지 않고 예외가 없다', () => {
    for (const layout of [null, 5, 'toolbarRight:8', [8]]) {
      const a = setup();
      const ui = mountUi(a.editor, { layout } as unknown as UiOptions);
      expect(uiVars(a.root), String(layout)).toEqual({});
      ui.destroy();
    }
  });

  it('mount 전 값이 있던 변수를 덮어쓴 뒤 해제하면 그 값으로, 없던 변수는 지운다', () => {
    const a = setup();
    a.root.style.setProperty('--erd-ui-toolbar-top', '20px');
    const ui = mountUi(a.editor, { layout: { toolbarTop: 4, toolbarLeft: 6 } });
    expect(uiVars(a.root)).toEqual({
      '--erd-ui-toolbar-top': '4px',
      '--erd-ui-toolbar-left': '6px',
    });
    ui.destroy();
    expect(uiVars(a.root)).toEqual({ '--erd-ui-toolbar-top': '20px' });
  });
});

describe('크기 변수 (design.md §3.2, 공유 스타일)', () => {
  it('내장 속성 패널 폭과 내장 미니맵 크기는 변수 + 지금 값 대체값이다', () => {
    const rule = (selector: string): string =>
      UI_STYLE_TEXT.split('\n').find((line) => line.startsWith(`${selector}{`)) ?? '';
    expect(rule('[data-erd-part="inspector"]')).toContain(
      'width:var(--erd-ui-inspector-width,300px)',
    );
    const minimap = rule('[data-erd-part="minimap"]');
    expect(minimap).toContain('width:var(--erd-ui-minimap-width,200px)');
    expect(minimap).toContain('height:var(--erd-ui-minimap-height,140px)');
  });
});

describe('AC-UIH-007 호스트 계약 경고 (design.md §5.2)', () => {
  it('AC-UIH-007 (1): 캔버스 호스트가 position:absolute면 경고가 정확히 한 번이고 문장이 design.md §5.2와 같으며, 호스트·루트 스타일을 바꾸지 않는다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, host, editor } = setup();
    host.style.position = 'absolute';
    const hostStyle = host.getAttribute('style');
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(WARNING);
    expect(host.getAttribute('style')).toBe(hostStyle);
    expect(root.style.getPropertyValue('--erd-ui-z')).toBe('');
  });

  it('AC-UIH-007 (2): 루트에 --erd-ui-z: 1이 있으면 경고가 없다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { root, host, editor } = setup();
    host.style.position = 'absolute';
    root.style.setProperty('--erd-ui-z', '1');
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(warn).not.toHaveBeenCalled();
  });

  it('AC-UIH-007 (3): 위치 없는 캔버스 호스트(기본)면 경고가 없다', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(warn).not.toHaveBeenCalled();
  });

  it('AC-UIH-007 (4): 해제하고 다시 붙이면 한 번 더 경고한다(마운트마다 한 번)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, editor } = setup();
    host.style.position = 'absolute';
    mountUi(editor).destroy();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('AC-UIH-007 (5): 루트의 --erd-ui-z가 0이면 경고한다(0은 양의 정수가 아님). auto도 같다', () => {
    for (const z of ['0', 'auto']) {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { root, host, editor } = setup();
      host.style.position = 'absolute';
      root.style.setProperty('--erd-ui-z', z);
      const ui = mountUi(editor);
      expect(warn, z).toHaveBeenCalledTimes(1);
      ui.destroy();
      warn.mockRestore();
    }
  });

  it('layout.zIndex로 준 양의 정수도 경고를 끈다(루트 인라인 변수를 읽음)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { host, editor } = setup();
    host.style.position = 'relative';
    const ui = mountUi(editor, { layout: { zIndex: 2 } });
    cleanups.push(() => ui.destroy());
    expect(warn).not.toHaveBeenCalled();
  });
});
