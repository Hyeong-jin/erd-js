// 플러그인 단축키 층 (SPEC-PLUGIN-002 REQ-PLG2-010, design.md §5.6, 실험). web 단계 런타임이 붙일 때 편집기 루트(캔버스 호스트의 부모)에 거품 단계
// keydown 하나를 단다. 엔진 키 처리(캔버스 호스트)가 먼저 받아 쓴 키(defaultPrevented)·입력기 조합·입력칸·대화상자 열림은 넘긴다.
// 묶기 거절은 실패가 아니라 경고(command-key)다: 수식 키(Mod·Ctrl·Alt) 없음, 엔진 기본 키 지도와 같음, F6·Tab·Esc, 다른 명령이 먼저 가진 키
// (플러그인 id가 작은 쪽이 가짐, D-23). 키 문법·Mod 해석은 엔진 키 지도와 같은 parseKey다(macOS면 Mod = ⌘).
import { pluginUi, type RegisteredCommand } from '../editor/plugin-ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import { editorHost } from '../editor/ui-host.js';
import { DEFAULT_KEYMAP, parseKey, type KeyPattern } from '../interaction/shortcuts.js';
import { findElement } from './snapshot.js';
import type { SchemaSnapshot } from './snapshot.js';

const RESERVED = new Set(['F6', 'Tab', 'Escape']);
/** Ctrl·Meta·Alt 비트(Shift만으로는 수식 키가 아니다) */
const MODIFIERS = 2 | 4 | 8;
const EDITABLE = 'input,textarea,select,[contenteditable]:not([contenteditable="false"])';

const same = (a: KeyPattern, b: KeyPattern): boolean => a.key === b.key && a.mods === b.mods;

// @MX:WARN: [AUTO] 루트 keydown에서 플러그인 명령을 부르고 preventDefault한다. 엔진·입력칸·입력기·대화상자 조건을 지나야만 한다
// @MX:REASON: 넘김 조건을 빼면 플러그인이 엔진 키(Mod+Z 등)·한글 조합·입력칸 글자를 가로챈다(AC-PLG2-010). 실험 자리라 기본 단축키는 두지 않는다
/** 편집기에 단축키 층을 단다. 묶지 못한 키는 warn으로 알린다(등록이 바뀔 때마다 다시 맞춤). 돌려준 함수가 뗀다 */
export function attachShortcuts(
  editor: ErdEditor,
  schema: () => SchemaSnapshot,
  warn: (command: RegisteredCommand, key: string) => void,
): () => void {
  const registry = pluginUi(editor);
  const root = editorHost(editor)?.canvasHost.parentElement ?? null;
  const mac = /Mac|iPhone|iPad|iPod/.test(
    root?.ownerDocument.defaultView?.navigator.platform ?? '',
  );
  const engine = Object.values(DEFAULT_KEYMAP)
    .flat()
    .map((text) => parseKey(text, mac) as KeyPattern);
  let bound: (readonly [KeyPattern, RegisteredCommand])[] = [];
  const rebuild = (): void => {
    bound = [];
    const sorted = [...registry.commands].sort((a, b) =>
      a.pluginId < b.pluginId ? -1 : a.pluginId > b.pluginId ? 1 : 0,
    );
    for (const command of sorted) {
      if (command.key === undefined) continue;
      const p = parseKey(command.key, mac);
      if (
        !p ||
        !(p.mods & MODIFIERS) ||
        RESERVED.has(p.key) ||
        engine.some((e) => same(e, p)) ||
        bound.some(([b]) => same(b, p))
      ) {
        warn(command, command.key);
      } else bound.push([p, command]);
    }
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if ((event.target as Element | null)?.closest?.(EDITABLE)) return;
    if (root?.querySelector('[data-erd-dialog-layer] [role="dialog"]')) return;
    const mods =
      (event.shiftKey ? 1 : 0) |
      (event.ctrlKey ? 2 : 0) |
      (event.metaKey ? 4 : 0) |
      (event.altKey ? 8 : 0);
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const hit = bound.find(([p]) => p.mods === mods && p.key === key);
    if (!hit) return;
    event.preventDefault();
    const ids = editor.getSelection();
    const found = ids.length === 1 ? findElement(schema(), ids[0] as string) : undefined;
    hit[1].run(found ? { kind: found.kind, id: ids[0] as string } : undefined);
  };
  rebuild();
  const off = registry.subscribe(rebuild);
  root?.addEventListener('keydown', onKeyDown);
  return () => {
    off();
    root?.removeEventListener('keydown', onKeyDown);
  };
}
