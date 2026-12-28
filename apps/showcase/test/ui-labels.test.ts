import { describe, expect, it } from 'vitest';
import { UI_LABELS } from '@erd-js/core/ui';
import { UI_LABELS_EN, uiLabelsFor } from '../src/demos/ui-labels-en';

describe('English built-in UI labels (REQ-SITE-006)', () => {
  it('cover every key of the default UI_LABELS table and nothing else', () => {
    expect(Object.keys(UI_LABELS_EN).sort()).toEqual(Object.keys(UI_LABELS).sort());
  });

  it('are non-empty English text', () => {
    for (const [key, value] of Object.entries(UI_LABELS_EN)) {
      expect(value.trim(), key).not.toBe('');
      expect(value, key).not.toMatch(/[가-힣]/);
    }
  });

  it('follow the site language: English labels for en, the Korean defaults for ko', () => {
    expect(uiLabelsFor('en')).toBe(UI_LABELS_EN);
    expect(uiLabelsFor('ko')).toBeUndefined();
  });
});
