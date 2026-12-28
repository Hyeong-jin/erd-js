// AC-CLI-014 — JSON 출력 v1 모양(design.md §4.3). 아래 검사기는 §4.3 표를 옮긴 것이다.
import { describe, expect, it } from 'vitest';
import type { JsonDoc } from './helpers.js';
import { lines, runCli } from './helpers.js';

const TOP_KEYS = ['version', 'exitCode', 'files'];
// SPEC-AGENT-002 REQ-AG2-006: `contents`를 끝에 더함(같은 판)
const FILE_KEYS = ['file', 'format', 'status', 'counts', 'diagnostics', 'error', 'contents'];
/** 진단의 키 17개(§4.3 순서) */
const DIAGNOSTIC_KEYS = [
  'severity',
  'code',
  'source',
  'message',
  'line',
  'column',
  'path',
  'drop',
  'skipped',
  'suppressed',
  'element',
  'details',
  'sourceLine',
  'hint',
  'suggestion',
  'example',
  'related',
];
/** 코드별 `details` 이름(§4.3). 여기 없는 코드는 빈 객체 */
const DETAIL_NAMES: Record<string, string[]> = {
  ERD14: ['word'],
  ERD21: ['expected'],
  ERD22: ['expected'],
  ERD28: ['kind'],
  ERD31: ['key'],
  ERD33: ['key', 'allowed'],
  ERD34: ['key', 'valueKind'],
  ERD40: ['table'],
  ERD41: ['column', 'table'],
  ERD42: ['column', 'table'],
  ERD43: ['column', 'table'],
  ERD47: ['table'],
  ERD48: ['column'],
  ERD54: ['key'],
  ERD61: ['table'],
  ERD62: ['key'],
  ERD71: ['key'],
  ERD73: ['key'],
  ERD75: ['allowed'],
};
const FINDING_DETAIL_NAMES = ['elementKind', 'elementId', 'tableId', 'relatedIds'];
const DROPS = ['none', 'key', 'element', 'block', 'member', 'tail', 'line'];

const isIntOrNull = (v: unknown): boolean => v === null || Number.isInteger(v);
const isStringOrNull = (v: unknown): boolean => v === null || typeof v === 'string';

