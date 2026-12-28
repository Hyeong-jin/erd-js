// 붙이기 단계(SPEC-PLUGIN-001 REQ-PLG-016~018, design.md §3.3·§6 3·4단계·§6.1).
// 편집기마다 플러그인을 차례로 붙이고, 그 붙이기에서 한 등록(복사 훅, 처리기, 반환 정리 함수)을 기록한다.
// 붙이기가 던지면 기록을 거꾸로 되돌린다(attach-threw). 감싼 처리기·복사 훅이 던지면 그 편집기에서 떼고 실패로 알린다.
import type { ErdEditor } from '../editor/types.js';
import type { EditorEventName, EditorListener } from '../editor/events.js';
import type { Command } from '../model/commands/types.js';
import type { JsonValue, Schema } from '../model/types.js';
import { createClipboardBridge } from './clipboard.js';
import {
  createEditorPluginContext,
  createPluginGate,
  type PluginExecuteResult,
} from './context.js';
import {
  fail,
  pluginDataCommands,
  readPluginData,
  type DataScope,
  type PluginClipboardHooks,
  type PluginDataCommandsResult,
  type PluginDataReadResult,
  type PluginDataSource,
  type PluginFailureReason,
} from './data.js';
import type { PluginReasonCode, PluginSlot } from './manifest.js';
import type { FoundElement, SchemaSnapshot } from './snapshot.js';
import { createWebContext, type WebPluginContext } from './web.js';

