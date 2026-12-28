import { describe, expect, it } from 'vitest';
import { createGlyphAtlas, type GlyphBitmap } from '../../src/render/glyph-atlas/atlas.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';

// T-027 아틀라스 페이지 (REQ-ENG-006·001, design.md §4).
// 2048² R8 페이지, 페이지 안은 줄 단위 선반 배치, 페이지 상한(기본 4). 상한에서는 이번 프레임에 보이는 글자가 없는
// 페이지 가운데 가장 오래 쓰지 않은 페이지를 비운다. 보이는 글자가 든 페이지만 남으면 그 글자는 빈 자리로 두고
// 계측 래퍼의 "아틀라스 가득 참"을 늘린다.

const bitmap = (width: number, height: number, fill = 7): GlyphBitmap => ({
  data: new Uint8Array(width * height).fill(fill),
  width,
  height,
  advance: width - 2,
});

describe('글리프 아틀라스 기본값', () => {
  it('기본 페이지는 2048²이고 상한은 4장이다', () => {
    const atlas = createGlyphAtlas();
    expect(atlas.pageSize).toBe(2048);
    expect(atlas.maxPages).toBe(4);
    expect(atlas.pageCount).toBe(0);
  });
});

describe('선반 배치', () => {
  it('같은 선반에 왼쪽부터 놓고 UV는 페이지 크기로 나눈 값이다', () => {
    const atlas = createGlyphAtlas({ pageSize: 100, padding: 1 });
    const a = atlas.insert('a', bitmap(10, 20));
    const b = atlas.insert('b', bitmap(12, 20));
    expect(a).toMatchObject({ page: 0, x: 0, y: 0, width: 10, height: 20, advance: 8 });
    expect(a).toMatchObject({ u0: 0, v0: 0, u1: 0.1, v1: 0.2 });
    expect(b).toMatchObject({ page: 0, x: 11, y: 0 });
    expect(atlas.get('a')).toBe(a);
    expect(atlas.count).toBe(2);
    expect(atlas.pageCount).toBe(1);
  });

  it('이미 있는 글자를 다시 넣으면 새 자리를 쓰지 않고 있던 항목을 돌려준다', () => {
    const atlas = createGlyphAtlas({ pageSize: 100 });
    const a = atlas.insert('a', bitmap(10, 10));
    expect(atlas.insert('a', bitmap(10, 10))).toBe(a);
    expect(atlas.count).toBe(1);
    expect(atlas.takeUploads()).toHaveLength(1);
  });

  it('선반 너비가 차면 아래에 새 선반을 연다', () => {
    const atlas = createGlyphAtlas({ pageSize: 30, padding: 0 });
    for (const ch of 'abc') atlas.insert(ch, bitmap(10, 12));
    const d = atlas.insert('d', bitmap(10, 12));
    expect(d).toMatchObject({ page: 0, x: 0, y: 12 });
  });

  it('새 글자의 픽셀은 페이지 번호와 함께 업로드 대기 목록에 쌓이고 takeUploads로 한 번만 꺼낸다', () => {
    const atlas = createGlyphAtlas({ pageSize: 100, padding: 0 });
    atlas.insert('a', bitmap(10, 10, 3));
    atlas.insert('b', bitmap(10, 10, 4));
    const uploads = atlas.takeUploads();
    expect(uploads.map((u) => [u.page, u.x, u.y, u.width, u.height, u.data[0]])).toEqual([
      [0, 0, 0, 10, 10, 3],
      [0, 10, 0, 10, 10, 4],
    ]);
    expect(atlas.takeUploads()).toEqual([]);
  });

  it('픽셀이 없는 글자(공백)는 자리를 쓰지 않고 진행 폭만 기억한다', () => {
    const atlas = createGlyphAtlas({ pageSize: 100 });
    const space = atlas.insert(' ', { data: new Uint8Array(0), width: 0, height: 0, advance: 9 });
    expect(space).toMatchObject({ empty: true, advance: 9 });
    expect(atlas.takeUploads()).toEqual([]);
    expect(atlas.insert('a', bitmap(10, 10))).toMatchObject({ x: 0, y: 0 });
  });
});

