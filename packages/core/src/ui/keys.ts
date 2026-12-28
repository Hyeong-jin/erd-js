// 메뉴·도구 막대의 단축키 표시(2026-12-22 사용자 요청). 동작에 걸린 첫 키를 플랫폼 표기(macOS는 기호, 그 밖은 "Ctrl+Z")로 바꿔
// 툴팁(title)·메뉴 오른쪽(data-erd-key, style.ts의 ::after)·aria-keyshortcuts에 단다. 키는 엔진 키 지도에서 읽고, 호스트가 키를 대신 받으면
// (VS Code 명령 단축키) erdUi 옵션 shortcuts가 이긴다. 접근 이름과 textContent는 바꾸지 않는다.
import { canvasToolChannel } from '../editor/ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import type { KeyAction } from '../interaction/shortcuts.js';
import { busOf } from './bus.js';
import { LABELS } from './labels.js';

/** 표시할 동작: 엔진 키 지도의 동작과, 지도 밖(시스템 클립보드 이벤트)인 복사·붙여넣기 */
export type ShownAction = KeyAction | 'copy' | 'paste';

const CLIPBOARD: Readonly<Record<'copy' | 'paste', string>> = { copy: 'Mod+C', paste: 'Mod+V' };
// 기호는 문구 표(labels.ts keySymbols) 한 글자씩이다. 앞 넷은 macOS 메뉴 관례 차례(Ctrl, Option, Shift, Cmd), 다음 넷은 화살표, 끝 셋은 macOS 자판 글쇠
const MAC_MODS = ['ctrl', 'alt', 'shift', 'meta'] as const;
const ARROWS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const MAC_KEYS = ['Backspace', 'Delete', 'Enter'];

/** 키 문자열("Shift+Mod+Z") → 화면 표기 */
export function formatKey(text: string, mac: boolean, symbols: string = LABELS.keySymbols): string {
  const parts = text.split('+');
  const key = parts.pop() ?? '';
  const mods = parts.map((p) => p.toLowerCase());
  const named = [...ARROWS, ...(mac ? MAC_KEYS : [])].indexOf(key);
  const face = named < 0 ? key : (symbols[MAC_MODS.length + named] ?? key);
  if (!mac) {
    return [
      ...(mods.some((m) => m === 'mod' || m === 'ctrl') ? ['Ctrl'] : []),
      ...(mods.includes('alt') ? ['Alt'] : []),
      ...(mods.includes('shift') ? ['Shift'] : []),
      face,
    ].join('+');
  }
  const on = new Set(mods.map((m) => (m === 'mod' ? 'meta' : m)));
  return MAC_MODS.map((m, i) => (on.has(m) ? (symbols[i] ?? '') : '')).join('') + face;
}

/** 그 동작의 첫 키(키 문자열). 걸린 키가 없으면 null. 삭제는 macOS 자판에 있는 Backspace를 먼저 보인다 */
function keyOf(editor: ErdEditor, action: ShownAction): { text: string; mac: boolean } | null {
  const bus = busOf(editor);
  const channel = canvasToolChannel(bus.canvasHost);
  const mac = channel?.mac === true;
  if (action === 'copy' || action === 'paste') return { text: CLIPBOARD[action], mac };
  const given = bus.shortcuts[action];
  const keys = (given === undefined ? channel?.actionKeys(action) : given) ?? [];
  const text = mac && action === 'delete' && keys.includes('Backspace') ? 'Backspace' : keys[0];
  return text === undefined ? null : { text, mac };
}

/** "이름 (키)". 걸린 키가 없으면 이름만 */
export function withKey(editor: ErdEditor, label: string, action: ShownAction): string {
  const key = keyOf(editor, action);
  return key
    ? `${label} (${formatKey(key.text, key.mac, busOf(editor).labels.keySymbols)})`
    : label;
}

/** 단추·메뉴 항목에 단축키를 단다. title이 있으면 "이름 (키)"로 바꾼다. 걸린 키가 없으면 그대로 둔다 */
export function showKey<T extends HTMLElement>(node: T, editor: ErdEditor, action: ShownAction): T {
  const key = keyOf(editor, action);
  if (!key) return node;
  node.dataset.erdKey = formatKey(key.text, key.mac, busOf(editor).labels.keySymbols);
  node.setAttribute(
    'aria-keyshortcuts',
    key.text.replace('Mod', key.mac ? 'Meta' : 'Control').replace('Ctrl', 'Control'),
  );
  if (node.title) node.title = `${node.title} (${node.dataset.erdKey})`;
  return node;
}
