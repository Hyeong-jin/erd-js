// @vitest-environment happy-dom
// AC-PLG2-007 (SPEC-PLUGIN-002 REQ-PLG2-007, design.md §5.3): 대화상자 층. 열면 초점이 몸통 첫 컨트롤, role=dialog·aria-modal·aria-labelledby,
// 모달은 Tab·Shift+Tab이 층 안에서 돌고 F6·엔진 키가 층 밖으로 나가지 않는다(층이 keydown을 잡고 전파를 멈춤). Esc·취소 → 'cancel'과 초점 돌려주기,
// 동작 단추 → 그 id. 둘째 dialog는 첫째가 닫힌 뒤 열린다. 내장 UI가 없으면 'unavailable'이고 DOM이 바뀌지 않는다.
// 결정 D-M2-1(progress.md §E.2 M2): 층과 알림 영역은 web 단계 런타임이 그 편집기에 붙어 있을 때만 루트 아래에 있다(SPEC-UI-001 AC-UI-001
// "부품을 모두 끄면 루트에는 캔버스 호스트만"을 그대로 지킨다). 떼면 둘 다 사라진다.
import { afterEach, describe, expect, it } from 'vitest';
import { createErd } from '../../src/editor/create-erd.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { key, mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  document.body.replaceChildren();
});

type DialogCtx = {
  ui: {
    dialog(def: {
      title: string;
      body(el: HTMLElement): void;
      actions: { id: string; label: string }[];
      modal?: boolean;
    }): Promise<string>;
  };
};

let ctx: DialogCtx | null = null;
const dialogPlugin = {
  manifest: manifestOf('d.test', ['dialog'], { parts: { web: 'web.mjs' } }),
  module: {},
  web: {
    attach(context: DialogCtx) {
      ctx = context;
    },
  },
};

const ask = (title = '이름 묻기'): Promise<string> =>
  (ctx as DialogCtx).ui.dialog({
    title,
    modal: true,
    body(el) {
      const input = el.ownerDocument.createElement('input');
      input.setAttribute('aria-label', '이름');
      el.appendChild(input);
    },
    actions: [{ id: 'ok', label: '확인' }],
  });

async function setup(): Promise<{ k: Kit; detach: () => void }> {
  const k = mountKit();
  kits.push(k);
  const runtime = await createPluginRuntime({ web: true, plugins: [dialogPlugin] });
  const detach = runtime.attach(k.editor);
  await k.frame();
  return { k, detach };
}

const layerOf = (k: Kit): HTMLElement | null =>
  k.root.querySelector<HTMLElement>(':scope > [data-erd-dialog-layer]');
const dialogsOf = (k: Kit): HTMLElement[] => [
  ...k.root.querySelectorAll<HTMLElement>('[data-erd-dialog-layer] [role="dialog"]'),
];
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe('대화상자 층과 알림 영역의 자리 — 결정 D-M2-1', () => {
  it('web 런타임이 붙지 않은 편집기 루트에는 층도 알림 영역도 없다', () => {
    const k = mountKit();
    kits.push(k);
    expect(k.root.querySelector('[data-erd-dialog-layer]')).toBeNull();
    expect(k.root.querySelector('[data-erd-announcer]')).toBeNull();
  });

  it('web 런타임을 붙이면 루트 바로 아래에 층과 aria-live 알림 영역이 생기고, 떼면 둘 다 사라진다', async () => {
    const { k, detach } = await setup();
    expect(layerOf(k)).not.toBeNull();
    const announcer = k.root.querySelector(':scope > [data-erd-announcer]') as HTMLElement;
    expect(announcer.getAttribute('aria-live')).toBe('polite');
    detach();
    expect(k.root.querySelector('[data-erd-dialog-layer]')).toBeNull();
    expect(k.root.querySelector('[data-erd-announcer]')).toBeNull();
  });
});

describe('대화상자 층 — AC-PLG2-007', () => {
  it('열자 초점이 입력칸, 모달 Tab 셋·Shift+Tab 넷이 층 안에서 돈다. F6은 구역을 바꾸지 않고, Esc는 cancel과 초점 돌려주기', async () => {
    const { k } = await setup();
    const opener = document.createElement('button');
    k.root.appendChild(opener);
    opener.focus();
    const result = ask();
    await tick();
    const [dialog] = dialogsOf(k);
    expect(dialog?.getAttribute('aria-modal')).toBe('true');
    const title = k.root.querySelector(`#${dialog?.getAttribute('aria-labelledby') as string}`);
    expect(title?.textContent).toBe('이름 묻기');
    const input = dialog?.querySelector('input') as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    const layer = layerOf(k) as HTMLElement;
    for (let i = 0; i < 3; i++) {
      key(document.activeElement as HTMLElement, 'Tab');
      expect(layer.contains(document.activeElement)).toBe(true);
    }
    for (let i = 0; i < 4; i++) {
      key(document.activeElement as HTMLElement, 'Tab', { shiftKey: true });
      expect(layer.contains(document.activeElement)).toBe(true);
    }
    const before = document.activeElement;
    const f6 = key(before as HTMLElement, 'F6');
    expect(document.activeElement).toBe(before);
    expect(f6.defaultPrevented).toBe(false);
    key(document.activeElement as HTMLElement, 'Escape');
    await expect(result).resolves.toBe('cancel');
    expect(dialogsOf(k)).toHaveLength(0);
    expect(document.activeElement).toBe(opener);
  });

  it('층이 엔진 키보다 먼저 keydown을 받아 전파를 멈춘다(루트·캔버스 듣개에 닿지 않음)', async () => {
    const { k } = await setup();
    let reached = 0;
    const onRoot = (): void => void reached++;
    k.root.addEventListener('keydown', onRoot);
    void ask();
    await tick();
    key(document.activeElement as HTMLElement, 'z', { ctrlKey: true });
    key(document.activeElement as HTMLElement, 'Delete');
    expect(reached).toBe(0);
    k.root.removeEventListener('keydown', onRoot);
  });

  it('"확인" → 동작 id. 열린 채 둘째를 부르면 첫째가 닫힌 뒤 열린다(동시에 열린 대화상자 1개)', async () => {
    const { k } = await setup();
    const first = ask('첫째');
    const second = ask('둘째');
    await tick();
    expect(dialogsOf(k)).toHaveLength(1);
    const ok = [...(dialogsOf(k)[0]?.querySelectorAll('button') ?? [])].find(
      (b) => b.textContent === '확인',
    );
    ok?.click();
    await expect(first).resolves.toBe('ok');
    await tick();
    const open = dialogsOf(k);
    expect(open).toHaveLength(1);
    expect(open[0]?.querySelector('h2')?.textContent).toBe('둘째');
    const cancel = [...(open[0]?.querySelectorAll('button') ?? [])].at(-1) as HTMLButtonElement;
    cancel.click();
    await expect(second).resolves.toBe('cancel');
  });

  it('열린 채 떼면 cancel로 닫고 층을 지운다', async () => {
    const { k, detach } = await setup();
    const result = ask();
    await tick();
    detach();
    await expect(result).resolves.toBe('cancel');
    expect(k.root.querySelector('[data-erd-dialog-layer]')).toBeNull();
  });

  it('내장 UI가 없는 편집기: unavailable, DOM 변화 0', async () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    const editor = createErd(host, { schema: s0Schema() });
    const runtime = await createPluginRuntime({ web: true, plugins: [dialogPlugin] });
    const html = document.body.innerHTML;
    runtime.attach(editor);
    await expect(ask()).resolves.toBe('unavailable');
    expect(document.body.innerHTML).toBe(html);
    editor.release();
  });
});
