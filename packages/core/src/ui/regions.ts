// F6 구역 이동과 속성 패널 Escape 복귀 (SPEC-UI-001 design.md §4.6.1, REQ-UI-012, 결정 D-9).
// 구역은 캔버스(캔버스 호스트), 속성 패널(속성 패널 자리 + 확대 버튼 자리), 툴바(툴바 자리 + 메뉴 자리)다. 교체된 부품은 그 자리가
// 구역이고 꺼진 부품의 구역은 건너뛴다. F6은 캔버스 → 속성 패널 → 툴바 → 캔버스, Shift+F6은 그 반대로 돈다.
// 구역 이동과 Escape 복귀는 선택을 바꾸지 않는다: 캔버스로 돌아올 때 엔진 초점만 setFocus로 되돌린다(공개 API, 선택 불변).
import type { ErdEditor } from '../editor/types.js';
import { busOf } from './bus.js';
import { isComposingKey, modified } from './dom.js';
import { findElement, readModel } from './model.js';
import type { UiPartName } from './types.js';

type Region = 'canvas' | 'inspector' | 'editTools' | 'toolbar';
type FocusValue = NonNullable<ReturnType<ErdEditor['getFocus']>>;

/** 순환 순서(design.md §4.6.1). 아래 편집 도구 막대는 보기 카드(속성 패널 구역) 다음이다(SPEC-CANVAS-001 §13.2) */
const CYCLE: readonly Region[] = ['canvas', 'inspector', 'editTools', 'toolbar'];
/** 구역마다 그 구역에 드는 부품 자리(앞이 먼저) */
const REGION_PARTS: Readonly<Record<Exclude<Region, 'canvas'>, readonly UiPartName[]>> = {
  inspector: ['inspector', 'zoomButtons'],
  editTools: ['editTools'],
  toolbar: ['toolbar', 'importExportMenu'],
};
const FOCUSABLE =
  'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** 키보드로 초점을 줄 수 있고 보이는 요소인가(숨김·비활성 제외) */
function focusable(node: HTMLElement): boolean {
  if (node.closest('[hidden]') || node.getAttribute('aria-hidden') === 'true') return false;
  if ((node as HTMLButtonElement).disabled) return false;
  return node.tabIndex >= 0 || node.matches(FOCUSABLE);
}

/**
 * 그려지는 자리면 그 자리, 아니면 null(SPEC-UI-002 DD10 "그려지지 않은 자리는 없는 자리"). 자리나 그 조상이 display:none이면 그려지지 않는다
 * (숨김 속성 data-erd-ui-hide, 호스트 CSS). checkVisibility가 없는 브라우저는 상자 수로 본다. happy-dom은 checkVisibility가 있고
 * 기본 마운트의 모든 자리를 그려진다고 본다(스파이크 S3, SPEC-UI-002 progress.md §E.2 M3)
 */
function rendered(slot: HTMLElement | null): HTMLElement | null {
  return slot && (slot.checkVisibility?.() ?? slot.getClientRects().length > 0) ? slot : null;
}

function firstFocusable(container: HTMLElement | null): HTMLElement | null {
  if (!container) return null;
  for (const node of container.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    // CSS로만 숨은 컨트롤(미니맵 숨김의 접기 토글, 좁은 카드의 확대 막대)도 건너뛴다(SPEC-VIEW-001 design.md §3.7)
    if (node.tabIndex >= 0 && focusable(node) && node.checkVisibility?.() !== false) return node;
  }
  return null;
}

