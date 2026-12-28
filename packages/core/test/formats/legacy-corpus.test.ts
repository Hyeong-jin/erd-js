// AC-DB-008 예전 파일의 바이트 동일성 (REQ-DB-008·002, plan.md §B B-5).
// 비교 묶음(b75ea50 직렬화기 출력)은 로컬에만 있다. 없으면(CI) 비교 시험은 건너뛴다 — 생성 명령은 progress.md §E.2.
// 비교 도구 자체는 묶음이 없어도 임시 폴더에서 늘 시험한다.
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { column, rel, schema, table } from '../commands/fixtures.js';
import {
  compareLegacyCorpus,
  corpusFileStem,
  LEGACY_CORPUS_DIR,
  readLegacyCorpus,
  writeLegacyCorpus,
} from '../support/legacy-corpus.js';
import type { CorpusCodec } from '../support/legacy-corpus.js';
import { randomSchema } from '../support/random-schema.js';

/** 지금 구현 */
const CURRENT: CorpusCodec = {
  json: { parse: parseJsonSchema, serialize: serializeJsonSchema },
  yaml: { parse: parseYamlSchema, serialize: serializeYamlSchema },
  erd: {
    parse: (text) => {
      const { schema: s, errors } = parseErd(text);
      if (errors.length > 0) throw new Error(`erd errors: ${JSON.stringify(errors.slice(0, 3))}`);
      return s;
    },
    serialize: serializeErd,
  },
};

const corpus = readLegacyCorpus();

describe('AC-DB-008 예전 파일의 바이트 동일성', () => {
  it.skipIf(corpus === null)(
    corpus === null
      ? `비교 묶음이 없어 건너뜀: ${LEGACY_CORPUS_DIR} (로컬 전용, 생성 명령은 progress.md §E.2)`
      : `b75ea50 직렬화기가 쓴 텍스트 ${corpus.entries.length}개를 같은 형식으로 읽고 다시 쓰면 바이트 단위로 같다(차이 0)`,
    () => {
      if (corpus === null) return;
      expect(corpus.manifest.commit).toBe('b75ea50');
      expect(corpus.entries.length).toBeGreaterThan(0);
      // 새 줄이 하나도 없어야 한다: 대상·재정의 없는 예전 텍스트
      for (const { file, format, text } of corpus.entries) {
        if (format === 'erd') expect(text, file).not.toMatch(/^@(?:target|dbtype) /m);
      }
      expect(compareLegacyCorpus(corpus.entries, CURRENT)).toEqual([]);
    },
    600_000,
  );
});

describe('비교 묶음 도구', () => {
  const small: Schema = schema([table('t', [column('t', 'id', 'INT', { primaryKey: true })])]);

  it('지금 구현으로 쓴 묶음은 차이 0, 텍스트를 바꾸면 그 파일과 처음 다른 줄을 알려 준다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'erd-corpus-'));
    const manifest = writeLegacyCorpus(
      dir,
      'test',
      [
        { name: 'small one', schema: small },
        { name: 'random/7', schema: randomSchema(7) },
      ],
      CURRENT,
    );
    expect(manifest.files).toEqual([
      'small_one.json',
      'small_one.yaml',
      'small_one.erd',
      'random_7.json',
      'random_7.yaml',
      'random_7.erd',
    ]);
    expect(manifest.excluded).toEqual([]);
    const read = readLegacyCorpus(dir);
    expect(read?.entries.length).toBe(6);
    expect(compareLegacyCorpus(read?.entries ?? [], CURRENT)).toEqual([]);

    writeFileSync(join(dir, 'small_one.erd'), 'erd 1\ntable t {\n  id   INT [pk]\n}\n---\n');
    writeFileSync(join(dir, 'small_one.json'), '{ broken');
    const diffs = compareLegacyCorpus(readLegacyCorpus(dir)?.entries ?? [], CURRENT);
    expect(diffs).toHaveLength(2);
    expect(diffs[0]).toMatch(/^small_one\.json: /);
    expect(diffs[1]).toBe('small_one.erd: line 3: expected "  id   INT [pk]", got "  id INT [pk]"');
  });

  it('생성 커밋에서도 다시 쓰면 달라지는 텍스트는 빼고 이유를 남긴다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'erd-corpus-'));
    const flaky: CorpusCodec = {
      ...CURRENT,
      yaml: { parse: CURRENT.yaml.parse, serialize: () => `${Math.random()}` },
    };
    const manifest = writeLegacyCorpus(dir, 'test', [{ name: 'a', schema: small }], flaky);
    expect(manifest.files).toEqual(['a.json', 'a.erd']);
    expect(manifest.excluded.map((e) => e.name)).toEqual(['a.yaml']);
  });

  it('정규화되지 않은 시험 스키마는 한 번 읽고 다시 쓴 표준 모양을 넣고 그 파일을 기록한다', () => {
    const dir = mkdtempSync(join(tmpdir(), 'erd-corpus-'));
    const parent = table('p', [column('p', 'id', 'INT', { primaryKey: true })]);
    const child = table('c', [column('c', 'pid', 'INT')]);
    const loose = schema(
      [parent, child],
      [rel('p', ['p.id'], 'c', ['c.pid'], { ownedChildColumnIds: ['c.pid'] })],
    );
    const manifest = writeLegacyCorpus(dir, 'test', [{ name: 'loose', schema: loose }], CURRENT);
    expect(manifest.excluded).toEqual([]);
    expect(manifest.renormalized).toEqual(['loose.json', 'loose.yaml']);
    const read = readLegacyCorpus(dir);
    expect(read?.entries.find((e) => e.file === 'loose.json')?.text).not.toContain('owned');
    expect(compareLegacyCorpus(read?.entries ?? [], CURRENT)).toEqual([]);
  });

  it('이름 중복은 생성 오류, 없는 폴더는 null, manifest에 있는데 파일이 없으면 오류', () => {
    const dir = mkdtempSync(join(tmpdir(), 'erd-corpus-'));
    expect(() =>
      writeLegacyCorpus(
        dir,
        'test',
        [
          { name: 'a b', schema: small },
          { name: 'a_b', schema: small },
        ],
        CURRENT,
      ),
    ).toThrow(/duplicate corpus name "a_b"/);
    expect(readLegacyCorpus(join(dir, 'nope'))).toBeNull();
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({ commit: 'x', files: ['gone.erd'], excluded: [] }),
    );
    expect(() => readLegacyCorpus(dir)).toThrow(/corpus file missing: gone\.erd/);
    writeFileSync(join(dir, 'x.txt'), '');
    writeFileSync(
      join(dir, 'manifest.json'),
      JSON.stringify({ commit: 'x', files: ['x.txt'], excluded: [] }),
    );
    expect(() => readLegacyCorpus(dir)).toThrow(/unknown corpus format: x\.txt/);
    expect(corpusFileStem('literal:erd-parse.test.ts#3')).toBe('literal_erd-parse.test.ts_3');
  });
});
