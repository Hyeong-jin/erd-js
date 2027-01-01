import { describe, expect, it } from 'vitest';
import { LIGHT } from '../../src/render/colors.js';
import { endMarkerKind, markerParts } from '../../src/render/edges/marker-shapes.js';
import {
  SYMBOL_KINDS,
  buildSymbolAtlas,
  type SymbolKind,
} from '../../src/render/edges/symbol-atlas.js';
import { createGLRecorder, instrumentGL } from '../../src/render/instrumentation.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createRenderer } from '../../src/render/renderer.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/rows.js';
import { ROW_LAYOUT } from '../../src/render/table-size.js';
import { createFakeGL } from '../support/fake-gl.js';
import { Q_DISPLAY_ORDER, notationSchema } from '../support/notation-schema.js';
import { edgeSchema, edgeSchemaWithNotation } from '../support/edge-schema.js';
import { createTestGlyphs } from '../support/glyph-system.js';

// T-025 끝 표시(IE·IDEF1X 카디널리티), 도킹 노치(부모 금색·자식 초록), PK 열쇠·FK 사슬(T-070)을 기호 아틀라스 하나로
// (design.md §3.1 파이프라인 5, §3.4, design-direction.md §3·§6·§7). 기호는 직접 그린 기하 도형이다(아이콘 글꼴 없음).

describe('카디널리티 → 끝 표시 기호', () => {
  it('IE: 부모·자식 모두 까마귀발 표기(최대 쪽이 테이블에 붙음)', () => {
    expect(endMarkerKind('ie', 'parent', 'one')).toBe('ie-one');
    expect(endMarkerKind('ie', 'parent', 'zeroOrOne')).toBe('ie-zeroOrOne');
    expect(endMarkerKind('ie', 'child', 'zeroOrMany')).toBe('ie-zeroOrMany');
    expect(endMarkerKind('ie', 'child', 'oneOrMany')).toBe('ie-oneOrMany');
    expect(endMarkerKind('ie', 'child', 'one')).toBe('ie-one');
    expect(endMarkerKind('ie', 'child', 'zeroOrOne')).toBe('ie-zeroOrOne');
  });

  it('IDEF1X: 자식은 점(+P·Z·1), 부모는 선택적(zeroOrOne)일 때만 빈 마름모', () => {
    expect(endMarkerKind('idef1x', 'child', 'zeroOrMany')).toBe('idef1x-dot');
    expect(endMarkerKind('idef1x', 'child', 'oneOrMany')).toBe('idef1x-dot-p');
    expect(endMarkerKind('idef1x', 'child', 'zeroOrOne')).toBe('idef1x-dot-z');
    expect(endMarkerKind('idef1x', 'child', 'one')).toBe('idef1x-dot-1');
    expect(endMarkerKind('idef1x', 'parent', 'one')).toBeNull();
    expect(endMarkerKind('idef1x', 'parent', 'zeroOrOne')).toBe('idef1x-diamond');
  });
});

describe('기호 아틀라스(텍스처 한 장)', () => {
  const atlas = buildSymbolAtlas();
  const coverage = (kind: SymbolKind): number => {
    const s = atlas.sprite(kind);
    let sum = 0;
    for (let y = s.py; y < s.py + s.ph; y++) {
      for (let x = s.px; x < s.px + s.pw; x++) sum += atlas.pixels[y * atlas.size + x] as number;
    }
    return sum;
  };

  it('모든 기호가 아틀라스 안의 서로 겹치지 않는 칸에 있고, 칸마다 그려진 픽셀이 있다', () => {
    expect(atlas.pixels.length).toBe(atlas.size * atlas.size);
    const cells = SYMBOL_KINDS.map((k) => atlas.sprite(k));
    for (const c of cells) {
      expect(c.px + c.pw).toBeLessThanOrEqual(atlas.size);
      expect(c.py + c.ph).toBeLessThanOrEqual(atlas.size);
      expect(c.u1).toBeGreaterThan(c.u0);
      expect(c.v1).toBeGreaterThan(c.v0);
    }
    for (let a = 0; a < cells.length; a++) {
      for (let b = a + 1; b < cells.length; b++) {
        const p = cells[a] as (typeof cells)[number];
        const q = cells[b] as (typeof cells)[number];
        const apart =
          p.px + p.pw <= q.px || q.px + q.pw <= p.px || p.py + p.ph <= q.py || q.py + q.ph <= p.py;
        expect(apart).toBe(true);
      }
    }
    for (const k of SYMBOL_KINDS) expect(coverage(k)).toBeGreaterThan(0);
  });

  it('M9(T-093, AC-ENG-008 (12)): 칸은 표 층 기호(열쇠·사슬·노치·막대 끝 표시)뿐이다. 끝 기호·갈림점·덮개 칸이 없다', () => {
    expect([...SYMBOL_KINDS]).toEqual(['key', 'chain', 'notch', 'bar-end']);
  });

  it('카디널리티 네 종류의 끝 기호 부품이 서로 다르다(표기법마다, 끝 기호 선 부품)', () => {
    const ie = ['ie-one', 'ie-zeroOrOne', 'ie-oneOrMany', 'ie-zeroOrMany'] as const;
    const idef = ['idef1x-dot', 'idef1x-dot-p', 'idef1x-dot-z', 'idef1x-dot-1'] as const;
    for (const group of [ie, idef]) {
      const signature = (k: (typeof group)[number]) =>
        markerParts(k)
          .map((p) => p.part)
          .join();
      expect(new Set(group.map(signature)).size).toBe(4);
    }
  });

  it('노치는 꽉 찬 사각형(3×6, 월드 px)이다', () => {
    const notch = atlas.sprite('notch');
    expect([notch.width, notch.height]).toEqual([3, 6]);
    expect(coverage('notch')).toBe(notch.pw * notch.ph * 255);
  });

  it('같은 입력이면 같은 픽셀(결정적)', () => {
    expect(buildSymbolAtlas().pixels).toEqual(atlas.pixels);
  });

  it('아틀라스는 256² R8 한 장 그대로다(첫 업로드 65,536 바이트)', () => {
    expect(atlas.size).toBe(256);
    expect(atlas.pixels.length).toBe(65_536);
  });
});

