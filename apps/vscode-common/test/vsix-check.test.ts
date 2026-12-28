// .vsix 파일 목록 검사 시험 (SPEC-VSCODE-001 AC-VSC-025 (2), design.md §7.3).
// .vsix는 zip이다. 시험 안에서 압축하지 않은(stored) 작은 zip을 만들어 중앙 디렉터리 읽기와 허용 목록 비교를 확인한다.
// 패키지별 허용 목록(편집기, 마크다운, 팩)은 각 패키지의 시험이 본다. 여기서는 공통 항목과 비교 규칙만 본다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  VSIX_BASE_ENTRIES,
  checkVsixEntries,
  formatBytes,
  listZipEntries,
  nodeVsixIo,
  runVsixCheck,
  vsixFileList,
  type VsixCheckIo,
} from '../src/vsix-check.ts';

/** 시험용 목록: 편집기 모양(번들 둘 필수, 고지문 선택) */
const LIST = vsixFileList({
  required: ['extension/dist/extension.js', 'extension/dist/webview.js'],
  optional: ['extension/dist/ThirdPartyNotices.txt'],
});

interface FixtureFile {
  readonly name: string;
  readonly data: string;
}

/** 압축하지 않은 zip 바이트를 만든다(CRC는 0 — 목록 읽기는 CRC를 보지 않는다). comment는 끝 레코드 주석 */
function makeZip(files: readonly FixtureFile[], comment = ''): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const data = encoder.encode(file.data);
    const local = new Uint8Array(30 + name.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    local.set(data, 30 + name.length);
    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const commentBytes = encoder.encode(comment);
  const centralSize = centrals.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22 + commentBytes.length);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, commentBytes.length, true);
  end.set(commentBytes, 22);
  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

describe('listZipEntries', () => {
  it('lists every entry name and uncompressed size from the central directory', () => {
    const zip = makeZip([
      { name: 'extension/package.json', data: '{}' },
      { name: 'extension/dist/extension.js', data: 'module.exports = 1;' },
    ]);
    expect(listZipEntries(zip)).toEqual([
      { name: 'extension/package.json', size: 2 },
      { name: 'extension/dist/extension.js', size: 19 },
    ]);
  });

  it('finds the end record behind an archive comment', () => {
    const zip = makeZip([{ name: 'a.txt', data: 'abc' }], 'archive comment');
    expect(listZipEntries(zip)).toEqual([{ name: 'a.txt', size: 3 }]);
  });

  it('reads an empty archive as no entries', () => {
    expect(listZipEntries(makeZip([]))).toEqual([]);
  });

  it('throws on bytes that are not a zip archive', () => {
    expect(() => listZipEntries(new TextEncoder().encode('not a zip file at all'))).toThrow(/zip/i);
  });

  it('throws when the central directory points outside the bytes', () => {
    const zip = makeZip([{ name: 'a.txt', data: 'abc' }]);
    // 끝 레코드의 중앙 디렉터리 시작 위치를 파일 밖으로 옮긴다
    new DataView(zip.buffer).setUint32(zip.length - 22 + 16, zip.length + 100, true);
    expect(() => listZipEntries(zip)).toThrow(/zip/i);
  });
});

describe('vsixFileList', () => {
  it('starts from the entries every package ships: manifest, readme, license and icon (as vsce names them)', () => {
    expect([...VSIX_BASE_ENTRIES].sort()).toEqual([
      '[Content_Types].xml',
      'extension.vsixmanifest',
      'extension/LICENSE.txt',
      'extension/images/icon.png',
      'extension/package.json',
      'extension/readme.md',
    ]);
    const bare = vsixFileList({});
    expect(bare.allowed).toEqual(VSIX_BASE_ENTRIES);
    expect([...bare.required].sort()).toEqual([
      'extension/LICENSE.txt',
      'extension/images/icon.png',
      'extension/package.json',
      'extension/readme.md',
    ]);
  });

  it('adds required entries to both lists and optional entries to the allow list only', () => {
    expect(LIST.allowed).toEqual([
      ...VSIX_BASE_ENTRIES,
      'extension/dist/extension.js',
      'extension/dist/webview.js',
      'extension/dist/ThirdPartyNotices.txt',
    ]);
    expect(LIST.required).toContain('extension/dist/webview.js');
    expect(LIST.required).not.toContain('extension/dist/ThirdPartyNotices.txt');
  });
});