/** 모양 검사기. 어긋난 곳을 문장 목록으로 돌려준다(빈 목록 = 통과) */
export function shapeProblems(
  value: unknown,
  exitCode: number,
  argFiles: readonly string[],
): string[] {
  const out: string[] = [];
  const doc = value as JsonDoc;
  if (JSON.stringify(Object.keys(doc)) !== JSON.stringify(TOP_KEYS))
    out.push(`top keys ${Object.keys(doc).join(',')}`);
  if (doc.version !== 1) out.push('version is not 1');
  if (doc.exitCode !== exitCode) out.push(`exitCode ${doc.exitCode} != ${exitCode}`);
  if (JSON.stringify(doc.files.map((f) => f.file)) !== JSON.stringify(argFiles))
    out.push('files order');
  for (const file of doc.files) {
    const at = file.file;
    if (JSON.stringify(Object.keys(file)) !== JSON.stringify(FILE_KEYS))
      out.push(`${at}: file keys ${Object.keys(file).join(',')}`);
    if (!['erd', 'json', 'yaml', null].includes(file.format)) out.push(`${at}: format`);
    if (!['clean', 'warnings', 'errors', 'failed'].includes(file.status)) out.push(`${at}: status`);
    if (!Number.isInteger(file.counts.error) || !Number.isInteger(file.counts.warning))
      out.push(`${at}: counts`);
    const errors = file.diagnostics.filter((d) => d.severity === 'error').length;
    const warnings = file.diagnostics.filter((d) => d.severity === 'warning').length;
    if (file.counts.error !== errors || file.counts.warning !== warnings)
      out.push(`${at}: counts mismatch`);
    const status =
      file.status === 'failed'
        ? 'failed'
        : errors > 0
          ? 'errors'
          : warnings > 0
            ? 'warnings'
            : 'clean';
    if (file.status !== status) out.push(`${at}: status ${file.status} != ${status}`);
    if (file.status === 'failed') {
      if (file.diagnostics.length !== 0) out.push(`${at}: failed with diagnostics`);
      if (typeof file.error !== 'string') out.push(`${at}: failed without error`);
    } else if (file.error !== null) out.push(`${at}: error not null`);
    for (const [i, d] of file.diagnostics.entries()) {
      const where = `${at}#${i}`;
      if (JSON.stringify(Object.keys(d)) !== JSON.stringify(DIAGNOSTIC_KEYS))
        out.push(`${where}: keys ${Object.keys(d).join(',')}`);
      if (!['error', 'warning'].includes(d.severity)) out.push(`${where}: severity`);
      if (!['syntax', 'format', 'finding'].includes(d.source)) out.push(`${where}: source`);
      if (typeof d.code !== 'string' || !/^[A-Z0-9_]+$/.test(d.code)) out.push(`${where}: code`);
      if (d.source !== 'finding' && !/^ERD\d\d$/.test(d.code)) out.push(`${where}: ERDnn code`);
      if (typeof d.message !== 'string') out.push(`${where}: message`);
      if (!isIntOrNull(d.line) || !isIntOrNull(d.column)) out.push(`${where}: line/column`);
      if ((d.line === null) !== (d.column === null)) out.push(`${where}: line without column`);
      if (!isStringOrNull(d.path)) out.push(`${where}: path`);
      if (d.drop !== null && !DROPS.includes(d.drop)) out.push(`${where}: drop`);
      if (!isIntOrNull(d.skipped) || !isIntOrNull(d.suppressed)) out.push(`${where}: counts`);
      if (
        d.element !== null &&
        (typeof d.element.kind !== 'string' || typeof d.element.name !== 'string')
      )
        out.push(`${where}: element`);
      if (d.details === null || typeof d.details !== 'object' || Array.isArray(d.details))
        out.push(`${where}: details`);
      const names = d.source === 'finding' ? FINDING_DETAIL_NAMES : (DETAIL_NAMES[d.code] ?? []);
      if (d.source === 'syntax' || d.source === 'finding') {
        const keys = Object.keys(d.details);
        if (keys.length > 0 && JSON.stringify(keys) !== JSON.stringify(names))
          out.push(`${where}: details ${keys.join(',')}`);
        if (d.source === 'finding' && keys.length === 0)
          out.push(`${where}: finding details empty`);
      } else if (Object.keys(d.details).length !== 0)
        out.push(`${where}: format details not empty`);
      if (!isStringOrNull(d.sourceLine)) out.push(`${where}: sourceLine`);
      for (const key of ['hint', 'suggestion', 'example'] as const)
        if (!isStringOrNull(d[key])) out.push(`${where}: ${key}`);
      if (
        d.related !== null &&
        (typeof d.related.line !== 'number' || typeof d.related.reason !== 'string')
      )
        out.push(`${where}: related`);
    }
  }
  return out;
}

const SAMPLES: Record<string, string> = {
  'block.erd': lines('erd 1', 'table 회원 {', '  id INT [pk]', '  name VARCHAR(10)', '}'),
  'attrs.erd': lines(
    'erd 1',
    'table a {',
    '  id INT [pk, foo]',
    '  b INT [default: 0]',
    '  c INT',
    '  index ix (nope)',
    '}',
    'group g "G" { zz, yy, a }',
    '@pos zz 0 0',
    '@view names=logical notation=crow',
  ),
  'dup.erd': lines('erd 1', 'table a {', '  id INT [pk]', '}', 'table a {', '  id INT [pk]', '}'),
};

