// 플러그인 context의 M3 몫(SPEC-PLUGIN-001 REQ-PLG-011·013, design.md §3.3·S-10): 스냅숏·조회·처리기 등록·실행 거절.
// 처리기 예외를 잡아 떼어 내기(handler-threw)와 데이터·상태 저장소는 M4 런타임이 이 위에 얹는다.
import type { ErdEditor } from '../editor/types.js';
import type { EditorEventName, EditorListener } from '../editor/events.js';
import { pluginHost, type PluginHost } from '../editor/plugin-host.js';
import type { Command, CommandResult } from '../model/commands/types.js';
import { fail, type PluginFailureReason } from './data.js';
import { findElement, type FoundElement, type SchemaSnapshot } from './snapshot.js';

/**
 * 한 런타임(편집기)에 붙은 플러그인들이 함께 보는 처리기 깊이. 0보다 크면 어느 플러그인의 처리기가 도는 중이다.
 * 엔진은 이 값을 모른다(엔진 0바이트, design.md S-10)
 */
export interface PluginGate {
  depth: number;
}

export const createPluginGate = (): PluginGate => ({ depth: 0 });

/** 처리기 안 실행 거절 결과. 던지지 않고 돌려준다 */
export type PluginExecuteResult =
  CommandResult | { readonly ok: false; readonly reason: PluginFailureReason };

export interface EditorPluginContextM3 {
  /** 지금 스키마 스냅숏(깊은 읽기 전용, 알린 변경마다 새 객체) */
  schema(): SchemaSnapshot;
  /** ID로 테이블·컬럼·관계 찾기. 없으면 undefined */
  find(id: string): FoundElement | undefined;
  /** 편집기 알림 등록. 처리기가 도는 동안은 execute가 거절된다. 해제 함수를 돌려준다 */
  on<K extends EditorEventName>(type: K, handler: EditorListener<K>): () => void;
  /** 명령 실행. 플러그인 처리기 안이면 plugin-execute-in-change로 거절한다 */
  execute(command: Command): PluginExecuteResult;
}

/** createErd로 만든 편집기의 곁길. 아니면 TypeError(호출자 잘못) */
export function requireHost(editor: ErdEditor): PluginHost {
  const host = pluginHost(editor);
  if (host === undefined) throw new TypeError('editor was not created by createErd');
  return host;
}

export function createEditorPluginContext(
  editor: ErdEditor,
  options: { readonly pluginId: string; readonly gate: PluginGate },
): EditorPluginContextM3 {
  const host = requireHost(editor);
  const { gate, pluginId } = options;
  const schema = (): SchemaSnapshot => host.getSchema();
  return {
    schema,
    find: (id) => findElement(schema(), id),
    on(type, handler) {
      return editor.on(type, ((value: never) => {
        gate.depth++;
        try {
          (handler as (v: never) => void)(value);
        } finally {
          gate.depth--;
        }
      }) as EditorListener<typeof type>);
    },
    execute(command) {
      if (gate.depth > 0) {
        return fail(
          'plugin-execute-in-change',
          `plugin ${pluginId} cannot execute a command while a plugin handler is running`,
        );
      }
      return editor.execute(command);
    },
  };
}
