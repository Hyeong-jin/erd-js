// 편집 가이드의 설명과 조각. 조각 데모는 예제 스키마를 띄운 진짜 엔진(happy-dom, 그리기 없음)에서 돌려 조각이 말하는 결과를 잰다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COLUMN_STYLE_COLORS, DEFAULT_KEYMAP, type ErdEditor } from '@erd-js/core';
import { UI_LABELS, type UiLabels } from '@erd-js/core/ui';
import { setUiLabelsForTests, uiLabel } from '../src/content/ui-label';
import { COLUMN_STYLE_DEMOS } from '../src/demos/column-style-demos';
import { HOME_DEMO } from '../src/demos/home-demo';
import { RELATIONSHIP_DEMOS } from '../src/demos/relationships-demos';
import { TABLE_EDITING_DEMOS } from '../src/demos/table-editing-demos';
import { TOOLBAR_SEARCH_DEMOS } from '../src/demos/toolbar-search-demos';
import { UI_LABELS_EN } from '../src/demos/ui-labels-en';
import { LANGS, translate, type Lang } from '../src/i18n/i18n';
import en from '../src/i18n/en.json';
import ko from '../src/i18n/ko.json';
import editingGuide from '../src/pages/editing-guide';
import { resetLoader, useStoppedLoader } from './viewer-loaders';

const mount = (lang: Lang): { main: HTMLElement; cleanup: () => void } => {
  const main = document.createElement('main');
  document.body.append(main);
  const cleanup = editingGuide.mount(main, {
    lang,
    t: (key) => translate(lang, key),
    navigate: () => undefined,
  });
  return { main, cleanup };
};

/** 가이드가 쓰는 문구 키의 앞머리 */
const GUIDE_KEY = /^(tableEditing|columnStyle|toolbarSearch|relationships)\./;

const labelKeys = (messages: Readonly<Record<string, string>>): string[] => {
  const keys = new Set<string>();
  for (const [key, value] of Object.entries(messages)) {
    if (!GUIDE_KEY.test(key)) continue;
    for (const [, name] of value.matchAll(/\{label:(\w+)\}/g)) keys.add(name as string);
  }
  return [...keys].sort();
};

beforeEach(() => {
  useStoppedLoader();
});

afterEach(() => {
  setUiLabelsForTests(null);
  resetLoader();
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
});

