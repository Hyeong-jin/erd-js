// SDF 글리프 아틀라스 페이지 (SPEC-ENGINE-001 T-027, design.md §4, REQ-ENG-006·001).
// 2048² R8 텍스처 페이지, 페이지 안은 줄 단위 선반 배치, 페이지 상한(기본 4).
// 상한에 닿으면 이번 프레임에 보이는 글자가 없는 페이지 가운데 가장 오래 쓰지 않은 페이지를 통째로 비운다(LRU).
// 보이는 글자가 든 페이지만 남으면 새 글자는 빈 자리로 두고 계측 래퍼의 "아틀라스 가득 참"을 늘린다.
// GPU 업로드는 하지 않는다: 새 글자의 픽셀을 대기 목록에 쌓고, 렌더러가 프레임 시작 업로드 단계에서 꺼내 올린다(REQ-ENG-002).
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).
import type { GLRecorder } from '../instrumentation.js';

// @MX:NOTE: [AUTO] 페이지 2048²·상한 4장 — 그리기 호출 상한 12와 묶여 있다(design.md §3.1·§4). 상한을 키우려면 텍스처 배열로 바꾼다
export const ATLAS_PAGE_SIZE = 2048;
export const ATLAS_MAX_PAGES = 4;

/** 아틀라스에 넣을 글리프 비트맵(단채널, width × height)과 진행 폭(래스터 px) */
export interface GlyphBitmap {
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  readonly advance: number;
}

export interface AtlasGlyph {
  /** 페이지 번호. 픽셀이 없는 글자는 -1 */
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
  /** 진행 폭(래스터 px) */
  readonly advance: number;
  /** 픽셀이 없는 글자(공백 등). 인스턴스를 만들지 않는다 */
  readonly empty: boolean;
}