describe('페이지 상한과 LRU', () => {
  // 20×20 페이지, 10×10 글리프, 여백 0 → 페이지당 4자
  const small = (maxPages: number) => {
    const recorder = createGLRecorder();
    const atlas = createGlyphAtlas({ pageSize: 20, padding: 0, maxPages, recorder });
    return { atlas, recorder };
  };

  it('페이지가 차면 상한까지 새 페이지를 연다', () => {
    const { atlas } = small(2);
    for (const ch of 'abcd') atlas.insert(ch, bitmap(10, 10));
    expect(atlas.insert('e', bitmap(10, 10))).toMatchObject({ page: 1, x: 0, y: 0 });
    expect(atlas.pageCount).toBe(2);
    expect(atlas.pageStats().map((p) => p.glyphs)).toEqual([4, 1]);
  });

  it('상한에서는 보이는 글자가 없는 페이지 가운데 가장 오래 쓰지 않은 페이지를 비운다', () => {
    const { atlas } = small(2);
    atlas.markVisible('abcd');
    for (const ch of 'abcd') atlas.insert(ch, bitmap(10, 10)); // 페이지 0
    atlas.markVisible('efgh');
    for (const ch of 'efgh') atlas.insert(ch, bitmap(10, 10)); // 페이지 1
    atlas.markVisible('i'); // 페이지 0이 가장 오래 쓰지 않았다
    const i = atlas.insert('i', bitmap(10, 10));
    expect(i).toMatchObject({ page: 0, x: 0, y: 0 });
    expect(atlas.get('a')).toBeUndefined();
    expect(atlas.get('e')).toBeDefined();
    expect(atlas.evictions).toBe(1);
    expect(atlas.pageStats().map((p) => p.glyphs)).toEqual([1, 4]);
  });

  it('최근에 보인 페이지는 오래된 것으로 치지 않는다', () => {
    const { atlas } = small(2);
    atlas.markVisible('abcd');
    for (const ch of 'abcd') atlas.insert(ch, bitmap(10, 10)); // 페이지 0
    atlas.markVisible('efgh');
    for (const ch of 'efgh') atlas.insert(ch, bitmap(10, 10)); // 페이지 1
    atlas.markVisible('a'); // 페이지 0을 다시 씀 → 페이지 1이 더 오래됨
    atlas.markVisible('x');
    expect(atlas.insert('x', bitmap(10, 10))).toMatchObject({ page: 1 });
    expect(atlas.get('a')).toBeDefined();
    expect(atlas.get('e')).toBeUndefined();
  });

  it('보이는 글자가 든 페이지만 남으면 새 글자는 빈 자리(undefined)이고 "가득 참"을 계측한다', () => {
    const { atlas, recorder } = small(1);
    recorder.beginFrame();
    atlas.markVisible('abcde');
    for (const ch of 'abcd') atlas.insert(ch, bitmap(10, 10));
    expect(atlas.insert('e', bitmap(10, 10))).toBeUndefined();
    expect(recorder.endFrame().atlasFull).toBe(1);
    expect(atlas.evictions).toBe(0);
    expect(atlas.get('a')).toBeDefined();
  });

  it('이번 프레임에 넣은 글자의 페이지도 보이는 페이지로 지킨다', () => {
    const { atlas } = small(1);
    atlas.markVisible('');
    for (const ch of 'abcd') atlas.insert(ch, bitmap(10, 10));
    // markVisible 없이 같은 프레임에 넣은 글자들 — 페이지 0은 방금 쓴 페이지라 비우지 않는다
    expect(atlas.insert('e', bitmap(10, 10))).toBeUndefined();
  });
});

describe('아틀라스 비우기 (웹 글꼴 도착)', () => {
  it('clear는 모든 글자를 지우고 페이지를 처음 상태로 되돌린다', () => {
    const atlas = createGlyphAtlas({ pageSize: 20, padding: 0, maxPages: 2 });
    for (const ch of 'abcdef') atlas.insert(ch, bitmap(10, 10));
    atlas.clear();
    expect(atlas.count).toBe(0);
    expect(atlas.get('a')).toBeUndefined();
    expect(atlas.takeUploads()).toEqual([]);
    expect(atlas.insert('z', bitmap(10, 10))).toMatchObject({ page: 0, x: 0, y: 0 });
    // 텍스처 페이지 수는 줄지 않는다(GPU 텍스처는 그대로 다시 쓴다)
    expect(atlas.pageCount).toBe(2);
  });
});
