// 미리보기 소스 경계 시험 (SPEC-MDVIEW-001 AC-MDV-021 grep 부분, REQ-MDV-022, design.md §7.3).
// 미리보기 스크립트(src/preview/**)와 미리보기 논리 모듈은 문서를 고치지 않고(블록 변경 처리기 없음), acquireVsCodeApi를 부르지
// 않으며, 확장에 메시지를 보내지 않는다. 그 이름이 소스 어디에도(주석 포함) 없음을 본다. vscode import도 없다.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const PREVIEW_DIR = 'src/preview';
const PREVIEW_LOGIC = [
  'src/logic/preview-keys.ts',
  'src/logic/preview-controller.ts',
  'src/logic/preview-options.ts',
  'src/logic/image-store.ts',
];
const sources = (): string[] => [
  ...readdirSync(join(root, PREVIEW_DIR))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => `${PREVIEW_DIR}/${f}`),
  ...PREVIEW_LOGIC,
];

describe('preview sources never write the document or talk to the extension (AC-MDV-021)', () => {
  it('has the entry and IndexedDB glue under src/preview', () => {
    expect(sources()).toEqual(
      expect.arrayContaining(['src/preview/main.ts', 'src/preview/idb.ts']),
    );
  });

  it.each(sources())('%s mentions no onChange, acquireVsCodeApi or postMessage', (file) => {
    const lines = readFileSync(join(root, file), 'utf8').split('\n');
    const hits = lines
      .map((line, i) => `${i + 1}: ${line}`)
      .filter((line) => /onChange|acquireVsCodeApi|postMessage/.test(line));
    expect(hits).toEqual([]);
  });

  it.each(sources())('%s does not import vscode', (file) => {
    expect(readFileSync(join(root, file), 'utf8')).not.toMatch(/from\s+['"]vscode['"]/);
  });
});
