// 시험 플러그인(SPEC-PLUGIN-001 AC-PLG-020 (a)(c)): 해시·무결성 칸 없는 빌드된 폴더. 다른 모듈을 import하지 않는다.
export function contribute(context) {
  context.state.set('contributed', true);
  return { exports: { contributeOk: () => `${context.pluginId} contribute ok` } };
}
