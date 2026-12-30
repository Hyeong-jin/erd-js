// 변환 모듈 시험 (SPEC-VSCODE-001 AC-VSC-022, AC-VSC-020·023의 단위 부분, AC-VSC-003 변환 쪽 호출 지점, design.md §5.2·§5.3).
// 기대값은 core·@erd-js/ddl 어댑터를 시험 안에서 직접 불러 만든다(plan.md M4). golden.erd는 packages/ddl의 고정 데이터를 읽기만 한다.
import { readFileSync } from 'node:fs';
import { erdAdapter, jsonAdapter, type FormatAdapter, type Schema } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';
import { yamlAdapter } from '@erd-js/core/yaml';
import { mssqlDdl, mysqlDdl, oracleDdl, postgresqlDdl, sqliteDdl } from '@erd-js/ddl';
import { describe, expect, it, vi } from 'vitest';
import {
  defaultExportName,
  documentAreas,
  emptyDiagramText,
  exportDocument,
  imageBaseName,
  importDocument,
  importSourceOf,
  newDiagramFormat,
  skippedReport,
} from '../src/logic/convert.ts';
import { documentFormat, type DocumentFormat } from '../src/logic/format.ts';
import { EXPORT_FORMATS } from '../src/logic/protocol.ts';

// 변환 모듈이 REQ-VSC-003의 형식 판정 함수(format.ts documentFormat)를 쓰는지 확인하려고 원래 함수를 감싼 가짜로 바꾼다
vi.mock('../src/logic/format.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/logic/format.ts')>();
  return { ...actual, documentFormat: vi.fn(actual.documentFormat) };
});

const golden = readFileSync(
  new URL('../../../packages/ddl/test/fixtures/golden.erd', import.meta.url),
  'utf8',
);
const fixture = (name: string): string =>
  readFileSync(new URL(`../smoke/fixtures/${name}`, import.meta.url), 'utf8');

const ADAPTERS: Readonly<Record<string, FormatAdapter>> = {
  erd: erdAdapter,
  json: jsonAdapter,
  yaml: yamlAdapter,
  'oracle.sql': oracleDdl,
  mermaid: mermaidAdapter,
  'mssql.sql': mssqlDdl,
  'postgresql.sql': postgresqlDdl,
  'mysql.sql': mysqlDdl,
  'sqlite.sql': sqliteDdl,
};

const readSchema = (adapter: FormatAdapter, text: string): Schema =>
  adapter.read ? adapter.read(text).schema : adapter.parse(text);

const goldenSchema = readSchema(erdAdapter, golden);
/** golden.erd를 문서 형식 셋으로 */
const DOCUMENTS: Readonly<Record<DocumentFormat, string>> = {
  erd: golden,
  json: jsonAdapter.serialize(goldenSchema),
  yaml: yamlAdapter.serialize(goldenSchema),
  mermaid: mermaidAdapter.serialize(goldenSchema),
};

describe('export conversion (AC-VSC-022: 4 document formats × 9 targets)', () => {
  it('offers exactly erd, json, yaml, mermaid and the five DDL dialects', () => {
    expect(EXPORT_FORMATS).toEqual([
      'erd',
      'json',
      'yaml',
      'mermaid',
      'oracle.sql',
      'mssql.sql',
      'postgresql.sql',
      'mysql.sql',
      'sqlite.sql',
    ]);
  });

  for (const from of ['erd', 'json', 'yaml', 'mermaid'] as const) {
    for (const to of EXPORT_FORMATS) {
      it(`${from} → ${to} is byte-identical to the adapters used directly`, () => {
        const text = DOCUMENTS[from];
        const expected = ADAPTERS[to]?.serialize(readSchema(ADAPTERS[from] as FormatAdapter, text));
        expect(exportDocument(text, from, to)).toEqual({ ok: true, text: expected });
      });
    }
  }

  it('refuses text with read errors, with each error line, instead of exporting a partial schema', () => {
    const result = exportDocument(fixture('broken.erd'), 'erd', 'json');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).not.toBe('');
    expect(result.errors?.map((e) => e.line)).toEqual([3, 5]);
  });

  it('refuses unreadable JSON with a reason and no error list (json has no read)', () => {
    const result = exportDocument('{ "version": 1, ', 'json', 'erd');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).not.toBe('');
    expect(result.errors).toBeUndefined();
  });

  it('refuses YAML with a syntax error, reporting its line', () => {
    const result = exportDocument('version: 1\ntables: [\n', 'yaml', 'erd');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors?.length).toBe(1);
    expect(typeof result.errors?.[0]?.line).toBe('number');
  });
});

