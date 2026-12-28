// 새 기능 페이지의 작은 모듈 (SPEC-SITE-003 M2): 알림 데모의 연결·해제, 문서 절의 `code` 표시, 라벨 자리표, 설치 명령의 클립보드.
// happy-dom 엔진은 WebGL2가 없어 editrequest·themechange를 내지 않으므로, 알림 데모는 on만 흉내 낸 대역으로 잰다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ErdEditor } from '@erd-js/core';
import { appendRichText, createRelated, docList } from '../src/components/doc-section';
import { createInstallCommand } from '../src/components/install-command';
import { setUiLabelsForTests, withUiLabels } from '../src/content/ui-label';
import { TABLE_EDITING_DEMOS } from '../src/demos/table-editing-demos';
import { translate } from '../src/i18n/i18n';
import { resetLoader, useStoppedLoader } from './viewer-loaders';

afterEach(() => {
  setUiLabelsForTests(null);
  resetLoader();
});

describe('table editing notifications demo', () => {
  it('reports cell, add-column and theme notifications, and stops listening', () => {
    const listeners = new Map<string, (value: unknown) => void>();
    const off = vi.fn();
    let theme = 'light';
    const editor = {
      on: (type: string, listener: (value: unknown) => void) => {
        listeners.set(type, listener);
        return () => {
          listeners.delete(type);
          off(type);
        };
      },
      getTheme: () => theme,
      // 엔진처럼 테마가 바뀌면 themechange를 한 번 낸다
      setTheme: (next: string) => {
        theme = next;
        listeners.get('themechange')?.(next);
      },
    } as unknown as ErdEditor;
    const edits: [string, string | null][] = [];
    const themes: string[] = [];
    const { toggleTheme, stop } = TABLE_EDITING_DEMOS.events.run(
      editor,
      (type, field) => edits.push([type, field]),
      (theme) => themes.push(theme),
    );
    listeners.get('editrequest')?.({ type: 'cell', field: 'type' });
    listeners.get('editrequest')?.({ type: 'addColumn', tableId: 'orders', index: 1 });
    // 테마 단추가 부르는 바꾸기: 밝음 → 어두움 → 밝음
    toggleTheme();
    toggleTheme();
    expect(edits).toEqual([
      ['cell', 'type'],
      ['addColumn', null],
    ]);
    expect(themes).toEqual(['dark', 'light']);
    stop();
    expect(off.mock.calls.map(([type]) => type)).toEqual(['editrequest', 'themechange']);
    expect(listeners.size).toBe(0);
  });
});

describe('doc section text', () => {
  const html = (text: string): string =>
    appendRichText(document.createElement('p'), text).innerHTML;

  it('turns `code` into code elements and never parses HTML', () => {
    expect(html('call `fitAll()` now')).toBe('call <code>fitAll()</code> now');
    expect(html('<b>x</b>')).toBe('&lt;b&gt;x&lt;/b&gt;');
  });

  it('keeps an unpaired backtick as text', () => {
    expect(html('a `b` c `d')).toBe('a <code>b</code> c `d');
  });

  it('lists items and writes the related SPEC line', () => {
    expect(docList(['`a`', 'b']).querySelectorAll('li code')).toHaveLength(1);
    expect(createRelated('Related SPEC:', ['SPEC-UI-003'], 'none').textContent).toBe(
      'Related SPEC: SPEC-UI-003',
    );
    expect(createRelated('Related SPEC:', [], 'none').textContent).toBe('none');
  });

  it('sets only the SPEC ids in code, the label in body text (M4 F-12)', () => {
    const related = createRelated('Related SPEC:', ['SPEC-UI-005', 'SPEC-UI-002'], 'none');
    expect(related.textContent).toBe('Related SPEC: SPEC-UI-005, SPEC-UI-002');
    expect([...related.querySelectorAll('code')].map((c) => c.textContent)).toEqual([
      'SPEC-UI-005',
      'SPEC-UI-002',
    ]);
    expect(createRelated('Related SPEC:', [], 'none').querySelector('code')).toBeNull();
  });
});

describe('label placeholders', () => {
  it('replaces known keys and leaves unknown ones for the tests to catch', () => {
    expect(withUiLabels('{label:addTable} / {label:noSuchKey}', 'en')).toBe(
      'Add table / {label:noSuchKey}',
    );
  });
});

describe('install command copy', () => {
  it('copies the command text through the given clipboard', async () => {
    useStoppedLoader();
    const writeText = vi.fn(() => Promise.resolve());
    const figure = createInstallCommand({
      packageId: '@erd-js/core',
      t: (key) => translate('en', key),
      clipboard: { writeText },
    });
    (figure.querySelector('.snippet-copy') as HTMLButtonElement).click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledWith('pnpm add @erd-js/core');
  });
});