// T-070 아이콘(design.md §3.6): PK 열쇠(꽉 찬 머리 circle 4.5 4.5 r 3.2 + 몸통·이빨 경로, 굵기 1.6)와
// FK 사슬(대각선 사슬 경로, 굵기 1.6)을 16×16 칸에 경로 데이터로 그린다. 배율 4에서 화면 64px이므로 아틀라스 칸은 월드 1px당 4px 이상이다.
describe('아이콘 기호(PK 열쇠·FK 사슬)', () => {
  const atlas = buildSymbolAtlas();
  /** 월드 좌표 (x, y)의 덮임 값(0~255) */
  const at = (kind: SymbolKind, x: number, y: number): number => {
    const s = atlas.sprite(kind);
    const sx = s.pw / s.width;
    const sy = s.ph / s.height;
    return atlas.pixels[
      (s.py + Math.floor(y * sy)) * atlas.size + s.px + Math.floor(x * sx)
    ] as number;
  };
  /** 그려진 픽셀의 월드 세로 범위 */
  const yRange = (kind: SymbolKind): [number, number] => {
    const s = atlas.sprite(kind);
    let top = Infinity;
    let bottom = -Infinity;
    for (let y = 0; y < s.ph; y++) {
      for (let x = 0; x < s.pw; x++) {
        if ((atlas.pixels[(s.py + y) * atlas.size + s.px + x] as number) > 0) {
          top = Math.min(top, y);
          bottom = Math.max(bottom, y + 1);
        }
      }
    }
    return [(top * s.height) / s.ph, (bottom * s.height) / s.ph];
  };

  it('두 아이콘 모두 16 × 16 월드 px 칸이고, 아틀라스 칸은 월드 1px당 4px 이상(64 × 64)', () => {
    for (const kind of ['key', 'chain'] as const) {
      const s = atlas.sprite(kind);
      expect([s.width, s.height]).toEqual([16, 16]);
      expect(s.pw).toBeGreaterThanOrEqual(64);
      expect(s.ph).toBeGreaterThanOrEqual(64);
    }
  });

  it('PK 열쇠(docs/pk-icon.svg × 2/3): 고리 테두리·대각선 몸통·이빨 끝이 칠해지고 고리 안은 비며, 경계 상자는 y 1.13~14.43', () => {
    // 고리 위 테두리, 몸통 가운데, 이빨 두 끝
    expect(at('key', 11.17, 1.9)).toBeGreaterThan(0);
    expect(at('key', 5.71, 10.29)).toBeGreaterThan(0);
    expect(at('key', 5.4, 13.2)).toBeGreaterThan(0);
    expect(at('key', 7.1, 11.1)).toBeGreaterThan(0);
    // 고리 안·왼쪽 위·오른쪽 아래는 비어 있다
    expect(at('key', 11.17, 4.83)).toBe(0);
    expect(at('key', 3, 3)).toBe(0);
    expect(at('key', 13, 13)).toBe(0);
    const [top, bottom] = yRange('key');
    expect(Math.abs(top - 1.13)).toBeLessThanOrEqual(0.25);
    expect(Math.abs(bottom - 14.43)).toBeLessThanOrEqual(0.25);
  });

  it('FK 사슬: 두 고리의 호와 가운데 막대가 칠해지고, (8, 8)을 중심으로 대칭이라 세로 가운데는 y 8', () => {
    expect(at('chain', 8, 8)).toBeGreaterThan(0);
    // 위 고리의 호 바깥쪽(시작 (9.5, 3)과 끝 (13, 6.5) 사이에서 바깥으로 부푼 곳)
    expect(at('chain', 12.3, 3.7)).toBeGreaterThan(0);
    expect(at('chain', 3.7, 12.3)).toBeGreaterThan(0);
    // 고리 안쪽(호 중심 약 (11, 5)에서 바깥 위로, 가운데 막대 끝에서 떨어진 곳)은 비어 있다
    expect(at('chain', 12, 4)).toBe(0);
    expect(at('chain', 4, 12)).toBe(0);
    const [top, bottom] = yRange('chain');
    expect(Math.abs((top + bottom) / 2 - 8)).toBeLessThanOrEqual(0.25);
  });

  it('흑백에서도 열쇠와 사슬은 모양이 다르다(덮임 값 합이 다름)', () => {
    expect(coverageOf(atlas, 'key')).not.toBe(coverageOf(atlas, 'chain'));
  });
});