describe('default export names (AC-VSC-022, design.md §5.2)', () => {
  it('replaces the ERD extension with the target format', () => {
    expect(defaultExportName('golden.erd', 'json')).toBe('golden.json');
    expect(defaultExportName('golden.erd', 'postgresql.sql')).toBe('golden.postgresql.sql');
    expect(defaultExportName('x.erd.yaml', 'erd')).toBe('x.erd');
    expect(defaultExportName('x.erd', 'mermaid')).toBe('x.mmd');
    expect(defaultExportName('x.mmd', 'erd')).toBe('x.erd');
    expect(defaultExportName('x.erd.yaml', 'mysql.sql')).toBe('x.mysql.sql');
  });

  it('strips every ERD and plain extension, case-insensitively, and looks only at the base name', () => {
    expect(defaultExportName('/w/m.erd.json', 'yaml')).toBe('m.yaml');
    expect(defaultExportName('/w/m.erd.yml', 'sqlite.sql')).toBe('m.sqlite.sql');
    expect(defaultExportName('C:\\w\\Plain.JSON', 'erd')).toBe('Plain.erd');
    expect(defaultExportName('p.yml', 'json')).toBe('p.json');
    expect(defaultExportName('p.yaml', 'oracle.sql')).toBe('p.oracle.sql');
  });

  it('falls back to "diagram" when no base name is left', () => {
    expect(defaultExportName('', 'erd')).toBe('diagram.erd');
    expect(defaultExportName('/w/.erd', 'json')).toBe('diagram.json');
  });
});

describe('PNG export: base name and subject areas', () => {
  it('uses the default export base name', () => {
    expect(imageBaseName('/w/shop.erd.yaml')).toBe('shop');
    expect(imageBaseName('/w/.erd')).toBe('diagram');
  });

  it('lists the subject areas in model order and fails on read errors', () => {
    const text = JSON.stringify({
      version: 1,
      tables: [{ id: 't', physicalName: 't', columns: [] }],
      relationships: [],
      groups: [],
      subjectAreas: [
        { id: 'b', name: '주문', tableIds: ['t'] },
        { id: 'a', name: '상품', tableIds: [] },
      ],
    });
    const read = documentAreas(text, 'json');
    expect(read.ok && read.areas.map((area) => [area.id, area.name])).toEqual([
      ['b', '주문'],
      ['a', '상품'],
    ]);
    expect(documentAreas('{', 'json').ok).toBe(false);
  });
});

describe('import conversion (AC-VSC-023 unit part, design.md §5.2 table)', () => {
  const sql = fixture('golden.sql');
  const viewLine = sql.split('\n').findIndex((line) => line.startsWith('CREATE VIEW')) + 1;

  it('reads DDL with the chosen dialect, reports skipped statements and replaces in the document format', () => {
    const result = importDocument(sql, { kind: 'ddl', dialect: 'postgresql' }, 'erd');
    const read = postgresqlDdl.read?.(sql);
    expect(read).toBeDefined();
    expect(result).toEqual({
      ok: true,
      text: erdAdapter.serialize(read?.schema as Schema),
      skipped: read?.errors.map((e) => ({ line: e.line, message: e.message })),
    });
    if (!result.ok) return;
    expect(result.skipped.some((s) => s.line === viewLine)).toBe(true);
  });

  it('serializes the imported schema in the document format (json, yaml)', () => {
    const schema = postgresqlDdl.parse(sql);
    expect(importDocument(sql, { kind: 'ddl', dialect: 'postgresql' }, 'json')).toMatchObject({
      ok: true,
      text: jsonAdapter.serialize(schema),
    });
    expect(importDocument(sql, { kind: 'ddl', dialect: 'postgresql' }, 'yaml')).toMatchObject({
      ok: true,
      text: yamlAdapter.serialize(schema),
    });
  });

  it('leaves the document alone when the DDL has no CREATE TABLE (reason, no errors)', () => {
    const result = importDocument(
      fixture('no-table.sql'),
      { kind: 'ddl', dialect: 'postgresql' },
      'erd',
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).not.toBe('');
    expect(result.errors).toBeUndefined();
  });

  it('refuses an erd source with any read error and gives each error line', () => {
    const result = importDocument(fixture('broken.erd'), { kind: 'format', format: 'erd' }, 'erd');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).not.toBe('');
    expect(result.errors?.map((e) => e.line)).toEqual([3, 5]);
  });

  it('imports a clean erd, json or yaml source into the document format with nothing skipped', () => {
    for (const from of ['erd', 'json', 'yaml'] as const) {
      expect(importDocument(DOCUMENTS[from], { kind: 'format', format: from }, 'yaml')).toEqual({
        ok: true,
        text: yamlAdapter.serialize(goldenSchema),
        skipped: [],
      });
    }
  });

  // plan-audit R3-6: 형식 어댑터의 read가 문법 오류가 아닌 구조 오류로 던지면 errors 없이 reason만 준다(design.md §5.2·§5.3)
  it('gives a reason without errors when the yaml read throws on a structural error', () => {
    const structural = 'version: 2\ntables: []\nrelationships: []\n';
    expect(() => yamlAdapter.read?.(structural)).toThrow();
    const result = importDocument(structural, { kind: 'format', format: 'yaml' }, 'erd');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).not.toBe('');
    expect(result.errors).toBeUndefined();
    expect('errors' in result).toBe(false);
  });

  it('gives a reason without errors when a json source cannot be parsed', () => {
    const result = importDocument('not json', { kind: 'format', format: 'json' }, 'erd');
    expect(result).toMatchObject({ ok: false });
    if (result.ok) return;
    expect(result.reason).not.toBe('');
    expect(result.errors).toBeUndefined();
  });

  it('names the source kind by file name: .sql is DDL, others use the document format function', () => {
    const calls = vi.mocked(documentFormat).mock.calls.length;
    expect(importSourceOf('/w/golden.sql')).toBe('ddl');
    expect(importSourceOf('/w/A.SQL')).toBe('ddl');
    expect(importSourceOf('/w/m.erd')).toBe('erd');
    expect(importSourceOf('/w/m.erd.json')).toBe('json');
    expect(importSourceOf('/w/m.yml')).toBe('yaml');
    expect(importSourceOf('/w/notes.txt')).toBe(null);
    // AC-VSC-003: 변환 모듈도 같은 형식 판정 함수를 부른다
    expect(vi.mocked(documentFormat).mock.calls.length).toBeGreaterThan(calls);
  });
});

