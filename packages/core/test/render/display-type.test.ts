import { describe, expect, it } from 'vitest';
import { physicalTypeText } from '../../src/dialects/index.js';
import { describeSelectionText, hoverInfo } from '../../src/editor/api-overlay.js';
import { estimateTableSize } from '../../src/layout/input.js';
import { DATABASES, type DatabaseId } from '../../src/model/data-types.js';
import { createStore } from '../../src/model/index.js';
import type { Column, NameDisplay, Schema } from '../../src/model/types.js';
import type { GlyphRasterizer } from '../../src/render/glyph-atlas/budget.js';
import { createFontFlow } from '../../src/render/glyph-atlas/fonts.js';
import { createGlyphLayer, createGlyphSystem } from '../../src/render/glyph-atlas/instances.js';
import { lodPlan } from '../../src/render/lod.js';
import { GLYPH_STRIDE } from '../../src/render/render-data/glyphs.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import { createSpatialIndex, viewRectOf } from '../../src/render/spatial-index/index.js';
import { syncStore } from '../../src/render/store-sync.js';
import { estimateTextWidth, layoutTable, TEXT_SIZE } from '../../src/render/table-size.js';
import { columnTypeText, resolveView } from '../../src/render/view-settings.js';
import { tooltipLines } from '../../src/ui/tooltip.js';

// SPEC-DB-001 M3 표시 글자 (design.md §6.1·§6.2·§6.3, REQ-DB-014·015·016, AC-DB-010 다시 그리기·014·016).
// 논리 보기와 대상 지정 안 함(다섯 밖의 값 포함)은 저장 dataType 글자 그대로(결정 17), 물리·둘 다 보기 + 다섯 DB는 물리 타입 글자.

const col = (id: string, dataType: string, extra: Partial<Column> = {}): Column => ({
  id: `t.${id}`,
  physicalName: id,
  dataType,
  nullable: true,
  primaryKey: false,
  ...extra,
});

/** AC-DB-004·014의 컬럼: 재정의, 원문 타입 셋, 별칭, 문자열 인자, 필드 인자만, 선택기로 고른 표준 이름 */
const COLUMNS: Column[] = [
  col('c', 'VARCHAR', {
    length: 255,
    physicalTypes: { oracle: 'VARCHAR2(255 CHAR)', mssql: 'nvarchar(255)' },
  }),
  col('r', 'CLOB_X', { length: 10 }),
  col('r2', 'TINYINT(4)'),
  col('r3', 'MONEY_X', { precision: 9 }),
  col('a1', 'int'),
  col('a2', 'NUMBER'),
  col('a3', 'DOUBLE PRECISION'),
  col('s', 'VARCHAR(40)'),
  col('f', 'VARCHAR', { length: 255 }),
  col('k', 'INTEGER'),
];

const schemaOf = (extra: Partial<Schema> = {}, columns = COLUMNS): Schema => ({
  version: 1,
  tables: [{ id: 't', physicalName: 't', position: { x: 0, y: 0 }, columns }],
  relationships: [],
  groups: [],
  subjectAreas: [],
  ...extra,
});

const NAMES: readonly NameDisplay[] = ['logical', 'physical', 'both'];
const TARGETS: readonly (DatabaseId | null)[] = [null, ...DATABASES];

describe('표시 글자 (design.md §6.1, AC-DB-014)', () => {
  it('18 조합: 논리 보기·지정 안 함은 저장 dataType 그대로, 물리·둘 다 + 다섯 DB는 물리 타입 글자', () => {
    for (const names of NAMES) {
      for (const target of TARGETS) {
        for (const c of COLUMNS) {
          const want =
            names === 'logical' || target === null ? c.dataType : physicalTypeText(c, target);
          expect(columnTypeText(c, names, target), `${names}/${target}/${c.id}`).toBe(want);
        }
      }
    }
  });

  it('결정 17: 별칭·문자열 인자·필드 인자를 고치지 않는다(int는 int, VARCHAR+255는 VARCHAR)', () => {
    const logical = COLUMNS.map((c) => columnTypeText(c, 'logical', 'oracle'));
    expect(logical).toEqual([
      'VARCHAR',
      'CLOB_X',
      'TINYINT(4)',
      'MONEY_X',
      'int',
      'NUMBER',
      'DOUBLE PRECISION',
      'VARCHAR(40)',
      'VARCHAR',
      'INTEGER',
    ]);
    expect(COLUMNS.map((c) => columnTypeText(c, 'physical', null))).toEqual(logical);
  });

  it('물리 보기 oracle: 재정의 → 기본 대응 → 원문 + 필드 인자', () => {
    expect(COLUMNS.map((c) => columnTypeText(c, 'physical', 'oracle'))).toEqual([
      'VARCHAR2(255 CHAR)',
      'CLOB_X(10)',
      'TINYINT(4)',
      'MONEY_X(9)',
      'NUMBER(10)',
      'NUMBER',
      'BINARY_DOUBLE',
      'VARCHAR2(40)',
      'VARCHAR2(255)',
      'NUMBER(10)',
    ]);
  });

  it('그리기용 보기 값에 실효 대상: 다섯 DB면 그 값, 없거나 다섯 밖의 값(mariadb)이면 null', () => {
    expect(resolveView(schemaOf()).target).toBeNull();
    expect(resolveView(schemaOf({ target: 'mssql' })).target).toBe('mssql');
    expect(resolveView(schemaOf({ target: 'mariadb' })).target).toBeNull();
  });
});

