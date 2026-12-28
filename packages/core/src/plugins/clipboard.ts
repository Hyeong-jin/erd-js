// 플러그인 복사·붙여넣기 훅 모음(SPEC-PLUGIN-001 REQ-PLG-014, design.md §5.3·§6.1·S-21·S-22).
// 복사: 플러그인마다 훅 값을 `{ plugins: { [id]: { version, value } } }`로 모아 조각 메타로 싣는다.
// 붙여넣기: 조각에 실린 자기 값을 각 플러그인에 넘기고, 돌아온 데이터 쓰기 전체를 대상마다 명령 하나로 합쳐(pluginDataCommands)
// 붙여넣기와 같은 batch에 더한다. 훅이 던지면 그 플러그인을 떼고 기록한 뒤 다시 던진다(복사는 null, 붙여넣기는 REJECTED).
import type { ErdEditor } from '../editor/types.js';
import type { ClipboardHooks } from '../editor/plugin-host.js';
import type { JsonValue, Schema } from '../model/types.js';
import { isPlainObject } from './manifest.js';
import {
  compareIds,
  PLUGINS_KEY,
  pluginDataCommands,
  type PluginClipboardHooks,
  type PluginDataEntry,
} from './data.js';
import { requireHost } from './context.js';

/** 훅을 낸 플러그인: id, 선언 파일 `data.version`, 훅 */
export interface ClipboardPlugin {
  readonly id: string;
  readonly version: number;
  readonly hooks: PluginClipboardHooks;
}

/**
 * 편집기 하나의 훅 자리. 플러그인을 하나씩 더하고(`add`가 그 플러그인만 빼는 함수를 돌려줌) 모두 뺄 수 있다.
 * 훅이 던지면 그 플러그인을 빼고 `onThrow(pluginId, error)`를 부른 뒤(실패 목록 `clipboard-hook-threw`) 다시 던진다.
 * 든 플러그인이 없으면 훅을 두지 않는다(훅 없는 동작과 바이트까지 같음)
 */
export function createClipboardBridge(
  editor: ErdEditor,
  onThrow: (pluginId: string, error: unknown) => void,
): { add(plugin: ClipboardPlugin): () => void; clear(): void } {
  const host = requireHost(editor);
  let live: ClipboardPlugin[] = [];
  const install = (): void => {
    host.setClipboardHooks(live.length === 0 ? null : hooks);
  };
  const remove = (plugin: ClipboardPlugin): void => {
    if (!live.includes(plugin)) return;
    live = live.filter((p) => p !== plugin);
    install();
  };
  const guarded = <T>(plugin: ClipboardPlugin, call: () => T): T => {
    try {
      return call();
    } catch (error) {
      remove(plugin);
      onThrow(plugin.id, error);
      throw error;
    }
  };
  const hooks: ClipboardHooks = {
    copy(schema, tableIds) {
      const space: Record<string, JsonValue> = {};
      for (const plugin of [...live].sort((a, b) => compareIds(a.id, b.id))) {
        const copy = plugin.hooks.copy;
        if (copy === undefined) continue;
        const value = guarded(plugin, () => copy(schema, tableIds));
        if (value !== undefined) space[plugin.id] = { version: plugin.version, value };
      }
      return Object.keys(space).length === 0 ? undefined : { [PLUGINS_KEY]: space };
    },
    paste(fragment) {
      const carried = fragment.schema.meta?.[PLUGINS_KEY];
      if (!isPlainObject(carried)) return [];
      const schema: Schema = host.getSchema();
      const writes: PluginDataEntry[] = [];
      const versions: Record<string, number> = {};
      for (const plugin of live) {
        const paste = plugin.hooks.paste;
        const entry = carried[plugin.id];
        if (paste === undefined || !isPlainObject(entry) || !Object.hasOwn(entry, 'value'))
          continue;
        const payload = entry['value'] as JsonValue;
        versions[plugin.id] = plugin.version;
        for (const write of guarded(plugin, () => paste(schema, payload))) {
          writes.push({ ...write, pluginId: plugin.id });
        }
      }
      if (writes.length === 0) return [];
      const made = pluginDataCommands(schema, writes, versions);
      // 쓰기가 거절되면(대상 없음·새 판 등) 붙여넣기 전체를 거절한다(REJECTED, 저장소 그대로)
      if (!made.ok) throw new Error(made.reason.message);
      return [made.command];
    },
  };
  return {
    add(plugin) {
      live = [...live, plugin];
      install();
      return () => remove(plugin);
    },
    clear() {
      live = [];
      install();
    },
  };
}

/**
 * 편집기에 플러그인 훅 모음을 한꺼번에 붙인다(createClipboardBridge 위의 얇은 도우미). 붙일 것이 없으면 훅을 두지 않는다.
 * 떼기 함수를 돌려준다
 */
export function attachClipboardPlugins(
  editor: ErdEditor,
  plugins: readonly ClipboardPlugin[],
  onThrow: (pluginId: string) => void,
): () => void {
  const bridge = createClipboardBridge(editor, onThrow);
  for (const plugin of plugins) bridge.add(plugin);
  return () => bridge.clear();
}
