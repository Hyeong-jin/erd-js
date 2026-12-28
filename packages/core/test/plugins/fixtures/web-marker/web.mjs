// 시험 플러그인(SPEC-PLUGIN-002 AC-PLG2-001): web만 있는 플러그인. 평가되면 최상위에서 표시를 남긴다
globalThis.__erdWebMarker = true;

export function attach(context) {
  globalThis.__erdWebMarkerExports = context.exports;
}
