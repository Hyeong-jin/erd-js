// 툴팁 (SPEC-UI-001 design.md §4.5, REQ-UI-011, 대응표 U-35, 결정 D3·O3).
// 마우스 올림 알림(hover) 또는 엔진 키보드 초점 알림(focuschange, 테이블 안 수준의 컬럼·관계) 300 ms 뒤 getHoverInfo로 내용을 받아 보인다.
// 포인터가 떠나거나 초점이 옮겨 가면 닫는다. 키보드 초점 툴팁은 초점 요소 이름 사각형 옆에 띄우고(관계는 초점이 있는 테이블의 이름 사각형),
// 사각형이 없으면 띄우지 않는다(D3).
import { pluginHost } from '../editor/plugin-host.js';
import type { HoverInfo } from '../editor/types.js';
import { applyTheme, busOf } from './bus.js';
import { el } from './dom.js';
import { LABELS, type UiLabels } from './labels.js';
import type { UiPartFactory } from './types.js';

/** 툴팁을 띄우기까지의 지연(design.md §4.5) */
const DELAY_MS = 300;

// @MX:NOTE: [AUTO] §4.5 문구 규칙(AC-UI-003 U-35 비교 기준): 컬럼 = 설명, 타입, NULL|NOT NULL / 관계 = 이름, 부모 테이블, 자식 테이블, "부모 : 자식"(모델 값),
// 식별 여부. 한 줄에 하나, 값이 없는 줄은 뺀다. 타입은 getHoverInfo의 displayType(캔버스 타입 칸에 그린 글자)이다
// (SPEC-DB-001 design.md §6.3에서 O3 갱신: 대상 지정 안 함·논리 보기면 dataType과 같다. displayType이 없는 엔진이면 dataType)
/** 툴팁 줄(표시 순서) */
export function tooltipLines(info: HoverInfo, labels: UiLabels = LABELS): string[] {
  if (info.kind === 'column') {
    // 플러그인 장식 글(SPEC-PLUGIN-002 design.md §6.3)은 기존 줄 뒤에 둔다.
    // 주석을 배열 밖에 두는 까닭: esbuild가 식 안 주석을 dist/ui.js에 남겨 node-import의 한국어 문구 검사가 깨진다
    return [
      ...(info.comment ? [info.comment] : []),
      info.displayType ?? info.dataType,
      info.nullable ? labels.tooltipNull : labels.tooltipNotNull,
      ...(info.notes ?? []),
    ];
  }
  return [
    ...(info.name ? [info.name] : []),
    ...(info.parentName ? [`${labels.tooltipParent}: ${info.parentName}`] : []),
    ...(info.childName ? [`${labels.tooltipChild}: ${info.childName}`] : []),
    `${info.parentCardinality} : ${info.childCardinality}`,
    info.identifying ? labels.tooltipIdentifying : labels.tooltipNonIdentifying,
  ];
}

