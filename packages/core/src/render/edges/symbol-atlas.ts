// 기호 아틀라스 (SPEC-ENGINE-001 T-025·T-070·T-093, design.md §3.1 파이프라인 6·§3.6, design-direction.md §6·§7).
// 표 층 기호(PK 열쇠·FK 사슬 아이콘, 도킹 노치, 중간 단계 행 막대 끝 표시)를 텍스처 한 장(R8 덮임 값)에 담는다.
// M9(T-093, D-25)부터 끝 기호(IE·IDEF1X)·IDEF1X 글자·줄기 갈림점·원과 마름모 덮개는 아틀라스가 아니라 끝 기호 선 파이프라인
// (pipelines/marker.ts, 부품은 marker-shapes.ts)이 그린다. 칸이 빠졌어도 아틀라스는 256²를 그대로 둔다(첫 업로드 65,536 B 그대로, §3.6).
// 아이콘 글꼴이 아니라 직접 그린 벡터 도형이다: 원판·사각형과 경로 데이터(M·L·H·V·타원호 A, symbol-path.ts)의
// 굵은 선(둥근 끝·이음)의 거리 판정을 4×4 표본으로 덮임 값으로 만든다. 래스터 아이콘과 호스트 아이콘 API는 없다(D-11).
// 순수 계산(브라우저 객체 없음)이라 단위 시험에서 바로 만들고, 컨텍스트 복원 때 CPU에서 다시 만든다.
// 색은 셰이더가 인스턴스 색으로 칠한다(테마를 바꿔도 아틀라스는 그대로).
import { NOTATION } from '../notation.js';
import { parsePath, strokeDistance } from './symbol-path.js';

export const SYMBOL_KINDS = ['key', 'chain', 'notch', 'bar-end'] as const;

export type SymbolKind = (typeof SYMBOL_KINDS)[number];

