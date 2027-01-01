// 글리프 인스턴스 렌더링 데이터 (SPEC-ENGINE-001 design.md §2, T-014·T-015).
// 현재 화면에 보이는 글자만 담는다. 테이블마다 연속 구간을 두어, 테이블을 옮기면 그 테이블 구간의 위치만 고쳐 올린다(REQ-ENG-007).
// 화면 이동·확대가 끝난 프레임, LOD 단계가 바뀐 프레임, 보기 설정·테마가 바뀐 프레임에는 렌더러가 통째로 다시 만든다.
// 데이터만 바뀐 프레임(M6b T-054, REQ-ENG-019)은 바뀐 테이블 구간만 바꾼다(replaceTable): 지운 테이블 구간은 빈 인스턴스(넓이 0)로
// 비우고, 글자가 늘어 자리가 모자라면 끝에 새 구간을 둔다. 빈 자리는 다음 전체 다시 만들기에서 없어진다.
// 동적 SDF 생성과 인스턴스 재구성은 glyph-atlas/instances.ts(M4 T-030)가 한다.
import { createF32Field, type Field } from './field.js';

/**
 * 글리프 인스턴스: 사각형 x, y, w, h(월드), UV u0, v0, u1, v1, 색 r, g, b, 아틀라스 페이지 번호, 테이블 칸 번호(M9, 순위 텍스처를 읽는다).
 * 칸 번호는 받는 쪽(GlyphData·GlyphBatch)이 startTable로 받은 테이블로 채운다(배치 코드는 앞 12개만 쓴다)
 */
export const GLYPH_STRIDE = 13;
/** 인스턴스 안 테이블 칸 번호 위치 */
export const GLYPH_SLOT = 12;

/**
 * 글리프 역할(AC-ENG-005·017 판정용, GPU에는 올리지 않는다): 헤더 이름, UQ, 컬럼 이름, 타입, NN, 둘 다 보기의 물리명, 기본값, 주석,
 * 관계 라벨(SPEC-REL-001 REQ-REL-021, 테이블 칸 -1 = 모든 테이블 아래), 컬럼 꾸밈의 밑줄·취소선 선(SPEC-STYLE-001 design.md §6.2,
 * 글자가 아니다 — 글리프 개수·빠진 글자 판정에서 뺀다), 캔버스 물건 글(SPEC-CANVAS-001, 앞 층은 테이블 칸 −2 = 모든 테이블 위).
 * 표기 개정(T-069) 뒤 "PK"·"FK" 글자는 그리지 않는다(PK는 PK 영역 자리, FK는 아이콘이 말한다)
 */
export const GLYPH_ROLE = [
  'header',
  'uq',
  'name',
  'type',
  'nn',
  'physical',
  'default',
  'comment',
  'label',
  'decoration',
  'canvas',
] as const;
/** 관계 칸의 라벨 글리프 구간 열쇠. 테이블 칸(0 이상), 그룹 제목(-1), 캔버스 물건(-2 이하의 작은 수)과 겹치지 않는다 */
export const labelRange = (slot: number): number => -(2 ** 30) - slot;

export type GlyphRole = (typeof GLYPH_ROLE)[number];

/** 글리프를 받는 쪽: 전체 다시 만들기(GlyphData)와 테이블 하나 다시 만들기(GlyphBatch)가 같은 배치 코드를 쓴다 */
export interface GlyphSink {
  /** 지금까지 받은 글리프 수 */
  readonly count: number;
  /** 이후 push하는 글리프가 속할 테이블(구간 열쇠). slot은 그릴 깊이를 정하는 칸 번호로, 없으면 열쇠와 같다 */
  startTable(tableIndex: number, slot?: number): void;
  push(values: ArrayLike<number>, role: GlyphRole, size: number, char: string): void;
}

/** 테이블 하나의 글리프 묶음(데이터만 바뀐 프레임의 부분 갱신, GlyphData.replaceTable 입력) */
export interface GlyphBatch extends GlyphSink {
  /** 비우고 다시 받기 시작한다 */
  begin(): void;
  readonly values: Float32Array;
  roleAt(k: number): GlyphRole;
  sizeAt(k: number): number;
  charAt(k: number): string;
}

