// @vitest-environment happy-dom
// AC-PLG2-004 (SPEC-PLUGIN-002 REQ-PLG2-004, design.md §5.2): 패널 모음. 속성 패널 자리 안, 부품 뒤에 div[data-erd-plugin-panels]가 붙고
// 패널마다 section[role=region][aria-labelledby] + h2 + 몸통이다. 내장 속성 패널이 보이지 않으면(비었을 때 숨김·교체) F6이 패널의 첫
// 컨트롤로 먼저 간다(regions.ts entryOf만 고침). 구역은 넷 그대로, Esc는 선택을 바꾸지 않고 캔버스로 돌아간다.
import { afterEach, describe, expect, it } from 'vitest';
import { pluginUi } from '../../src/editor/plugin-ui-host.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { UI_PART_NAMES, type UiOptions, type UiPartFactory } from '../../src/ui/types.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { key, type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

type PanelCtx = {
  ui: {
    panel(def: { id: string; title: string; render(el: HTMLElement): unknown }): {
      focus(): boolean;
    };
  };
};

let controller: { focus(): boolean } | null = null;
const panelPlugin = {
  manifest: manifestOf('panel.test', ['panel'], { parts: { web: 'web.mjs' } }),
  module: {},
  web: {
    attach(context: PanelCtx) {
      controller = context.ui.panel({
        id: 'tools',
        title: '도구',
        render(el) {
          const button = el.ownerDocument.createElement('button');
          button.type = 'button';
          button.textContent = '패널 단추';
          el.appendChild(button);
        },
      });
    },
  },
};

async function setup(ui: UiOptions = {}) {
  const k = mountKit({ ui });
  kits.push(k);
  const runtime = await createPluginRuntime({ web: true, plugins: [panelPlugin] });
  runtime.attach(k.editor);
  await k.frame();
  return k;
}

const panelsOf = (k: Kit): HTMLElement | null =>
  k.root.querySelector<HTMLElement>('[data-erd-plugin-panels]');
const panelButton = (k: Kit): HTMLButtonElement =>
  panelsOf(k)?.querySelector('button') as HTMLButtonElement;
const f6 = (shiftKey = false): KeyboardEvent =>
  key(document.activeElement as HTMLElement, 'F6', { shiftKey });

/** 호스트 교체 속성 패널: 단추 하나 */
const hostInspector: UiPartFactory = (slot) => {
  const button = slot.ownerDocument.createElement('button');
  button.textContent = '호스트 단추';
  slot.appendChild(button);
  return () => button.remove();
};

describe('패널 모음 — AC-PLG2-004', () => {
  it('패널 모음은 속성 패널 자리 안, 부품 뒤에 있고 패널은 region + h2 제목이다', async () => {
    const k = await setup();
    const slot = k.ui.slot('inspector') as HTMLElement;
    const panels = panelsOf(k) as HTMLElement;
    expect(panels.parentElement).toBe(slot);
    expect(slot.lastElementChild).toBe(panels);
    expect(panels.hidden).toBe(false);
    const region = panels.querySelector('section[role="region"]') as HTMLElement;
    const heading = region.querySelector('h2') as HTMLElement;
    expect(heading.textContent).toBe('도구');
    expect(region.getAttribute('aria-labelledby')).toBe(heading.id);
    expect(controller?.focus()).toBe(true);
    expect(document.activeElement).toBe(panelButton(k));
  });

  it('패널이 없으면 모음은 hidden이다', async () => {
    const k = mountKit();
    kits.push(k);
    expect(panelsOf(k)?.hidden).toBe(true);
  });

  it('비었을 때 숨김에서 첫 F6은 확대 단추보다 먼저 패널 단추로 간다', async () => {
    const k = await setup({ inspectorWhenEmpty: 'hide' });
    k.host.focus();
    expect(f6().defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(panelButton(k));
  });

  it('속성 패널을 호스트 부품으로 바꾸면 첫 F6은 호스트 단추보다 패널 단추로 먼저 간다(entryOf, design.md §5.2)', async () => {
    const k = await setup({ inspector: hostInspector });
    k.host.focus();
    f6();
    expect(document.activeElement).toBe(panelButton(k));
  });

  it('기본 모드에서 선택이 있으면 첫 F6은 지금처럼 내장 속성 패널로 간다', async () => {
    const k = await setup();
    k.select(['orders']);
    await k.frame();
    k.host.focus();
    f6();
    const active = document.activeElement as HTMLElement;
    expect(active.closest('[data-erd-part="inspector"]')).not.toBeNull();
  });

  it('F6 순환은 구역 넷이고 다섯째 정류장이 없다. 패널 안 Esc는 선택을 바꾸지 않고 캔버스로 돌아간다', async () => {
    const k = await setup({ inspectorWhenEmpty: 'hide' });
    k.select(['orders']);
    await k.frame();
    k.host.focus();
    const stops: string[] = [];
    for (let i = 0; i < 4; i++) {
      f6();
      const a = document.activeElement as HTMLElement;
      stops.push(
        a === k.host
          ? 'canvas'
          : (a.closest('[data-erd-slot]')?.getAttribute('data-erd-slot') ?? '?'),
      );
    }
    expect(stops).toEqual(['inspector', 'editTools', 'toolbar', 'canvas']);
    panelButton(k).focus();
    const selection = k.editor.getSelection();
    key(panelButton(k), 'Escape');
    expect(document.activeElement).toBe(k.host);
    expect(k.editor.getSelection()).toEqual(selection);
  });

  it('속성 패널을 끄면 패널 모음이 없고 등록은 남는다. 부품 이름은 아홉 그대로다', async () => {
    const k = await setup({ inspector: false });
    expect(panelsOf(k)).toBeNull();
    expect(pluginUi(k.editor).panels.map((p) => p.id)).toEqual(['tools']);
    expect(UI_PART_NAMES).toHaveLength(9);
  });
});
