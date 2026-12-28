// @vitest-environment happy-dom
// 미리보기 렌더 옵션·테마 시험 (SPEC-MDVIEW-001 AC-MDV-018 옵션 부분, AC-MDV-013 (나), AC-MDV-020, design.md §7.3·§7.5).
// 옵션 생성 함수에는 기록용 erdUi와 가짜 저장소를 넘긴다. 테마 관찰은 happy-dom body의 속성을 바꿔 확인한다.
import { describe, expect, it, vi } from 'vitest';
import type { ErdImageStore } from '@erd-js/markdown';
import { themeForKind } from '@erd-js/vscode-common/theme';
import { createPreviewController } from '../src/logic/preview-controller.ts';
import { observeTheme, previewRenderOptions, previewTheme } from '../src/logic/preview-options.ts';

const store: ErdImageStore = { get: async () => null, set: async () => {} };

describe('previewRenderOptions (AC-MDV-018 options, AC-MDV-013 (나))', () => {
  it('renders in click mode with a read-only active engine carrying the built-in UI without a toolbar', () => {
    const ui = () => () => {};
    const erdUi = vi.fn(() => ui);
    const options = previewRenderOptions({ theme: 'dark', store, version: '0.1.0+abc', erdUi });
    expect(options.activation).toBe('click');
    expect(erdUi).toHaveBeenCalledTimes(1);
    expect(erdUi).toHaveBeenCalledWith({ toolbar: false });
    expect(options.active?.editor?.readOnly).toBe(true);
    expect(options.active?.editor?.ui).toBe(ui);
    expect(options.active?.hideInline).toEqual(['inspector', 'minimap']);
    expect(options.editor?.theme).toBe('dark');
    expect(options.editor?.fonts?.webFonts).toEqual([]);
    expect(options.cache?.store).toBe(store);
    expect(options.cache?.version).toBe('0.1.0+abc');
    expect(options.cache?.version).not.toBe('');
    expect('onChange' in options).toBe(false);
    // 캡처 엔진(editor)에는 UI·읽기 전용이 들어가지 않는다(UI가 이미지에 들어가지 않게)
    expect(options.editor && 'ui' in options.editor).toBe(false);
    expect(options.editor && 'readOnly' in options.editor).toBe(false);
  });

  it('passes the light theme through as well', () => {
    const options = previewRenderOptions({
      theme: 'light',
      store,
      version: 'v',
      erdUi: () => () => () => {},
    });
    expect(options.editor?.theme).toBe('light');
  });
});

describe('previewTheme (AC-MDV-020, design.md §7.5)', () => {
  it('maps the data-vscode-theme-kind values like themeForKind', () => {
    const kinds = [
      'vscode-light',
      'vscode-dark',
      'vscode-high-contrast',
      'vscode-high-contrast-light',
      undefined,
      'unknown',
    ];
    expect(kinds.map(previewTheme)).toEqual(['light', 'dark', 'dark', 'light', 'light', 'light']);
    expect(kinds.slice(0, 4).map(previewTheme)).toEqual([1, 2, 3, 4].map(themeForKind));
    expect(previewTheme(null)).toBe('light');
  });
});

describe('observeTheme (AC-MDV-020)', () => {
  it('re-renders exactly once with dark when the theme-kind attribute changes, and not for a class change', async () => {
    const body = document.createElement('div');
    body.setAttribute('data-vscode-theme-kind', 'vscode-light');
    const render = vi.fn(() => ({
      blocks: [],
      activeBlock: () => null,
      isExpanded: () => false,
      editorOf: () => null,
      activate: () => false,
      release: () => {},
    }));
    const controller = createPreviewController({
      render,
      textOf: () => '',
      theme: () => previewTheme(body.getAttribute('data-vscode-theme-kind')),
    });
    controller.refresh();
    const stop = observeTheme(body, () => controller.themeChanged());

    body.className = 'vscode-dark';
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    expect(render).toHaveBeenCalledTimes(1);

    body.setAttribute('data-vscode-theme-kind', 'vscode-dark');
    await new Promise((r) => setTimeout(r, 0));
    expect(render).toHaveBeenCalledTimes(2);
    expect(render).toHaveBeenLastCalledWith('dark');

    stop();
    body.setAttribute('data-vscode-theme-kind', 'vscode-light');
    await new Promise((r) => setTimeout(r, 0));
    expect(render).toHaveBeenCalledTimes(2);
  });

  it('does nothing when MutationObserver is unavailable', () => {
    const body = document.createElement('div');
    vi.stubGlobal('MutationObserver', undefined);
    try {
      const onTheme = vi.fn();
      const stop = observeTheme(body, onTheme);
      expect(() => stop()).not.toThrow();
      expect(onTheme).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
