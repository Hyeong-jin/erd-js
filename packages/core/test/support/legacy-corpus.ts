// AC-DB-008 비교 묶음 도구 (SPEC-DB-001 REQ-DB-008, plan.md §B B-5).
//
// 묶음은 이 SPEC 시작 커밋(b75ea50)의 직렬화기가 쓴 표준 모양 텍스트(JSON·YAML·erd)다. 저장소에 넣지 않고
// `.local/verify/SPEC-DB-001-M2/corpus/`(로컬, gitignore)에 둔다. 생성은 b75ea50 소스를 `git archive`로 꺼낸 뒤
// 그 커밋의 직렬화기·고정 데이터·무작위 생성기를 이 파일의 writeLegacyCorpus에 넘겨 한다(명령은 progress.md §E.2).
// 비교는 지금 구현으로 각 텍스트를 같은 형식으로 읽고 다시 써서 바이트가 같은지 본다(compareLegacyCorpus).
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Schema } from '../../src/model/types.js';

export const CORPUS_FORMATS = ['json', 'yaml', 'erd'] as const;
export type CorpusFormat = (typeof CORPUS_FORMATS)[number];

/** 형식마다 읽기·쓰기. 읽기는 오류가 있으면 예외를 던진다(erd는 문법 오류 목록이 비어야 한다) */
export type CorpusCodec = Record<
  CorpusFormat,
  { parse: (text: string) => Schema; serialize: (schema: Schema) => string }
>;

export interface CorpusManifest {
  /** 묶음을 쓴 직렬화기의 커밋 */
  commit: string;
  /** 형식별 파일 이름(확장자 포함) */
  files: string[];
  /** 생성 커밋 구현에서도 다시 읽고 쓰면 같은지 확인한 결과. 같지 않은 파일은 묶음에서 뺐다 */
  excluded: { name: string; reason: string }[];
  /** 처음 쓴 텍스트가 표준 모양이 아니어서 한 번 읽고 다시 쓴 텍스트를 넣은 파일 */
  renormalized: string[];
}

export interface CorpusEntry {
  file: string;
  format: CorpusFormat;
  text: string;
}

/** 저장소 뿌리 기준 묶음 위치 */
export const LEGACY_CORPUS_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../.local/verify/SPEC-DB-001-M2/corpus',
);

const MANIFEST = 'manifest.json';

/** 묶음 파일 이름에 쓸 수 있게 이름을 바꾼다(영문·숫자·`-`·`_`·`.`만) */
export function corpusFileStem(name: string): string {
  return name.replace(/[^A-Za-z0-9_.-]/g, '_');
}

/**
 * 스키마마다 세 형식의 텍스트를 쓴다. 같은 커밋 구현으로 한 번 읽고 다시 쓴 표준 모양을 넣고, 그것도 다시 읽고 써서 같지 않으면
 * (그 커밋에서도 표준 모양이 안정되지 않으면) 빼고 manifest에 이유를 남긴다. 그래서 비교에서 나온 차이는 모두 이후 변경 탓이다.
 */
export function writeLegacyCorpus(
  dir: string,
  commit: string,
  sources: readonly { name: string; schema: Schema }[],
  codec: CorpusCodec,
): CorpusManifest {
  mkdirSync(dir, { recursive: true });
  const files: string[] = [];
  const excluded: { name: string; reason: string }[] = [];
  const renormalized: string[] = [];
  const seen = new Set<string>();
  for (const { name, schema } of sources) {
    const stem = corpusFileStem(name);
    if (seen.has(stem)) throw new Error(`duplicate corpus name "${stem}"`);
    seen.add(stem);
    for (const format of CORPUS_FORMATS) {
      const file = `${stem}.${format}`;
      let text: string;
      try {
        // 정규화되지 않은 시험 스키마(예: 전부를 가리키는 소유 목록)는 한 번 읽은 뒤의 모양이 표준 모양이다
        const first = codec[format].serialize(schema);
        text = codec[format].serialize(codec[format].parse(first));
        if (text !== first) renormalized.push(file);
        const again = codec[format].serialize(codec[format].parse(text));
        if (again !== text) throw new Error('not idempotent in the generating commit');
      } catch (error) {
        excluded.push({ name: file, reason: (error as Error).message.split('\n')[0] ?? '' });
        continue;
      }
      writeFileSync(join(dir, file), text);
      files.push(file);
    }
  }
  const manifest: CorpusManifest = { commit, files, excluded, renormalized };
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** 묶음을 읽는다. 없으면 null(CI에는 묶음이 없다) */
export function readLegacyCorpus(
  dir: string = LEGACY_CORPUS_DIR,
): { manifest: CorpusManifest; entries: CorpusEntry[] } | null {
  const manifestPath = join(dir, MANIFEST);
  if (!existsSync(manifestPath)) return null;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as CorpusManifest;
  const onDisk = new Set(readdirSync(dir));
  const entries = manifest.files.map((file): CorpusEntry => {
    if (!onDisk.has(file)) throw new Error(`corpus file missing: ${file}`);
    const format = file.slice(file.lastIndexOf('.') + 1) as CorpusFormat;
    if (!CORPUS_FORMATS.includes(format)) throw new Error(`unknown corpus format: ${file}`);
    return { file, format, text: readFileSync(join(dir, file), 'utf8') };
  });
  return { manifest, entries };
}

/** 각 텍스트를 같은 형식으로 읽고 다시 쓴다. 바이트가 다르거나 읽지 못한 파일 목록(같으면 빈 배열) */
export function compareLegacyCorpus(entries: readonly CorpusEntry[], codec: CorpusCodec): string[] {
  const diffs: string[] = [];
  for (const { file, format, text } of entries) {
    try {
      const again = codec[format].serialize(codec[format].parse(text));
      if (again !== text) diffs.push(`${file}: ${firstDifference(text, again)}`);
    } catch (error) {
      diffs.push(`${file}: ${(error as Error).message.split('\n')[0] ?? ''}`);
    }
  }
  return diffs;
}

/** 처음 다른 줄 번호와 두 줄 */
function firstDifference(expected: string, actual: string): string {
  const a = expected.split('\n');
  const b = actual.split('\n');
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    if (a[i] !== b[i]) {
      return `line ${i + 1}: expected ${JSON.stringify(a[i])}, got ${JSON.stringify(b[i])}`;
    }
  }
  return 'differs';
}