describe('타입 칸 너비 (design.md §6.2)', () => {
  it('타입 칸 너비는 그 테이블의 표시 글자 중 가장 긴 것', () => {
    const view = resolveView(
      schemaOf({
        target: 'oracle',
        view: { names: 'physical', notation: 'ie', visibleFields: ['type'] },
      }),
    );
    const table = schemaOf().tables[0] as Schema['tables'][number];
    const layout = layoutTable(table, view, estimateTextWidth);
    const typeCell = layout.cells.find((c) => c.kind === 'type');
    const widest = Math.max(
      ...COLUMNS.map((c) => estimateTextWidth(physicalTypeText(c, 'oracle'), TEXT_SIZE.type)),
    );
    expect(typeCell && typeCell.end - typeCell.start).toBe(widest);
  });
});

describe('배치 입력 불변 (AC-DB-016)', () => {
  it('배치 크기 추정은 대상과 이름 표시를 바꿔도 같다(저장 타입으로 잰다)', () => {
    const base = estimateTableSize(schemaOf().tables[0] as Schema['tables'][number]);
    for (const names of NAMES) {
      for (const target of DATABASES) {
        const s = schemaOf({ target, view: { names, notation: 'ie', visibleFields: [] } });
        expect(estimateTableSize(s.tables[0] as Schema['tables'][number])).toEqual(base);
      }
    }
  });
});

describe('대상 변경 다시 그리기 경로 (B-12, AC-DB-010)', () => {
  const physical = { view: { names: 'physical' as const, notation: 'ie' as const } };
  const setup = () => {
    const columns = [col('c', 'VARCHAR', { length: 40 })];
    const store = createStore(schemaOf(physical, columns));
    const rd = createRenderData(store.getSchema());
    syncStore(store, rd, () => undefined);
    const shown = () => {
      const i = rd.tables.indexOf('t');
      const c = rd.rowColumns(i)[0] as Column;
      return { text: rd.typeText(c), width: rd.layoutAt(i)?.width ?? 0 };
    };
    return { store, rd, shown };
  };

  it('대상 변경·실행 취소·다시 실행마다 표시 글자와 테이블 크기가 그 시점의 대상을 따른다', () => {
    const { store, rd, shown } = setup();
    expect(shown().text).toBe('VARCHAR');
    const plainWidth = shown().width;
    const v0 = rd.version;
    expect(store.execute({ type: 'updateSchema', set: { target: 'oracle' } }).ok).toBe(true);
    expect(rd.view.target).toBe('oracle');
    expect(shown().text).toBe('VARCHAR2(40)');
    expect(rd.version).toBeGreaterThan(v0);
    expect(shown().width).toBe(
      layoutTable(
        store.getSchema().tables[0] as Schema['tables'][number],
        resolveView(store.getSchema()),
        estimateTextWidth,
      ).width,
    );
    store.undo();
    expect(shown()).toEqual({ text: 'VARCHAR', width: plainWidth });
    store.redo();
    expect(shown().text).toBe('VARCHAR2(40)');
    expect(store.execute({ type: 'updateSchema', set: { target: 'postgresql' } }).ok).toBe(true);
    expect(shown().text).toBe('varchar(40)');
    expect(store.execute({ type: 'updateSchema', set: { target: undefined } }).ok).toBe(true);
    expect(shown().text).toBe('VARCHAR');
  });

  it('재정의 변경은 그 컬럼의 표시 글자만 새로 만든다(캐시 무효화)', () => {
    const { store, shown } = setup();
    store.execute({ type: 'updateSchema', set: { target: 'oracle' } });
    expect(shown().text).toBe('VARCHAR2(40)');
    store.execute({
      type: 'updateColumn',
      tableId: 't',
      columnId: 't.c',
      set: { physicalTypes: { oracle: 'CLOB' } },
    });
    expect(shown().text).toBe('CLOB');
    store.undo();
    expect(shown().text).toBe('VARCHAR2(40)');
  });

  it('대상이 그대로인 스키마 변경(meta만)은 모든 테이블을 다시 재지 않는다', () => {
    const { store, rd } = setup();
    store.execute({ type: 'updateSchema', set: { target: 'oracle' } });
    const layout = rd.layoutAt(rd.tables.indexOf('t'));
    store.execute({ type: 'updateSchema', set: { meta: { by: 'x' } } });
    expect(rd.layoutAt(rd.tables.indexOf('t'))).toBe(layout);
    expect(rd.refreshView()).toBe(false);
  });

  it('이름 표시 전환도 같은 캐시를 지운다(논리 ↔ 물리)', () => {
    const { store, shown } = setup();
    store.execute({ type: 'updateSchema', set: { target: 'mysql' } });
    expect(shown().text).toBe('VARCHAR(40)');
    store.execute({ type: 'setView', view: { names: 'logical', notation: 'ie' } });
    expect(shown().text).toBe('VARCHAR');
  });
});

