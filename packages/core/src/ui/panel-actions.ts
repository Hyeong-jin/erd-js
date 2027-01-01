// 날개의 속성 패널과 테이블 목록이 함께 쓰는 조각: 아이콘 단추, 빈 화면 안내, 가져오기 열기, 고른 것 지우기.
import type { ErdEditor } from '../editor/types.js';
import { canvasToolChannel } from '../editor/ui-host.js';
import { busOf } from './bus.js';
import { button, el, type Attrs } from './dom.js';
import { addTableAtCenter } from './edit-tools.js';
import { icon, type IconName } from './icons.js';

/** 아이콘과 글자가 함께 보이는 단추 */
export function iconAction(
  doc: Document,
  label: string,
  mark: IconName,
  run: () => void,
  attrs: Attrs = {},
): HTMLButtonElement {
  const node = button(doc, label, run, attrs);
  node.replaceChildren(icon(doc, mark), el(doc, 'span', {}, label));
  return node;
}

/** 빈 화면 안내: 아이콘, 제목, 한두 줄 설명 */
export function emptyBlock(
  doc: Document,
  mark: IconName,
  title: string,
  hint: string,
): HTMLElement {
  const box = el(doc, 'div', { 'data-erd-empty': true });
  const face = el(doc, 'span', { 'data-erd-mark': 'none' });
  face.append(icon(doc, mark));
  box.append(face, el(doc, 'b', {}, title), el(doc, 'span', {}, hint));
  return box;
}

/** "테이블 추가"(만들고 고름)와 "가져오기…"(내장 파일 메뉴가 있을 때만, 그 메뉴의 가져오기 칸을 연다) 한 줄 */
export function startRow(slot: HTMLElement, editor: ErdEditor): HTMLElement {
  const doc = slot.ownerDocument;
  const bus = busOf(editor);
  const L = bus.labels;
  const row = el(doc, 'div', { 'data-erd-pair': true });
  row.append(
    iconAction(doc, L.addTable, 'plus', () => {
      const id = addTableAtCenter(editor);
      if (id !== undefined) editor.focusElement(id);
    }),
  );
  if (bus.menuBuiltin)
    row.append(
      iconAction(doc, L.importOpen, 'import', () => {
        const root = slot.parentElement;
        root?.querySelector<HTMLElement>('[data-erd-file-button]')?.click();
        root?.querySelector<HTMLElement>('[data-action="import"]')?.click();
      }),
    );
  return row;
}

/** 고른 것 지우기 단추. Delete 키와 같은 동작이라 영역 탭에서 테이블을 골랐으면 그 탭에서 뺀다(글자도 그렇게) */
export function eraseButton(
  doc: Document,
  editor: ErdEditor,
  count: number,
  tables: boolean,
): HTMLButtonElement {
  const bus = busOf(editor);
  const L = bus.labels;
  return iconAction(
    doc,
    tables && editor.getView().subjectAreaId !== null
      ? L.removeFromTab
      : L.multiDelete.replace('{n}', String(count)),
    'trash',
    () => void canvasToolChannel(bus.canvasHost)?.run('delete'),
    { 'data-erd-danger': true },
  );
}
