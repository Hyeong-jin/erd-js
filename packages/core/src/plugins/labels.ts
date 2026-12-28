// 점검 패널 문구 (SPEC-PLUGIN-002 design.md §7.1·§7.2, plan.md §I). 런타임 locale이 ko로 시작하면 한국어, 아니면 영어.
// 내장 UI의 UiLabels(/ui)와 따로 둔다: 점검 패널은 /plugins 진입점에 있고 /ui는 /plugins를 import하지 않는다.

export interface ChecksLabels {
  readonly title: string;
  readonly severity: Readonly<Record<'error' | 'warning' | 'info', string>>;
  loaded(n: number): string;
  unreviewed(id: string): string;
  failed(id: string, code: string): string;
  safeMode(n: number): string;
  readonly empty: string;
  more(n: number): string;
  count(n: number): string;
  readonly notFound: string;
}

const KO: ChecksLabels = {
  title: '점검',
  severity: { error: '오류', warning: '경고', info: '정보' },
  loaded: (n) => `실린 플러그인 ${n}개`,
  unreviewed: (id) => `검토 안 됨: ${id}`,
  failed: (id, code) => `${id} 싣기 실패(${code})`,
  safeMode: (n) => `안전 모드: 플러그인을 싣지 않았습니다(${n}개 건너뜀)`,
  empty: '결과 없음',
  more: (n) => `외 ${n}개`,
  count: (n) => `점검 결과 ${n}개`,
  notFound: '요소를 찾을 수 없습니다',
};

const EN: ChecksLabels = {
  title: 'Checks',
  severity: { error: 'Error', warning: 'Warning', info: 'Info' },
  loaded: (n) => `${n} plugins loaded`,
  unreviewed: (id) => `Not reviewed: ${id}`,
  failed: (id, code) => `${id} failed to load (${code})`,
  safeMode: (n) => `Safe mode: plugins were not loaded (${n} skipped)`,
  empty: 'No findings',
  more: (n) => `${n} more`,
  count: (n) => `${n} check findings`,
  notFound: 'Element not found',
};

/** 런타임 locale의 점검 패널 문구 */
export const checksLabels = (locale: string): ChecksLabels =>
  locale.toLowerCase().startsWith('ko') ? KO : EN;
