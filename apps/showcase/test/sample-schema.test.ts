import { describe, expect, it } from 'vitest';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { LANGS } from '../src/i18n/i18n';
import {
  SAMPLE_TABLE_IDS,
  loadSampleSchema,
  sampleErd,
  startViewport,
} from '../src/demos/sample-schema';

describe('shared sample schema (REQ-SITE-004, AC-SITE-004)', () => {
  for (const lang of LANGS) {
    it(`${lang}: loads with the public model API without errors or findings`, () => {
      const { schema, errors, findings } = loadSchema(sampleErd(lang), erdAdapter);
      expect(errors).toEqual([]);
      expect(findings).toEqual([]);
      expect(schema.tables.length).toBeGreaterThanOrEqual(3);
      expect(schema.tables.length).toBeLessThanOrEqual(5);
      expect(schema.relationships.length).toBeGreaterThanOrEqual(2);
      expect(schema.groups).toHaveLength(1);
      const groupId = schema.groups[0]?.id;
      const members = schema.tables.filter((table) => table.groupId === groupId);
      expect(members.length).toBeGreaterThanOrEqual(2);
    });

    it(`${lang}: every table has a position, so the first frame needs no layout worker`, () => {
      for (const table of loadSampleSchema(lang).tables) {
        expect(table.position, table.id).toBeDefined();
      }
    });
  }

  it('both languages share one physical structure and differ only in logical names', () => {
    const physical = (lang: 'en' | 'ko'): string[] =>
      loadSampleSchema(lang).tables.flatMap((table) => [
        table.physicalName,
        ...table.columns.map((column) => `${table.physicalName}.${column.physicalName}`),
      ]);
    expect(physical('ko')).toEqual(physical('en'));
    const logical = (lang: 'en' | 'ko'): (string | undefined)[] =>
      loadSampleSchema(lang).tables.map((table) => table.logicalName);
    expect(logical('ko')).not.toEqual(logical('en'));
    expect(logical('en').join(' ')).not.toMatch(/[가-힣]/);
    expect(loadSampleSchema('en').groups[0]?.name).not.toMatch(/[가-힣]/);
  });

  it('keeps the tables at the top-left corner (0, 0), so the group title band is the content top', () => {
    const tables = loadSampleSchema('en').tables;
    const minX = Math.min(...tables.map((t) => t.position?.x ?? Infinity));
    const minY = Math.min(...tables.map((t) => t.position?.y ?? Infinity));
    expect([minX, minY]).toEqual([0, 0]);
  });

  // SPEC-UI-005 AC-FIT-011: 처음 화면은 박아 둔 숫자가 아니라 내용 범위와 보기 여백으로 계산한다(배율 1이라 컬럼 이름이 글자로 보임).
  // BG = 그룹이 있는 범위(테이블 y 0, 그룹 제목 띠 48), BT = 그룹이 없는 범위(마크다운 예제 블록)
  describe('startViewport (SPEC-UI-005 REQ-FIT-011)', () => {
    const BG = { x: 0, y: -48, width: 600, height: 500 };
    const BT = { x: 0, y: 0, width: 500, height: 200 };
    const insets = (top: number) => ({ top, right: 0, bottom: 0, left: 0 });

    it('zoom 1, the content top-left 24 px right of the canvas and 24 px below the top inset', () => {
      const ui = startViewport(BG, insets(46));
      expect(ui).toEqual({ x: -24, y: -118, zoom: 1 });
      // 내용 위 끝(그룹 제목 띠)의 화면 y = 46 + 24: 툴바 덮는 높이 아래에서 시작한다
      expect(BG.y - (ui?.y ?? 0)).toBe(46 + 24);
      expect(startViewport(BG, insets(0))).toEqual({ x: -24, y: -72, zoom: 1 });
      expect(startViewport(BT, insets(0))).toEqual({ x: -24, y: -24, zoom: 1 });
    });

    it('clears the left inset, ignores right and bottom, and keeps the engine view (null) without content bounds', () => {
      expect(startViewport(BG, { top: 46, right: 300, bottom: 200, left: 99 })).toEqual({
        x: -123,
        y: -118,
        zoom: 1,
      });
      expect(startViewport(null, insets(46))).toBeNull();
    });
  });

  it('keeps the diagram compact (two columns of tables) so it fits a 634px frame at 100%', () => {
    const xs = loadSampleSchema('en').tables.map((t) => t.position?.x ?? 0);
    expect(Math.max(...xs)).toBeLessThanOrEqual(320);
  });

  it('SAMPLE_TABLE_IDS lists the table ids of the sample in model order', () => {
    expect(loadSampleSchema('en').tables.map((table) => table.id)).toEqual(SAMPLE_TABLE_IDS);
  });

  it('loadSampleSchema returns the parsed sample text', () => {
    expect(loadSampleSchema('ko')).toEqual(loadSchema(sampleErd('ko'), erdAdapter).schema);
  });
});
