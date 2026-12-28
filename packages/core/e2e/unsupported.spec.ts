import { expect, test } from './support/fixtures.js';

// M7a T-057 AC-ENG-010 WebGL2 미지원 안내 (REQ-ENG-010, design.md §8).
// 컨텍스트 생성이 실패하도록 만든 환경(getContext('webgl2')가 null을 돌려주거나 예외를 던짐)에서 호스트가 에디터를 만들면:
//  - 컨테이너에 "이 브라우저에서는 표시할 수 없습니다"가 보이고, 호스트의 try 블록 밖으로 예외가 나오지 않으며,
//  - 콘솔에 처리되지 않은 오류가 없고(console error·pageerror 0개), headless 기능(명령·직렬화·실행 취소·변경 알림)을 쓸 수 있다.

for (const mode of ['null', 'throw'] as const) {
  test(`AC-ENG-010: getContext ${mode} — 안내 문구, 예외 없음, 콘솔 오류 없음, headless 기능 유지`, async ({
    harness: page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    const result = await page.evaluate((m) => window.erdLifecycle.mountUnsupported(m), mode);
    console.log(
      `[AC-ENG-010 ${mode}] ${JSON.stringify(result)} consoleErrors=${consoleErrors.length}`,
    );
    expect(result.threw).toBe(false);
    expect(result.containerText).toBe('이 브라우저에서는 표시할 수 없습니다');
    expect(result.noticeVisible).toBe(true);
    expect(result.canvasCount).toBe(0);
    expect(result.executeOk).toBe(true);
    expect(result.serializedHasChange).toBe(true);
    expect(result.jsonOk).toBe(true);
    expect(result.undoOk).toBe(true);
    // 명령 한 번 + 실행 취소 한 번
    expect(result.changeEvents).toBe(2);
    expect(result.readFrameNull).toBe(true);
    expect(result.releaseOk).toBe(true);
    expect(consoleErrors).toEqual([]);
  });
}