export interface AtlasUpload {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface AtlasPageStats {
  readonly glyphs: number;
  /** 선반이 차지한 높이(px) */
  readonly usedHeight: number;
}

export interface GlyphAtlas {
  readonly pageSize: number;
  readonly maxPages: number;
  /** 지금까지 연 페이지 수(텍스처 수). clear해도 줄지 않는다 */
  readonly pageCount: number;
  readonly count: number;
  /** LRU로 비운 페이지 수(누적) */
  readonly evictions: number;
  get(char: string): AtlasGlyph | undefined;
  /** 이번 프레임에 보이는 글자를 알린다. 그 글자가 든 페이지는 비우지 않는다 */
  markVisible(chars: Iterable<string>): void;
  /** 글자를 넣는다. 자리가 없으면 undefined(빈 자리, "가득 참" 계측) */
  insert(char: string, bitmap: GlyphBitmap): AtlasGlyph | undefined;
  /** 모든 글자를 지운다(웹 글꼴 도착 뒤 재생성, design.md §4 글꼴 흐름 3) */
  clear(): void;
  /** 아직 GPU에 올리지 않은 글자 픽셀을 꺼낸다(프레임 시작 업로드 단계에서만 부른다) */
  takeUploads(): AtlasUpload[];
  pageStats(): AtlasPageStats[];
}

export interface GlyphAtlasOptions {
  readonly pageSize?: number;
  readonly maxPages?: number;
  /** 글리프 사이 간격(px). 선형 보간이 옆 글리프를 읽지 않게 한다. 기본 1 */
  readonly padding?: number;
  readonly recorder?: GLRecorder | undefined;
}

interface Shelf {
  readonly y: number;
  readonly height: number;
  x: number;
}

interface Page {
  readonly index: number;
  shelves: Shelf[];
  nextY: number;
  chars: string[];
  lastUsed: number;
}

export function createGlyphAtlas(options: GlyphAtlasOptions = {}): GlyphAtlas {
  const pageSize = options.pageSize ?? ATLAS_PAGE_SIZE;
  const maxPages = options.maxPages ?? ATLAS_MAX_PAGES;
  const padding = options.padding ?? 1;
  const { recorder } = options;
  const pages: Page[] = [];
  const entries = new Map<string, AtlasGlyph>();
  let uploads: AtlasUpload[] = [];
  let frame = 0;
  let visiblePages = new Set<number>();
  let evictions = 0;

  const openPage = (): Page => {
    const page: Page = { index: pages.length, shelves: [], nextY: 0, chars: [], lastUsed: frame };
    pages.push(page);
    return page;
  };

  /** 페이지 안 선반 자리. 없으면 null */
  const place = (page: Page, w: number, h: number): { x: number; y: number } | null => {
    for (const shelf of page.shelves) {
      if (h <= shelf.height && shelf.x + w <= pageSize) {
        const x = shelf.x;
        shelf.x += w + padding;
        return { x, y: shelf.y };
      }
    }
    if (page.nextY + h > pageSize || w > pageSize) return null;
    const shelf: Shelf = { y: page.nextY, height: h, x: w + padding };
    page.shelves.push(shelf);
    page.nextY += h + padding;
    return { x: 0, y: shelf.y };
  };

  const resetPage = (page: Page): void => {
    for (const ch of page.chars) entries.delete(ch);
    page.chars = [];
    page.shelves = [];
    page.nextY = 0;
  };

  /** 보이는 글자가 없는 페이지 가운데 가장 오래 쓰지 않은 페이지. 없으면 null */
  const victim = (): Page | null => {
    let best: Page | null = null;
    for (const page of pages) {
      if (visiblePages.has(page.index)) continue;
      if (!best || page.lastUsed < best.lastUsed) best = page;
    }
    return best;
  };

  const allocate = (w: number, h: number): { page: Page; x: number; y: number } | null => {
    for (const page of pages) {
      const spot = place(page, w, h);
      if (spot) return { page, ...spot };
    }
    if (pages.length < maxPages) {
      const page = openPage();
      const spot = place(page, w, h);
      return spot ? { page, ...spot } : null;
    }
    const evicted = victim();
    if (!evicted) return null;
    resetPage(evicted);
    evictions++;
    const spot = place(evicted, w, h);
    return spot ? { page: evicted, ...spot } : null;
  };

  return {
    pageSize,
    maxPages,
    get pageCount() {
      return pages.length;
    },
    get count() {
      return entries.size;
    },
    get evictions() {
      return evictions;
    },
    get: (char) => entries.get(char),
    markVisible(chars) {
      frame++;
      visiblePages = new Set();
      for (const ch of chars) {
        const entry = entries.get(ch);
        if (!entry || entry.page < 0) continue;
        visiblePages.add(entry.page);
        (pages[entry.page] as Page).lastUsed = frame;
      }
    },
    insert(char, bitmap) {
      const found = entries.get(char);
      if (found) return found;
      const { width, height } = bitmap;
      if (width === 0 || height === 0) {
        const empty: AtlasGlyph = {
          page: -1,
          x: 0,
          y: 0,
          width: 0,
          height: 0,
          u0: 0,
          v0: 0,
          u1: 0,
          v1: 0,
          advance: bitmap.advance,
          empty: true,
        };
        entries.set(char, empty);
        return empty;
      }
      const spot = allocate(width, height);
      if (!spot) {
        recorder?.recordAtlasFull();
        return undefined;
      }
      const { page, x, y } = spot;
      const entry: AtlasGlyph = {
        page: page.index,
        x,
        y,
        width,
        height,
        u0: x / pageSize,
        v0: y / pageSize,
        u1: (x + width) / pageSize,
        v1: (y + height) / pageSize,
        advance: bitmap.advance,
        empty: false,
      };
      entries.set(char, entry);
      page.chars.push(char);
      page.lastUsed = frame;
      visiblePages.add(page.index);
      uploads.push({ page: page.index, x, y, width, height, data: bitmap.data });
      return entry;
    },
    clear() {
      for (const page of pages) resetPage(page);
      entries.clear();
      uploads = [];
      visiblePages = new Set();
    },
    takeUploads() {
      const out = uploads;
      uploads = [];
      return out;
    },
    pageStats: () =>
      pages.map((p) => ({
        glyphs: p.chars.length,
        usedHeight: Math.max(0, p.nextY - (p.shelves.length > 0 ? padding : 0)),
      })),
  };
}
