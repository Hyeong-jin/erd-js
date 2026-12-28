// SPEC-PLUGIN-002 M4 — 폴더 싣기 도우미의 Chromium 확인 (AC-PLG2-022 Blob URL 쪽; design.md §8, S2-14, plan.md R5).
// 시험 페이지에서 고른 폴더 흉내(File + webkitRelativePath)를 createBlobFolderHost로 런타임에 싣는다. 자기 완결 core.mjs는 Blob URL import()로
// 평가되어 실리고, 다른 파일을 상대 경로로 import하는 core.mjs는 Blob URL에서 풀리지 않아 import-failed로 거부된다.
import { expect, test } from './support/fixtures.js';

test('AC-PLG2-022 폴더 싣기 도우미: 자기 완결 모듈은 실리고 상대 import 모듈은 import-failed', async ({
  harness: page,
}) => {
  const result = await page.evaluate(() => window.erdPlugins.folderLoad());
  expect(result).toEqual({
    folders: ['picked/blob.ok', 'picked/blob.bad'],
    loaded: ['blob.ok'],
    rejected: [['blob.bad', 'import-failed']],
    marker: 'evaluated',
  });
});