export interface GlyphData extends GlyphSink {
  readonly field: Field<Float32Array>;
  readonly count: number;
  /** 통째로 다시 만들어야 하는가(보기 설정·테마·글자 폭이 바뀜) */
  readonly stale: boolean;
  /** 글자가 바뀐 테이블 칸이 있는가(데이터만 바뀐 프레임의 부분 갱신 대상) */
  readonly hasStaleTables: boolean;
  /** 마지막으로 만든 화면 상태 열쇠 */
  readonly key: string;
  rangeOf(tableIndex: number): readonly [start: number, count: number] | undefined;
  /** k번째 글리프의 역할 */
  roleAt(k: number): GlyphRole;
  /** k번째 글리프의 글자 크기(월드 px). 화면 크기 = 이 값 × 배율 */
  sizeAt(k: number): number;
  /** k번째 글리프의 글자(AC-ENG-006 누락 판정용, GPU에는 올리지 않는다). 빈 자리는 '' */
  charAt(k: number): string;
  /** k번째 자리가 빈 인스턴스(지운·옮긴 테이블의 옛 구간)인가 */
  blankAt(k: number): boolean;
  markStale(): void;
  /** 테이블 칸 하나의 글자가 바뀌었다(다음 프레임에 그 구간만 다시 만든다) */
  markTableStale(tableIndex: number): void;
  /** 글자가 바뀐 테이블 칸을 꺼내고 비운다 */
  takeStaleTables(): number[];
  /** 관계 칸 하나의 선이 바뀌었다: 라벨 글자는 그대로이고 자리만 다시 정한다 */
  markLabelStale(slot: number): void;
  /** 선이 바뀐 관계 칸을 꺼내고 비운다 */
  takeStaleLabels(): readonly number[];
  /**
   * 테이블 구간을 batch로 바꾼다. 옛 구간에 들어가면 그 자리에 쓰고 남은 자리를 비우며, 모자라면 끝에 새 구간을 두고 옛 구간을 비운다.
   * batch가 null이거나 비었으면 구간을 비우고 없앤다. 바뀐 자리만 더러워진다
   */
  replaceTable(tableIndex: number, batch: GlyphBatch | null): void;
  /** 다시 만들기 시작. 다 쓰면 finish(key) */
  begin(capacityHint: number): void;
  finish(key: string): void;
  /** 만든 글리프는 그대로 두고 화면 상태 열쇠만 바꾼다(멀리 단계에서 배율·보이는 테이블이 같은 화면 이동). 업로드 없음 */
  rekey(key: string): void;
  /** 테이블 구간의 글리프 위치를 옮긴다 */
  translateTable(tableIndex: number, dx: number, dy: number): void;
  clear(): void;
}

export function createGlyphBatch(): GlyphBatch {
  let values = new Float32Array(GLYPH_STRIDE * 16);
  let roles = new Uint8Array(16);
  let sizes = new Float32Array(16);
  let chars: string[] = [];
  let count = 0;
  let table = -1;
  return {
    get count() {
      return count;
    },
    get values() {
      return values;
    },
    begin() {
      count = 0;
      chars = [];
    },
    startTable(t, slot = t) {
      table = slot;
    },
    push(v, role, size, char) {
      if (count >= roles.length) {
        const cap = roles.length * 2;
        const nv = new Float32Array(cap * GLYPH_STRIDE);
        nv.set(values);
        values = nv;
        const nr = new Uint8Array(cap);
        nr.set(roles);
        roles = nr;
        const ns = new Float32Array(cap);
        ns.set(sizes);
        sizes = ns;
      }
      values.set(v, count * GLYPH_STRIDE);
      values[count * GLYPH_STRIDE + GLYPH_SLOT] = table;
      roles[count] = GLYPH_ROLE.indexOf(role);
      sizes[count] = size;
      chars[count] = char;
      count++;
    },
    roleAt: (k) => GLYPH_ROLE[roles[k] as number] as GlyphRole,
    sizeAt: (k) => sizes[k] as number,
    charAt: (k) => chars[k] as string,
  };
}

