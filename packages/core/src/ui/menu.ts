// 가져오기·내보내기 메뉴 (SPEC-UI-001 design.md §4.1, REQ-UI-005, 대응표 U-14~U-16, 결정 D2·O6).
// 열 때마다 listFormats()로 항목을 만든다(그 순간 등록된 어댑터만). 항목은 형식 이름을 data-format으로 가진다.
// 내보내기는 serialize(format) 결과를 파일로 내려받게 한다(O6: Blob + 객체 URL + a[download], URL은 해제).
// 가져오기는 텍스트를 받아 load({ format, text }) 하나로 바꾼다. 읽기 전용이면 가져오기 항목이 없다(D2).
import { pluginUi } from '../editor/plugin-ui-host.js';
import { editorHost } from '../editor/ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import { applyTheme, busOf } from './bus.js';
import { button, el, uniqueDomId, warningIcon } from './dom.js';
import { readModel } from './model.js';
import { commandItems, pluginCommands, selectionTarget } from './plugin-commands.js';
import type { UiPartFactory } from './types.js';

export interface Popup {
  /** 연 버튼 아래에 연다(여는 버튼의 aria-expanded·aria-controls를 단다) */
  open(from: HTMLElement): void;
  /** 닫는다. returnFocus면 연 버튼으로 초점을 돌린다 */
  close(returnFocus: boolean): void;
  dispose(): void;
}

// @MX:NOTE: [AUTO] 파일 단추 팝업의 여닫기 규칙 한 곳(SPEC-UI-003 design.md §8.2·§16.5): 연 버튼 아래 자리, aria-expanded·aria-controls, 첫 컨트롤 초점,
// Escape(연 버튼으로 초점), 바깥 누름, 초점이 밖으로 나가면 닫음. 내장 메뉴(box = 메뉴 요소, 열 때마다 항목을 만듦)와 호스트 부품(box = 메뉴 자리 자신,
// 내용은 호스트가 주인이라 다시 만들지 않음, 개정 W4)이 함께 쓴다. 여닫기는 bus.toggleMenu·closeMenu로 툴바가 부른다.
// SPEC-PLUGIN-002 design.md §5.3: 툴바 "플러그인" 명령 목록도 이 함수를 쓴다(slot = box = 목록 요소). 파일 메뉴의 겉 동작은 그대로다
export function popup(
  slot: HTMLElement,
  box: HTMLElement,
  render: ((from: HTMLElement) => void) | null,
  clear: (() => void) | null,
): Popup {
  const doc = slot.ownerDocument;
  let anchor: HTMLElement | null = null;
  const close = (returnFocus: boolean): void => {
    if (box.hidden) return;
    box.hidden = true;
    clear?.();
    anchor?.setAttribute('aria-expanded', 'false');
    if (returnFocus) anchor?.focus();
  };
  const open = (from: HTMLElement): void => {
    anchor = from;
    render?.(from);
    // 먼저 보이게 한다: 호스트 팝업은 자리 자신(box = slot)이 숨어 있어 그동안 offsetParent가 null이라 자리 계산을 건너뛰었다
    // (M5 1부 결함, AC-TED-019 (15) 재현 시험으로 확인 — progress.md §E.2 M5 2부). 같은 프레임 안이라 옮기기 전 자리가 그려지지 않는다
    box.hidden = false;
    // 연 버튼 아래에 연다(자리는 에디터 루트 기준 절대 위치)
    const root = slot.offsetParent as HTMLElement | null;
    if (root) {
      const a = from.getBoundingClientRect();
      const r = root.getBoundingClientRect();
      // 오른쪽 끝이 루트 오른쪽 8 안에 들게 왼쪽으로 민다. 루트가 메뉴 + 16보다 좁으면 왼쪽 8에 붙인다(SPEC-EDIT-001 design.md §6.4).
      // 폭은 왼쪽 0에서 잰다(오른쪽 끝 가까이에서는 줄어든 폭이 나온다)
      slot.style.left = '0px';
      const room = root.clientWidth - 8 - slot.offsetWidth;
      const left = a.left - r.left;
      slot.style.left = `${Math.max(0, left > room ? Math.max(8, room) : left)}px`;
      slot.style.top = `${Math.max(0, a.bottom - r.top + 4)}px`;
    }
    from.setAttribute('aria-expanded', 'true');
    // 툴바가 이 부품보다 먼저 만들어져 메뉴 ID를 모르므로 열 때 연 단추에 단다(SPEC-UI-003 design.md §8.1)
    from.setAttribute('aria-controls', box.id);
    // 첫 컨트롤에 초점. 없으면 팝업 자신(tabindex=-1)
    const first = box.querySelector<HTMLElement>(
      'button:not([disabled]),input,select,textarea,a[href],[tabindex="0"]',
    );
    (first ?? box).focus();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      close(true);
    }
  };
  // 팝업 밖을 누르면 닫는다(연 버튼은 제 클릭으로 열고 닫는다)
  const onPointerDown = (event: Event): void => {
    const target = event.target as Node | null;
    if (box.hidden || !target || box.contains(target) || anchor?.contains(target)) return;
    close(false);
  };
  // 초점이 팝업과 연 단추 밖으로 나가면 초점을 옮기지 않고 닫는다. 새 초점이 없으면(창 전환, 팝업 안 요소가 지워짐) 닫지 않는다 —
  // 바깥 누름은 위 pointerdown이 닫는다(SPEC-UI-003 design.md §8.2 R4-06)
  const onFocusOut = (event: FocusEvent): void => {
    const to = event.relatedTarget as Node | null;
    if (to && !box.contains(to) && !anchor?.contains(to)) close(false);
  };
  box.addEventListener('keydown', onKeyDown);
  box.addEventListener('focusout', onFocusOut);
  doc.addEventListener('pointerdown', onPointerDown, true);
  return {
    open,
    close,
    dispose() {
      box.removeEventListener('keydown', onKeyDown);
      box.removeEventListener('focusout', onFocusOut);
      doc.removeEventListener('pointerdown', onPointerDown, true);
    },
  };
}

