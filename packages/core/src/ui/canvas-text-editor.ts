// 캔버스 물건(메모·도형·글자)의 글 편집 칸 (SPEC-CANVAS-001 design.md §4.4, REQ-CAN-016).
// 엔진 editrequest(type 'canvasText')를 받아 물건 사각형(getElementRect) 위에 textarea를 띄운다. 글 크기 = 물건 글 크기 × 배율,
// 정렬·굵게·기울임·글 색은 캔버스 그리기와 같다. Enter는 줄바꿈, Esc·바깥 누름(blur)은 편집 끝. 끝낼 때 글이 바뀌었을 때만
// updateCanvasObject 하나(실행 취소 한 단계). 편집하는 동안 엔진은 그 물건 글을 그리지 않는다(setEditingObject). 화면 이동·확대마다 다시 놓는다.
import type { ErdEditor } from '../editor/types.js';
import { editorHost, setEditingObject } from '../editor/ui-host.js';
import { CANVAS_DEFAULT_FONT_SIZE, canvasAlignOf, isLineObject } from '../model/canvas-objects.js';
import type { CanvasBoxObject as CanvasObject } from '../model/types.js';
import {
  CANVAS_LINE_HEIGHT,
  canvasTextColor,
  TEXT_PADDING,
  textBox,
} from '../render/render-data/canvas-objects.js';
import { resolveTheme } from '../render/theme.js';
import { el, isComposingKey } from './dom.js';
import { readModel } from './model.js';

/** 그리기와 같은 줄 높이(CANVAS_LINE_HEIGHT)와 글자 물건 안쪽 여백(TEXT_PADDING) */
const PADDING = { text: TEXT_PADDING } as const;
const LINE_HEIGHT = CANVAS_LINE_HEIGHT;
/** 편집 칸 테두리 굵기(style.ts: 1px, box-sizing border-box). 안쪽 여백에서 빼야 글이 그리기와 같은 자리에 온다 */
const BORDER = 1;

export interface CanvasTextEditor {
  /** 그 물건의 편집 칸을 연다. 물건이 없거나 지금 탭에 없으면 false */
  open(objectId: string): boolean;
  /** 화면 이동·확대·모델 변경 뒤 자리를 다시 맞춘다(물건이 사라졌으면 닫는다) */
  place(): void;
  /** 편집을 끝낸다(commit이면 바뀐 글을 명령 하나로) */
  close(commit: boolean): void;
}

const css = (r: readonly number[]): string =>
  `rgb(${Math.round((r[0] ?? 0) * 255)},${Math.round((r[1] ?? 0) * 255)},${Math.round((r[2] ?? 0) * 255)})`;

