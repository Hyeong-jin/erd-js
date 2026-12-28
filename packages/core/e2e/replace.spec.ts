import type { Page } from '@playwright/test';
import { expect, test } from './support/fixtures.js';

// AC-ENG-019 외부 교체 시 화면 유지 (REQ-ENG-019, T-054).
// Given 확대·이동한 화면과 테이블 3개 선택(그중 1개는 새 스키마에서 삭제됨)
// When 호스트가 컬럼 1개만 바뀌고 테이블 1개가 빠진 새 스키마로 교체하면(공개 API load({ format, text }))
// Then 배율과 위치가 그대로이고 선택에는 남은 2개만 있다. 업로드 바이트는 바뀐 테이블과 빠진 테이블 몫만큼이다.
// "몫"의 판정: 버퍼 업로드(상자·행·관계선·기호·글리프 인스턴스)는 두 테이블의 렌더링 데이터 상한(AC-ENG-007과 같은 상한식,
// move.ts movedBytesUpperBound — 테이블 레코드, 행, 글리프, 연결된 관계선, 기호) 합 이하이고, 아틀라스 업로드는 바뀐 컬럼 값에
// 처음 나온 글자의 글리프뿐이다. 벤치마크 1,000개와 10,000개에서 같은 판정을 한다(테이블 수와 무관).

interface Run {
  tables: number;
  subjects: { changed: string; removed: string; kept: string };
  before: { viewport: unknown; bound: number };
  after: {
    viewport: unknown;
    selection: string[];
    result: { ok: boolean; changed: boolean; errors: number };
    uploads: { buffers: number; atlas: number; generated: string[] };
    frames: { uploadBytes: number; uploadsAfterFirstDraw: number; drawCalls: number }[];
    glError: number;
    newType: string;
    gone: boolean;
  };
}

async function replaceRun(page: Page, tables: number): Promise<Run> {
  return page.evaluate(async (n) => {
    const h = window.erdHarness;
    await h.mount({ tables: n });
    await h.waitForFont();
    // 컬럼 수준으로 확대한 뒤 조금 옮긴다(확대·이동한 화면)
    // SPEC-LAYOUT-001 0.2.7: 배율 1.25 → 0.75. 새 배치에서 1,000개 데이터의 1.25 화면에는 테이블이 둘만 그려져
    // 셋(바뀔·빠질·남을)을 고를 수 없다. 0.75는 1,000개 4개, 10,000개 8개를 그린다
    h.columnZoom();
    const v0 = h.getViewport();
    h.setViewport({ x: v0.x - 37.5, y: v0.y - 12.25, zoom: 0.75 });
    await h.settle();
    // 화면에 그려진 테이블 가운데 셋: 바뀔 테이블, 빠질 테이블, 남을 테이블
    const drawn = h.lastDrawn().ids;
    const model = JSON.parse(h.modelJson()) as {
      tables: {
        id: string;
        columns: { id: string; primaryKey: boolean; dataType: string }[];
      }[];
    };
    const withPlainColumn = (id: string) =>
      model.tables.find((t) => t.id === id)?.columns.find((c) => !c.primaryKey);
    const changed = drawn.find((id) => withPlainColumn(id)) as string;
    const [removed, kept] = drawn.filter((id) => id !== changed);
    if (!changed || !removed || !kept) throw new Error('need three drawn tables');
    const column = withPlainColumn(changed);
    if (!column) throw new Error('no column');
    const newType = column.dataType === 'TEXT' ? 'VARCHAR(321)' : 'TEXT';
    h.selectTables([changed, removed, kept]);
    await h.settle();
    const before = {
      viewport: h.getViewport(),
      bound: h.uploadBound(changed) + h.uploadBound(removed),
    };
    const from = h.frameCount();
    const result = h.replaceVia('json', {
      type: 'batch',
      commands: [
        {
          type: 'updateColumn',
          tableId: changed,
          columnId: column.id,
          set: { dataType: newType },
        },
        { type: 'removeTable', tableId: removed },
      ],
    });
    await h.settle();
    const uploads = h.uploadsSince(from);
    // SPEC-LAYOUT-001 L20: 바뀐 컬럼 글이 길어져 옛 글리프 구간에 안 들어가면 replaceTable이 옛 구간을 비우고
    // 끝에 새 구간을 쓴다(두 구간 모두 업로드). movedBytesUpperBound는 교체 전 구간만 세므로 교체 뒤 구간 몫을 더한다
    const bound = before.bound + h.glyphRangeBytes(changed);
    const after = JSON.parse(h.modelJson()) as {
      tables: { id: string; columns: { id: string; dataType: string }[] }[];
    };
    return {
      tables: n,
      subjects: { changed, removed, kept },
      before: { ...before, bound },
      after: {
        viewport: h.getViewport(),
        selection: h.getSelection(),
        result,
        uploads,
        frames: h
          .frames()
          .slice(from)
          .map((f) => ({
            uploadBytes: f.uploadBytes,
            uploadsAfterFirstDraw: f.uploadsAfterFirstDraw,
            drawCalls: f.drawCalls,
          })),
        glError: h.glError(),
        newType:
          after.tables.find((t) => t.id === changed)?.columns.find((c) => c.id === column.id)
            ?.dataType ?? '',
        gone: !after.tables.some((t) => t.id === removed),
      },
    };
  }, tables);
}

test('AC-ENG-019: 외부 교체 뒤 화면·남은 선택 유지, 업로드는 바뀐·빠진 테이블 몫', async ({
  harness: page,
}, testInfo) => {
  test.setTimeout(180_000);
  const runs: Run[] = [];
  for (const tables of [1_000, 10_000]) runs.push(await replaceRun(page, tables));
  await testInfo.attach('ac-eng-019.json', {
    body: JSON.stringify(runs, null, 2),
    contentType: 'application/json',
  });
  for (const r of runs) {
    const { after, before, subjects } = r;
    console.log(
      `[AC-ENG-019] tables=${r.tables} subjects=${JSON.stringify(subjects)} viewport=${JSON.stringify(after.viewport)} selection=${JSON.stringify(after.selection)} bound=${before.bound} buffers=${after.uploads.buffers} atlas=${after.uploads.atlas} generated=${JSON.stringify(after.uploads.generated)} frames=${after.frames.length}`,
    );
    expect(after.result).toEqual({ ok: true, changed: true, errors: 0 });
    expect(after.newType).not.toBe('');
    expect(after.gone).toBe(true);
    expect(after.viewport).toEqual(before.viewport);
    expect(after.selection).toEqual([subjects.changed, subjects.kept]);
    expect(after.uploads.buffers).toBeGreaterThan(0);
    expect(after.uploads.buffers).toBeLessThanOrEqual(before.bound);
    for (const ch of after.uploads.generated) expect(after.newType).toContain(ch);
    expect(after.frames.length).toBeGreaterThanOrEqual(1);
    for (const f of after.frames) {
      expect(f.uploadsAfterFirstDraw).toBe(0);
      expect(f.drawCalls).toBeLessThanOrEqual(12);
    }
    expect(after.glError).toBe(0);
  }
});