/** 툴바의 파일 단추가 이 팝업을 열고 닫게 한다 */
function connect(editor: ErdEditor, p: Popup, box: HTMLElement): () => void {
  const bus = busOf(editor);
  const toggle = (from: HTMLElement): void => {
    if (box.hidden) p.open(from);
    else p.close(false);
  };
  const close = (): void => p.close(false);
  bus.toggleMenu = toggle;
  bus.closeMenu = close;
  return () => {
    if (bus.toggleMenu === toggle) bus.toggleMenu = null;
    if (bus.closeMenu === close) bus.closeMenu = null;
    p.dispose();
  };
}

// @MX:NOTE: [AUTO] 호스트 가져오기·내보내기 부품(SPEC-UI-003 개정 W4, design.md §16.5): 메뉴 자리 자신을 "파일" 단추의 팝업으로 쓴다. 호스트 부품은
// 지금처럼 그 자리 요소를 받고(SPEC-UI-002 계약), 내장 UI는 자리에 hidden·role=dialog·접근 이름·id만 단다. 자리 안 단추를 누르면 호스트 듣개가 먼저 받고
// 자리가 닫힌다(메뉴 항목처럼). mountUi가 호스트 부품을 붙인 뒤 부른다
/** 호스트 부품이 든 메뉴 자리를 파일 팝업으로 만든다. 돌려준 함수가 되돌린다 */
export function attachHostMenu(slot: HTMLElement, editor: ErdEditor): () => void {
  const L = busOf(editor).labels;
  slot.id = uniqueDomId('import-export');
  slot.setAttribute('role', 'dialog');
  // 테마 표시와 내장 메뉴 틀·단추 색 규칙(ui/style.ts [data-erd-host-menu])의 대상. 테마는 mountUi의 한 곳이 적는다(design.md §16.4)
  slot.setAttribute('data-erd-host-menu', '');
  slot.setAttribute('aria-label', L.importExport);
  slot.tabIndex = -1;
  slot.hidden = true;
  const p = popup(slot, slot, null, null);
  // 자리 안 단추 누름: 호스트 듣개(대상 단계)가 먼저 받은 뒤 버블 단계에서 닫는다
  const onClick = (event: Event): void => {
    const target = event.target as Element | null;
    if (target?.closest('button') && slot.contains(target)) p.close(true);
  };
  slot.addEventListener('click', onClick);
  const off = connect(editor, p, slot);
  return () => {
    off();
    slot.removeEventListener('click', onClick);
  };
}