describe('checkVsixEntries', () => {
  it('passes the exact allow list', () => {
    expect(checkVsixEntries(LIST.allowed, LIST)).toEqual({ unexpected: [], missing: [] });
  });

  it('passes when only the required entries are present', () => {
    expect(checkVsixEntries([...LIST.required, '[Content_Types].xml'], LIST)).toEqual({
      unexpected: [],
      missing: [],
    });
  });

  it('reports every file outside the allow list', () => {
    const result = checkVsixEntries(
      [
        ...LIST.allowed,
        'extension/src/logic/format.ts',
        'extension/dist/webview.js.map',
        'extension/node_modules/yaml/package.json',
      ],
      LIST,
    );
    expect(result.unexpected).toEqual([
      'extension/src/logic/format.ts',
      'extension/dist/webview.js.map',
      'extension/node_modules/yaml/package.json',
    ]);
    expect(result.missing).toEqual([]);
  });

  it('reports a required file that is missing', () => {
    const result = checkVsixEntries(
      LIST.allowed.filter((n) => n !== 'extension/dist/webview.js'),
      LIST,
    );
    expect(result).toEqual({ unexpected: [], missing: ['extension/dist/webview.js'] });
  });

  it('reports a missing license or icon (Marketplace needs both)', () => {
    const result = checkVsixEntries(
      LIST.allowed.filter(
        (n) => n !== 'extension/LICENSE.txt' && n !== 'extension/images/icon.png',
      ),
      LIST,
    );
    expect(result.missing).toEqual(['extension/LICENSE.txt', 'extension/images/icon.png']);
  });

  it('passes without an optional entry', () => {
    const names = LIST.allowed.filter((n) => n !== 'extension/dist/ThirdPartyNotices.txt');
    expect(checkVsixEntries(names, LIST)).toEqual({ unexpected: [], missing: [] });
  });
});

/** 기록용 입출력: 파일 하나(바이트)와 출력 줄 */
function memoryIo(bytes: Uint8Array): VsixCheckIo & { lines: string[]; errors: string[] } {
  const lines: string[] = [];
  const errors: string[] = [];
  return {
    lines,
    errors,
    readFile: async () => bytes,
    size: async () => bytes.length,
    log: (line) => lines.push(line),
    error: (line) => errors.push(line),
  };
}

describe('runVsixCheck', () => {
  it('prints every entry with its size and passes a package that matches the list', async () => {
    const zip = makeZip(LIST.allowed.map((name) => ({ name, data: 'x' })));
    const io = memoryIo(zip);
    expect(await runVsixCheck('a.vsix', LIST, io)).toBe(true);
    expect(io.lines[0]).toBe('vsix: a.vsix');
    expect(io.lines[1]).toBe(`vsix size: ${formatBytes(zip.length)}`);
    expect(io.lines).toContain('  extension/dist/webview.js  1 B (0.0 KiB)');
    expect(io.lines).toContain(
      `entries: ${LIST.allowed.length}, uncompressed total: ${formatBytes(LIST.allowed.length)}`,
    );
    expect(io.lines.at(-1)).toBe('vsix-check: all entries are in the allow list');
    expect(io.errors).toEqual([]);
  });

  it('fails and names every unexpected and missing entry', async () => {
    const names = [
      ...LIST.allowed.filter((n) => n !== 'extension/dist/extension.js'),
      'extension/src/a.ts',
    ];
    const io = memoryIo(makeZip(names.map((name) => ({ name, data: '' }))));
    expect(await runVsixCheck('b.vsix', LIST, io)).toBe(false);
    expect(io.errors).toEqual([
      'vsix-check: not in the allow list: extension/src/a.ts',
      'vsix-check: missing required entry: extension/dist/extension.js',
    ]);
  });

  it('reads files and writes lines through Node by default', async () => {
    const path = fileURLToPath(new URL('../package.json', import.meta.url));
    const bytes = await nodeVsixIo.readFile(path);
    expect(bytes.length).toBe(readFileSync(path).length);
    expect(await nodeVsixIo.size(path)).toBe(bytes.length);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    nodeVsixIo.log('a');
    nodeVsixIo.error('b');
    expect(log).toHaveBeenCalledWith('a');
    expect(error).toHaveBeenCalledWith('b');
    log.mockRestore();
    error.mockRestore();
    // 기본 입출력으로 zip이 아닌 파일을 읽으면 던진다(스크립트가 실패로 끝난다)
    await expect(runVsixCheck(path, LIST)).rejects.toThrow(/zip/);
  });
});

describe('formatBytes', () => {
  it('prints bytes with a KiB figure', () => {
    expect(formatBytes(161_585)).toBe('161585 B (157.8 KiB)');
    expect(formatBytes(0)).toBe('0 B (0.0 KiB)');
  });
});
