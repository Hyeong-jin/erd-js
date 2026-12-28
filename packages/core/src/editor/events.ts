// 공개 알림 (SPEC-ENGINE-001 T-047·T-056, design.md §8.1 "알림", REQ-ENG-021).
// on(type, listener)가 끊는 함수를 돌려준다. 알림 이름은 닫힌 목록이다: focuschange(M2), selectionchange·hover·
// viewportchange·change(M6b), contextlost·contextrestored(M7a T-059). 해제(release) 뒤에는 아무 알림도 내지 않는다.
// 리스너는 등록 순서로 부른다. 알림 도중 끊거나 더해도 이번 알림의 대상은 알림을 시작할 때의 리스너다.
import type { FocusValue } from '../interaction/focus.js';
import type { ChangeEvent } from '../model/commands/types.js';
import type { Viewport } from '../model/types.js';
import type { ThemeName } from '../render/theme.js';
import type { Tool } from '../interaction/canvas-object.js';

import type { ContextMenuRequest, EditRequest, HoverTarget } from '../interaction/controller.js';

export type { ContextMenuRequest, EditRequest, HoverTarget } from '../interaction/controller.js';

/** 알림 이름 → 리스너 인자 */
export interface EditorEventMap {
  /** 키보드 초점이 바뀌었다. 초점 요소가 지워지면 null */
  focuschange: FocusValue | null;
  /** 선택이 바뀌었다: 선택한 요소 ID(선택한 순서, getSelection과 같은 값) */
  selectionchange: readonly string[];
  /** 마우스 아래 컬럼·관계가 바뀌었다. 떠나면 null */
  hover: HoverTarget | null;
  /** 화면 상태(위치·배율)가 바뀌었다(애니메이션 중에는 프레임마다) */
  viewportchange: Viewport;
  /** 모델이 바뀌었다(SPEC-CORE-001 변경 이벤트: 명령·실행 취소·다시 실행·외부 교체) */
  change: ChangeEvent;
  /** WebGL 컨텍스트를 잃었다(손실 이벤트에서 복원을 요청한 직후). 값 없음 */
  contextlost: undefined;
  /** 컨텍스트가 복원되어 다시 그렸다(복원 뒤 첫 프레임을 그린 직후). 값 없음 */
  contextrestored: undefined;
  /**
   * 메뉴를 열 자리(SPEC-REL-001 REQ-REL-016): 대상 요소 ID(없으면 null), 화면 점(캔버스 기준 CSS px), 입력 출처(pointer·keyboard).
   * 오른쪽 클릭·macOS Ctrl+클릭은 대상을 먼저 선택한다. 메뉴는 내장 UI(또는 호스트)가 그린다
   */
  contextmenu: ContextMenuRequest;
  /** 키보드 관계 만들기 목록 요청(REQ-REL-017): 초점 테이블 ID. 테이블 초점에서 수식 키 없는 물리 키 KeyR. 읽기 전용이면 내지 않는다 */
  connectrequest: string;
  /**
   * 칸 편집 요청(SPEC-UI-003 design.md §3.1): 칸 ID·칸 종류·친 글자·입력 출처, 또는 컬럼 추가 요청: 테이블 ID·위치(모델 순서),
   * 또는 꾸밈 팝업 요청(`type: 'columnStyle'`, SPEC-STYLE-001 design.md §6.7): 키 지도 동작 openColumnStyle(기본 키 없음)이 꾸밈 대상의
   * 기준 컬럼 ID와 함께 낸다. 입력칸·팝업은 내장 UI(또는 호스트)가 연다. 같은 입력 하나에 한 번이고 읽기 전용이면 내지 않는다
   */
  editrequest: EditRequest;
  /**
   * 테마가 바뀌었다(SPEC-UI-003 개정 E10): 새 테마 이름. setTheme으로 테마가 실제로 바뀔 때 한 번이고 같은 값·모르는 값이면 내지 않는다.
   * 내장 UI는 이 알림으로 부품의 테마를 다시 적는다. WebGL2를 만들 수 없는 에디터는 내지 않는다(change만)
   */
  themechange: ThemeName;
  /** 편집 도구가 바뀌었다(SPEC-CANVAS-001 K17): 새 도구 이름. 실제로 바뀔 때 한 번 */
  toolchange: Tool;
}

export type EditorEventName = keyof EditorEventMap;
export type EditorListener<K extends EditorEventName> = (value: EditorEventMap[K]) => void;

export const EDITOR_EVENT_NAMES: readonly EditorEventName[] = [
  'focuschange',
  'selectionchange',
  'hover',
  'viewportchange',
  'change',
  'contextlost',
  'contextrestored',
  'contextmenu',
  'connectrequest',
  'editrequest',
  'themechange',
  'toolchange',
];

export interface EditorEvents {
  on<K extends EditorEventName>(type: K, listener: EditorListener<K>): () => void;
  emit<K extends EditorEventName>(type: K, value: EditorEventMap[K]): void;
  /** 이 알림을 듣는 리스너가 있는가(값을 만드는 비용을 아낄 때) */
  has(type: EditorEventName): boolean;
  /** 모든 리스너를 끊고 이후 알림을 막는다(release) */
  dispose(): void;
}

export function createEditorEvents(): EditorEvents {
  const listeners = new Map<EditorEventName, Set<(value: never) => void>>();
  let disposed = false;
  return {
    on(type, listener) {
      if (disposed || !EDITOR_EVENT_NAMES.includes(type) || typeof listener !== 'function') {
        return () => {};
      }
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      const fn = listener as (value: never) => void;
      set.add(fn);
      return () => {
        set.delete(fn);
      };
    },
    // @MX:ANCHOR: [AUTO] 모든 편집기 알림의 단일 출구 — 엔진 곳곳과 플러그인 context(on)가 이 처리기 목록을 거친다
    // @MX:REASON: 처리기 하나가 던져도 나머지를 등록 차례로 모두 부른 뒤 첫 오류를 다시 던진다(SPEC-PLUGIN-001 REQ-PLG-012,
    // SPEC-ENGINE-001 design.md §8.2 0.8.16, 저장소 구독자 규칙 model/store.ts와 같음). 반복 중 등록·해제는 복사본으로 막는다
    emit(type, value) {
      if (disposed) return;
      const set = listeners.get(type);
      if (!set || set.size === 0) return;
      let failed = false;
      let first: unknown;
      for (const fn of [...set]) {
        try {
          (fn as (v: typeof value) => void)(value);
        } catch (error) {
          if (!failed) {
            failed = true;
            first = error;
          }
        }
      }
      if (failed) throw first;
    },
    has: (type) => !disposed && (listeners.get(type)?.size ?? 0) > 0,
    dispose() {
      disposed = true;
      listeners.clear();
    },
  };
}
