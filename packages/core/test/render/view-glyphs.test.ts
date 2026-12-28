import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { describe, expect, it } from 'vitest';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import { createGlyphLayer, createGlyphSystem } from '../../src/render/glyph-atlas/instances.js';
import { buildSymbolAtlas } from '../../src/render/edges/symbol-atlas.js';
import { layoutSymbols } from '../../src/render/edges/symbol-layout.js';
import { lodPlan } from '../../src/render/lod.js';
import type { GlyphRole } from '../../src/render/render-data/glyphs.js';
import { createRenderData, type RenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import type { TextMeasure } from '../../src/render/table-size.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import type { Column, Schema, ViewSettings } from '../../src/model/types.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/rows.js';
import { notationSchema } from '../support/notation-schema.js';

// 보기 설정의 글자 배치 (SPEC-ENGINE-001 T-049·T-050·T-052, REQ-ENG-017).
// 가까이 단계 글자는 내용 맞춤 열 위치에 놓이고 잘리지 않는다(M5·M4 알려진 문제 "BIGIN"·"VARC"·"TIMESTAM" 해소).

/** 글리프 색 필드는 Float32 */
const f32 = (rgb: readonly number[]) => [...Float32Array.from(rgb)];

const ADVANCE = 17; // 래스터 32px 진행 폭 → 글자 크기 × 17/32
/** 아틀라스 진행 폭과 같은 글자 폭(브라우저의 Canvas2D 측정과 같은 관계) */
const exact: TextMeasure = (text, size) => {
  // 글리프 배치처럼 글자마다 진행 폭을 더한다(곱셈 한 번과 순서가 달라 생기는 부동소수 오차까지 같은 조건)
  let w = 0;
  for (let k = [...text].length; k > 0; k--) w += ADVANCE * (size / 32);
  return w;
};

const col = (id: string, extra: Partial<Column> = {}): Column => ({
  id: `t.${id}`,
  physicalName: id,
  dataType: 'TIMESTAMP',
  nullable: false,
  primaryKey: false,
  ...extra,
});

const schemaWith = (view?: ViewSettings, collapsed = false): Schema => ({
  version: 1,
  tables: [
    {
      id: 't',
      physicalName: 'orders',
      logicalName: '주문',
      position: { x: 0, y: 0 },
      collapsed,
      columns: [
        col('id', { primaryKey: true, dataType: 'BIGINT', logicalName: '주문번호' }),
        col('member_id', { dataType: 'BIGINT', logicalName: '회원번호' }),
        col('created_at', {
          logicalName: '생성일시',
          nullable: true,
          defaultValue: 'NOW',
          comment: '만든시각',
        }),
        col('label', {
          dataType: 'VARCHAR',
          logicalName: '이름표',
          nullable: true,
          unique: true,
        }),
      ],
    },
    {
      id: 'm',
      physicalName: 'member',
      position: { x: 600, y: 0 },
      columns: [
        { id: 'm.id', physicalName: 'id', dataType: 'BIGINT', nullable: false, primaryKey: true },
      ],
    },
  ],
  relationships: [
    {
      id: 'r',
      parentTableId: 'm',
      parentColumnIds: ['m.id'],
      childTableId: 't',
      childColumnIds: ['t.member_id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
  ...(view ? { view } : {}),
});

function render(schema: Schema, theme = LIGHT_THEME) {
  const rasterizer: GlyphRasterizer = {
    fontPx: 32,
    radius: 8,
    rasterize: () => ({
      data: new Uint8Array(20 * 30).fill(255),
      width: 20,
      height: 30,
      advance: ADVANCE,
    }),
  };
  const fonts = createFontFlow({
    webFont: null,
    fallbackFont: 'f',
    now: () => 0,
    load: () => Promise.resolve(false),
  });
  const system = createGlyphSystem({ rasterizer, fonts, now: () => 0 });
  const data: RenderData = createRenderData(schema, { measure: exact, theme });
  const index = createSpatialIndex(data);
  const layer = createGlyphLayer(data, system);
  const view = viewRectOf({ x: -20, y: -20, zoom: 1 }, 1280, 800);
  const frame = {
    plan: lodPlan('near'),
    zoom: 1,
    viewKey: 'k',
    view,
    visible: index.visibleTables(view),
  };
  layer.update(frame);
  layer.update(frame);
  /** 테이블 t의 역할별 글자열(그린 순서) */
  const texts = (role: GlyphRole): string[] => {
    const i = data.tables.indexOf('t');
    const [start, n] = data.glyphs.rangeOf(i) ?? [0, 0];
    const out: string[] = [];
    let line = '';
    let lastY = Number.NaN;
    for (let k = start; k < start + n; k++) {
      if (data.glyphs.roleAt(k) !== role) continue;
      const y = data.glyphs.field.array[k * GLYPH_STRIDE + 1] as number;
      if (line !== '' && Math.abs(y - lastY) > 1) {
        out.push(line);
        line = '';
      }
      line += data.glyphs.charAt(k);
      lastY = y;
    }
    if (line !== '') out.push(line);
    return out;
  };
  const colorOf = (role: GlyphRole): number[] | null => {
    for (let k = 0; k < data.glyphs.count; k++) {
      if (data.glyphs.roleAt(k) !== role) continue;
      const a = data.glyphs.field.array;
      return [
        a[k * GLYPH_STRIDE + 8] as number,
        a[k * GLYPH_STRIDE + 9] as number,
        a[k * GLYPH_STRIDE + 10] as number,
      ];
    }
    return null;
  };
  const symbols = () => {
    const atlas = buildSymbolAtlas();
    layoutSymbols(data, atlas, lodPlan('near'), data.view.notation, [0], frame.visible, 'x');
    return data.symbols.instances().map((s) => s.kind);
  };
  return { data, texts, colorOf, symbols };
}

const near = (fields: string[], names: ViewSettings['names'] = 'logical'): ViewSettings => ({
  names,
  notation: 'ie',
  visibleFields: fields,
});

describe('가까이 단계 글자 배치', () => {
  it('이름·타입·UQ·NN이 모두 잘리지 않는다(글자 폭 = 아틀라스 진행 폭인 경계 조건). 보기 설정이 없으면 주석도 보인다(M6c). "PK"·"FK" 글자는 없다(T-069)', () => {
    const { texts, data } = render(schemaWith());
    expect(
      [...Array(data.glyphs.count).keys()].map((k) => data.glyphs.charAt(k)).join(''),
    ).not.toMatch(/PK|FK/);
    expect(texts('uq')).toEqual(['UQ']);
    expect(texts('name')).toEqual(['주문번호', '회원번호', '생성일시', '이름표']);
    expect(texts('type')).toEqual(['BIGINT', 'BIGINT', 'TIMESTAMP', 'VARCHAR']);
    expect(texts('nn')).toEqual(['NN', 'NN']);
    expect(texts('default')).toEqual(['NOW']);
    expect(texts('comment')).toEqual(['만든시각']);
  });

  it('물리 보기는 물리명, 둘 다 보기는 논리명 뒤에 물리명(물리명 색)', () => {
    expect(render(schemaWith(near([], 'physical'))).texts('name')).toEqual([
      'id',
      'member_id',
      'created_at',
      'label',
    ]);
    const both = render(schemaWith(near([], 'both')));
    expect(both.texts('name')).toEqual(['주문번호', '회원번호', '생성일시', '이름표']);
    expect(both.texts('physical')).toEqual(['id', 'member_id', 'created_at', 'label']);
    expect(both.colorOf('physical')).toEqual(f32(LIGHT_THEME.textPhysical));
    expect(both.texts('header')).toEqual(['주문orders']);
  });

  it('숨긴 항목은 그리지 않는다: 타입·키 표시 숨김, 주석·기본값 보임. 키를 숨기면 열쇠·고리 기호도 없다', () => {
    const r = render(schemaWith(near(['comment', 'default', 'nn'])));
    expect(r.texts('type')).toEqual([]);
    expect(r.texts('uq')).toEqual([]);
    expect(r.texts('comment')).toEqual(['만든시각']);
    expect(r.texts('default')).toEqual(['NOW']);
    expect(r.symbols().filter((k) => k === 'key' || k === 'chain')).toEqual([]);
    const withKeys = render(schemaWith(near(['pk'])));
    expect(withKeys.symbols().filter((k) => k === 'key' || k === 'chain').length).toBeGreaterThan(
      0,
    );
  });

  it('접은 테이블은 PK 행 글자만', () => {
    const r = render(schemaWith(undefined, true));
    expect(r.texts('name')).toEqual(['주문번호']);
  });

  it('어두운 테마의 글자 색(UQ는 mark.uq)', () => {
    const r = render(schemaWith(), DARK_THEME);
    expect(r.colorOf('name')).toEqual(f32(DARK_THEME.textLogical));
    expect(r.colorOf('header')).toEqual(f32(DARK_THEME.tableHeaderText));
    expect(r.colorOf('type')).toEqual(f32(DARK_THEME.textType));
    expect(r.colorOf('uq')).toEqual(f32(DARK_THEME.markUq));
    expect(render(schemaWith()).colorOf('uq')).toEqual(f32(LIGHT_THEME.markUq));
  });

  it('행 글자는 표시 순서(PK 먼저)로 놓인다: 모델 순서 중간의 PK가 첫 행들에 온다', () => {
    const s = schemaWith();
    const t = s.tables[0] as (typeof s.tables)[number];
    // 모델 순서 [회원번호, 주문번호(PK), …]로 바꿔도 표시 행 0은 주문번호
    const reordered: Schema = {
      ...s,
      tables: [
        { ...t, columns: [t.columns[1], t.columns[0], ...t.columns.slice(2)] as Column[] },
        ...s.tables.slice(1),
      ],
    };
    expect(render(reordered).texts('name')).toEqual(['주문번호', '회원번호', '생성일시', '이름표']);
  });
});

// AC-ENG-017 (4) 칸 겹침 없음(시안 A2): 이름 글자 끝 < 타입 칸 시작, 타입 글자 끝 < UQ 글자 왼쪽, UQ 글자 끝 < NN 글자 왼쪽,
// 모든 글자가 테이블 오른쪽 끝 안. 한 테이블 안에서 UQ 글자 가로 가운데끼리, NN 글자끼리 0.5 이내.
describe('A2 칸 배치(AC-ENG-017 (4) 기하 검사)', () => {
  /** 펜 범위: 사각형 x = 펜 - 반경 × 배율, 진행 폭 = 17 × 배율(시험 래스터라이저) */
  function spans(fields?: readonly string[]) {
    const schema = notationSchema();
    const s: Schema = fields ? { ...schema, view: near([...fields]) } : schema;
    const r = render(s);
    const out = new Map<string, Map<number, Map<GlyphRole, [number, number]>>>();
    const { glyphs } = r.data;
    for (const table of s.tables) {
      const i = r.data.tables.indexOf(table.id);
      const [start, n] = glyphs.rangeOf(i) ?? [0, 0];
      const rows = new Map<number, Map<GlyphRole, [number, number]>>();
      const top = r.data.tables.rect(i).y + HEADER_HEIGHT;
      for (let k = start; k < start + n; k++) {
        const role = glyphs.roleAt(k);
        if (role === 'header') continue;
        const scale = glyphs.sizeAt(k) / 32;
        const a = glyphs.field.array;
        const pen = (a[k * GLYPH_STRIDE] as number) + 8 * scale;
        const cy = (a[k * GLYPH_STRIDE + 1] as number) + (a[k * GLYPH_STRIDE + 3] as number) / 2;
        const row = Math.floor((cy - top) / ROW_HEIGHT);
        if (!rows.has(row)) rows.set(row, new Map());
        const cell = rows.get(row) as Map<GlyphRole, [number, number]>;
        const prev = cell.get(role);
        cell.set(role, [
          Math.min(prev?.[0] ?? Infinity, pen),
          Math.max(prev?.[1] ?? -Infinity, pen + 17 * scale),
        ]);
      }
      out.set(table.id, rows);
    }
    return { r, out, schema: s };
  }

  for (const fields of [
    undefined,
    ['type', 'pk', 'nn'],
    ['pk'],
    ['nn', 'type'],
    ['type', 'pk', 'nn', 'default', 'comment'],
  ] as const) {
    it(`칸이 겹치지 않고 UQ·NN 글자가 세로로 줄을 맞춘다(항목 ${fields ? fields.join(',') : '정하지 않음'})`, () => {
      const { r, out } = spans(fields);
      let uqSeen = 0;
      for (const [tableId, rows] of out) {
        const i = r.data.tables.indexOf(tableId);
        const right = r.data.tables.rect(i).x + r.data.tables.rect(i).w;
        const layout = r.data.layoutAt(i);
        if (!layout) throw new Error('no layout');
        const uqCenters: number[] = [];
        const nnCenters: number[] = [];
        for (const cells of rows.values()) {
          const name = cells.get('name');
          const type = cells.get('type');
          const uq = cells.get('uq');
          const nn = cells.get('nn');
          if (name && layout.typeX !== null) {
            expect(name[1]).toBeLessThan(r.data.tables.rect(i).x + layout.typeX);
          }
          if (type && uq) expect(type[1]).toBeLessThan(uq[0]);
          if (type && nn) expect(type[1]).toBeLessThan(nn[0]);
          if (uq && nn) expect(uq[1]).toBeLessThan(nn[0]);
          if (name && uq) expect(name[1]).toBeLessThan(uq[0]);
          for (const span of cells.values()) expect(span[1]).toBeLessThanOrEqual(right);
          if (uq) uqCenters.push((uq[0] + uq[1]) / 2);
          if (nn) nnCenters.push((nn[0] + nn[1]) / 2);
        }
        uqSeen += uqCenters.length;
        for (const c of uqCenters)
          expect(Math.abs(c - (uqCenters[0] as number))).toBeLessThanOrEqual(0.5);
        for (const c of nnCenters)
          expect(Math.abs(c - (nnCenters[0] as number))).toBeLessThanOrEqual(0.5);
      }
      const pkShown = fields === undefined || (fields as readonly string[]).includes('pk');
      expect(uqSeen > 0).toBe(pkShown);
    });
  }

  it('긴 타입(VARCHAR(200))은 UQ·NN 칸과 겹치지 않고 그만큼 테이블이 넓어진다', () => {
    const { r } = spans();
    const i = r.data.tables.indexOf('member');
    const layout = r.data.layoutAt(i);
    if (!layout || layout.typeX === null || layout.uqCenter === null) throw new Error('no layout');
    expect(layout.typeX + exact('VARCHAR(200)', 11)).toBeLessThan(layout.uqCenter - 10);
  });

  it('pk 항목을 숨기면 UQ 글자가 사라지고, nn을 숨기면 NN이 사라진다', () => {
    const { r: noPk } = spans(['type', 'nn']);
    const { r: noNn } = spans(['type', 'pk']);
    const has = (rr: typeof noPk, role: GlyphRole) =>
      [...Array(rr.data.glyphs.count).keys()].some((k) => rr.data.glyphs.roleAt(k) === role);
    expect(has(noPk, 'uq')).toBe(false);
    expect(has(noPk, 'nn')).toBe(true);
    expect(has(noNn, 'nn')).toBe(false);
    expect(has(noNn, 'uq')).toBe(true);
  });
});
