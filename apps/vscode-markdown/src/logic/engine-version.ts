// 미리보기 엔진 버전 문자열 (SPEC-MDVIEW-001 REQ-MDV-023, design.md §6.1·§7.2, 결정 D8).
// 이미지 캐시 키에 들어가는 호스트 엔진 버전이다. 그림을 바꾸는 것(core 엔진 소스, 미리보기 엔진 옵션 모듈)이 바뀌면 문자열이 바뀌어야
// 옛 이미지가 남지 않는다. 확장 버전만 쓰면 개발 중 core가 바뀌어도 0.1.0 그대로라 옛 이미지가 남는다.
// 형식 `<확장 버전>+<16진 소문자 12자>`: 미리보기 번들에 든 저장소 소스 파일을 경로순으로 정렬해 `<경로>\0<내용>\0`을 이어 붙인
// 바이트의 SHA-256 앞 12자. scripts/build.mjs가 Node 형식 제거로 이 파일을 직접 import한다(worker-rewrite.ts와 같은 방식).
// 확장 번들에는 들어가지 않는다. vscode를 import하지 않는다.
import { createHash } from 'node:crypto';

/** 버전 문자열 모양 */
export const ENGINE_VERSION_PATTERN = /^\d+\.\d+\.\d+\+[0-9a-f]{12}$/;

/** 해시 입력 하나: 저장소 기준 경로(`/` 구분)와 내용 */
export interface VersionSource {
  readonly path: string;
  readonly content: string | Uint8Array;
}

/**
 * 번들 입력 경로(저장소 기준) 중 해시에 넣을 저장소 소스인가: packages/ 아래, 이 확장 src/ 아래, 두 확장의 공용 모듈
 * (apps/vscode-common/src/) 아래이고 node_modules 밖
 */
export function isVersionSource(path: string): boolean {
  const normalized = path.replace(/\\/g, '/');
  if (normalized.split('/').includes('node_modules')) return false;
  return /^(packages\/|apps\/vscode-markdown\/src\/|apps\/vscode-common\/src\/)/.test(normalized);
}

/** 엔진 버전 문자열을 만든다. 입력 순서는 상관없다(경로로 정렬) */
export function engineVersion(extensionVersion: string, sources: readonly VersionSource[]): string {
  if (!/^\d+\.\d+\.\d+$/.test(extensionVersion)) {
    throw new Error(`engine-version: extension version must be x.y.z, got ${extensionVersion}`);
  }
  const hash = createHash('sha256');
  const sorted = [...sources].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const source of sorted) {
    hash.update(source.path);
    hash.update('\0');
    hash.update(source.content);
    hash.update('\0');
  }
  return `${extensionVersion}+${hash.digest('hex').slice(0, 12)}`;
}
