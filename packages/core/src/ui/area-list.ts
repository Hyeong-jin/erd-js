// 탭 안 테이블 목록 (SPEC-AREA-001 REQ-AREA-018, design.md §7.1). 띠 위에 뜨는 패널이고 명령은 공개 API execute로만 낸다.
// 적용 = 넣을 것(새로 체크) + 뺄 것(체크 해제) + 한 단계 테이블(선택 시, 넣을 것에만)을 updateSubjectArea 하나로. 바뀐 것이 없으면 명령 없음.
// 닫기 단추나 Escape로 닫을 때까지 떠 있다(2026-12-24 사용자 결정). 제목 줄을 끌어 옮긴다.
import { insertIntoAreaCommand } from '../editor/area-membership.js';
import type { Command } from '../model/commands/types.js';
import type { ErdEditor } from '../editor/types.js';
import { applyTheme, busOf } from './bus.js';
import { button, el, iconButton, isComposingKey, modified } from './dom.js';
import { readModel } from './model.js';
import { matchNames } from './name-match.js';

/** DOM에 두는 줄의 최대 수(1,000 테이블, REQ-AREA-018) */
export const ROWS = 200;
/** PageUp·PageDown이 건너는 줄 수 */
const PAGE = 10;
/** 패널과 캔버스 가장자리·툴바 사이 */
const GAP = 8;