// @MX:ANCHOR: [AUTO] 구역 이동의 단일 진입점 — F6·Shift+F6(키), 속성 패널 Escape 복귀, 캔버스 떠날 때의 엔진 초점 기록이 모두 여기를 지난다
// @MX:REASON: AC-UI-012 (2)·AC-UI-024 (2)의 선택 불변 조건이 이 함수의 "setFocus만 쓰고 선택 API는 부르지 않는다"에 걸려 있다.
// 캔버스로 돌아올 때 select·focusElement를 부르면 선택이 바뀌어 두 AC가 깨진다
/**
 * 에디터 루트에 구역 이동을 붙인다. slotOf는 붙어 있는 부품 자리(없으면 null)를 돌려준다. extraTargets는 루트 밖에 있어 키가 루트로
 * 올라가지 않는 자리(바깥 툴바 자리, SPEC-UI-002 design.md §4.3)로, 같은 키 처리기를 단다. 돌려준 함수를 부르면 모두에서 뗀다
 */
export function attachRegions(
  root: HTMLElement,
  canvasHost: HTMLElement,
  editor: ErdEditor,
  slotOf: (part: UiPartName) => HTMLElement | null,
  extraTargets: readonly HTMLElement[] = [],
): () => void {
  const bus = busOf(editor);
  /** 캔버스를 떠날 때(F6·Shift+F6·Tab 경계 이탈 모두) 기록한 엔진 초점 */
  let left: FocusValue | null = null;

  /** 구역 판정에 쓰는 요소: 확대 버튼 몫은 그 자리를 감싼 보기 카드(손잡이 막대 포함, SPEC-VIEW-001 design.md §3.7) */
  const areaOf = (part: UiPartName): HTMLElement | null => {
    const slot = slotOf(part);
    if (part !== 'zoomButtons') return slot;
    return slot?.closest<HTMLElement>('[data-erd-view-card]') ?? slot;
  };
  const regionOf = (node: Node | null): Region | null => {
    if (!node) return null;
    if (canvasHost.contains(node)) return 'canvas';
    for (const region of ['inspector', 'editTools', 'toolbar'] as const) {
      if (REGION_PARTS[region].some((part) => areaOf(part)?.contains(node))) return region;
    }
    // 아래 탭 띠는 toolbar 구역에 든다(SPEC-AREA-001 design.md §6.2). REGION_PARTS·CYCLE·진입 대상은 그대로
    return root.querySelector('[data-erd-area-strip]')?.contains(node) ? 'toolbar' : null;
  };

  /** 구역에 들어갈 때 초점을 받을 요소. 없으면 그 구역은 없는 구역이다 */
  const entryOf = (region: Region): HTMLElement | null => {
    if (region === 'canvas') return canvasHost;
    // 막대: roving 현재 단추(tabindex 0), 없으면 첫 컨트롤
    if (region === 'editTools') {
      const slot = rendered(slotOf('editTools'));
      const current = slot?.querySelector<HTMLElement>('[role="toolbar"] [tabindex="0"]');
      return current && focusable(current) ? current : firstFocusable(slot);
    }
    // 그려지지 않은 자리(숨김 속성 등)는 없는 자리로 건너뛴다(SPEC-UI-002 REQ-UIH-013, design.md §6.3)
    if (region === 'toolbar') {
      const slot = rendered(slotOf('toolbar'));
      // 열린 툴바 패널 안의 tabindex=0 라디오는 roving 현재 컨트롤이 아니다(SPEC-UI-003 design.md §8.2 N5-01)
      const current = [
        ...(slot?.querySelectorAll<HTMLElement>('[role="toolbar"] [tabindex="0"]') ?? []),
      ].find((e) => !e.closest('[data-erd-toolbar-panel]'));
      return current && focusable(current) ? current : firstFocusable(slot);
    }
    // 속성 패널: 내장이면 선택이 하나일 때 첫 입력칸, 아니면 패널 틀. 교체·꺼짐이면 그 자리의 첫 컨트롤, 그다음 확대 버튼 "확대".
    // 내장 패널이 비었을 때 숨김으로 hidden이면(target이 걸린 프레임 반영을 먼저 끝낸 뒤) 확대 버튼으로 간다
    const inspector = rendered(slotOf('inspector'));
    const entry = bus.inspectorEntry;
    if (inspector && entry && inspector.contains(entry.panel)) {
      const target = entry.target();
      // 날개의 다른 탭이 보이면 속성 패널은 CSS로 숨어 있다: 그때는 아래에서 보이는 첫 컨트롤(탭)로 간다
      if (!entry.panel.hidden && entry.panel.checkVisibility?.() !== false) return target;
    }
    // 내장 패널이 보이지 않으면(비었을 때 숨김·교체) 플러그인 패널 모음의 첫 컨트롤이 먼저다(SPEC-PLUGIN-002 design.md §5.2).
    // 구역 수·차례는 그대로다
    const panels = inspector?.querySelector<HTMLElement>('[data-erd-plugin-panels]') ?? null;
    return (
      firstFocusable(panels) ??
      firstFocusable(inspector) ??
      firstFocusable(rendered(slotOf('zoomButtons')))
    );
  };

  /** 캔버스로 돌아온다: DOM 초점을 옮기기 전에 엔진 초점만 되돌린다(선택 불변, design.md §4.6.1) */
  const enterCanvas = (): void => {
    const selection = editor.getSelection();
    const schema = readModel(editor);
    const focusableId = (id: string): boolean => {
      const kind = findElement(schema, id)?.kind;
      return kind === 'table' || kind === 'column' || kind === 'relationship';
    };
    let target: string | FocusValue | null = null;
    if (selection.length === 1 && focusableId(selection[0] as string)) {
      const id = selection[0] as string;
      target = left?.id === id ? left : id;
    } else if (left && focusableId(left.id)) {
      target = left;
    }
    if (target !== null) editor.setFocus(target);
    canvasHost.focus();
  };

  const enter = (region: Region): boolean => {
    if (region === 'canvas') {
      enterCanvas();
      return true;
    }
    const target = entryOf(region);
    if (!target) return false;
    target.focus();
    return true;
  };

  // @MX:WARN: [AUTO] 루트 keydown — F6·Shift+F6·속성 패널 Escape를 받아 preventDefault한다. 이 세 키 말고는 건드리지 않는다
  // @MX:REASON: 다른 키를 막으면 엔진 단축키(캔버스)와 부품 입력칸 키가 삼켜진다. 한글 조합 중이나 다른 처리기가 이미 막은 키는 넘긴다.
  // 바깥 툴바 자리에도 같은 처리기가 달린다(SPEC-UI-002): 컨테이너가 루트 안이면 한 키가 두 곳을 지나므로 defaultPrevented 검사가 두 번째를 막는다(AC-UIH-010 (2))
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || isComposingKey(event, false)) return;
    if (modified(event)) return;
    const from = regionOf(event.target as Node | null);
    if (!from) return;
    if (event.key === 'F6') {
      const step = event.shiftKey ? CYCLE.length - 1 : 1;
      const at = CYCLE.indexOf(from);
      for (let i = 1; i < CYCLE.length; i++) {
        const next = CYCLE[(at + step * i) % CYCLE.length] as Region;
        if (enter(next)) {
          event.preventDefault();
          return;
        }
      }
      return;
    }
    // 속성 패널(속성 패널 자리 안)의 Escape: 입력칸 처리기가 값을 먼저 되돌린 뒤 여기서 캔버스로 돌아간다
    if (
      event.key === 'Escape' &&
      !event.shiftKey &&
      slotOf('inspector')?.contains(event.target as Node)
    ) {
      event.preventDefault();
      enterCanvas();
    }
  };
  const onFocusOut = (event: FocusEvent): void => {
    if (canvasHost.contains(event.relatedTarget as Node | null)) return;
    left = editor.getFocus();
  };
  const keyTargets = [root, ...extraTargets];
  for (const target of keyTargets) target.addEventListener('keydown', onKeyDown);
  canvasHost.addEventListener('focusout', onFocusOut);
  return () => {
    for (const target of keyTargets) target.removeEventListener('keydown', onKeyDown);
    canvasHost.removeEventListener('focusout', onFocusOut);
  };
}
