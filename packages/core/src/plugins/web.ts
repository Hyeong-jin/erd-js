// web 단계 context (SPEC-PLUGIN-002 REQ-PLG2-001·002·005·006, design.md §2·§3·§4).
// 붙이기 context에 ui·theme()·locale·tokens·exports 다섯을 이 차례로 더한다. ui 함수는 선언한 자리만 부를 수 있고(아니면 undeclared-slot으로
// 던져 붙이기가 되돌아감), 한 등록은 그 플러그인의 등록 기록에 이어 남아 떼면 함께 거둬진다. 화면 등록은 편집기 곁길(editor/plugin-ui-host.ts)에
// 두고 내장 UI가 그린다. 편집기 객체·DOM 요소·문서는 context에 넣지 않는다.
import { pluginHost, type Decoration } from '../editor/plugin-host.js';
import type { ErdEditor } from '../editor/types.js';
import {
  pluginUi,
  type PluginSectionKind,
  type PluginSlotHandle,
} from '../editor/plugin-ui-host.js';
import { editorHost } from '../editor/ui-host.js';
import { UI_TOKENS } from '../ui/tokens.js';
import type { EditorPluginContext } from './attach.js';
import type { PluginSlot } from './manifest.js';
import { addPluginStyle } from './style.js';

/** 자리 함수가 돌려줄 수 있는 손잡이 */
export interface SlotHandle {
  update?(): void;
  destroy?(): void;
}

export interface SectionDef {
  readonly id: string;
  readonly title: string;
  readonly targets: readonly PluginSectionKind[];
  /** 손잡이(SlotHandle)를 돌려주면 update·destroy를 부른다. 그 밖의 값은 무시한다 */
  render(el: HTMLElement, target: { kind: PluginSectionKind; id: string }): unknown;
}

export interface PanelDef {
  readonly id: string;
  readonly title: string;
  /** 손잡이(SlotHandle)를 돌려주면 update·destroy를 부른다. 그 밖의 값은 무시한다 */
  render(el: HTMLElement): unknown;
}

export interface PanelController {
  /** 패널이 보이면 첫 컨트롤에 초점을 주고 참, 아니면 거짓 */
  focus(): boolean;
}

export interface CommandDef {
  readonly name: string;
  readonly label: string;
  run(target?: { kind: string; id: string }): void;
  readonly placements: readonly ('toolbar' | 'contextMenu' | 'importExportMenu')[];
  readonly targets?: readonly ('table' | 'column' | 'relationship' | 'canvas')[];
  readonly key?: string;
  readonly edits?: boolean;
}

/** web context의 ui(design.md §3). 함수마다 자리가 있다: toast는 dialog, style은 theme 자리 */
export interface PluginUi {
  section(def: SectionDef): void;
  panel(def: PanelDef): PanelController;
  dialog(def: unknown): Promise<string>;
  toast(text: string): void;
  command(def: CommandDef): void;
  decorate(list: readonly unknown[]): void;
  style(cssText: string): void;
}

/** web 붙이기 context(design.md §3) */
export interface WebPluginContext extends EditorPluginContext {
  readonly ui: PluginUi;
  theme(): 'light' | 'dark';
  readonly locale: string;
  readonly tokens: readonly string[];
  readonly exports: Readonly<Record<string, unknown>>;
}

export interface WebContextOptions {
  readonly editor: ErdEditor;
  /** 선언한 자리 */
  readonly slots: ReadonlySet<PluginSlot>;
  /** 그 플러그인의 등록 기록(떼면 거꾸로 되돌린다) */
  readonly records: (() => void)[];
  readonly locale: string;
  readonly exports: Readonly<Record<string, unknown>>;
  /** 아직 붙어 있는가 */
  readonly live: () => boolean;
  /** 자리 함수가 동기로 던졌다: 떼고 slot-threw로 알린다 */
  readonly threw: (error: unknown) => void;
}

