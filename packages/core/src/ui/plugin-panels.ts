// 플러그인 패널 모음 (SPEC-PLUGIN-002 REQ-PLG2-004, design.md §5.2). 속성 패널 자리 안, 부품 뒤에 `div[data-erd-plugin-panels]` 하나를 두고
// 패널마다 `section[role=region][aria-labelledby]` + h2 제목 + 몸통을 그린다. 패널이 없으면 모음은 hidden이다. 부품 이름(아홉)과 F6 구역(넷)은
// 그대로다: 모음은 속성 패널 구역에 들고, 진입 차례는 regions.ts entryOf가 정한다. 화면 등록부만 읽고 /plugins는 import하지 않는다.
import type { ErdEditor } from '../editor/types.js';
import { pluginUi, type PluginSlotHandle, type RegisteredPanel } from '../editor/plugin-ui-host.js';
import { applyTheme } from './bus.js';
import { el, uniqueDomId } from './dom.js';
import type { UiSubscribe } from './types.js';

interface Placed {
  readonly entry: RegisteredPanel;
  readonly region: HTMLElement;
  readonly handle: PluginSlotHandle | null;
}

/** 초점 줄 수 있는 요소(패널 첫 컨트롤, 대화상자 초점 가두기 ui/dialog.ts가 함께 씀) */
export const FOCUSABLE =
  'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** 속성 패널 자리에 패널 모음을 붙인다(부품 뒤). 돌려준 함수가 패널을 거두고 모음을 뗀다 */
export function attachPluginPanels(
  slot: HTMLElement,
  editor: ErdEditor,
  subscribe: UiSubscribe,
): () => void {
  const doc = slot.ownerDocument;
  const registry = pluginUi(editor);
  const container = el(doc, 'div', { 'data-erd-plugin-panels': true });
  container.hidden = true;
  slot.appendChild(container);
  applyTheme(container, editor);
  let placed: Placed[] = [];

  const sync = (): void => {
    const wanted = registry.panels;
    // 떼어진 패널을 거둔다
    for (const p of placed) {
      if (wanted.includes(p.entry)) continue;
      p.entry.focus = null;
      p.handle?.destroy();
      p.region.remove();
    }
    const kept = new Map(placed.filter((p) => wanted.includes(p.entry)).map((p) => [p.entry, p]));
    const next: Placed[] = [];
    for (const entry of [...wanted]) {
      const old = kept.get(entry);
      if (old) {
        container.appendChild(old.region);
        next.push(old);
        continue;
      }
      const headingId = uniqueDomId('plugin-panel');
      const region = el(doc, 'section', {
        role: 'region',
        'aria-labelledby': headingId,
        'data-erd-plugin-panel': `${entry.pluginId}/${entry.id}`,
      });
      const body = el(doc, 'div', { 'data-erd-plugin-panel-body': true });
      region.append(el(doc, 'h2', { id: headingId }, entry.title), body);
      container.appendChild(region);
      const handle = entry.render(body);
      // render가 던졌으면 그 플러그인은 이미 떼어졌다
      if (handle === null) {
        region.remove();
        continue;
      }
      entry.focus = (): boolean => {
        if (container.hidden || !region.isConnected) return false;
        const target = [...body.querySelectorAll<HTMLElement>(FOCUSABLE)].find(
          (node) => node.tabIndex >= 0 && !(node as HTMLButtonElement).disabled,
        );
        if (!target) return false;
        target.focus();
        return doc.activeElement === target;
      };
      next.push({ entry, region, handle });
    }
    placed = next.filter((p) => registry.panels.includes(p.entry));
    container.hidden = placed.length === 0;
  };

  sync();
  // 모델이 바뀌면 놓인 패널마다 update(던지면 그 플러그인을 뗀다 → 등록 알림으로 sync).
  // 주석을 배열 밖에 두는 까닭: esbuild가 식 안 주석을 dist/ui.js에 남긴다
  const offs = [
    registry.subscribe(sync),
    subscribe('change', () => {
      for (const p of [...placed]) p.handle?.update();
    }),
  ];
  return () => {
    for (const off of offs) off();
    for (const p of placed) {
      p.entry.focus = null;
      p.handle?.destroy();
    }
    placed = [];
    container.remove();
  };
}