// @MX:NOTE: [AUTO] 아직 적용하지 않은 체크는 edits(테이블 ID → 넣기·빼기) 하나에 둔다. 나머지 줄은 지금 모델의 소속을 보이므로, 떠 있는 동안
// 캔버스 편집·실행 취소로 소속이 바뀌어도 맞는다. 거른 결과만 DOM 줄로 만들고(최대 200줄 + "더 좁혀 찾으세요" 한 줄), 화면에 없는 줄의
// 체크도 edits가 기억한다. 적용 때 뺄 것을 먼저 뺀 임시 스키마로 넣기 규칙(insertIntoAreaCommand)을 불러 명령 하나로 합친다
/** 영역 areaId의 목록을 host(띠) 안에 연다. done(refocus)는 닫힐 때 한 번 불린다. 닫는 함수를 돌려준다 */
export function openAreaList(
  host: HTMLElement,
  editor: ErdEditor,
  areaId: string,
  readOnly: boolean,
  done: (refocus: boolean) => void,
): () => void {
  const doc = host.ownerDocument;
  const win = doc.defaultView;
  const L = busOf(editor).labels;
  let schema = readModel(editor);
  const areaNow = () => schema.subjectAreas.find((a) => a.id === areaId);
  let area = areaNow();
  let active = editor.getView().subjectAreaId;
  const edits = new Map<string, boolean>();
  const box = el(doc, 'div', {
    role: 'dialog',
    'data-erd-pop': true,
    'data-erd-panel': true,
    'data-erd-area-list': true,
  });
  const title = el(doc, 'strong');
  const head = el(doc, 'div', { 'data-erd-area-head': true });
  head.append(
    title,
    iconButton(doc, L.areaClose, 'close', () => close(true)),
  );
  const search = el(doc, 'input', {
    type: 'text',
    'aria-label': L.areaSearch,
    placeholder: L.areaSearch,
  });
  const rows = el(doc, 'div', { 'data-erd-area-rows': true });
  const related = el(doc, 'input', { type: 'checkbox' });
  const relatedRow = el(doc, 'label');
  relatedRow.append(related, L.areaWithRelated);

  const checks = (): HTMLInputElement[] => [...rows.querySelectorAll('input')];

  const draw = (): void => {
    const name = area?.name ?? L.areaTables;
    title.textContent = name;
    box.setAttribute('aria-label', name);
    const members = new Set(area?.tableIds);
    const hits = matchNames(schema.tables, search.value, (t) => [t.physicalName, t.logicalName]);
    const focused = (doc.activeElement as HTMLElement | null)?.dataset.tableId;
    const lines: HTMLElement[] = hits.slice(0, ROWS).map((t) => {
      const check = el(doc, 'input', { type: 'checkbox', 'data-table-id': t.id });
      check.checked = edits.get(t.id) ?? members.has(t.id);
      check.addEventListener('change', () => {
        if (check.checked === members.has(t.id)) edits.delete(t.id);
        else edits.set(t.id, check.checked);
      });
      const row = el(doc, 'label');
      row.append(check, t.logicalName ? `${t.physicalName} ${t.logicalName}` : t.physicalName);
      return row;
    });
    if (hits.length > ROWS)
      lines.push(el(doc, 'div', { 'data-erd-area-narrow': true }, L.areaNarrow));
    const { scrollTop } = rows;
    rows.replaceChildren(...lines);
    rows.scrollTop = scrollTop;
    // Tab은 목록에서 한 줄에만 선다. 다시 그려도 초점은 같은 줄에 남는다
    const all = checks();
    const keep = all.find((c) => c.dataset.tableId === focused);
    all.forEach((c, i) => (c.tabIndex = c === keep || (!keep && i === 0) ? 0 : -1));
    if (box.isConnected) keep?.focus();
  };

  /** 떠 있는 동안 모델이나 탭이 바뀌었다 */
  const refresh = (): void => {
    const before = [schema.tables, area, areaId];
    schema = readModel(editor);
    const now = editor.getView().subjectAreaId;
    // 다른 영역 탭으로 가면 따라간다. 적용하지 않은 체크가 있으면 잃지 않게 보던 영역에 남는다(제목이 어느 영역인지 보인다)
    if (now !== active && now && edits.size === 0) areaId = now;
    active = now;
    area = areaNow();
    if (!area) close(false);
    else if (schema.tables !== before[0] || area !== before[1] || areaId !== before[2]) draw();
  };

  let closed = false;
  const close = (refocus: boolean): void => {
    if (closed) return;
    closed = true;
    off();
    win?.removeEventListener('resize', fit);
    box.remove();
    done(refocus);
  };
  const apply = (): void => {
    if (!area || readOnly) return;
    const members = new Set(area.tableIds);
    const kept = area.tableIds.filter((id) => edits.get(id) !== false);
    const added = schema.tables.filter((t) => edits.get(t.id) && !members.has(t.id));
    // 뺄 것을 먼저 뺀 스키마에서 넣기 규칙을 부르면 소속·자리 둘 다 한 명령에 든다
    const positions = Object.fromEntries(
      Object.entries(area.positions ?? {}).filter(([id]) => edits.get(id) !== false),
    );
    const temp = {
      ...schema,
      subjectAreas: schema.subjectAreas.map((x) =>
        x.id === areaId ? { ...x, tableIds: kept, positions } : x,
      ),
    };
    const command: Command | null =
      insertIntoAreaCommand(
        temp,
        areaId,
        added.map((t) => t.id),
        { neighbours: related.checked },
      ) ??
      (kept.length < area.tableIds.length
        ? { type: 'updateSubjectArea', subjectAreaId: areaId, set: { tableIds: kept } }
        : null);
    edits.clear();
    if (command) editor.execute(command);
    draw();
  };

  // ── 자리: 처음에는 띠 바로 위 왼쪽. 제목 줄을 끌면 캔버스 안에서 옮긴다(띠 왼쪽 위 기준 left·bottom) ──
  let at = { left: GAP, bottom: 4 };
  /** 띠 위 높이의 3분의 2까지만 쓰고(넘치면 줄 목록만 스크롤, style.ts) 툴바 아래·캔버스 안에 둔다 */
  const fit = (): void => {
    box.style.maxHeight = `${Math.max(120, Math.round((host.offsetTop * 2) / 3))}px`;
    const strip = host.getBoundingClientRect();
    const bar = host.parentElement
      ?.querySelector('[data-erd-part="toolbar"]')
      ?.getBoundingClientRect();
    const room = strip.top - Math.max(bar?.bottom ?? 0, strip.top - host.offsetTop) - GAP;
    const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(v, max));
    at = {
      left: clamp(at.left, 0, host.clientWidth - box.offsetWidth),
      bottom: clamp(at.bottom, 4, room - box.offsetHeight),
    };
    box.style.left = `${at.left}px`;
    box.style.bottom = `${host.offsetHeight + at.bottom}px`;
  };
  let grab: { x: number; y: number } | null = null;
  head.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || (event.target as Element).closest('button')) return;
    event.preventDefault();
    head.setPointerCapture(event.pointerId);
    grab = { x: event.clientX - at.left, y: event.clientY + at.bottom };
  });
  head.addEventListener('pointermove', (event) => {
    if (!grab) return;
    at = { left: event.clientX - grab.x, bottom: grab.y - event.clientY };
    fit();
  });
  head.addEventListener('lostpointercapture', () => (grab = null));

  search.addEventListener('input', () => {
    rows.scrollTop = 0;
    draw();
  });
  // @MX:NOTE: [AUTO] 목록 키(툴바 검색 결과와 같은 규칙): 검색칸 ↓는 목록으로, ↑·↓·PageUp·PageDown·Home·End는 끝에서 멈추고 첫 줄의 ↑는
  // 검색칸으로 간다. Space는 체크 상자의 기본 동작이고, Enter는 검색칸과 줄 어디서든 적용이다. 한글 조합 중인 키는 입력기 몫이라 거른다
  const toRow = (to: HTMLInputElement | undefined): void => {
    if (!to) return;
    for (const c of checks()) c.tabIndex = c === to ? 0 : -1;
    to.focus();
  };
  box.addEventListener('keydown', (event) => {
    const all = checks();
    const at = all.indexOf(event.target as HTMLInputElement);
    if ((at < 0 && event.target !== search) || isComposingKey(event, false) || modified(event))
      return;
    if (event.key === 'Enter') apply();
    else if (at < 0) {
      if (event.key !== 'ArrowDown') return;
      toRow(all.find((c) => c.tabIndex === 0));
    } else if (event.key === 'ArrowUp' && at === 0) search.focus();
    else {
      const end = all.length - 1;
      const to = {
        ArrowDown: at + 1,
        ArrowUp: at - 1,
        PageDown: at + PAGE,
        PageUp: at - PAGE,
        Home: 0,
        End: end,
      }[event.key];
      if (to === undefined) return;
      toRow(all[Math.max(0, Math.min(to, end))]);
    }
    event.preventDefault();
    event.stopPropagation();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
  });
  const actions = el(doc, 'div', { 'data-erd-area-actions': true });
  actions.append(button(doc, L.areaApply, apply));
  box.append(head, search, rows, relatedRow, actions);
  draw();
  applyTheme(box, editor);
  // 탭 메뉴(띠의 마지막 자식)는 이 패널 위에 뜬다
  host.insertBefore(box, host.lastElementChild);
  fit();
  const off = editor.on('change', refresh);
  win?.addEventListener('resize', fit);
  search.focus();
  return () => close(false);
}
