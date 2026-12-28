// 에디터 객체 → 플러그인 곁길 (SPEC-PLUGIN-001 design.md §5.2, S-7).
// 플러그인 런타임(@erd-js/core/plugins)은 공개 API에 없는 두 가지(스키마 스냅숏, 복사·붙여넣기 훅 자리)를 여기서 얻는다.
// 공개 메서드·알림 닫힌 목록(SPEC-ENGINE-001 design.md §8.1)을 늘리지 않으려는 내부 통로다(D-10, ui-host.ts와 같은 모양).
// 모듈 최상위에는 WeakMap 하나만 있다(DOM 전역 접근 없음, REQ-ENG-024).
import type { FragmentContent, PastePlan } from '../clipboard/index.js';
import type { Command } from '../model/commands/types.js';
import type { JsonValue, Schema } from '../model/types.js';

/** 엔진 쪽 복사·붙여넣기 훅. 플러그인마다의 모음·예외 처리는 런타임(plugins/clipboard.ts)이 한다 */
export interface ClipboardHooks {
  /** 복사할 때 조각 스키마의 `meta`로 둘 값. 없으면 조각은 지금과 바이트까지 같다. 던지면 복사는 조각을 만들지 않는다 */
  copy?(schema: Schema, tableIds: readonly string[]): Record<string, JsonValue> | undefined;
  /** 붙여넣기 명령 뒤 같은 `batch`에 더할 명령. 던지면 붙여넣기 전체를 거절한다(REJECTED) */
  paste?(fragment: FragmentContent, plan: PastePlan): readonly Command[];
}

/** 장식 항목(SPEC-PLUGIN-002 design.md §3, 검사를 마친 것). 강조는 컬럼만 */
export interface Decoration {
  readonly target: { readonly kind: 'table' | 'column'; readonly id: string };
  readonly kind: 'badge' | 'highlight';
  readonly token: 'info' | 'warning' | 'error' | 'accent';
  readonly text: string;
}

/** 대상 하나에 합친 장식: 강조·배지 팔레트 번호(0 = 없음, 먼저 온 플러그인 것)와 글(플러그인 id 차례) */
export interface MergedDecoration {
  readonly highlight: number;
  readonly badge: number;
  readonly notes: readonly string[];
}

/** 토큰 → 꾸밈 팔레트 번호(render/palette.ts 이름 차례 + 1: red 1, yellow 2, blue 5, purple 6) */
const TOKEN_PALETTE = { error: 1, warning: 2, info: 5, accent: 6 } as const;

// @MX:NOTE: [AUTO] 지도는 장식이 바뀔 때만(프레임 밖) 다시 만든다. 프레임은 이 지도만 읽는다(design.md §6.1, 플러그인 함수 0회)
/** 플러그인별 목록 → 대상 id → 합친 장식(플러그인 id 차례) */
export function mergeDecorations(
  lists: ReadonlyMap<string, readonly Decoration[]>,
): Map<string, MergedDecoration> {
  const out = new Map<string, { highlight: number; badge: number; notes: string[] }>();
  for (const id of [...lists.keys()].sort()) {
    for (const d of lists.get(id) ?? []) {
      const m = out.get(d.target.id) ?? { highlight: 0, badge: 0, notes: [] };
      const n = TOKEN_PALETTE[d.token];
      if (d.kind === 'highlight') m.highlight ||= n;
      else m.badge ||= n;
      m.notes.push(d.text);
      out.set(d.target.id, m);
    }
  }
  return out;
}

/** createErd가 에디터마다 남기는 플러그인 통로 */
export interface PluginHost {
  /** 저장소의 지금 스키마(알린 변경마다 새 객체) */
  readonly getSchema: () => Schema;
  /** 복사·붙여넣기 훅을 둔다. null이면 지운다(훅 없는 동작으로 돌아감) */
  setClipboardHooks(hooks: ClipboardHooks | null): void;
  /** 그 플러그인의 장식 목록을 바꾼다(빈 목록이면 지움). 지도를 다시 만들고 다시 그리기를 요청한다 */
  setDecorations(pluginId: string, list: readonly Decoration[]): void;
  /** 지금 합친 장식 지도(읽기) */
  decorations(): ReadonlyMap<string, MergedDecoration>;
}

const hosts = new WeakMap<object, PluginHost>();

export function registerPluginHost(editor: object, host: PluginHost): void {
  hosts.set(editor, host);
}

/** createErd로 만든 에디터가 아니면 undefined */
export function pluginHost(editor: object): PluginHost | undefined {
  return hosts.get(editor);
}