function coverageOf(atlas: ReturnType<typeof buildSymbolAtlas>, kind: SymbolKind): number {
  const s = atlas.sprite(kind);
  let sum = 0;
  for (let y = s.py; y < s.py + s.ph; y++) {
    for (let x = s.px; x < s.px + s.pw; x++) sum += atlas.pixels[y * atlas.size + x] as number;
  }
  return sum;
}

function render(data: RenderData, zoom: number) {
  const recorder = createGLRecorder();
  const gl = instrumentGL(createFakeGL(), recorder);
  const glyphs = createTestGlyphs(recorder);
  const renderer = createRenderer(gl, { data, glyphs, recorder });
  const frame = renderer.frame({
    viewport: { x: 0, y: 0, zoom },
    cssWidth: 1280,
    cssHeight: 800,
    pixelRatio: 1,
  });
  if (!frame) throw new Error('no frame');
  return frame;
}

const sameRgb = (a: readonly number[], b: readonly number[]): boolean =>
  a.every((v, i) => Math.abs(v - (b[i] as number)) < 1e-6);

describe('기호 배치(AC-ENG-008 기호 인스턴스 기록)', () => {
  it('가까이 단계: 관계마다 도킹 행 테두리에 노치가 부모 쪽 하나(금색)·자식 쪽 하나(초록)', () => {
    const data = createRenderData(edgeSchemaWithNotation('ie'));
    const frame = render(data, 1);
    expect(frame.drawCallsByPipeline.symbol).toBe(1);
    for (const rel of edgeSchema.relationships) {
      const slot = data.edges.slotOf(rel.id);
      const ends = data.edgeEnds(slot);
      if (!ends) throw new Error(`no ends for ${rel.id}`);
      const notches = data.symbols
        .instances()
        .filter((s) => s.owner === rel.id && s.kind === 'notch');
      expect(notches.map((n) => n.role).sort()).toEqual(['child', 'parent']);
      for (const n of notches) {
        const end = n.role === 'parent' ? ends.parent : ends.child;
        expect(sameRgb(n.color, n.role === 'parent' ? LIGHT.keyPk : LIGHT.keyFk)).toBe(true);
        // 테두리 안쪽 3px, 도킹 행 세로 중심에 가운데
        expect(n.y + n.h / 2).toBeCloseTo(end.y, 6);
        expect(end.side === 1 ? n.x + n.w : n.x).toBeCloseTo(end.x, 6);
        expect([n.w, n.h]).toEqual([3, 6]);
      }
    }
  });

  it('IE 표기: 관계마다 양 끝에 카디널리티 기호, IDEF1X 표기: 자식 끝 점 기호와 부모 선택적이면 마름모(끝 기호 선 부품, M9)', () => {
    for (const notation of ['ie', 'idef1x'] as const) {
      const data = createRenderData(edgeSchemaWithNotation(notation));
      render(data, 1);
      for (const rel of edgeSchema.relationships) {
        for (const role of ['parent', 'child'] as const) {
          const card = role === 'parent' ? rel.parentCardinality : rel.childCardinality;
          const kind = endMarkerKind(notation, role, card);
          const parts = data.markers
            .parts()
            .filter((p) => p.relationshipId === rel.id && p.role === role);
          expect(parts.map((p) => p.part)).toEqual(
            kind ? markerParts(kind).map((p) => p.part) : [],
          );
          for (const p of parts) expect(sameRgb(p.color, LIGHT.relLine)).toBe(true);
        }
      }
    }
  });

  it('표기법이 없으면 IE로 그린다', () => {
    const data = createRenderData(edgeSchema);
    render(data, 1);
    const names = new Set(data.markers.parts().map((p) => p.part));
    expect(names.has('bar') || names.has('crow')).toBe(true);
    expect(names.has('disc') || names.has('diamond')).toBe(false);
  });

  it('가까이 단계: FK 컬럼은 PK 영역 안이라도 초록 사슬, FK가 아닌 PK는 금색 열쇠, 둘 다 아니면 없음(PF 아이콘 없음, T-070)', () => {
    const data = createRenderData(edgeSchema);
    render(data, 1);
    const icons = data.symbols.instances().filter((s) => s.role === 'column');
    // order_item.order_id는 PK이면서 FK
    const of = (owner: string) =>
      icons
        .filter((s) => s.owner === owner)
        .map((s) => s.kind)
        .sort();
    expect(of('order_item.order_id')).toEqual(['chain']);
    expect(of('member.id')).toEqual(['key']);
    expect(of('orders.member_id')).toEqual(['chain']);
    expect(of('member.name')).toEqual([]);
    for (const s of icons) {
      expect(sameRgb(s.color, s.kind === 'key' ? LIGHT.keyPk : LIGHT.keyFk)).toBe(true);
    }
  });

  it('AC-ENG-005 (5): Q의 아이콘은 순번 열쇠 하나, 주문번호·상품번호 사슬 하나씩, 수량 없음. 16 × 16이고 열쇠는 경계 상자(y 1.13~14.43) 가운데, 사슬은 y 8이 행 세로 가운데와 0.5 이내', () => {
    const data = createRenderData(notationSchema());
    render(data, 1);
    const q = data.tables.indexOf('Q');
    const r = data.tables.rect(q);
    const icons = data.symbols.instances().filter((s) => s.role === 'column');
    const byOwner = (owner: string) => icons.filter((s) => s.owner === owner);
    expect(byOwner('Q.seq').map((s) => s.kind)).toEqual(['key']);
    expect(byOwner('Q.order_no').map((s) => s.kind)).toEqual(['chain']);
    expect(byOwner('Q.product_no').map((s) => s.kind)).toEqual(['chain']);
    expect(byOwner('Q.qty')).toEqual([]);
    Q_DISPLAY_ORDER.forEach((owner, k) => {
      const center = r.y + HEADER_HEIGHT + k * ROW_HEIGHT + ROW_HEIGHT / 2;
      for (const s of byOwner(owner)) {
        expect([s.w, s.h]).toEqual([16, 16]);
        expect(s.x).toBe(r.x + ROW_LAYOUT.iconLeft);
        const anchor = s.kind === 'key' ? (1.1333 + 14.4333) / 2 : 8;
        expect(Math.abs(s.y + anchor - center)).toBeLessThanOrEqual(0.5);
      }
    });
  });

  it('중간 단계: 노치 대신 행 막대 끝 표시, 끝 기호는 있고 열쇠·고리는 없다. 멀리 단계: 기호 없음·호출 없음', () => {
    const data = createRenderData(edgeSchema);
    const middle = render(data, 5.5 / 12);
    const kinds = new Set(data.symbols.instances().map((s) => s.kind));
    expect(kinds.has('notch')).toBe(false);
    expect(kinds.has('bar-end')).toBe(true);
    expect(kinds.has('key')).toBe(false);
    expect(kinds.has('chain')).toBe(false);
    expect(data.markers.parts().some((p) => p.role !== 'junction')).toBe(true);
    expect(middle.drawCallsByPipeline.symbol).toBe(1);
    const far = render(createRenderData(edgeSchema), 4 / 12);
    expect(far.drawCallsByPipeline.symbol).toBeUndefined();
  });

  it('기호 아틀라스는 첫 프레임 업로드 단계에서 한 번만 올린다', () => {
    const data = createRenderData(edgeSchema);
    const recorder = createGLRecorder();
    const gl = instrumentGL(createFakeGL(), recorder);
    const glyphs = createTestGlyphs(recorder);
    const renderer = createRenderer(gl, { data, glyphs, recorder });
    const input = {
      viewport: { x: 0, y: 0, zoom: 1 },
      cssWidth: 1280,
      cssHeight: 800,
      pixelRatio: 1,
    };
    const first = renderer.frame(input);
    const texUploads = (f: typeof first) =>
      (f?.calls ?? []).filter((c) => c.pipeline === 'symbol' && c.name.startsWith('tex'));
    expect(texUploads(first)).toHaveLength(1);
    expect(texUploads(renderer.frame(input))).toHaveLength(0);
    expect(first?.uploadsAfterFirstDraw).toBe(0);
  });
});