// @MX:NOTE: [AUTO] 표시 지연 300 ms(DELAY_MS, AC-UI-011 500 ms 안). 포인터 hover와 키보드 초점 둘 다 띄우며, 관계 초점은 들어간 테이블 이름 사각형 옆에 둔다(M3 가정 4)
export const createTooltip: UiPartFactory = (slot, editor, subscribe) => {
  const doc = slot.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const bus = busOf(editor);
  const tip = el(doc, 'div', { 'data-erd-part': 'tooltip', role: 'tooltip' });
  tip.hidden = true;
  slot.appendChild(tip);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let source: 'pointer' | 'keyboard' | null = null;
  let pointer = { x: 0, y: 0 };
  /** 지난 키보드 초점의 요소와 칸 수준 여부(칸에서 같은 컬럼 줄 수준으로 돌아와도 다시 열지 않는다, SPEC-UI-003 design.md §6.7) */
  let lastFocus: { id: string; cell: boolean } | null = null;

  /** 테이블 장식 글이 있으면 테이블 이름 줄 + 글 줄, 없으면 빈 목록(getHoverInfo는 테이블에 null, design.md §6.3) */
  const tableLines = (id: string): string[] => {
    const host = pluginHost(editor);
    const notes = host?.decorations().get(id)?.notes;
    const table = notes && host?.getSchema().tables.find((t) => t.id === id);
    return table ? [table.logicalName ?? table.physicalName, ...notes] : [];
  };
  const layerOrigin = (): { x: number; y: number } => {
    const b = (slot.parentElement ?? slot).getBoundingClientRect();
    return { x: b.left, y: b.top };
  };
  const hide = (): void => {
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
    source = null;
    tip.hidden = true;
  };
  const show = (
    id: string,
    at: () => { x: number; y: number } | null,
    from: 'pointer' | 'keyboard',
  ): void => {
    hide();
    source = from;
    timer = win.setTimeout(() => {
      timer = null;
      const info = editor.getHoverInfo(id);
      const lines = info ? tooltipLines(info, bus.labels) : tableLines(id);
      const point = at();
      if (lines.length === 0 || !point) return;
      tip.replaceChildren(...lines.map((line) => el(doc, 'div', {}, line)));
      applyTheme(tip, editor);
      tip.style.left = `${point.x}px`;
      tip.style.top = `${point.y}px`;
      tip.hidden = false;
    }, DELAY_MS);
  };

  const onPointerMove = (event: PointerEvent): void => {
    pointer = { x: event.clientX, y: event.clientY };
  };
  bus.canvasHost?.addEventListener('pointermove', onPointerMove);

  const offs = [
    subscribe('hover', (target) => {
      if (!target) {
        if (source === 'pointer') hide();
        return;
      }
      show(
        target.id,
        () => {
          const o = layerOrigin();
          return { x: pointer.x - o.x + 12, y: pointer.y - o.y + 16 };
        },
        'pointer',
      );
    }),
    subscribe('focuschange', (focus) => {
      // 추가 자리는 무시한다(SPEC-UI-003 design.md §6.7)
      if (focus?.kind === 'addRow') return;
      const last = lastFocus;
      const cell = focus?.level === 'cell';
      lastFocus = focus ? { id: focus.id, cell } : null;
      // 칸 수준이면 초점 툴팁을 보이지 않고 열렸거나 열릴 차례인 것을 닫는다. 포인터 툴팁은 그대로 둔다(SPEC-UI-003 design.md §6.7)
      // 장식한 테이블은 테이블 수준 초점에서 장식 글을 띄운다(hover 알림에 테이블 꼴이 없다, SPEC-PLUGIN-002 결정 D-M3-2)
      const decorated = focus?.kind === 'table' && tableLines(focus.id).length > 0;
      if (!focus || cell || ((focus.level === 'table' || focus.kind === 'table') && !decorated)) {
        if (source === 'keyboard') hide();
        return;
      }
      if (last?.id === focus.id && last.cell) return;
      const anchorId = focus.kind === 'column' ? focus.id : (focus.tableId ?? focus.id);
      show(
        focus.id,
        () => {
          // 관계는 라벨이 그려져 있으면 라벨 사각형 옆(SPEC-REL-001 개정 A14), 없으면 초점이 들어간 테이블 이름 옆
          const label = focus.kind === 'relationship' ? editor.getNameRect(focus.id) : null;
          const r = label ?? editor.getNameRect(anchorId);
          if (!r) return null;
          const host = bus.canvasHost;
          const surface = host?.querySelector('canvas') ?? host;
          const box = surface?.getBoundingClientRect();
          const o = layerOrigin();
          return { x: (box?.left ?? 0) - o.x + r.x + r.width + 8, y: (box?.top ?? 0) - o.y + r.y };
        },
        'keyboard',
      );
    }),
  ];
  return () => {
    for (const off of offs) off();
    hide();
    bus.canvasHost?.removeEventListener('pointermove', onPointerMove);
    tip.remove();
  };
};