const SECTION_KINDS: readonly string[] = ['table', 'column', 'relationship'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const DECORATION_TOKENS: readonly string[] = ['info', 'warning', 'error', 'accent'];

/** 장식 항목 검사(spec.md REQ-PLG2-011): 맞으면 읽은 값의 사본, 틀리면 null. 강조는 컬럼만, 글은 비지 않은 문자열 */
function decorationOf(item: unknown): Decoration | null {
  if (!isObject(item) || !isObject(item['target'])) return null;
  const target = item['target'];
  const targetKind = target['kind'];
  const id = target['id'];
  const kind = item['kind'];
  const token = item['token'];
  const text = item['text'];
  if (
    (targetKind !== 'table' && targetKind !== 'column') ||
    typeof id !== 'string' ||
    (kind !== 'badge' && (kind !== 'highlight' || targetKind !== 'column')) ||
    !DECORATION_TOKENS.includes(token as string) ||
    typeof text !== 'string' ||
    text === ''
  )
    return null;
  return {
    target: { kind: targetKind, id },
    kind,
    token: token as Decoration['token'],
    text,
  };
}

/** 자리·글 꼴이 틀린 정의는 호출자 잘못(TypeError). 붙이기 안이면 attach-threw가 된다 */
function defOf(
  def: unknown,
  what: string,
): Record<string, unknown> & { id: string; title: string } {
  if (
    !isObject(def) ||
    typeof def['id'] !== 'string' ||
    typeof def['title'] !== 'string' ||
    typeof def['render'] !== 'function'
  ) {
    throw new TypeError(`ui.${what} needs id, title and render`);
  }
  return def as Record<string, unknown> & { id: string; title: string };
}

// @MX:ANCHOR: [AUTO] web 붙이기 context를 만드는 곳 — 런타임 붙이기(attach.ts)가 web 부분마다 한 번 부르고, 화면 등록은 모두 여기를 지난다
// @MX:REASON: 멤버 다섯의 이름·차례(REQ-PLG2-002), 선언 안 한 자리의 undeclared-slot, 등록이 같은 기록에 남아 떼면 거둬지는 것이 AC-PLG2-001·002의 계약이다
/** web 붙이기 context를 만든다. 등록은 options.records에 해제 함수로 남는다 */
export function createWebContext(
  base: EditorPluginContext,
  options: WebContextOptions,
): WebPluginContext {
  const { editor, slots, records, live, threw } = options;
  const { pluginId } = base;
  const registry = pluginUi(editor);
  const need = (slot: PluginSlot, name: string): void => {
    if (!slots.has(slot)) {
      throw Object.assign(new Error(`ui.${name} needs the declared slot ${slot}`), {
        code: 'undeclared-slot',
      });
    }
  };
  // @MX:WARN: [AUTO] 자리 함수(render·update·destroy·run, 목록 읽기)를 감싸 동기 예외만 가둔다. 비동기 오류와 긴 동기 작업은 빠져나간다
  // @MX:REASON: REQ-PLG2-005 — 던지면 그 플러그인을 그 편집기에서 떼고 slot-threw. 다시 던지지 않아 내장 UI 그리기가 이어진다
  /** 붙어 있을 때만 부르고, 던지면 떼기를 알린 뒤 거짓을 돌려준다 */
  const call = (fn: () => void): boolean => {
    if (!live()) return false;
    try {
      fn();
      return true;
    } catch (error) {
      threw(error);
      return false;
    }
  };
  /** render를 감싼다: 던지면 null, 아니면 던지지 않는 손잡이 */
  const slotRender =
    <A extends unknown[]>(render: (...args: A) => unknown) =>
    (...args: A): PluginSlotHandle | null => {
      let value: unknown;
      if (!call(() => (value = render(...args)))) return null;
      const method = (name: 'update' | 'destroy') => (): void => {
        call(() => {
          const fn = isObject(value) ? value[name] : undefined;
          if (typeof fn === 'function') fn.call(value);
        });
      };
      return { update: method('update'), destroy: method('destroy') };
    };
  /** 플러그인 id 차례 자리에 넣고(같은 플러그인은 등록 차례), 떼면 빼는 기록을 남긴다 */
  const add = <T extends { readonly pluginId: string }>(list: T[], item: T): void => {
    const at = list.findIndex((other) => other.pluginId > pluginId);
    if (at < 0) list.push(item);
    else list.splice(at, 0, item);
    registry.notify();
    records.push(() => {
      const i = list.indexOf(item);
      if (i >= 0) list.splice(i, 1);
      registry.notify();
    });
  };

  /** 장식을 한 번이라도 두었는가(떼면 지우는 기록은 하나만) */
  let decorated = false;
  const ui: PluginUi = {
    section(def) {
      need('inspector', 'section');
      const d = defOf(def, 'section');
      const targets = d['targets'];
      add(registry.sections, {
        pluginId,
        id: d.id,
        title: d.title,
        targets: (Array.isArray(targets) ? targets : []).filter((t): t is PluginSectionKind =>
          SECTION_KINDS.includes(t as string),
        ),
        render: slotRender(d['render'] as SectionDef['render']),
      });
    },
    panel(def) {
      need('panel', 'panel');
      const d = defOf(def, 'panel');
      const entry = {
        pluginId,
        id: d.id,
        title: d.title,
        render: slotRender(d['render'] as PanelDef['render']),
        focus: null as (() => boolean) | null,
      };
      add(registry.panels, entry);
      return { focus: () => entry.focus?.() ?? false };
    },
    dialog(def) {
      need('dialog', 'dialog');
      // 내장 UI가 없으면(화면 없는 호스트) 열 수 없다(design.md §4). 대화상자 층은 M2에서 채운다
      return registry.dialogs ? registry.dialogs.open(def) : Promise.resolve('unavailable');
    },
    toast(text) {
      need('dialog', 'toast');
      registry.announce?.(String(text));
    },
    command(def) {
      need('command', 'command');
      if (!isObject(def) || typeof def.run !== 'function' || !/^[a-z0-9-]+$/.test(def.name)) {
        throw new TypeError('ui.command needs a name of [a-z0-9-] and run');
      }
      const run = def.run.bind(def);
      add(registry.commands, {
        pluginId,
        id: `${pluginId}:${def.name}`,
        label: String(def.label),
        placements: [...def.placements],
        targets: def.targets === undefined ? undefined : [...def.targets],
        key: def.key,
        edits: def.edits === true,
        run: (target) => void call(() => run(target)),
      });
    },
    decorate(list) {
      need('decoration', 'decorate');
      // 목록·항목 읽기(getter·반복자)는 여기서 한 번만 한다. 던지면 slot-threw(design.md §6.1). 검사를 마친 사본만 곁길에 둔다
      const valid: Decoration[] = [];
      let dropped = 0;
      const read = call(() => {
        for (const item of [...list]) {
          const d = decorationOf(item);
          if (d) valid.push(d);
          else dropped++;
        }
      });
      if (!read) return;
      if (dropped > 0) console.warn(`[${pluginId}] ui.decorate dropped ${dropped} invalid item(s)`);
      const host = pluginHost(editor);
      if (!host) return;
      host.setDecorations(pluginId, valid);
      if (!decorated) {
        decorated = true;
        records.push(() => host.setDecorations(pluginId, []));
      }
    },
    style(cssText) {
      need('theme', 'style');
      const doc = editorHost(editor)?.canvasHost.ownerDocument;
      if (doc) records.push(addPluginStyle(doc, pluginId, String(cssText)));
    },
  };

  return {
    ...base,
    ui,
    theme: () => editor.getTheme(),
    locale: options.locale,
    tokens: Object.keys(UI_TOKENS.light).map((key) => `--erd-${key}`),
    exports: options.exports,
  };
}
