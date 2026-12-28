// 브라우저 폴더 싣기 도우미 (SPEC-PLUGIN-002 design.md §8, S2-14). `<input type="file" webkitdirectory>`가 준 파일들로
// 런타임 폴더 호스트(readText·importModule)를 만든다. 경로는 파일의 webkitRelativePath(없으면 이름)다: 런타임에 `{ folder: '<폴더 이름>' }`을 넘긴다.
// 모듈은 Blob(text/javascript) → URL.createObjectURL → import()로 평가하고 URL은 바로 해제한다. 부분 파일은 자기 완결이어야 한다
// (다른 파일을 상대 경로로 import하면 Blob URL에서 풀리지 않아 import-failed, PLUGIN-001 REQ-PLG-003). 아무것도 저장하지 않는다.
import { MANIFEST_FILE, type PluginFolderHost } from './loader.js';

/** 폴더 호스트와, 선언 파일(erd-plugin.json)이 바로 아래 있는 폴더 목록(받은 차례) */
export interface BlobFolderHost extends PluginFolderHost {
  readonly folders: readonly string[];
}

const pathOf = (file: File): string =>
  (file as File & { readonly webkitRelativePath?: string }).webkitRelativePath || file.name;

/** 고른 폴더의 파일들로 폴더 호스트를 만든다. 없는 경로는 readText·importModule 모두 거부한다 */
export function createBlobFolderHost(files: Iterable<File>): BlobFolderHost {
  const byPath = new Map<string, File>();
  const folders: string[] = [];
  for (const file of files) {
    const path = pathOf(file);
    byPath.set(path, file);
    const at = path.lastIndexOf('/');
    if (at > 0 && path.slice(at + 1) === MANIFEST_FILE) folders.push(path.slice(0, at));
  }
  const fileAt = (path: string): File => {
    const file = byPath.get(path.startsWith('./') ? path.slice(2) : path);
    if (!file) throw new Error(`no file ${path}`);
    return file;
  };
  return {
    folders,
    readText: async (path) => fileAt(path).text(),
    async importModule(path) {
      const url = URL.createObjectURL(new Blob([fileAt(path)], { type: 'text/javascript' }));
      try {
        return (await import(/* @vite-ignore */ url)) as unknown;
      } finally {
        URL.revokeObjectURL(url);
      }
    },
  };
}
