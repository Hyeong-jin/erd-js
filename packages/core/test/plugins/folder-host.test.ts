// AC-PLG2-022 코어 쪽 (SPEC-PLUGIN-002 design.md §8, S2-14): 폴더 싣기 도우미 createBlobFolderHost.
// 경로는 webkitRelativePath(없으면 이름), 선언 파일이 바로 아래 있는 폴더를 folders로 알린다. 없는 경로는 거부한다.
// importModule은 Blob URL을 만들어 import()하고 성공·실패와 상관없이 URL을 해제한다. 실제 Blob URL 평가는 Chromium e2e(plugin-folder-host.spec.ts)가 본다
// (Node는 blob: 주소 import를 지원하지 않는다).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createBlobFolderHost } from '../../src/plugins/index.js';

afterEach(() => {
  vi.restoreAllMocks();
});

const fileAt = (path: string, text: string): File => {
  const file = new File([text], path.slice(path.lastIndexOf('/') + 1));
  Object.defineProperty(file, 'webkitRelativePath', { value: path });
  return file;
};

describe('폴더 싣기 도우미 — createBlobFolderHost', () => {
  it('readText는 상대 경로로 파일 글을 읽고, 없는 경로는 거부한다. folders는 선언 파일이 있는 폴더', async () => {
    const host = createBlobFolderHost([
      fileAt('picked/a/erd-plugin.json', '{"id":"a"}'),
      fileAt('picked/a/core.mjs', 'export const x = 1;'),
      fileAt('picked/b/erd-plugin.json', '{"id":"b"}'),
      fileAt('picked/readme.md', '# x'),
    ]);
    expect(host.folders).toEqual(['picked/a', 'picked/b']);
    await expect(host.readText('picked/a/erd-plugin.json')).resolves.toBe('{"id":"a"}');
    await expect(host.readText('picked/a/missing.mjs')).rejects.toThrow('no file');
  });

  it('importModule은 Blob URL을 만들고, 평가가 실패해도 URL을 해제한다', async () => {
    const created = vi.spyOn(URL, 'createObjectURL');
    const revoked = vi.spyOn(URL, 'revokeObjectURL');
    const host = createBlobFolderHost([fileAt('p/core.mjs', 'export const x = 1;')]);
    await expect(host.importModule('p/core.mjs')).rejects.toBeDefined();
    expect(created).toHaveBeenCalledTimes(1);
    expect(revoked).toHaveBeenCalledWith(created.mock.results[0]?.value);
    await expect(host.importModule('p/none.mjs')).rejects.toThrow('no file');
    expect(created).toHaveBeenCalledTimes(1);
  });
});
