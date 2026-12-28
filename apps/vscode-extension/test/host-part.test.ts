// @vitest-environment happy-dom
// 호스트 부품 시험 (SPEC-VSCODE-001 AC-VSC-016 호스트 부품 부분, REQ-VSC-016, design.md §4.7).
// 내장 가져오기·내보내기 메뉴 자리에 붙는 부품: "가져오기…"·"내보내기…" 버튼이 확장 명령 실행을 요청한다.
import type { ErdEditor } from '@erd-js/core';
import type { UiPartContext, UiSubscribe } from '@erd-js/core/ui';
import { describe, expect, it } from 'vitest';
import { EXPORT_LABEL, IMPORT_LABEL, createHostPart } from '../src/logic/host-part.ts';

type RunCommand = 'erdJs.import' | 'erdJs.export';

// 호스트 부품은 엔진·구독을 쓰지 않는다: 건드리면 바로 실패하는 대역을 준다
const editor = new Proxy(
  {},
  {
    get(_target, key) {
      throw new Error(`host part must not use editor.${String(key)}`);
    },
  },
) as ErdEditor;
const subscribe: UiSubscribe = () => {
  throw new Error('host part must not subscribe');
};

function mount(readOnly: boolean): {
  slot: HTMLElement;
  runs: RunCommand[];
  dispose: () => void;
  button: (label: string) => HTMLButtonElement | null;
} {
  const slot = document.createElement('div');
  document.body.append(slot);
  const runs: RunCommand[] = [];
  const context: UiPartContext = { part: 'importExportMenu', readOnly };
  const dispose = createHostPart((command) => runs.push(command))(slot, editor, subscribe, context);
  const button = (label: string): HTMLButtonElement | null =>
    [...slot.querySelectorAll('button')].find((b) => b.textContent === label) ?? null;
  return { slot, runs, dispose, button };
}

describe('host part replacing the import/export menu (AC-VSC-016, design.md §4.7)', () => {
  it('uses the design labels', () => {
    expect(IMPORT_LABEL).toBe('가져오기…');
    expect(EXPORT_LABEL).toBe('내보내기…');
  });

  it('renders the two buttons and each click requests its command exactly once', () => {
    const m = mount(false);
    const importButton = m.button(IMPORT_LABEL);
    const exportButton = m.button(EXPORT_LABEL);
    expect(importButton?.type).toBe('button');
    expect(exportButton?.type).toBe('button');

    importButton?.click();
    expect(m.runs).toEqual(['erdJs.import']);
    exportButton?.click();
    expect(m.runs).toEqual(['erdJs.import', 'erdJs.export']);
  });

  it('has no import button in a read-only context but keeps export', () => {
    const m = mount(true);
    expect(m.button(IMPORT_LABEL)).toBe(null);
    m.button(EXPORT_LABEL)?.click();
    expect(m.runs).toEqual(['erdJs.export']);
  });

  it('empties the slot on dispose and later clicks request nothing', () => {
    const m = mount(false);
    const importButton = m.button(IMPORT_LABEL);
    const exportButton = m.button(EXPORT_LABEL);
    m.dispose();
    expect(m.slot.childElementCount).toBe(0);
    importButton?.click();
    exportButton?.click();
    expect(m.runs).toEqual([]);
    // 여러 번 불러도 된다
    m.dispose();
  });

  // SPEC-UI-003 M5 AC-TED-019 (15), 개정 V1: "파일" 팝업 안에서 단추 둘을 세로로 놓는다(순서 그대로)
  it('stacks the two buttons vertically inside the file popup, import first', () => {
    const m = mount(false);
    const wrapper = m.slot.firstElementChild as HTMLElement;
    expect(wrapper.style.flexDirection).toBe('column');
    expect([...wrapper.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      IMPORT_LABEL,
      EXPORT_LABEL,
    ]);
  });
});