export function canvasTextEditor(
  part: HTMLElement,
  editor: ErdEditor,
  offset: () => { x: number; y: number },
  /** 캔버스 호스트(엔진 내부 통로의 열쇠이자 Esc로 끝낼 때 초점을 돌려줄 곳) */
  canvasHost: () => HTMLElement | null,
  /** 편집 칸 이름(문구 표 canvasTextEditor) */
  label: string,
): CanvasTextEditor {
  const doc = part.ownerDocument;
  let session: {
    id: string;
    object: CanvasObject;
    input: HTMLTextAreaElement;
    start: string;
    composing: boolean;
  } | null = null;

  const place = (): void => {
    const s = session;
    if (!s) return;
    const r = editor.getElementRect(s.id);
    if (!r) {
      close(true);
      return;
    }
    const zoom = editor.getViewport().zoom;
    const o = offset();
    const { input, object } = s;
    const size = (object.fontSize ?? CANVAS_DEFAULT_FONT_SIZE) * zoom;
    input.style.left = `${r.x + o.x}px`;
    input.style.top = `${r.y + o.y}px`;
    input.style.width = `${r.width}px`;
    input.style.fontSize = `${size}px`;
    input.style.lineHeight = `${size * LINE_HEIGHT}px`;
    // 글자 물건은 글에 맞춰 높이가 늘어난다(모델 높이는 확정한 뒤 다시 계산)
    if (object.kind === 'text') {
      const pad = Math.max(0, PADDING.text * zoom - BORDER);
      input.style.padding = `${pad}px`;
      input.style.height = '0px';
      input.style.height = `${Math.max(r.height, input.scrollHeight + 2 * BORDER)}px`;
      return;
    }
    // 메모·도형: 그리기와 같은 글 칸(render-data/canvas-objects.ts textBox, 타원·마름모·원통은 안쪽 칸)에 글을 놓는다.
    // 화면 사각형(미리보기 크기 포함)을 월드 크기로 되돌려 칸을 구하므로 끌기·크기 바꾸기 중에도 맞는다
    const w = r.width / zoom;
    const h = r.height / zoom;
    const box = textBox({ ...object, x: 0, y: 0, w, h }, h);
    const left = Math.max(0, box.x * zoom - BORDER);
    const right = Math.max(0, (w - box.x - box.w) * zoom - BORDER);
    const top = box.y * zoom - BORDER;
    input.style.paddingLeft = `${left}px`;
    input.style.paddingRight = `${right}px`;
    input.style.paddingBottom = '0px';
    let padTop = top;
    if (box.middle) {
      // 세로 가운데(그리기와 같은 식): 글 높이를 재고 칸 안 남는 높이의 절반만큼 내린다. 넘치면 칸 위에 붙인다
      // 높이 0에서 재야 textarea 기본 두 줄 높이가 섞이지 않는다
      input.style.paddingTop = '0px';
      input.style.height = '0px';
      const content = input.scrollHeight;
      padTop = top + Math.max(0, (box.h * zoom - content) / 2);
    }
    input.style.paddingTop = `${Math.max(0, padTop)}px`;
    input.style.height = `${r.height}px`;
  };

  const close = (commit: boolean): void => {
    const s = session;
    if (!s) return;
    session = null;
    const had = doc.activeElement === s.input;
    s.input.remove();
    setEditingObject(canvasHost(), null);
    const value = s.input.value;
    if (commit && value !== s.start) {
      editor.execute({
        type: 'updateCanvasObject',
        objectId: s.id,
        set: { text: value === '' ? undefined : value },
      });
    }
    // Esc로 끝내면 초점을 캔버스로 돌려준다. 바깥을 눌러 끝냈으면 누른 곳의 초점을 그대로 둔다
    if (had) canvasHost()?.focus();
  };

  const open = (objectId: string): boolean => {
    if (session?.id === objectId) return true;
    close(true);
    const found = readModel(editor).canvasObjects?.find((o) => o.id === objectId);
    // 선은 글이 없어 편집 칸을 열지 않는다(M6)
    if (!found || isLineObject(found) || !editor.getElementRect(objectId)) return false;
    const object = found;
    const input = el(doc, 'textarea', {
      'data-erd-canvas-text': true,
      'aria-label': label,
      spellcheck: 'false',
    });
    const start = object.text ?? '';
    input.value = start;
    input.style.textAlign = canvasAlignOf(object);
    input.style.fontWeight = object.bold ? '700' : '400';
    input.style.fontStyle = object.italic ? 'italic' : 'normal';
    // 글 색: 그리기와 같은 실효 테마(호스트가 준 테마 색 재정의 포함)
    const themeName = editor.getTheme();
    const overrides = editorHost(editor)?.themeOverrides?.(themeName);
    input.style.color = css(canvasTextColor(object, resolveTheme(themeName, overrides)));
    const s = { id: objectId, object, input, start, composing: false };
    input.addEventListener('compositionstart', () => {
      s.composing = true;
    });
    input.addEventListener('compositionend', () => {
      s.composing = false;
    });
    input.addEventListener('keydown', (event) => {
      // 편집 칸 안의 키는 캔버스 단축키로 가지 않는다
      event.stopPropagation();
      if (event.key === 'Escape' && !isComposingKey(event, s.composing)) {
        event.preventDefault();
        close(true);
      }
    });
    // 줄이 늘거나 줄면 다시 놓는다(글자 물건 높이, 도형 세로 가운데)
    input.addEventListener('input', () => place());
    input.addEventListener('blur', () => {
      if (session === s) close(true);
    });
    session = s;
    part.appendChild(input);
    setEditingObject(canvasHost(), objectId);
    place();
    // 초점을 줄 때 브라우저가 칸을 보이려고 화면을 굴리지 않게 한다(캔버스 보기가 튀지 않게)
    input.focus({ preventScroll: true });
    input.setSelectionRange(start.length, start.length);
    return true;
  };

  return { open, place, close };
}