describe('skipped statement report (AC-VSC-023 unit part)', () => {
  it('writes one line per skipped statement with its line number', () => {
    const report = skippedReport([{ line: 12, message: 'CREATE VIEW' }]);
    const lines = report.split('\n');
    expect(lines.filter((line) => line.includes('12'))).toHaveLength(1);
    expect(lines.filter((line) => line.includes('CREATE VIEW'))).toHaveLength(1);
  });

  it('keeps one line per statement for several statements and for an issue without a line', () => {
    const report = skippedReport([
      { line: 3, message: 'GRANT' },
      { line: 9, message: 'CREATE VIEW' },
      { message: 'trailing' },
    ]);
    const lines = report.split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain('3');
    expect(lines[1]).toContain('9');
    expect(lines[2]).toContain('trailing');
  });

  it('is empty when nothing was skipped', () => {
    expect(skippedReport([])).toBe('');
  });
});

describe('new diagram (AC-VSC-020 unit part, REQ-VSC-020)', () => {
  const empty: Schema = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };

  it('accepts only the four default-selector names, case-insensitively', () => {
    expect(newDiagramFormat('/w/n.erd')).toBe('erd');
    expect(newDiagramFormat('/w/N.ERD')).toBe('erd');
    expect(newDiagramFormat('/w/n.erd.json')).toBe('json');
    expect(newDiagramFormat('/w/n.erd.yaml')).toBe('yaml');
    expect(newDiagramFormat('/w/n.erd.yml')).toBe('yaml');
    for (const name of ['n.txt', 'n.json', 'n.yaml', 'n.yml', 'n.sql', 'n', '.erd', 'n.erdx']) {
      expect(newDiagramFormat(`/w/${name}`)).toBe(null);
    }
  });

  it('writes the canonical empty diagram of each format', () => {
    expect(emptyDiagramText('erd')).toBe(erdAdapter.serialize(empty));
    expect(emptyDiagramText('erd').startsWith('erd 1')).toBe(true);
    expect(emptyDiagramText('json')).toBe(jsonAdapter.serialize(empty));
    expect(emptyDiagramText('yaml')).toBe(yamlAdapter.serialize(empty));
  });

  it('is already in canonical shape: reading and writing it again gives the same text', () => {
    for (const format of ['erd', 'json', 'yaml'] as const) {
      const text = emptyDiagramText(format);
      const adapter = ADAPTERS[format] as FormatAdapter;
      expect(adapter.serialize(readSchema(adapter, text))).toBe(text);
    }
  });
});
