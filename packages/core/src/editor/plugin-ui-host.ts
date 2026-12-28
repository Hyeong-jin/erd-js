// 플러그인 화면 등록부 곁길 (SPEC-PLUGIN-002 design.md §4). 런타임(@erd-js/core/plugins)이 web 붙이기에서 한 화면 등록을 여기에 두고,
// 내장 UI(@erd-js/core/ui)가 마운트 때 구독해 그린다. 두 진입점이 서로를 import하지 않고 이 모듈만 함께 쓴다. createErd는 import하지 않는다.
// 모듈 최상위에는 WeakMap 하나만 있다(DOM 전역 접근 없음, REQ-ENG-024).

/** 자리 함수가 돌려준 손잡이. 런타임이 감싸 던지지 않는다(던지면 그 플러그인을 떼고 아무것도 하지 않는다) */
export interface PluginSlotHandle {
  update(): void;
  destroy(): void;
}

/** 섹션 대상 종류 */
export type PluginSectionKind = 'table' | 'column' | 'relationship';

export interface RegisteredSection {
  readonly pluginId: string;
  readonly id: string;
  readonly title: string;
  readonly targets: readonly PluginSectionKind[];
  /** 런타임이 감싼 render. 플러그인이 던졌으면 null이고 그 플러그인은 이미 떼어졌다 */
  render(el: HTMLElement, target: { kind: PluginSectionKind; id: string }): PluginSlotHandle | null;
}

export interface RegisteredPanel {
  readonly pluginId: string;
  readonly id: string;
  readonly title: string;
  /** 런타임이 감싼 render. 플러그인이 던졌으면 null */
  render(el: HTMLElement): PluginSlotHandle | null;
  /** 내장 UI가 그린 뒤 채운다: 패널이 보이면 첫 컨트롤에 초점을 주고 참 */
  focus: (() => boolean) | null;
}

export interface RegisteredCommand {
  readonly pluginId: string;
  /** `<pluginId>:<name>` */
  readonly id: string;
  readonly label: string;
  readonly placements: readonly string[];
  readonly targets: readonly string[] | undefined;
  readonly key: string | undefined;
  readonly edits: boolean;
  /** 런타임이 감싼 run(던지지 않는다) */
  run(target?: { kind: string; id: string }): void;
}

/** 대화상자 서비스(SPEC-PLUGIN-002 M2, 내장 UI가 마운트 때 채움) */
export interface PluginDialogService {
  open(def: unknown): Promise<string>;
}

export interface PluginUiRegistry {
  readonly sections: RegisteredSection[];
  readonly panels: RegisteredPanel[];
  readonly commands: RegisteredCommand[];
  /** 빠진 플러그인 안내(런타임이 채움). 없으면 빈 배열 */
  missing: () => readonly { readonly id: string; readonly message: string }[];
  /**
   * 이 편집기에 붙어 있는 web 단계 런타임 수(SPEC-PLUGIN-002 M2 결정 D-M2-1). 0보다 클 때만 내장 UI가 루트에 대화상자 층과 알림 영역을 둔다
   * (모든 부품을 끈 루트에는 캔버스 호스트만 — SPEC-UI-001 AC-UI-001)
   */
  hosts: number;
  dialogs: PluginDialogService | null;
  /** 알림 영역에 쓴다. quiet이면 보이는 토스트를 띄우지 않는다(점검 결과 수 알림, SPEC-PLUGIN-002 M4) */
  announce: ((text: string, quiet?: boolean) => void) | null;
  /** 등록이 바뀌면 부를 듣는 쪽. 해제 함수를 돌려준다 */
  subscribe(listener: () => void): () => void;
  /** 등록·해제 뒤 런타임이 부른다 */
  notify(): void;
}

const registries = new WeakMap<object, PluginUiRegistry>();

// @MX:ANCHOR: [AUTO] 플러그인 화면 등록부의 단일 진입점 — 런타임 web 단계(plugins/web.ts), 속성 패널 섹션(ui/inspector.ts),
// 패널 모음(ui/plugin-panels.ts)이 같은 편집기의 같은 객체를 읽고 쓴다
// @MX:REASON: /ui와 /plugins는 서로를 import하지 않는다(plugins-separation). 이 곁길이 둘을 잇는 유일한 길이라 모양을 바꾸면 두 진입점이 함께 깨진다
/** 편집기의 화면 등록부. 없으면 만든다 */
export function pluginUi(editor: object): PluginUiRegistry {
  let registry = registries.get(editor);
  if (!registry) {
    const listeners = new Set<() => void>();
    registry = {
      sections: [],
      panels: [],
      commands: [],
      missing: () => [],
      hosts: 0,
      dialogs: null,
      announce: null,
      subscribe(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      notify() {
        for (const listener of [...listeners]) listener();
      },
    };
    registries.set(editor, registry);
  }
  return registry;
}
