// 데이터 형식 페이지의 순수 논리 (REQ-SITE-007, AC-SITE-007): erd·JSON·YAML 사이 변환과 오류 처리.
import { describe, expect, it } from 'vitest';
import { normalizeSchema } from '@erd-js/core/model';
import type { ErdEditor } from '@erd-js/core';
import {
  FORMAT_DEMOS,
  FORMAT_NAMES,
  formatErrorKey,
  nextPaneTexts,
  syncFormats,
  toFailure,
  type FormatName,
} from '../src/demos/format-demos';
import { loadSampleSchema, sampleErd } from '../src/demos/sample-schema';
import { LANGS } from '../src/i18n/i18n';

const ok = (source: FormatName, text: string) => {
  const result = syncFormats(source, text);
  if (!result.ok) throw new Error(`${source} failed: ${result.failure.message}`);
  return result;
};

describe('syncFormats (one edited pane → the other two)', () => {
  it('lists the three formats in pane order', () => {
    expect(FORMAT_NAMES).toEqual(['erd', 'json', 'yaml']);
  });

  for (const lang of LANGS) {
    it(`${lang}: erd → JSON → YAML → erd keeps the sample schema`, () => {
      const fromErd = ok('erd', sampleErd(lang));
      // 고친 칸의 글은 사용자가 쓴 그대로 둔다
      expect(fromErd.texts.erd).toBe(sampleErd(lang));
      expect(JSON.parse(fromErd.texts.json)).toMatchObject({ version: 1 });

      const fromJson = ok('json', fromErd.texts.json);
      expect(fromJson.texts.yaml).toBe(fromErd.texts.yaml);

      const fromYaml = ok('yaml', fromJson.texts.yaml);
      expect(fromYaml.texts.json).toBe(fromErd.texts.json);

      const back = ok('erd', fromYaml.texts.erd);
      expect(normalizeSchema(back.schema)).toEqual(normalizeSchema(loadSampleSchema(lang)));
      expect(back.schema).toEqual(fromErd.schema);
    });
  }

  it('an erd syntax error returns line/column issues and no texts', () => {
    const result = syncFormats('erd', 'erd 1\ntable customer {\n  id BIGINT [pk\n}\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe('INVALID_ERD');
    expect(result.failure.issues.length).toBeGreaterThan(0);
    expect(result.failure.issues[0]?.line).toBe(3);
    expect('texts' in result).toBe(false);
  });

  it('broken JSON is INVALID_JSON with the library message', () => {
    const result = syncFormats('json', '{ "version": 1,');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe('INVALID_JSON');
    expect(result.failure.message).toMatch(/^Invalid JSON/);
    expect(result.failure.issues).toEqual([]);
  });

  it('readable JSON with a wrong structure is INVALID_SCHEMA', () => {
    const result = syncFormats('json', '{ "version": 1, "tables": 5 }');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.failure.code).toBe('INVALID_SCHEMA');
  });

  it('broken YAML is INVALID_YAML with a line/column issue', () => {
    const result = syncFormats('yaml', 'version: 1\ntables: [\n');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.failure.code).toBe('INVALID_YAML');
    expect(result.failure.issues).toHaveLength(1);
    expect(result.failure.issues[0]?.line).toBeGreaterThanOrEqual(2);
  });

  it('a thrown value that is not an ErdError becomes UNKNOWN', () => {
    expect(toFailure(new TypeError('boom'))).toEqual({
      code: 'UNKNOWN',
      message: 'boom',
      issues: [],
    });
    expect(toFailure('plain')).toEqual({ code: 'UNKNOWN', message: 'plain', issues: [] });
  });
});

describe('nextPaneTexts (what the three panes show after an edit)', () => {
  const current = { erd: 'E0', json: 'J0', yaml: 'Y0' } as const;

  it('a valid edit replaces the other two panes', () => {
    const erd = sampleErd('en');
    const { texts, result } = nextPaneTexts(current, 'erd', erd);
    expect(result.ok).toBe(true);
    expect(texts.erd).toBe(erd);
    expect(texts.json).not.toBe('J0');
    expect(texts.yaml).not.toBe('Y0');
  });

  it('an invalid edit leaves the other panes untouched', () => {
    const { texts, result } = nextPaneTexts(current, 'json', '{');
    expect(result.ok).toBe(false);
    expect(texts).toEqual({ erd: 'E0', json: '{', yaml: 'Y0' });
  });
});

describe('formatErrorKey', () => {
  it('maps the library error codes to message keys, anything else to UNKNOWN', () => {
    expect(formatErrorKey('INVALID_ERD')).toBe('formats.error.INVALID_ERD');
    expect(formatErrorKey('INVALID_JSON')).toBe('formats.error.INVALID_JSON');
    expect(formatErrorKey('INVALID_YAML')).toBe('formats.error.INVALID_YAML');
    expect(formatErrorKey('INVALID_SCHEMA')).toBe('formats.error.INVALID_SCHEMA');
    expect(formatErrorKey('LOAD_FAILED')).toBe('formats.error.UNKNOWN');
  });
});

describe('diagram reload', () => {
  it('replaces the model of the existing editor with the JSON text', () => {
    const calls: unknown[] = [];
    const editor = {
      load: (input: unknown) => {
        calls.push(input);
        return { ok: true, changed: true, errors: [], findings: [] };
      },
    } as unknown as ErdEditor;
    const result = FORMAT_DEMOS.reload.run(editor, '{"version":1}');
    expect(result.ok).toBe(true);
    expect(calls).toEqual([{ format: 'json', text: '{"version":1}' }]);
  });
});