export function createGlyphData(): GlyphData {
  const field = createF32Field(GLYPH_STRIDE);
  let ranges = new Map<number, [number, number]>();
  let count = 0;
  let stale = true;
  let key = '';
  let current: [number, number] | null = null;
  /** startTable로 받은 테이블 칸(칸 번호 필드에 쓴다) */
  let currentTable = -1;
  let roles = new Uint8Array(0);
  let sizes = new Float32Array(0);
  /** 빈 인스턴스 표시(1 = 빈 자리) */
  let blanks = new Uint8Array(0);
  let chars: string[] = [];
  let staleTables = new Set<number>();
  const staleLabels = new Set<number>();
  const grow = (n: number): void => {
    if (roles.length >= n) return;
    const cap = Math.max(16, n, roles.length * 2);
    const r = new Uint8Array(cap);
    r.set(roles);
    roles = r;
    const z = new Float32Array(cap);
    z.set(sizes);
    sizes = z;
    const b = new Uint8Array(cap);
    b.set(blanks);
    blanks = b;
  };
  /** [start, end) 자리를 빈 인스턴스로(값 0 — 넓이 0이라 그려지지 않는다) */
  const blank = (start: number, end: number): void => {
    if (end <= start) return;
    field.array.fill(0, start * GLYPH_STRIDE, end * GLYPH_STRIDE);
    for (let k = start; k < end; k++) {
      blanks[k] = 1;
      sizes[k] = 0;
      chars[k] = '';
    }
  };
  /** batch의 글리프를 at 자리부터 쓴다 */
  const write = (at: number, batch: GlyphBatch): void => {
    field.ensure(at + batch.count);
    grow(at + batch.count);
    field.array.set(batch.values.subarray(0, batch.count * GLYPH_STRIDE), at * GLYPH_STRIDE);
    for (let k = 0; k < batch.count; k++) {
      roles[at + k] = GLYPH_ROLE.indexOf(batch.roleAt(k));
      sizes[at + k] = batch.sizeAt(k);
      chars[at + k] = batch.charAt(k);
      blanks[at + k] = 0;
    }
  };

  return {
    field,
    get count() {
      return count;
    },
    get stale() {
      return stale;
    },
    get key() {
      return key;
    },
    rangeOf: (t) => ranges.get(t),
    roleAt: (k) => GLYPH_ROLE[roles[k] as number] as GlyphRole,
    sizeAt: (k) => sizes[k] as number,
    charAt: (k) => chars[k] as string,
    blankAt: (k) => blanks[k] === 1,
    get hasStaleTables() {
      return staleTables.size > 0;
    },
    markStale() {
      stale = true;
    },
    markTableStale(t) {
      staleTables.add(t);
    },
    takeStaleTables() {
      const out = [...staleTables];
      staleTables = new Set();
      return out;
    },
    markLabelStale(slot) {
      staleLabels.add(slot);
    },
    takeStaleLabels() {
      const out = [...staleLabels];
      staleLabels.clear();
      return out;
    },
    replaceTable(t, batch) {
      const old = ranges.get(t);
      const n = batch?.count ?? 0;
      if (old && batch && n > 0 && n <= old[1]) {
        // 옛 구간에 들어간다: 그 자리에 쓰고 남은 자리를 비운다
        write(old[0], batch);
        blank(old[0] + n, old[0] + old[1]);
        field.markDirty(old[0], old[0] + old[1]);
        ranges.set(t, [old[0], n]);
        return;
      }
      if (old) {
        blank(old[0], old[0] + old[1]);
        field.markDirty(old[0], old[0] + old[1]);
        ranges.delete(t);
      }
      if (!batch || n === 0) return;
      // 모자라면 끝에 새 구간(빈 자리는 다음 전체 다시 만들기가 없앤다)
      write(count, batch);
      ranges.set(t, [count, n]);
      field.markDirty(count, count + n);
      count += n;
    },
    begin(hint) {
      ranges = new Map();
      count = 0;
      current = null;
      chars = [];
      staleTables = new Set();
      staleLabels.clear();
      field.ensure(hint);
    },
    startTable(t, slot = t) {
      current = [count, 0];
      currentTable = slot;
      ranges.set(t, current);
    },
    push(values, role, size, char) {
      field.ensure(count + 1);
      field.array.set(values, count * GLYPH_STRIDE);
      field.array[count * GLYPH_STRIDE + GLYPH_SLOT] = currentTable;
      grow(count + 1);
      roles[count] = GLYPH_ROLE.indexOf(role);
      sizes[count] = size;
      blanks[count] = 0;
      chars[count] = char;
      count++;
      if (current) current[1]++;
    },
    finish(nextKey) {
      current = null;
      key = nextKey;
      stale = false;
      // 다시 만든 구간 전체를 올린다(용량이 커졌으면 버퍼 전체)
      field.markDirty(0, count);
    },
    rekey(nextKey) {
      key = nextKey;
    },
    translateTable(t, dx, dy) {
      const r = ranges.get(t);
      if (!r || r[1] === 0) return;
      const a = field.array;
      for (let k = r[0]; k < r[0] + r[1]; k++) {
        a[k * GLYPH_STRIDE] = (a[k * GLYPH_STRIDE] as number) + dx;
        a[k * GLYPH_STRIDE + 1] = (a[k * GLYPH_STRIDE + 1] as number) + dy;
      }
      field.markDirty(r[0], r[0] + r[1]);
    },
    clear() {
      field.release();
      ranges = new Map();
      count = 0;
      chars = [];
      staleTables = new Set();
      staleLabels.clear();
      stale = true;
      key = '';
    },
  };
}
