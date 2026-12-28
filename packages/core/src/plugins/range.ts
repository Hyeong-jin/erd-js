// 플러그인 API 범위(SPEC-PLUGIN-001 REQ-PLG-002, design.md §2.4).
// semver 패키지를 쓰지 않는다: 받는 꼴이 셋뿐이고 core는 플랫폼 중립·의존성 최소를 지킨다.

/** 런타임 플러그인 API 버전(plan.md §I, D-8) */
export const PLUGIN_API_VERSION = '0.1.0';

/** 앞 0 없는 정수 셋 `X.Y.Z`(정규식 조각, 무리 셋) */
export const VERSION_CORE = '(0|[1-9]\\d*)\\.(0|[1-9]\\d*)\\.(0|[1-9]\\d*)';
const CORE = VERSION_CORE;
const RANGE = new RegExp(`^([\\^~]?)${CORE}$`);
const VERSION = new RegExp(`^${CORE}$`);

type Triple = readonly [number, number, number];

/** 해석한 범위: `min` 이상, `max` 미만. 맨 버전(`X.Y.Z`)은 `max`가 `min` 바로 다음 판이 아니라 같음 비교로 판정한다 */
export interface VersionRange {
  readonly min: Triple;
  /** 이 값 미만. `null`이면 `min`과 같은 버전만 담는다 */
  readonly max: Triple | null;
}

// @MX:NOTE: [AUTO] 받는 꼴은 `X.Y.Z`(같음), `^X.Y.Z`, `~X.Y.Z` 셋뿐이다. `^0.Y.Z`는 `<0.(Y+1).0`으로 해석한다(0.x 동안
// 부 판 하나가 호환 경계, npm semver의 `^0.Y.Z`와 같다. 단 `^0.0.Z`도 `<0.1.0`으로 둔다 — design.md §2.4 문장 그대로)
/** 범위 글을 해석한다. 받지 않는 꼴이면 `null` */
export function parseRange(text: string): VersionRange | null {
  const match = RANGE.exec(text);
  if (match === null) return null;
  const min: Triple = [Number(match[2]), Number(match[3]), Number(match[4])];
  const [major, minor] = min;
  if (match[1] === '') return { min, max: null };
  if (match[1] === '~' || major === 0) return { min, max: [major, minor + 1, 0] };
  return { min, max: [major + 1, 0, 0] };
}

function parseTriple(text: string): Triple | null {
  const match = VERSION.exec(text);
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compare(a: Triple, b: Triple): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** 범위가 버전(`X.Y.Z`)을 담는가. 버전이 그 꼴이 아니면 담지 않는다 */
export function rangeIncludes(range: VersionRange, version: string): boolean {
  const v = parseTriple(version);
  if (v === null) return false;
  if (range.max === null) return compare(v, range.min) === 0;
  return compare(v, range.min) >= 0 && compare(v, range.max) < 0;
}

/** 선언 파일 `api`를 런타임 API 버전으로 판정한다. 담으면 `null` */
export function checkApiRange(text: string): 'api-range' | 'api-range-invalid' | null {
  const range = parseRange(text);
  if (range === null) return 'api-range-invalid';
  return rangeIncludes(range, PLUGIN_API_VERSION) ? null : 'api-range';
}