describe('글리프 그리기 (design.md §6.2 글리프 수집·그리기)', () => {
  /** 테이블 t의 타입 칸 글자열(행마다). 공백 글자는 인스턴스를 만들지 않는다 */
  const drawnTypes = (schema: Schema): string[] => {
    const rasterizer: GlyphRasterizer = {
      fontPx: 32,
      radius: 8,
      rasterize: () => ({
        data: new Uint8Array(20 * 30).fill(255),
        width: 20,
        height: 30,
        advance: 17,
      }),
    };
    const fonts = createFontFlow({
      webFont: null,
      fallbackFont: 'f',
      now: () => 0,
      load: () => Promise.resolve(false),
    });
    const system = createGlyphSystem({ rasterizer, fonts, now: () => 0 });
    const data = createRenderData(schema);
    const layer = createGlyphLayer(data, system);
    const view = viewRectOf({ x: -20, y: -20, zoom: 1 }, 1280, 2000);
    const frame = {
      plan: lodPlan('near'),
      zoom: 1,
      viewKey: 'k',
      view,
      visible: createSpatialIndex(data).visibleTables(view),
    };
    layer.update(frame);
    layer.update(frame);
    const [start, n] = data.glyphs.rangeOf(data.tables.indexOf('t')) ?? [0, 0];
    const out: string[] = [];
    let line = '';
    let lastY = Number.NaN;
    for (let k = start; k < start + n; k++) {
      if (data.glyphs.roleAt(k) !== 'type') continue;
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
  // 이 시험의 가짜 래스터기는 빈 글리프가 없어 공백도 인스턴스가 된다(브라우저에서는 공백 자리만 비운다)
  it('물리 보기 + 대상이면 물리 타입 글자, 논리 보기면 저장 dataType 그대로 그린다', () => {
    const physical = schemaOf({
      target: 'mssql',
      view: { names: 'physical', notation: 'ie', visibleFields: ['type'] },
    });
    expect(drawnTypes(physical)).toEqual(COLUMNS.map((c) => physicalTypeText(c, 'mssql')));
    const logical = schemaOf({
      target: 'mssql',
      view: { names: 'logical', notation: 'ie', visibleFields: ['type'] },
    });
    expect(drawnTypes(logical)).toEqual(COLUMNS.map((c) => c.dataType));
  });
});

describe('마우스 올림 정보·접근성 문구 (design.md §6.3, AC-DB-014)', () => {
  const s = schemaOf({
    target: 'oracle',
    view: { names: 'both', notation: 'ie', visibleFields: [] },
  });

  it('getHoverInfo는 저장 dataType과 표시 글자 displayType을 함께 준다', () => {
    const info = hoverInfo(s, 't.s');
    expect(info).toMatchObject({
      kind: 'column',
      dataType: 'VARCHAR(40)',
      displayType: 'VARCHAR2(40)',
    });
    expect(hoverInfo(schemaOf(), 't.s')).toMatchObject({
      dataType: 'VARCHAR(40)',
      displayType: 'VARCHAR(40)',
    });
  });

  it('선택 설명 문구의 타입은 표시 글자다', () => {
    expect(describeSelectionText(s, [{ kind: 'column', id: 't.c', tableId: 't' }])).toBe(
      't 테이블의 c 컬럼, VARCHAR2(255 CHAR), NULL 허용',
    );
    expect(describeSelectionText(schemaOf(), [{ kind: 'column', id: 't.a1', tableId: 't' }])).toBe(
      't 테이블의 a1 컬럼, int, NULL 허용',
    );
  });

  it('툴팁 타입 줄은 displayType이다', () => {
    const info = hoverInfo(s, 't.a3');
    if (!info) throw new Error('no info');
    expect(tooltipLines(info)).toEqual(['BINARY_DOUBLE', 'NULL']);
  });
});