/** 플러그인별 상태 저장소(design.md §6 5단계). 런타임 안 메모리이고 떼고 다시 붙여도 남는다 */
export interface PluginState {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

/** 붙이기 단계 context(design.md §3.3, plugin-api `EditorPluginContext`). DOM·편집기 객체·저장소는 없다 */
export interface EditorPluginContext {
  readonly pluginId: string;
  readonly apiVersion: string;
  readonly logicalTypes: readonly string[];
  readonly state: PluginState;
  schema(): SchemaSnapshot;
  find(id: string): FoundElement | undefined;
  on<K extends EditorEventName>(type: K, handler: EditorListener<K>): () => void;
  execute(command: Command): PluginExecuteResult;
  readonly data: {
    get(scope: DataScope, id?: string): PluginDataReadResult;
    set(
      scope: DataScope,
      id: string | undefined,
      value: JsonValue,
    ): PluginExecuteResult | PluginDataCommandsResult;
  };
}

/** 붙일 수 있는 실린 플러그인 하나 */
export interface AttachablePlugin {
  readonly id: string;
  readonly apiVersion: string;
  readonly logicalTypes: readonly string[];
  readonly state: PluginState;
  /** 데이터 읽기 정보(id, 선언 파일 `data.version`, 기여한 migrate) */
  readonly data: PluginDataSource;
  /** 모듈의 attach(없으면 등록만) */
  readonly attach?: ((context: EditorPluginContext) => unknown) | undefined;
  /** editor 자리의 clipboard 기여(없으면 훅 없음) */
  readonly clipboard?: PluginClipboardHooks | undefined;
  /** web 부분(SPEC-PLUGIN-002 §2). 런타임이 `web: true`이고 parts.web이 있을 때만 있다 */
  readonly web?: AttachableWeb | undefined;
}

/** 붙일 web 부분: 런타임마다 한 번 불러온 모듈(실패면 null과 오류) */
export interface AttachableWeb {
  readonly module: {
    readonly attach?: ((context: WebPluginContext) => unknown) | undefined;
  } | null;
  readonly error: unknown;
  readonly slots: ReadonlySet<PluginSlot>;
  readonly locale: string;
  readonly exports: Readonly<Record<string, unknown>>;
}

/** 실패 알림: 플러그인 id와 이유 */
export type PluginFailureReport = (pluginId: string, reason: PluginFailureReason) => void;

const reasonOf = (code: PluginReasonCode, what: string, error: unknown): PluginFailureReason =>
  fail(code, `${what}: ${error instanceof Error ? error.message : String(error)}`).reason;

/** attach 반환값의 정리 함수들: 함수 하나, 함수 배열, 그 밖은 없음 */
const cleanupsOf = (value: unknown): (() => void)[] =>
  typeof value === 'function'
    ? [value as () => void]
    : Array.isArray(value)
      ? value.filter((v): v is () => void => typeof v === 'function')
      : [];

/**
 * 편집기 하나에 플러그인들을 받은 차례로 붙인다. 떼기 함수(모두 거꾸로 떼기)를 돌려준다.
 * 같은 편집기의 플러그인들은 처리기 깊이(실행 거절, S-10)와 복사 훅 자리를 함께 쓴다
 */
export function attachPlugins(
  editor: ErdEditor,
  plugins: readonly AttachablePlugin[],
  report: PluginFailureReport,
): () => void {
  const gate = createPluginGate();
  const detachers = new Map<string, () => void>();
  const bridge = createClipboardBridge(editor, (pluginId, error) => {
    detachers.get(pluginId)?.();
    report(pluginId, reasonOf('clipboard-hook-threw', 'clipboard hook threw', error));
  });
  for (const plugin of plugins) detachers.set(plugin.id, attachOne(plugin));
  return () => {
    for (const detach of [...detachers.values()].reverse()) detach();
  };

  function attachOne(plugin: AttachablePlugin): () => void {
    const { id: pluginId } = plugin;
    const records: (() => void)[] = [];
    let live = true;
    const detach = (): void => {
      if (!live) return;
      live = false;
      for (const undo of records.reverse()) {
        try {
          undo();
        } catch {
          // 정리 함수의 예외는 나머지 정리를 막지 않는다
        }
      }
    };
    const base = createEditorPluginContext(editor, { pluginId, gate });
    const versions = { [pluginId]: plugin.data.version };
    const context: EditorPluginContext = {
      pluginId,
      apiVersion: plugin.apiVersion,
      logicalTypes: plugin.logicalTypes,
      state: plugin.state,
      schema: base.schema,
      find: base.find,
      // @MX:WARN: [AUTO] 플러그인 처리기를 감싸 동기 예외만 가둔다. 비동기 오류(Promise 거부)와 긴 동기 작업은 빠져나간다
      // @MX:REASON: REQ-PLG-018 — 던지면 그 편집기에서 떼고 handler-threw. 다시 던지지 않아 호스트 execute 밖으로 튀지 않는다(S-9)
      on(type, handler) {
        const off = base.on(type, ((value: never) => {
          if (!live) return;
          try {
            (handler as (v: never) => void)(value);
          } catch (error) {
            detach();
            report(pluginId, reasonOf('handler-threw', `handler for ${type} threw`, error));
          }
        }) as EditorListener<typeof type>);
        let done = false;
        const remove = (): void => {
          if (done) return;
          done = true;
          off();
        };
        records.push(remove);
        return remove;
      },
      execute: base.execute,
      data: {
        get: (scope, id) => readPluginData(base.schema() as Schema, plugin.data, scope, id),
        set(scope, id, value) {
          const write =
            id === undefined ? { pluginId, scope, value } : { pluginId, scope, id, value };
          const made = pluginDataCommands(base.schema() as Schema, [write], versions);
          return made.ok ? base.execute(made.command) : made;
        },
      },
    };
    const { clipboard } = plugin;
    if (clipboard !== undefined) {
      records.push(bridge.add({ id: pluginId, version: plugin.data.version, hooks: clipboard }));
    }
    if (plugin.attach !== undefined) {
      try {
        records.push(...cleanupsOf(plugin.attach(context)));
      } catch (error) {
        detach();
        report(pluginId, reasonOf('attach-threw', 'attach threw', error));
      }
    }
    // web 단계(SPEC-PLUGIN-002 §2.2): core 붙이기 바로 뒤, 같은 기록에 이어 등록한다. 실패하면 core 몫까지 거꾸로 되돌린다
    const { web } = plugin;
    if (live && web !== undefined) {
      if (web.module === null) {
        detach();
        report(pluginId, reasonOf('import-failed', 'web part import failed', web.error));
      } else if (web.module.attach !== undefined) {
        const webContext = createWebContext(context, {
          editor,
          slots: web.slots,
          records,
          locale: web.locale,
          exports: web.exports,
          live: () => live,
          threw(error) {
            detach();
            report(pluginId, reasonOf('slot-threw', 'slot function threw', error));
          },
        });
        try {
          records.push(...cleanupsOf(web.module.attach(webContext)));
        } catch (error) {
          detach();
          const undeclared = (error as { code?: unknown } | null)?.code === 'undeclared-slot';
          report(
            pluginId,
            undeclared
              ? reasonOf('undeclared-slot', 'web attach used an undeclared slot', error)
              : reasonOf('attach-threw', 'web attach threw', error),
          );
        }
      }
    }
    return detach;
  }
}
