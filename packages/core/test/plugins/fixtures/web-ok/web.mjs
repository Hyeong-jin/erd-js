// 시험 플러그인(SPEC-PLUGIN-002 AC-PLG2-001): web은 섹션 하나를 등록하고 붙인 차례를 적는다
export function attach(context) {
  (globalThis.__erdWebOrder ??= []).push(`${context.pluginId}:web`);
  context.ui.section({
    id: 'probe',
    title: 'web-ok',
    targets: ['table'],
    render(el) {
      el.append('web-ok');
    },
  });
}
