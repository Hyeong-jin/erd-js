// 시험 플러그인(SPEC-PLUGIN-002 AC-PLG2-001): web 붙이기가 섹션을 하나 등록한 뒤 던진다
export function attach(context) {
  context.ui.section({ id: 'lost', title: 'lost', targets: ['table'], render() {} });
  throw new Error('web attach failed');
}
