// SDF 생성 — 순수 계산 (SPEC-ENGINE-001 T-026, design.md §4, REQ-ENG-006).
// Felzenszwalb–Huttenlocher 거리 변환(1차원 하한 포락선을 가로·세로로 두 번)으로 단채널 SDF를 만든다.
// TinySDF와 같은 방식을 직접 구현했다(외부 그래픽 라이브러리 금지, plan.md §D).
// 값 규칙: 255 − 255 × (부호 있는 거리 ÷ radius + cutoff). 거리는 바깥이 양수, 안쪽이 음수다.
// 경계(거리 0)는 255 × (1 − cutoff)이고, 글리프 셰이더(pipelines/glyph.ts)는 이 값을 글자 테두리로 본다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).

/** 경계 위치. 셰이더의 테두리 값 1 − SDF_CUTOFF(= 0.75)와 짝을 이룬다 */
export const SDF_CUTOFF = 0.25;

const INF = 1e20;

/**
 * 1차원 거리 변환(거리 제곱의 하한 포락선): grid[offset + i·stride] ← min_q ((i − q)² + grid[q]).
 * f·v·z는 길이 n, n, n + 1 이상의 작업 배열이다(호출마다 새로 만들지 않으려고 밖에서 받는다).
 */
export function edt1d(
  grid: Float64Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Uint16Array,
  z: Float64Array,
): void {
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  f[0] = grid[offset] as number;
  for (let q = 1, k = 0; q < length; q++) {
    f[q] = grid[offset + q * stride] as number;
    const q2 = q * q;
    let s: number;
    do {
      const r = v[k] as number;
      s = ((f[q] as number) - (f[r] as number) + q2 - r * r) / (q - r) / 2;
    } while (s <= (z[k] as number) && --k > -1);
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < length; q++) {
    while ((z[k + 1] as number) < q) k++;
    const r = v[k] as number;
    const d = q - r;
    grid[offset + q * stride] = (f[r] as number) + d * d;
  }
}

/** 거리 변환 작업 배열. 글리프마다 새로 만들면 큰 배열이 쓰레기가 되어 GC 멈춤이 프레임 예산을 넘긴다(M4 측정) */
export interface SdfScratch {
  outer: Float64Array;
  inner: Float64Array;
  f: Float64Array;
  v: Uint16Array;
  z: Float64Array;
}

export function createSdfScratch(): SdfScratch {
  return {
    outer: new Float64Array(0),
    inner: new Float64Array(0),
    f: new Float64Array(0),
    v: new Uint16Array(0),
    z: new Float64Array(0),
  };
}

/** 작업 배열을 크기 이상으로 늘린다(줄이지 않는다) */
function ensureScratch(s: SdfScratch, size: number, n: number): void {
  if (s.outer.length < size) {
    s.outer = new Float64Array(size);
    s.inner = new Float64Array(size);
  }
  if (s.f.length < n) {
    s.f = new Float64Array(n);
    s.v = new Uint16Array(n);
    s.z = new Float64Array(n + 1);
  }
}

/** 2차원 거리 변환: 열마다, 그다음 행마다 1차원 변환 */
function edt2d(grid: Float64Array, width: number, height: number, s: SdfScratch): void {
  for (let x = 0; x < width; x++) edt1d(grid, x, width, height, s.f, s.v, s.z);
  for (let y = 0; y < height; y++) edt1d(grid, y * width, 1, width, s.f, s.v, s.z);
}

// @MX:NOTE: [AUTO] SDF 값 규칙 255 − 255 × (거리 ÷ radius + 0.25): 경계 191, radius 밖 0, 안쪽 깊은 곳 255로 포화
/**
 * 알파 비트맵(0~255, width × height)에서 단채널 SDF(Uint8Array)를 만든다.
 * 반쯤 칠한 픽셀은 알파 0.5를 경계로 보고 (0.5 − a)만큼 바깥 또는 안쪽에 있다고 본다(안티에일리어싱 보존).
 * scratch를 넘기면 작업 배열을 다시 쓴다(생성기가 하나를 계속 쓴다).
 */
export function computeSdf(
  alpha: Uint8Array,
  width: number,
  height: number,
  radius: number,
  cutoff = SDF_CUTOFF,
  scratch: SdfScratch = createSdfScratch(),
): Uint8Array {
  const size = width * height;
  ensureScratch(scratch, size, Math.max(width, height));
  // outer: 칠한 픽셀까지의 거리 제곱, inner: 빈 픽셀까지의 거리 제곱
  const { outer, inner } = scratch;
  outer.fill(INF, 0, size);
  inner.fill(0, 0, size);
  for (let i = 0; i < size; i++) {
    const a = (alpha[i] as number) / 255;
    if (a === 0) continue;
    if (a === 1) {
      outer[i] = 0;
      inner[i] = INF;
      continue;
    }
    const d = 0.5 - a;
    outer[i] = d > 0 ? d * d : 0;
    inner[i] = d < 0 ? d * d : 0;
  }
  edt2d(outer, width, height, scratch);
  edt2d(inner, width, height, scratch);
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) {
    const d = Math.sqrt(outer[i] as number) - Math.sqrt(inner[i] as number);
    out[i] = Math.max(0, Math.min(255, Math.round(255 - 255 * (d / radius + cutoff))));
  }
  return out;
}
