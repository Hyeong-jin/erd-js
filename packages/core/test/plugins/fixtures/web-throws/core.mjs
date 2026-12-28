// 시험 플러그인(SPEC-PLUGIN-002 AC-PLG2-001): core는 처리기 하나를 등록한다. web이 던지면 이 처리기도 거둬진다
export function attach(context) {
  context.on('change', () => {
    globalThis.__erdWebThrowsChanges = (globalThis.__erdWebThrowsChanges ?? 0) + 1;
  });
}
