import { deflateSync } from 'node:zlib';
import { expect, test } from '@playwright/test';
import { decodePng, encodePng, type RgbaImage } from './png.js';
import {
  CHANNEL_TOLERANCE,
  MAX_DIFF_RATIO,
  baselinePath,
  compareImages,
  repoRoot,
} from './screenshot-compare.js';

// T-022 스크린숏 비교 도구 (acceptance.md §0.1, REQ-ENG-005·008). 브라우저 없이 도는 시험이다.
// 같음 판정: RGBA 채널 중 하나라도 차이가 8/255를 넘는 픽셀을 "다른 픽셀"로 세고, 다른 픽셀 비율이 0.1% 이하이면 같다.
// 기준 이미지 위치: tests/visual-baselines/engine/<AC-ID>/<시나리오>.png (저장소 루트 기준).

function solid(width: number, height: number, rgba: [number, number, number, number]): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set(rgba, i * 4);
  return { width, height, data };
}

function noisy(width: number, height: number, seed: number): RgbaImage {
  const data = new Uint8Array(width * height * 4);
  let a = seed;
  for (let i = 0; i < data.length; i++) {
    a = (a * 1103515245 + 12345) >>> 0;
    data[i] = a >>> 24;
  }
  return { width, height, data };
}

/** PNG 청크 하나(CRC는 decodePng가 검사하지 않으므로 0) */
function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  out.set(Buffer.from(type, 'ascii'), 4);
  out.set(body, 8);
  return out;
}

/** 필터 종류와 색 형식을 정해 손으로 만든 PNG(RGB = 색 형식 2) */
function handMadeRgb(
  width: number,
  height: number,
  filter: number,
  pixels: Uint8Array,
): Uint8Array {
  const stride = width * 3;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = filter;
    for (let x = 0; x < stride; x++) {
      const cur = pixels[y * stride + x] as number;
      const left = x >= 3 ? (pixels[y * stride + x - 3] as number) : 0;
      const up = y > 0 ? (pixels[(y - 1) * stride + x] as number) : 0;
      const ul = x >= 3 && y > 0 ? (pixels[(y - 1) * stride + x - 3] as number) : 0;
      let pred = 0;
      if (filter === 1) pred = left;
      else if (filter === 2) pred = up;
      else if (filter === 3) pred = Math.floor((left + up) / 2);
      else if (filter === 4) {
        const p = left + up - ul;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - ul);
        pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : ul;
      }
      raw[y * (stride + 1) + 1 + x] = (cur - pred) & 255;
    }
  }
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 2, 0, 0, 0], 8);
  const idat = deflateSync(raw);
  // IDAT을 둘로 나눠 여러 청크 이어 붙이기도 확인한다
  const half = Math.floor(idat.length / 2);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat.subarray(0, half)),
    chunk('IDAT', idat.subarray(half)),
    chunk('IEND', new Uint8Array(0)),
  ]);
}

test.describe('PNG 읽기·쓰기', () => {
  test('RGBA로 쓴 이미지를 다시 읽으면 같다', () => {
    const image = noisy(17, 9, 3);
    const back = decodePng(encodePng(image));
    expect([back.width, back.height]).toEqual([17, 9]);
    expect(Buffer.from(back.data).equals(Buffer.from(image.data))).toBe(true);
  });

  for (const filter of [0, 1, 2, 3, 4]) {
    test(`RGB(색 형식 2), 필터 ${filter}, IDAT 여러 개를 RGBA(알파 255)로 읽는다`, () => {
      const w = 7;
      const h = 5;
      const rgb = new Uint8Array(w * h * 3);
      for (let i = 0; i < rgb.length; i++) rgb[i] = (i * 37 + filter * 11) & 255;
      const image = decodePng(handMadeRgb(w, h, filter, rgb));
      for (let p = 0; p < w * h; p++) {
        expect([...image.data.subarray(p * 4, p * 4 + 4)]).toEqual([
          rgb[p * 3],
          rgb[p * 3 + 1],
          rgb[p * 3 + 2],
          255,
        ]);
      }
    });
  }

  test('PNG가 아니면 거부한다', () => {
    expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow(/PNG/);
  });
});

test.describe('같음 판정 (acceptance.md §0.1)', () => {
  test('판정 상수: 채널 차이 8/255, 다른 픽셀 비율 0.1%', () => {
    expect(CHANNEL_TOLERANCE).toBe(8);
    expect(MAX_DIFF_RATIO).toBe(0.001);
  });

  test('같은 이미지는 다른 픽셀 0', () => {
    const a = noisy(40, 30, 1);
    expect(compareImages(a, a)).toMatchObject({ differentPixels: 0, same: true });
  });

  test('채널 차이가 8이면 다른 픽셀이 아니고, 9면 다른 픽셀이다(알파 채널 포함)', () => {
    const a = solid(10, 10, [100, 100, 100, 255]);
    const b8 = solid(10, 10, [108, 92, 100, 247]);
    const b9 = solid(10, 10, [100, 100, 109, 255]);
    expect(compareImages(a, b8).differentPixels).toBe(0);
    expect(compareImages(a, b9).differentPixels).toBe(100);
  });

  test('다른 픽셀 비율이 0.1% 이하면 같고, 넘으면 다르다(1,000픽셀 중 1개 / 2개)', () => {
    const a = solid(100, 10, [0, 0, 0, 255]);
    const one = solid(100, 10, [0, 0, 0, 255]);
    one.data[0] = 200;
    const two = solid(100, 10, [0, 0, 0, 255]);
    two.data[0] = 200;
    two.data[4] = 200;
    expect(compareImages(a, one)).toMatchObject({ differentPixels: 1, same: true });
    expect(compareImages(a, two)).toMatchObject({ differentPixels: 2, same: false });
  });

  test('크기가 다르면 다르다', () => {
    expect(compareImages(solid(2, 2, [0, 0, 0, 255]), solid(2, 3, [0, 0, 0, 255]))).toMatchObject({
      same: false,
      sizeMismatch: true,
    });
  });
});

test('기준 이미지 위치: 저장소 루트의 tests/visual-baselines/engine/<AC-ID>/<시나리오>.png', () => {
  expect(baselinePath('AC-ENG-005', 'far')).toBe(
    `${repoRoot}/tests/visual-baselines/engine/AC-ENG-005/far.png`,
  );
  expect(() => baselinePath('AC-ENG-005', '../x')).toThrow();
});
