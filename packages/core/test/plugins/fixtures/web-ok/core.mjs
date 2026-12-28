// 시험 플러그인(SPEC-PLUGIN-002 AC-PLG2-001): core는 처리기 하나를 등록하고 붙인 차례를 적는다
export function attach(context) {
  (globalThis.__erdWebOrder ??= []).push(`${context.pluginId}:core`);
  context.on('change', () => {
    globalThis.__erdWebChanges = (globalThis.__erdWebChanges ?? 0) + 1;
  });
}