describe('AC-CLI-014 JSON 출력 v1 모양', () => {
  const inputs: string[][] = [
    ['clean.erd'],
    ['clean.erd.json'],
    ['clean.erd.yaml'],
    ['warn-only.erd'],
    ['i2-unique-index.erd'],
    ['json-syntax.erd.json'],
    ['json-struct.erd.json'],
    ['yaml-syntax.erd.yaml'],
    ['yaml-struct.erd.yml'],
    ['t3-duplicate.erd.json'],
    ['t3-duplicate.erd.yaml'],
    ['block.erd'],
    ['attrs.erd'],
    ['dup.erd'],
    ['clean.erd', 'warn-only.erd', 'missing.erd'],
  ];

  for (const files of inputs) {
    it(`${files.join(' ')}: 모양 검사기를 통과한다`, () => {
      const result = runCli(['check', '--json', ...files], SAMPLES);
      const doc = JSON.parse(result.stdout) as unknown;
      expect(shapeProblems(doc, result.code, files)).toEqual([]);
    });
  }

  it('파일 셋(깨끗·경고·없는 경로): 상태와 종료 코드', () => {
    const result = runCli(
      ['check', '--json', 'clean.erd', 'warn-only.erd', 'missing.erd'],
      SAMPLES,
    );
    const doc = JSON.parse(result.stdout) as JsonDoc;
    expect(result.code).toBe(3);
    expect(doc.files.map((f) => f.status)).toEqual(['clean', 'warnings', 'failed']);
    expect(doc.files[2]?.error).toContain('missing.erd');
    expect(doc.files[2]?.format).toBe('erd');
  });

  it('값이 없는 키는 null이고 details는 코드별 이름을 가진다', () => {
    const doc = JSON.parse(runCli(['check', '--json', 'attrs.erd'], SAMPLES).stdout) as JsonDoc;
    const diagnostics = doc.files[0]?.diagnostics ?? [];
    const c4 = diagnostics.find((d) => d.code === 'ERD33');
    expect(c4?.details).toEqual({
      key: 'foo',
      allowed: ['pk', 'nn', 'unique', 'auto', 'default', 'precision', 'scale', 'note'],
    });
    expect(diagnostics.find((d) => d.code === 'ERD34')?.details).toEqual({
      key: 'default',
      valueKind: 'string',
    });
    expect(diagnostics.find((d) => d.code === 'ERD43')?.details).toEqual({
      column: 'nope',
      table: 'a',
    });
    expect(diagnostics.find((d) => d.code === 'ERD75')?.details).toEqual({
      allowed: ['ie', 'idef1x'],
    });
    const member = diagnostics.find((d) => d.code === 'ERD40' && d.drop === 'member');
    expect(member?.details).toEqual({ table: 'zz' });
    expect(member?.suppressed).toBe(1);
    expect(c4?.path).toBeNull();
    expect(c4?.skipped).toBeNull();
    // M3부터 모든 진단에 안내가 있다. C4(`[pk, foo]`)는 비슷한 이름이 없어 suggestion은 null, 고친 예는 foo를 뺀 줄
    expect(c4?.hint).toContain('"foo" is not an attribute here.');
    expect(c4?.suggestion).toBeNull();
    expect(c4?.example).toBe('  id INT [pk]');
    expect(c4?.related).toBeNull();
  });

  it('검사 결과의 details는 elementKind·elementId·tableId·relatedIds', () => {
    const doc = JSON.parse(runCli(['check', '--json', 'dup.erd'], SAMPLES).stdout) as JsonDoc;
    expect(doc.files[0]?.diagnostics.map((d) => [d.code, d.details])).toEqual([
      // relatedIds는 core validateSchema 값 그대로다(DUPLICATE_TABLE_ID는 ID 하나)
      [
        'DUPLICATE_TABLE_ID',
        { elementKind: 'table', elementId: 'a', tableId: null, relatedIds: ['a'] },
      ],
      [
        'DUPLICATE_NAME',
        { elementKind: 'table', elementId: 'a', tableId: null, relatedIds: ['a', 'a'] },
      ],
    ]);
  });

  it('같은 입력의 글 출력과 진단 수·순서·코드·줄이 같다', () => {
    for (const files of inputs) {
      const doc = JSON.parse(runCli(['check', '--json', ...files], SAMPLES).stdout) as JsonDoc;
      const text = runCli(['check', ...files], SAMPLES).stdout;
      const fromJson = doc.files.flatMap((f) =>
        f.diagnostics.map(
          (d) =>
            `${f.file}${d.line === null ? '' : `:${d.line}:${d.column}`}: ${d.severity} ${d.code}`,
        ),
      );
      const fromText = text
        .split('\n')
        .filter((row) => /^[^ ].*: (error|warning) [A-Z0-9_]+: /.test(row))
        .map((row) => row.replace(/^(.*?: (?:error|warning) [A-Z0-9_]+): .*$/, '$1'));
      expect(fromText).toEqual(fromJson);
    }
  });
});
