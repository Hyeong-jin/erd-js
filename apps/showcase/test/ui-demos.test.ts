import { describe, expect, it, vi } from 'vitest';
import type { ErdEditor } from '@erd-js/core';
import {
  UI_PART_NAMES,
  type UiHandle,
  type UiPartContext,
  type UiSubscribe,
} from '@erd-js/core/ui';

const mounted: { editor: ErdEditor; options: object }[] = [];
vi.mock('@erd-js/core/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@erd-js/core/ui')>()),
  mountUi: (editor: ErdEditor, options: object): UiHandle => {
    mounted.push({ editor, options });
    return { root: document.createElement('div'), slot: () => null, destroy: vi.fn() };
  },
}));

const { ALL_PARTS_ON, remountUi, selectionSummaryPart, setPart, uiOptionsFor } =
  await import('../src/demos/ui-demos');
const { UI_LABELS_EN } = await import('../src/demos/ui-labels-en');

describe('part switches (REQ-SITE-006, AC-SITE-006)', () => {
  it('start with all eight parts on', () => {
    expect(Object.keys(ALL_PARTS_ON).sort()).toEqual([...UI_PART_NAMES].sort());
    expect(Object.values(ALL_PARTS_ON).every(Boolean)).toBe(true);
  });

  it('turn one part off without touching the others or the previous state', () => {
    const next = setPart(ALL_PARTS_ON, 'minimap', false);
    expect(next.minimap).toBe(false);
    expect(Object.entries(next).filter(([, on]) => !on)).toEqual([['minimap', false]]);
    expect(ALL_PARTS_ON.minimap).toBe(true);
    expect(setPart(next, 'minimap', true)).toEqual(ALL_PARTS_ON);
  });
});

describe('uiOptionsFor', () => {
  const summary = selectionSummaryPart((n) => `${n}`);

  it('passes each part switch through and keeps the default labels for Korean', () => {
    const options = uiOptionsFor(
      { parts: setPart(ALL_PARTS_ON, 'minimap', false), customInspector: false, labels: 'ko' },
      summary,
    );
    expect(options.minimap).toBe(false);
    expect(options.toolbar).toBe(true);
    expect(options.inspector).toBe(true);
    expect(options.labels).toBeUndefined();
  });

  it('replaces the inspector with the custom part only while the inspector is on', () => {
    const on = uiOptionsFor({ parts: ALL_PARTS_ON, customInspector: true, labels: 'en' }, summary);
    expect(on.inspector).toBe(summary);
    expect(on.labels).toBe(UI_LABELS_EN);
    const off = uiOptionsFor(
      { parts: setPart(ALL_PARTS_ON, 'inspector', false), customInspector: true, labels: 'en' },
      summary,
    );
    expect(off.inspector).toBe(false);
  });
});

describe('remountUi', () => {
  it('removes the previous UI and mounts a new one with the new options', () => {
    const editor = {} as ErdEditor;
    const first = remountUi(editor, null, { minimap: false });
    const second = remountUi(editor, first, { minimap: true });
    expect(first.destroy).toHaveBeenCalledTimes(1);
    expect(second.destroy).not.toHaveBeenCalled();
    expect(mounted.map((m) => m.options)).toEqual([{ minimap: false }, { minimap: true }]);
  });
});

describe('selectionSummaryPart (host part replacing the inspector)', () => {
  it('shows the selection count, follows selection changes and cleans up', () => {
    const slot = document.createElement('div');
    let listener: ((ids: string[]) => void) | null = null;
    const off = vi.fn();
    const subscribe = ((type: string, fn: (ids: string[]) => void) => {
      expect(type).toBe('selectionchange');
      listener = fn;
      return off;
    }) as unknown as UiSubscribe;
    const context: UiPartContext = { part: 'inspector', readOnly: false };
    const editor = { getSelection: () => ['customer'] } as unknown as ErdEditor;

    const dispose = selectionSummaryPart((n) => `${n} selected`)(slot, editor, subscribe, context);
    expect(slot.textContent).toBe('1 selected');
    (listener as unknown as (ids: string[]) => void)(['a', 'b']);
    expect(slot.textContent).toBe('2 selected');
    dispose();
    expect(off).toHaveBeenCalledTimes(1);
    expect(slot.childElementCount).toBe(0);
  });
});
