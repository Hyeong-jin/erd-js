// 탭에 따른 캔버스 물건 보이기 (SPEC-CANVAS-001 REQ-CAN-012, design.md §5·§7.3, AC-CAN-012).
// 에디터로 C0를 열고 "전체" 탭과 sales 탭에서 렌더 장면의 물건 ID, search("색인"), 누르기 결과를 본다.
import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { PointerInput } from '../../src/interaction/controller.js';
import { createCanvasScene } from '../../src/render/render-data/canvas-objects.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { LIGHT_THEME } from '../../src/render/theme.js';
import { canvasFixture } from '../support/canvas-fixture.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';

function mount() {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: canvasFixture(),
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: createGLRecorder(),
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const inner = internals as EditorInternals;
  editor.setViewport({ x: 0, y: 0, zoom: 1 });
  /** 렌더 장면에 그리는 물건 ID(지금 탭) */
  const drawn = (): string[] => {
    const scene = createCanvasScene();
    scene.update(inner.store.getSchema(), editor.getView().subjectAreaId ?? null, LIGHT_THEME);
    return scene.items.map((i) => i.object.id);
  };
  const p = (x: number, y: number): PointerInput => ({
    id: 1,
    type: 'mouse',
    x,
    y,
    button: 0,
    shift: false,
  });
  /** 월드 점(배율 1, 원점 0)을 누른다 */
  const click = (x: number, y: number): void => {
    inner.interaction.pointerDown(p(x, y));
    inner.interaction.pointerUp(p(x, y));
  };
  return { editor, inner, drawn, click };
}

describe('AC-CAN-012 탭에 따른 보이기', () => {
  it('AC-CAN-012 (1) "전체" 탭: note_1·shape_1·line_1만 보이고 text_1은 없다', () => {
    const { editor, drawn, click } = mount();
    expect(drawn().sort()).toEqual(['line_1', 'note_1', 'shape_1']);
    expect(editor.search('색인').map((r) => [r.kind, r.id])).toEqual([['note', 'note_1']]);
    click(200, 140);
    expect(editor.getSelection()).toEqual(['note_1']);
    editor.release();
  });

  it('AC-CAN-012 (2) sales 탭: text_1만 보이고 note_1 자리를 눌러도 고르지 않는다', () => {
    const { editor, drawn, click } = mount();
    expect(editor.setView({ subjectAreaId: 'sales' })).toEqual({ ok: true });
    expect(drawn()).toEqual(['text_1']);
    expect(editor.search('색인')).toEqual([]);
    click(200, 140);
    expect(editor.getSelection()).not.toContain('note_1');
    // 경계 사례: 탭에 없는 물건 ID로 focusElement는 false, 선택 그대로
    const before = editor.getSelection();
    expect(editor.focusElement('note_1')).toBe(false);
    expect(editor.getSelection()).toEqual(before);
    editor.release();
  });

  it('AC-CAN-012 (3) sales 탭에서 만든 메모의 area가 sales다', () => {
    const { editor, inner, click } = mount();
    editor.setView({ subjectAreaId: 'sales' });
    expect(editor.setTool('note')).toBe(true);
    click(700, 100);
    const made = (inner.store.getSchema().canvasObjects ?? []).find(
      (o) => o.kind === 'note' && o.id !== 'note_1',
    );
    expect(made?.area).toBe('sales');
    editor.release();
  });
});
