import { describe, expect, it } from 'vitest';
import * as entry from '../../src/index.js';
import {
  NOTATION,
  childMinLength,
  endGap,
  endSolidLength,
  laneBase,
} from '../../src/render/notation.js';
import { HEADER_HEIGHT, ROW_HEIGHT } from '../../src/render/render-data/rows.js';
import { ROW_LAYOUT } from '../../src/render/table-size.js';

// 표기 토큰 (SPEC-ENGINE-001 T-068, design.md §3.5 "표기 토큰", D-13).
// 표기에 쓰는 크기·간격을 내부 객체 하나에 모은다. 기존 상수(HEADER_HEIGHT·ROW_HEIGHT·ROW_LAYOUT)는 여기서 읽는다.
// 크기 토큰은 공개하지 않는다(공개 API 닫힌 목록 §8.1은 그대로).

describe('표기 토큰 값(design.md §3.5 표)', () => {
  it('행 24, 헤더 30, 아이콘 16, 끝 기호 14, 원 지름 9, 막대 자리 7·12, 선 굵기 1', () => {
    expect(NOTATION.rowHeight).toBe(24);
    expect(NOTATION.headerHeight).toBe(30);
    expect(NOTATION.iconSize).toBe(16);
    expect(NOTATION.endSymbolSize).toBe(14);
    expect(NOTATION.circleDiameter).toBe(9);
    expect(NOTATION.barOffsets).toEqual([7, 12]);
    expect(NOTATION.lineWidth).toBe(1);
  });

  it('꺾임 여유 12(laneBase는 계산값: IE 33, IDEF1X 26), 통로 간격 8, 끝 실선 연장 4, 갈림점 지름 5, 도킹 노치 3×6', () => {
    expect(NOTATION.bendClearance).toBe(12);
    expect(laneBase('ie')).toBe(33);
    expect(laneBase('idef1x')).toBe(26);
    expect(NOTATION.laneSpacing).toBe(8);
    expect(NOTATION.solidExtension).toBe(4);
    expect(NOTATION.junctionDiameter).toBe(5);
    expect(NOTATION.notch).toEqual({ width: 3, height: 6 });
  });

  it('IE 끝 기호가 옆면에서 끝나는 거리: 정확히 하나 12, 없거나 하나 21, 하나 이상 17, 없거나 여럿 23', () => {
    expect(NOTATION.ieEndDistance).toEqual({
      one: 12,
      zeroOrOne: 21,
      oneOrMany: 17,
      zeroOrMany: 23,
    });
  });

  it('자식 쪽 최소 길이 c = 끝 거리 + 12(T-076): IE 24·33·29·35', () => {
    const d = NOTATION.ieEndDistance;
    expect([d.one, d.zeroOrOne, d.oneOrMany, d.zeroOrMany].map(childMinLength)).toEqual([
      24, 33, 29, 35,
    ]);
  });

  it('끝 실선 구간 = 끝 거리 + 4: IE 16·25·21·27', () => {
    const d = NOTATION.ieEndDistance;
    expect([d.one, d.zeroOrOne, d.oneOrMany, d.zeroOrMany].map(endSolidLength)).toEqual([
      16, 25, 21, 27,
    ]);
  });

  it('행 배치 값(시안 A2): 아이콘 왼쪽 6, 이름 시작 30, 이름 칸 끝 → 타입 16, 타입 끝 → UQ 가운데 26, UQ → NN 가운데 24, NN 가운데 → 오른쪽 끝 18, 헤더 글자 왼쪽 10, 최소 너비 120, 물리명 간격 8, 기본값·주석 간격 12', () => {
    expect(NOTATION.row).toMatchObject({
      iconLeft: 6,
      nameLeft: 30,
      typeGap: 16,
      firstMarkCenter: 26,
      markCenterGap: 24,
      lastMarkRight: 18,
      headerLeft: 10,
      minWidth: 120,
      physicalGap: 8,
      gap: 12,
    });
  });
});

describe('기존 상수는 토큰에서 읽는다', () => {
  it('HEADER_HEIGHT·ROW_HEIGHT', () => {
    expect(HEADER_HEIGHT).toBe(NOTATION.headerHeight);
    expect(ROW_HEIGHT).toBe(NOTATION.rowHeight);
  });

  it('ROW_LAYOUT은 표기 토큰의 행 배치 객체다', () => {
    expect(ROW_LAYOUT).toBe(NOTATION.row);
  });
});

describe('크기 토큰은 공개하지 않는다(D-13)', () => {
  it('패키지 진입점이 표기 토큰을 내보내지 않는다', () => {
    const names = Object.keys(entry);
    expect(names).not.toContain('NOTATION');
    expect(names.some((n) => /notation/i.test(n) && n !== 'Notation')).toBe(false);
  });

  it('토큰 객체는 얼려 있어 실행 중에 바뀌지 않는다', () => {
    expect(Object.isFrozen(NOTATION)).toBe(true);
    expect(Object.isFrozen(NOTATION.row)).toBe(true);
    expect(Object.isFrozen(NOTATION.ieEndDistance)).toBe(true);
  });
});

// T-075 표기 설정 파일(design.md §3.5 "표기 설정 파일", D-20, AC-ENG-017 (4)·AC-ENG-021).
// 칸 순서·크기·간격을 내부 설정 파일 하나(notation.config.ts)에 모은다. notation.ts의 NOTATION은 그 파일의 객체다.
describe('표기 설정 파일(T-075)', () => {
  it('NOTATION은 표기 설정 파일의 객체다', async () => {
    const config = await import('../../src/render/notation.config.js');
    expect(NOTATION).toBe(config.NOTATION);
  });

  it('칸 순서 목록 columnOrder = icon, name, physical, type, uq, nn, default, comment(여덟 이름이 한 번씩)', async () => {
    const { NOTATION: config, COLUMN_CELLS } = await import('../../src/render/notation.config.js');
    expect(config.columnOrder).toEqual([
      'icon',
      'name',
      'physical',
      'type',
      'uq',
      'nn',
      'default',
      'comment',
    ]);
    expect(new Set(config.columnOrder).size).toBe(8);
    expect([...config.columnOrder].sort()).toEqual([...COLUMN_CELLS].sort());
    expect(Object.isFrozen(config.columnOrder)).toBe(true);
  });

  it('패키지 진입점은 표기 설정 파일의 이름을 하나도 내보내지 않는다', async () => {
    const config = await import('../../src/render/notation.config.js');
    const names = Object.keys(entry);
    for (const name of Object.keys(config)) expect(names).not.toContain(name);
  });
});

describe('끝 기호 안 비우기 모양(endGap)', () => {
  it('IE는 고리가 있는 zeroOrOne·zeroOrMany만, IDEF1X는 부모 끝 빈 마름모(zeroOrOne)만 비운다', () => {
    expect(endGap('ie', 'parent', 'zeroOrOne')).toBe('ring');
    expect(endGap('ie', 'child', 'zeroOrMany')).toBe('ring');
    expect(endGap('ie', 'parent', 'one')).toBeNull();
    expect(endGap('ie', 'child', 'oneOrMany')).toBeNull();
    expect(endGap('idef1x', 'parent', 'zeroOrOne')).toBe('diamond');
    expect(endGap('idef1x', 'parent', 'one')).toBeNull();
    expect(endGap('idef1x', 'child', 'zeroOrMany')).toBeNull();
  });
});