// @MX:NOTE: [AUTO] 메뉴는 툴바 안에서 열린다 — 툴바를 끄면 mountUi가 이 부품을 붙이지 않는다. 여닫기는 bus.toggleMenu로 툴바가 부른다
export const createImportExportMenu: UiPartFactory = (slot, editor, _subscribe, context) => {
  const doc = slot.ownerDocument;
  const win = doc.defaultView;
  const bus = busOf(editor);
  const L = bus.labels;
  const menu = el(doc, 'div', {
    'data-erd-part': 'importExportMenu',
    'data-erd-panel': true,
    role: 'dialog',
    'aria-label': L.importExport,
    id: uniqueDomId('import-export'),
  });
  menu.hidden = true;
  slot.appendChild(menu);

  // 내장 메뉴: 열 때마다 listFormats()로 항목을 만들고 닫을 때 비운다
  const p = popup(
    slot,
    menu,
    () => render(),
    () => menu.replaceChildren(),
  );
  const close = (returnFocus: boolean): void => p.close(returnFocus);

  const save = (blob: Blob, name: string): void => {
    const url = URL.createObjectURL(blob);
    el(doc, 'a', { href: url, download: name }).click();
    // 내려받기를 시작한 뒤 객체 URL을 해제한다(O6)
    (win ?? globalThis).setTimeout(() => URL.revokeObjectURL(url), 0);
  };

  const exportAs = (format: string): void => {
    save(
      new Blob([editor.serialize(format)], { type: 'text/plain;charset=utf-8' }),
      `diagram.${format}`,
    );
    close(true);
  };

  /** 내보내기 한 줄. 보이는 글자는 형식 이름이고 접근 이름은 "내보내기 <형식>"이다 */
  const exportButton = (format: string, run: () => void): HTMLButtonElement => {
    const node = button(doc, `${L.exportFormat} ${format}`, run, { 'data-action': 'export' });
    node.textContent = format;
    return node;
  };

  // @MX:NOTE: [AUTO] PNG 줄(2026-12-24): 형식 어댑터가 아니라 그림이라 data-format 대신 data-image를 단다. 그리는 코드(@erd-js/core/image)는
  // 누를 때만 싣는다. 주제 영역이 있으면 범위(전체, 영역 하나, 모든 영역은 영역마다 파일 하나)를 고르고, 처음 값은 지금 보고 있는 영역이다
  const imageItem = (): HTMLElement => {
    const areas = readModel(editor).subjectAreas;
    const item = el(doc, 'li', { 'data-image': true });
    const range = el(doc, 'select', { 'aria-label': L.imageRange });
    const option = (value: string, text: string): void =>
      void range.append(el(doc, 'option', { value }, text));
    option('all', L.allTables);
    areas.forEach((area, i) => option(String(i), area.name));
    option('each', L.imageAllAreas);
    const shown = areas.findIndex((area) => area.id === editor.getView().subjectAreaId);
    range.value = shown < 0 ? 'all' : String(shown);
    const status = el(doc, 'div', { role: 'status', 'data-erd-hint': true });
    let busy = false;
    const make = async (): Promise<void> => {
      if (busy) return;
      busy = true;
      delete status.dataset.erdError;
      status.textContent = L.imageWorking;
      const text = editor.serialize('erd');
      const theme = editor.getTheme();
      const host = editorHost(editor);
      const tokens = host?.themeOverrides?.(theme);
      const failed: string[] = [];
      let problem = '';
      let reduced = false;
      try {
        const { areaTargets, captureImage } = await import('../image/index.js');
        const files = areaTargets('diagram', areas);
        const targets =
          range.value === 'all'
            ? [{ subjectAreaId: null, fileName: 'diagram.png' }]
            : range.value === 'each'
              ? files
              : files.slice(Number(range.value), Number(range.value) + 1);
        for (const target of targets) {
          try {
            const image = await captureImage({
              text,
              theme,
              ...(tokens && { themeTokens: { [theme]: tokens } }),
              ...(host?.fonts && { fonts: host.fonts }),
              subjectAreaId: target.subjectAreaId,
            });
            save(image.blob, target.fileName);
            reduced ||= image.reduced;
          } catch (error) {
            const empty = (error as { code?: unknown }).code === 'empty';
            problem = problem === '' && empty ? L.imageEmpty : L.imageFailed;
            if (targets.length > 1) failed.push(target.fileName);
          }
        }
      } catch {
        problem = L.imageFailed;
      }
      busy = false;
      if (problem !== '') {
        status.dataset.erdError = '';
        status.textContent = [failed.length > 0 ? L.imageFailed : problem, ...failed].join(' ');
      } else if (reduced) status.textContent = L.imageReduced;
      // 만드는 동안 메뉴를 닫았거나 다시 열었으면 건드리지 않는다
      else if (item.isConnected) close(true);
    };
    item.append(
      exportButton('png', () => void make()),
      ...(areas.length > 0 ? [range] : []),
      status,
    );
    return item;
  };

  const importForm = (): void => {
    menu.querySelector('[data-erd-import]')?.remove();
    const form = el(doc, 'div', { 'data-erd-import': true });
    const kind = el(doc, 'select', { 'aria-label': L.importKind });
    kind.append(...editor.listFormats().map((f) => el(doc, 'option', { value: f }, f)));
    kind.value = 'erd';
    const area = el(doc, 'textarea', { 'aria-label': L.importText });
    const error = el(doc, 'div', { 'data-erd-error': true, id: uniqueDomId('import-error') });
    error.hidden = true;
    const load = button(doc, L.importConfirm, () => {
      if (area.value.trim() === '') return;
      const result = editor.load({ format: kind.value, text: area.value });
      if (result.ok) {
        close(true);
        return;
      }
      error.replaceChildren(warningIcon(doc), doc.createTextNode(result.reason.message));
      error.hidden = false;
      area.setAttribute('aria-describedby', error.id);
      area.setAttribute('aria-invalid', 'true');
    });
    const cancel = button(doc, L.importCancel, () => form.remove());
    form.append(kind, area, error, load, cancel);
    // 가져오기 줄 바로 아래에 편다
    menu.querySelector('[data-action="import"]')?.after(form);
    area.focus();
  };

  const render = (): void => {
    applyTheme(menu, editor);
    const list = el(doc, 'ul');
    // style 내용 속성이 아니라 CSSOM으로 적는다 — 엄격한 CSP(style-src nonce만)에서 막히지 않는다(SPEC-UI-002 design.md §7.2, DD12)
    list.style.cssText = 'list-style:none;margin:0;padding:0';
    for (const format of editor.listFormats()) {
      const item = el(doc, 'li', { 'data-format': format });
      item.append(exportButton(format, () => exportAs(format)));
      list.appendChild(item);
    }
    list.appendChild(imageItem());
    // 형식 목록 뒤 구분선과 플러그인 명령(SPEC-PLUGIN-002 design.md §5.5, 실험). 누르면 메뉴를 닫고(초점은 파일 단추) 단독 선택 대상으로 부른다
    const commands = commandItems(
      doc,
      pluginCommands(editor, 'importExportMenu', context.readOnly),
      (c) => {
        const target = selectionTarget(editor);
        close(true);
        c.run(target);
      },
    );
    // 빠진 플러그인 안내(SPEC-PLUGIN-002 design.md §7.3): 문서가 쓰지만 붙은 런타임이 싣지 않은 플러그인마다 형식 목록 앞에 한 줄
    const notes = pluginUi(editor)
      .missing()
      .map((m) => el(doc, 'p', { role: 'note', 'data-erd-missing-plugin': m.id }, m.message));
    const load = context.readOnly
      ? []
      : [
          button(doc, L.importOpen, importForm, { 'data-action': 'import' }),
          el(doc, 'div', { role: 'separator' }),
        ];
    menu.replaceChildren(
      ...notes,
      ...load,
      el(doc, 'div', { 'data-erd-caption': true }, L.exportFormat),
      list,
      ...commands,
    );
  };

  const onTheme = (): void => applyTheme(menu, editor);
  bus.themeListeners.add(onTheme);
  applyTheme(menu, editor);
  const off = connect(editor, p, menu);
  return () => {
    off();
    bus.themeListeners.delete(onTheme);
    menu.remove();
  };
};
