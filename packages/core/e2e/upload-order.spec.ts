import { expect, test } from './support/fixtures.js';

// AC-ENG-002 렌더링 데이터 분리와 업로드 순서 (REQ-ENG-002, T-016).
// Given 테이블 드래그, 확대, 속성 편집이 섞인 60프레임 녹화 시나리오
// When GL 계측 래퍼의 호출 순서 기록을 프레임별로 검사하면
// Then 어느 프레임에서도 첫 그리기 호출 뒤에 bufferSubData·bufferData·texSubImage2D·texImage2D 호출이 없다.
//      렌더링 데이터를 지워도 모델 객체는 바뀌지 않는다.
// M3은 렌더링 데이터의 이동 경로를 직접 구동했다. M2(T-038)부터 드래그는 실제 포인터 드래그다(page.mouse: 헤더를 누르고 (5, 2)px 옮겨 놓기,
// 드래그 하나 = 위치 명령 하나). 확대는 끌 대상의 헤더가 화면에서 같은 자리에 남도록 그 점 기준으로 한다(포인터로 다시 잡을 수 있게).
// M4: 확대 단계는 화면이 멈춘 다음 프레임에 글리프를 다시 만들고(design.md §2), 새 글자는 프레임 예산 안에서 나눠 만든다.
//     그래서 단계 60개 동안 그려지는 프레임은 60개 이상이다. 단계마다 다음 프레임 하나를 기다리고, 그 사이 그려진 모든 프레임을 검사한다.

const SUBJECT = 'ac007_subject';
const ZOOMS = [1, 0.85, 0.6, 0.45, 0.3, 1.2, 2, 0.75] as const;

test('AC-ENG-002: 포인터 드래그·확대·속성 편집 60단계에서 첫 그리기 뒤 업로드 0', async ({
  harness: page,
}, testInfo) => {
  test.setTimeout(180_000);
  const before = await page.evaluate(async (id) => {
    const h = window.erdHarness;
    await h.mount({ tables: 10_000, dragSubject: true });
    await h.nextFrame();
    h.zoomToTable(id);
    await h.waitForFont();
    await h.settle();
    return h.frameCount();
  }, SUBJECT);
  const kinds: string[] = [];
  for (let step = 0; step < 60; step++) {
    const kind = ['drag', 'zoom', 'edit'][step % 3] as string;
    kinds.push(kind);
    if (kind === 'drag') {
      // 헤더 위에서 그 테이블이 잡히는 점을 고른다: 끌 대상과 이어지지 않은 관계선도 다른 테이블 위를 지날 수 있고(design.md §3.4
      // "테이블 위를 지나지 않음"은 양 끝 테이블만), 가까이·중간 단계에서는 관계선을 먼저 잡는다(§5). 표기 개정(T-069)으로
      // 테이블 크기·도킹 행이 바뀌자 무관한 관계선 하나가 헤더 가운데를 지나 드래그 10번이 그 선을 잡았다(progress.md M8b-1)
      const at = await page.evaluate((id) => {
        const h = window.erdHarness;
        const r = h.tableRect(id);
        if (!r) throw new Error('no subject');
        for (const f of [0.5, 0.25, 0.75, 0.1, 0.9]) {
          const hit = h.hitTest(r.x + r.w * f, r.y + 10);
          if (hit?.kind === 'table' && hit.tableId === id) {
            return h.worldToClient(r.x + r.w * f, r.y + 10);
          }
        }
        throw new Error('no header point grabs the subject');
      }, SUBJECT);
      await page.mouse.move(at.x, at.y);
      await page.mouse.down();
      await page.mouse.move(at.x + 5, at.y + 2);
      await page.evaluate(() => window.erdHarness.nextFrame());
      await page.mouse.up();
    } else if (kind === 'zoom') {
      await page.evaluate(
        ({ id, zoom }) => {
          const h = window.erdHarness;
          const r = h.tableRect(id);
          if (!r) throw new Error('no subject');
          const anchor = { x: r.x + r.w / 2, y: r.y + 10 };
          const screen = h.worldToClient(anchor.x, anchor.y);
          h.setViewport({ x: anchor.x - screen.x / zoom, y: anchor.y - screen.y / zoom, zoom });
        },
        { id: SUBJECT, zoom: ZOOMS[Math.floor(step / 3) % ZOOMS.length] as number },
      );
    } else {
      const ok = await page.evaluate(
        ({ id, step: k }) =>
          window.erdHarness.execute({
            type: 'updateColumn',
            tableId: id,
            columnId: `${id}.fk_${(Math.floor(k / 3) % 5) + 1}`,
            set: { logicalName: `편집 ${k}` },
          }),
        { id: SUBJECT, step },
      );
      if (!ok) throw new Error(`command rejected at step ${step}`);
    }
    await page.evaluate(() => window.erdHarness.nextFrame());
  }
  const result = await page.evaluate((from) => {
    const h = window.erdHarness;
    const frames = h.frames().slice(from);
    // 포인터 드래그 20번이 각각 위치 명령 하나가 되었는지(실행 취소 기록) 본다
    let undos = 0;
    while (h.canUndo() && undos < 1_000) {
      h.undo();
      undos++;
    }
    const keepsModel = h.clearRenderDataKeepsModel();
    return { frames, keepsModel, glError: h.glError(), undos };
  }, before);
  await testInfo.attach('ac-eng-002-frames.json', {
    body: JSON.stringify(result.frames, null, 2),
    contentType: 'application/json',
  });
  const uploads = result.frames.map((f) => f.uploadBytes);
  const late = result.frames.reduce((n, f) => n + f.uploadsAfterFirstDraw, 0);
  console.log(
    `[AC-ENG-002] frames=${result.frames.length} kinds=${JSON.stringify(
      kinds.reduce<Record<string, number>>((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}),
    )} uploadsAfterFirstDraw(total)=${late} framesWithUploads=${uploads.filter((b) => b > 0).length} undoSteps=${result.undos} keepsModel=${result.keepsModel}`,
  );
  expect(result.glError).toBe(0);
  expect(result.frames.length).toBeGreaterThanOrEqual(60);
  for (const frame of result.frames) {
    expect(frame.drawCalls).toBeGreaterThan(0);
    expect(frame.drawCalls).toBeLessThanOrEqual(12);
    expect(frame.uploadsAfterFirstDraw).toBe(0);
  }
  // 세 종류가 모두 업로드를 일으켰는지(시나리오가 실제로 업로드를 섞었는지) 확인
  expect(uploads.filter((b) => b > 0).length).toBeGreaterThanOrEqual(40);
  // 실행 취소 기록: 포인터 드래그 20 + 속성 편집 20
  expect(result.undos).toBe(40);
  expect(result.keepsModel).toBe(true);
});
