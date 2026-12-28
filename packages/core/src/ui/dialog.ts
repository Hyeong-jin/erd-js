// 플러그인 대화상자 층과 알림 영역 (SPEC-PLUGIN-002 REQ-PLG2-007·008, design.md §5.3·§5.4).
// 결정 D-M2-1(progress.md §E.2 M2): 층 div[data-erd-dialog-layer]와 알림 영역 div[data-erd-announcer]는 web 단계 런타임이 그 편집기에 붙어 있을 때만
// (화면 등록부 hosts > 0) 루트 아래에 있다. 그래서 플러그인이 없는 편집기 루트는 지금과 같다(SPEC-UI-001 AC-UI-001). 런타임은 플러그인 web attach를
// 부르기 전에 hosts를 올리므로 붙이기 동안의 toast도 알림 영역에 쓰인다. 층은 루트 안이라 키를 루트·캔버스 듣개보다 먼저 받고 전파를 멈춘다.
import { pluginUi } from '../editor/plugin-ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import { applyTheme, busOf } from './bus.js';
import { button, el, uniqueDomId } from './dom.js';
import { FOCUSABLE } from './plugin-panels.js';

/** 플러그인이 넘기는 대화상자 정의(design.md §3 DialogDef). 런타임이 모양을 검사하지 않으므로 여기서 읽을 때 글자로 바꾼다 */
interface DialogDef {
  readonly title?: unknown;
  readonly body?: (el: HTMLElement) => void;
  readonly actions?: readonly { readonly id?: unknown; readonly label?: unknown }[];
  readonly modal?: boolean;
}

const TOAST_MS = 5000;

// @MX:ANCHOR: [AUTO] 플러그인 대화상자·토스트의 유일한 화면 — ui.dialog·ui.toast(plugins/web.ts)가 등록부 dialogs·announce로 여기를 부른다
// @MX:REASON: 초점 가두기·돌려주기·줄 세움·전파 멈춤(AC-PLG2-007)과 알림 영역 한 번 읽기(AC-PLG2-008), 층의 있고 없음(D-M2-1)이 이 한 곳의 약속이다
/** 루트에 플러그인 대화상자 층과 알림 영역을 맞춘다(등록부 hosts를 따름). 돌려준 함수가 거둔다 */
export function attachPluginHost(root: HTMLElement, editor: ErdEditor): () => void {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const bus = busOf(editor);
  const registry = pluginUi(editor);
  let layer: HTMLElement | null = null;
  let announcer: HTMLElement | null = null;
  let toast: HTMLElement | null = null;
  let timer = 0;
  /** 열린 대화상자를 'cancel'로 닫는다(없으면 null) */
  let cancel: (() => void) | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  const show = (def: DialogDef): Promise<string> =>
    new Promise((resolve) => {
      const host = layer;
      if (!host) return resolve('cancel');
      const back = doc.activeElement as HTMLElement | null;
      const titleId = uniqueDomId('plugin-dialog');
      const box = el(doc, 'div', {
        role: 'dialog',
        'aria-modal': def.modal === true ? 'true' : undefined,
        'aria-labelledby': titleId,
        'data-erd-dialog': true,
        'data-erd-pop': true,
        'data-erd-panel': true,
      });
      const body = el(doc, 'div');
      try {
        def.body?.(body);
      } catch {
        // 몸통 그리기의 예외는 대화상자를 막지 않는다(동작 단추와 취소는 남는다)
      }
      const done = (id: string): void => {
        if (cancel !== close) return;
        cancel = null;
        box.remove();
        (back?.isConnected ? back : bus.canvasHost)?.focus();
        resolve(id);
      };
      const close = (): void => done('cancel');
      const actions = el(doc, 'div', { 'data-erd-dialog-actions': true });
      for (const a of def.actions ?? []) {
        actions.append(button(doc, String(a.label), () => done(String(a.id))));
      }
      actions.append(button(doc, bus.labels.dialogCancel, close));
      box.append(el(doc, 'h2', { id: titleId }, String(def.title ?? '')), body, actions);
      applyTheme(box, editor);
      host.append(box);
      cancel = close;
      (body.querySelector<HTMLElement>(FOCUSABLE) ?? actions.querySelector('button'))?.focus();
    });

  const announce = (text: string, quiet = false): void => {
    const live = announcer;
    if (!live || !layer) return;
    // 같은 글을 두 번 알려도 읽히게 비운 뒤 다음 프레임에 쓴다(design.md §5.4)
    live.textContent = '';
    win.requestAnimationFrame(() => {
      live.textContent = text;
    });
    if (quiet) return;
    toast?.remove();
    const shown = el(
      doc,
      'div',
      { 'data-erd-toast': true, 'data-erd-pop': true, 'data-erd-panel': true },
      text,
    );
    applyTheme(shown, editor);
    layer.append(shown);
    toast = shown;
    win.clearTimeout(timer);
    timer = win.setTimeout(() => shown.remove(), TOAST_MS) as unknown as number;
  };

  // 층 안의 키: 모두 전파를 멈춘다(F6 구역 이동·엔진 키·플러그인 단축키가 받지 않음). Esc는 취소, 모달의 Tab·Shift+Tab은 층 안에서 돈다
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    const box = (event.target as Element | null)?.closest?.('[role="dialog"]');
    if (!box || event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      cancel?.();
    } else if (event.key === 'Tab' && box.hasAttribute('aria-modal')) {
      event.preventDefault();
      const list = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const at = list.indexOf(doc.activeElement as HTMLElement) + (event.shiftKey ? -1 : 1);
      list[(at + list.length) % list.length]?.focus();
    }
  };
  const onTheme = (): void => {
    for (const child of layer?.children ?? []) applyTheme(child as HTMLElement, editor);
  };

  const sync = (): void => {
    if (registry.hosts > 0 && !layer) {
      layer = el(doc, 'div', { 'data-erd-dialog-layer': true });
      announcer = el(doc, 'div', { 'data-erd-announcer': true, 'aria-live': 'polite' });
      layer.addEventListener('keydown', onKeyDown);
      root.append(layer, announcer);
      registry.announce = announce;
      registry.dialogs = {
        open(def) {
          const next = queue.then(() => show(def as DialogDef));
          queue = next;
          return next;
        },
      };
    } else if (registry.hosts === 0 && layer) {
      cancel?.();
      win.clearTimeout(timer);
      layer.remove();
      announcer?.remove();
      layer = announcer = toast = null;
      registry.announce = null;
      registry.dialogs = null;
    }
  };
  sync();
  const off = registry.subscribe(sync);
  bus.themeListeners.add(onTheme);
  return () => {
    off();
    bus.themeListeners.delete(onTheme);
    const hosts = registry.hosts;
    registry.hosts = 0;
    sync();
    registry.hosts = hosts;
  };
}
