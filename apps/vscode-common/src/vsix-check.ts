// .vsix 파일 목록 검사 (SPEC-VSCODE-001 AC-VSC-025 (2), design.md §1.1·§7.3). 빌드 도구 모듈이다:
// 세 패키지(ERD 편집기, 마크다운 미리보기, 확장 팩)의 scripts/check-vsix.mjs가 Node 형식 제거로 이 파일을 import한다.
// 확장 번들에는 들어가지 않는다. 허용 목록은 패키지마다 다르므로 각 패키지가 vsixFileList로 만들어 넘긴다.
// .vsix는 zip이다. 외부 패키지 없이 끝 레코드와 중앙 디렉터리만 읽어 항목 이름과 압축 전 크기를 모은다.
import { readFile, stat } from 'node:fs/promises';

/** 허용 목록과 필수 목록 */
export interface VsixFileList {
  /** .vsix에 들어가도 되는 항목 */
  readonly allowed: readonly string[];
  /** 빠지면 확장이 동작하지 않거나 Marketplace 표시가 깨지는 항목 */
  readonly required: readonly string[];
}

// @MX:NOTE: [AUTO] vsce 4.1.1이 실제로 쓰는 이름이다(2026-11-20 패키징 관찰): README.md → extension/readme.md(소문자),
// 확장자 없는 LICENSE → extension/LICENSE.txt(.txt를 붙인다), package.json icon 경로는 그대로. 두 파일([Content_Types].xml,
// extension.vsixmanifest)은 vsce가 늘 만든다. vsce가 이름 규칙을 바꾸면 check:vsix가 실패하는 것이 의도다
/** 세 패키지가 모두 넣는 항목. 모두 필수다(매니페스트, Marketplace 소개 글, 라이선스, 아이콘) */
export const VSIX_BASE_ENTRIES: readonly string[] = [
  '[Content_Types].xml',
  'extension.vsixmanifest',
  'extension/package.json',
  'extension/readme.md',
  'extension/LICENSE.txt',
  'extension/images/icon.png',
];

/** 공통 항목에 패키지 고유 항목을 더한 목록. required는 allowed에도 들어간다 */
export function vsixFileList(extra: {
  readonly required?: readonly string[];
  readonly optional?: readonly string[];
}): VsixFileList {
  const required = [
    ...VSIX_BASE_ENTRIES.filter((n) => n.startsWith('extension/')),
    ...(extra.required ?? []),
  ];
  return {
    allowed: [...VSIX_BASE_ENTRIES, ...(extra.required ?? []), ...(extra.optional ?? [])],
    required,
  };
}

export interface ZipEntry {
  readonly name: string;
  /** 압축 전 크기(바이트) */
  readonly size: number;
}

export interface VsixCheck {
  /** 허용 목록 밖 항목(나온 차례대로) */
  readonly unexpected: readonly string[];
  /** 없는 필수 항목 */
  readonly missing: readonly string[];
}

const END_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const END_SIZE = 22;
// 끝 레코드 뒤 주석은 최대 65535바이트다
const MAX_COMMENT = 0xffff;

/** zip 바이트에서 항목 이름과 압축 전 크기를 중앙 디렉터리 차례대로 읽는다. zip이 아니거나 구조가 깨졌으면 던진다 */
export function listZipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const lowest = Math.max(0, bytes.length - END_SIZE - MAX_COMMENT);
  let end = -1;
  for (let at = bytes.length - END_SIZE; at >= lowest; at -= 1) {
    if (view.getUint32(at, true) === END_SIGNATURE) {
      end = at;
      break;
    }
  }
  if (end < 0)
    throw new Error('vsix-check: not a zip archive (no end of central directory record)');
  const count = view.getUint16(end + 10, true);
  const centralOffset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  let at = centralOffset;
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > end || view.getUint32(at, true) !== CENTRAL_SIGNATURE) {
      throw new Error(`vsix-check: broken zip central directory at entry ${i}`);
    }
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    entries.push({ name, size });
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

/** 항목 이름을 허용 목록·필수 목록과 비교한다 */
export function checkVsixEntries(names: readonly string[], list: VsixFileList): VsixCheck {
  const allowed = new Set(list.allowed);
  const present = new Set(names);
  return {
    unexpected: names.filter((n) => !allowed.has(n)),
    missing: list.required.filter((n) => !present.has(n)),
  };
}

/** 바이트 수를 로그용 문자열로("161585 B (157.8 KiB)") */
export function formatBytes(bytes: number): string {
  return `${bytes} B (${(bytes / 1024).toFixed(1)} KiB)`;
}

/** runVsixCheck가 쓰는 입출력(시험이 바꿔 넣는다) */
export interface VsixCheckIo {
  readFile(path: string): Promise<Uint8Array>;
  size(path: string): Promise<number>;
  log(line: string): void;
  error(line: string): void;
}

/** Node 파일 시스템과 콘솔(기본값) */
export const nodeVsixIo: VsixCheckIo = {
  readFile: async (path) => new Uint8Array(await readFile(path)),
  size: async (path) => (await stat(path)).size,
  log: (line) => console.log(line),
  error: (line) => console.error(line),
};

/**
 * .vsix 하나를 읽어 항목 목록과 크기를 출력하고 허용 목록과 비교한다. 통과하면 true.
 * 허용 목록 밖 항목이나 없는 필수 항목이 있으면 그 이름을 오류로 출력하고 false(스크립트가 종료 코드 1로 끝낸다)
 */
export async function runVsixCheck(
  path: string,
  list: VsixFileList,
  io: VsixCheckIo = nodeVsixIo,
): Promise<boolean> {
  const entries = listZipEntries(await io.readFile(path));
  const { unexpected, missing } = checkVsixEntries(
    entries.map((e) => e.name),
    list,
  );
  io.log(`vsix: ${path}`);
  io.log(`vsix size: ${formatBytes(await io.size(path))}`);
  for (const entry of entries) io.log(`  ${entry.name}  ${formatBytes(entry.size)}`);
  io.log(
    `entries: ${entries.length}, uncompressed total: ${formatBytes(entries.reduce((sum, e) => sum + e.size, 0))}`,
  );
  io.log(`allow list: ${list.allowed.join(', ')}`);
  if (unexpected.length > 0 || missing.length > 0) {
    for (const name of unexpected) io.error(`vsix-check: not in the allow list: ${name}`);
    for (const name of missing) io.error(`vsix-check: missing required entry: ${name}`);
    return false;
  }
  io.log('vsix-check: all entries are in the allow list');
  return true;
}