describe('editing guide text', () => {
  it('has a contents list that names every section and leads to it', () => {
    for (const lang of LANGS) {
      const { main, cleanup } = mount(lang);
      const links = [...main.querySelectorAll('.doc-page-contents a')];
      const sections = [...main.querySelectorAll('.doc-page-section')];
      expect(links.map((a) => [a.getAttribute('href'), a.textContent])).toEqual(
        sections.map((s) => [`#${s.id}`, s.querySelector('h2')?.textContent]),
      );
      cleanup();
      main.remove();
    }
  });

  it('covers the editing API, keys and file lines in both languages', () => {
    const required: Readonly<Record<string, readonly string[]>> = {
      relationships: [
        'reverseRelationship',
        'reconnectRelationship',
        'remapRelationship',
        'constraintName',
        'connectrequest',
        'relationshipLabels',
      ],
      table: [
        'getCellRect',
        'getElementRect',
        'startColumnReorder',
        'editrequest',
        'themechange',
        'Mod+Enter',
      ],
      style: [
        '@ext',
        ...COLUMN_STYLE_COLORS,
        ...DEFAULT_KEYMAP.toggleBold,
        ...DEFAULT_KEYMAP.toggleItalic,
        ...DEFAULT_KEYMAP.toggleUnderline,
        ...DEFAULT_KEYMAP.toggleStrike,
      ],
      search: ['search(query)', 'focusElement', '↑', '↓', 'Shift+Enter', 'Esc'],
      groups: ['addGroup'],
      areas: ['moveSubjectArea'],
      canvas: ['addCanvasObject'],
    };
    for (const lang of LANGS) {
      const { main, cleanup } = mount(lang);
      for (const [id, words] of Object.entries(required)) {
        const text = main.querySelector(`#${id}`)?.textContent ?? '';
        for (const word of words) expect(text, `${lang} ${id} lacks "${word}"`).toContain(word);
      }
      expect(main.textContent).not.toMatch(/\{label:/);
      cleanup();
      main.remove();
    }
  });

  it('takes the names of built-in controls from the label tables (AC-DOC-017)', () => {
    const keys = labelKeys(en) as (keyof UiLabels)[];
    expect(labelKeys(ko)).toEqual(keys);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(key in UI_LABELS, key).toBe(true);
    for (const lang of LANGS) {
      const { main, cleanup } = mount(lang);
      for (const key of keys) expect(main.textContent, key).toContain(uiLabel(lang, key));
      cleanup();
      main.remove();
    }
    setUiLabelsForTests({ en: { ...UI_LABELS_EN, [keys[0] as string]: 'Zzq stand-in label' } });
    const { main, cleanup } = mount('en');
    expect(main.textContent).toContain('Zzq stand-in label');
    cleanup();
  });
});

describe('editing guide snippets do what they say', () => {
  let editor: ErdEditor;

  beforeEach(() => {
    const host = document.createElement('div');
    const frame = document.createElement('div');
    frame.append(host);
    document.body.append(frame);
    editor = HOME_DEMO.run(host, 'en');
  });

  afterEach(() => {
    editor.release();
  });

  it('relationships: three commands keep the ID and undo in one step; the constraint name goes on an @ext rel line', () => {
    const relId = 'customer(customer.id)-orders(orders.customer_id)';
    const before = editor.serialize('erd');
    for (const command of ['reverse', 'reconnect', 'remap'] as const) {
      expect(RELATIONSHIP_DEMOS.commands.run(editor, relId, command).ok, command).toBe(true);
      expect(editor.serialize('erd')).not.toBe(before);
      // 같은 ID로 다시 고칠 수 있다: 관계가 새로 만들어지지 않았다
      const rename = {
        type: 'updateRelationship',
        relationshipId: relId,
        set: { name: 'x' },
      } as const;
      expect(editor.execute(rename).ok, command).toBe(true);
      expect(editor.undo()).toBe(true);
      expect(RELATIONSHIP_DEMOS.undo.run(editor)).toBe(true);
      expect(editor.serialize('erd')).toBe(before);
    }
    expect(RELATIONSHIP_DEMOS.undo.run(editor)).toBe(false);
    const { result, ext } = RELATIONSHIP_DEMOS.constraint.run(editor, relId, 'fk_orders_customer');
    expect(result.ok).toBe(true);
    expect(ext.join('\n')).toContain('fk_orders_customer');
  });

  it('table: rectangles are null while nothing is drawn', () => {
    expect(TABLE_EDITING_DEMOS.cellApi.run(editor, 'orders.ordered_at', 'orders')).toEqual({
      cell: null,
      table: null,
    });
  });

  it('style: one command styles a column on an @ext line, and undefined clears it', () => {
    const run = COLUMN_STYLE_DEMOS.style.run;
    const { result, ext } = run(editor, 'orders', 'orders.ordered_at', {
      bold: true,
      color: 'blue',
      fill: 'yellow',
    });
    expect(result.ok).toBe(true);
    expect(ext).toContain(
      '@ext orders.ordered_at {"style":{"bold":true,"color":"blue","fill":"yellow"}}',
    );
    expect(run(editor, 'orders', 'orders.ordered_at', undefined).ext.join()).not.toContain(
      'orders.ordered_at',
    );
  });

  it('search: a column result names its table, and nothing matches a name that is not there', () => {
    const [first] = TOOLBAR_SEARCH_DEMOS.search.run(editor, 'ordered');
    expect(first).toMatchObject({ kind: 'column', physicalName: 'ordered_at', tableId: 'orders' });
    expect(TOOLBAR_SEARCH_DEMOS.search.run(editor, 'zzzz')).toEqual([]);
  });
});