/** 아틀라스 칸 하나. width·height는 배율 1에서의 월드 크기, px·py·pw·ph는 아틀라스 픽셀 칸 */
export interface SymbolSprite {
  readonly kind: SymbolKind;
  readonly width: number;
  readonly height: number;
  readonly px: number;
  readonly py: number;
  readonly pw: number;
  readonly ph: number;
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

export interface SymbolAtlas {
  /** 텍스처 한 변(px) */
  readonly size: number;
  /** size × size R8 덮임 값(0~255) */
  readonly pixels: Uint8Array;
  sprite(kind: SymbolKind): SymbolSprite;
}

/** 월드 1px당 아틀라스 픽셀 수(확대해도 덜 흐리게). 기호마다 정할 수 있고 기본은 3 */
const SCALE = 3;
/**
 * 아이콘(16 × 16)의 월드 1px당 아틀라스 픽셀 수: 배율 4(확대 상한)에서 화면 64px이 되므로 4로 둔다(64 × 64 칸, design.md §3.6 해상도).
 * 아틀라스 크기(256²)는 그대로라 첫 업로드 바이트(65,536)는 바뀌지 않는다
 */
const ICON_SCALE = 4;
const ATLAS_SIZE = 256;
/** 칸 사이 여백(px). 선형 보간이 옆 칸을 읽지 않게 한다 */
const GAP = 2;
const SAMPLES = 4;

type Shape = (x: number, y: number) => boolean;

/** 원 테두리(굵기 width, 중심선 반지름 r) */
const ring =
  (cx: number, cy: number, r: number, width: number): Shape =>
  (x, y) =>
    Math.abs(Math.hypot(x - cx, y - cy) - r) <= width / 2;
const box =
  (x0: number, y0: number, x1: number, y1: number): Shape =>
  (x, y) =>
    x >= x0 && x <= x1 && y >= y0 && y <= y1;

interface Design {
  readonly width: number;
  readonly height: number;
  readonly shapes: readonly Shape[];
  /** 월드 1px당 아틀라스 픽셀 수(없으면 SCALE) */
  readonly scale?: number;
}

/** 경로 데이터의 굵은 선(둥근 끝·둥근 이음) */
const stroke = (d: string, width: number): Shape => {
  const paths = parsePath(d);
  return (x, y) => strokeDistance(paths, x, y) <= width / 2;
};

// @MX:NOTE: [AUTO] 아이콘 모양은 사용자가 보낸 안 그대로다(design.md §3.6, 2026-11-09 결정 A2). 열쇠 머리는 키우지 않는다.
// 열쇠는 자기 경계 상자(y 1.3~9.3)의 가운데를, 사슬은 y 8을 행 세로 가운데에 맞춘다(edges/symbol-layout.ts ICON_ANCHOR_Y)
const ICON = NOTATION.iconSize;
const ICON_STROKE = 1.6;
/**
 * PK 열쇠(docs/pk-icon.svg, 24×24를 16×16으로 2/3 축소): 고리 circle 16.75 7.25 r 4.4, 오른쪽 위에서 왼쪽 아래로 가는 대각선 몸통과
 * 이빨 둘, 굵기 2.3(둥근 끝)
 */
const KEY_SCALE = 2 / 3;
const KEY_STROKE = 2.3 * KEY_SCALE;
const KEY_RING = { cx: 16.75 * KEY_SCALE, cy: 7.25 * KEY_SCALE, r: 4.4 * KEY_SCALE } as const;
const k = (v: number): string => String(v * KEY_SCALE);
const KEY_PATH =
  `M ${k(13.64)} ${k(10.36)} L ${k(3.5)} ${k(20.5)} ` +
  `M ${k(6.15)} ${k(17.85)} L ${k(8.2)} ${k(19.9)} ` +
  `M ${k(9.05)} ${k(14.95)} L ${k(10.8)} ${k(16.7)}`;
/** FK 사슬: 대각선 두 고리와 가운데 막대 */
const CHAIN_PATH =
  'M 7.5 5 L 9.5 3 A 2.5 2.5 0 0 1 13 6.5 L 11 8.5 M 5 7.5 L 3 9.5 A 2.5 2.5 0 0 0 6.5 13 L 8.5 11 M 5.5 10.5 L 10.5 5.5';

const DESIGNS: Readonly<Record<SymbolKind, Design>> = {
  // PK 열쇠(FK가 아닌 PK)와 FK 사슬(PK 영역 안이라도). 흑백에서도 모양으로 갈린다(design.md §3.6)
  key: {
    width: ICON,
    height: ICON,
    scale: ICON_SCALE,
    shapes: [ring(KEY_RING.cx, KEY_RING.cy, KEY_RING.r, KEY_STROKE), stroke(KEY_PATH, KEY_STROKE)],
  },
  chain: {
    width: ICON,
    height: ICON,
    scale: ICON_SCALE,
    shapes: [stroke(CHAIN_PATH, ICON_STROKE)],
  },
  // 도킹 노치 3×6px(design-direction.md §6), 중간 단계 행 막대 끝 표시 3×6px. 꽉 찬 사각형
  notch: { width: 3, height: 6, shapes: [box(0, 0, 3, 6)] },
  'bar-end': { width: 3, height: 6, shapes: [box(0, 0, 3, 6)] },
};

function rasterize(design: Design, out: Uint8Array, size: number, px: number, py: number): void {
  const scale = design.scale ?? SCALE;
  const pw = Math.round(design.width * scale);
  const ph = Math.round(design.height * scale);
  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      let hits = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const wx = (x + (sx + 0.5) / SAMPLES) / scale;
          const wy = (y + (sy + 0.5) / SAMPLES) / scale;
          if (design.shapes.some((s) => s(wx, wy))) hits++;
        }
      }
      out[(py + y) * size + px + x] = Math.round((255 * hits) / (SAMPLES * SAMPLES));
    }
  }
}

/** 기호 아틀라스를 만든다(결정적). 줄 단위 선반 배치 */
export function buildSymbolAtlas(): SymbolAtlas {
  const size = ATLAS_SIZE;
  const pixels = new Uint8Array(size * size);
  const sprites = new Map<SymbolKind, SymbolSprite>();
  let x = GAP;
  let y = GAP;
  let rowHeight = 0;
  for (const kind of SYMBOL_KINDS) {
    const design = DESIGNS[kind];
    const scale = design.scale ?? SCALE;
    const pw = Math.round(design.width * scale);
    const ph = Math.round(design.height * scale);
    if (x + pw + GAP > size) {
      x = GAP;
      y += rowHeight + GAP;
      rowHeight = 0;
    }
    if (y + ph + GAP > size) throw new RangeError('symbol atlas is full');
    rasterize(design, pixels, size, x, y);
    sprites.set(kind, {
      kind,
      width: design.width,
      height: design.height,
      px: x,
      py: y,
      pw,
      ph,
      u0: x / size,
      v0: y / size,
      u1: (x + pw) / size,
      v1: (y + ph) / size,
    });
    x += pw + GAP;
    rowHeight = Math.max(rowHeight, ph);
  }
  return {
    size,
    pixels,
    sprite: (kind) => sprites.get(kind) as SymbolSprite,
  };
}
