import { describe, expect, it } from 'vitest';
import { LIGHT, parseHexColor } from '../../src/render/colors.js';
import {
  DARK_THEME,
  LIGHT_THEME,
  THEME_TOKEN_NAMES,
  resolveTheme,
} from '../../src/render/theme.js';

// 테마 (SPEC-ENGINE-001 T-052, design.md §3.5, REQ-ENG-017). 토큰은 design-direction.md §3 표의 밝은·어두운 값.

const hex = (v: string) => parseHexColor(v);

describe('테마 토큰', () => {
  it('밝은 테마는 지금까지 쓰던 밝은 색(LIGHT)을 그대로 담고, 물리명·계보 조명 색을 더한다', () => {
    for (const [key, value] of Object.entries(LIGHT)) {
      expect(LIGHT_THEME[key as keyof typeof LIGHT_THEME]).toEqual(value);
    }
    expect(LIGHT_THEME.textPhysical).toEqual(hex('#4A5868'));
    expect(LIGHT_THEME.relActive).toEqual(hex('#2563EB'));
  });

  it('어두운 테마는 design-direction.md §3 어두운 열의 값이다', () => {
    expect(DARK_THEME.canvasBg).toEqual(hex('#151B21'));
    expect(DARK_THEME.tableBody).toEqual(hex('#1D242C'));
    // table.header는 문서 값 #335F8C에서 SPEC-UI-001 M6 대비 조정으로 바꿨다(test/ui/contrast.test.ts)
    expect(DARK_THEME.tableHeader).toEqual(hex('#3D72A8'));
    expect(DARK_THEME.textLogical).toEqual(hex('#E3E9EF'));
    expect(DARK_THEME.keyPk).toEqual(hex('#E3B54A'));
    expect(DARK_THEME.keyFk).toEqual(hex('#58C08A'));
    expect(DARK_THEME.relLine).toEqual(hex('#7F8D9B'));
    expect(DARK_THEME.relActive).toEqual(hex('#6FA3D8'));
    expect(DARK_THEME.selectionLine).toEqual(hex('#F08A4B'));
    expect(DARK_THEME.focus).toEqual(hex('#7DB2F0'));
  });

  it('두 테마는 같은 토큰 이름을 모두 갖는다', () => {
    expect(Object.keys(LIGHT_THEME).sort()).toEqual([...THEME_TOKEN_NAMES].sort());
    expect(Object.keys(DARK_THEME).sort()).toEqual([...THEME_TOKEN_NAMES].sort());
  });
});

describe('호스트 토큰 덮어쓰기', () => {
  it('덮어쓴 토큰만 바뀌고 나머지는 기본값이다', () => {
    const t = resolveTheme('dark', { tableHeader: '#112233' });
    expect(t.tableHeader).toEqual(hex('#112233'));
    expect(t.canvasBg).toEqual(DARK_THEME.canvasBg);
  });

  it('모르는 토큰 이름과 #RRGGBB가 아닌 값은 무시한다(예외 없음)', () => {
    const t = resolveTheme('light', {
      canvasBg: 'red',
      nope: '#000000',
    } as unknown as Record<string, string>);
    expect(t).toEqual(LIGHT_THEME);
    expect('nope' in t).toBe(false);
  });

  it('덮어쓰기는 기본 테마 객체를 바꾸지 않는다', () => {
    resolveTheme('light', { canvasBg: '#000000' });
    expect(LIGHT_THEME.canvasBg).toEqual(hex('#F4F6F8'));
  });
});

// 표기 개정 색 토큰 (T-068, design.md §3.5 표). 밝은 테마는 시안 값, 어두운 테마는 [제안] 값(T-074에서 확인).
describe('표기 개정 색 토큰(mark.uq·rel.junction·pkArea.fill·pkArea.divider)', () => {
  it('밝은 테마 값', () => {
    expect(LIGHT_THEME.markUq).toEqual(hex('#2B6C9E'));
    expect(LIGHT_THEME.relJunction).toEqual(hex('#5B6B7C'));
    expect(LIGHT_THEME.pkAreaFill).toEqual(hex('#F2F5F9'));
    expect(LIGHT_THEME.pkAreaDivider).toEqual(hex('#3C4A59'));
  });

  it('어두운 테마 값(제안값)', () => {
    expect(DARK_THEME.markUq).toEqual(hex('#6FA8D6'));
    expect(DARK_THEME.relJunction).toEqual(hex('#7F8D9B'));
    expect(DARK_THEME.pkAreaFill).toEqual(hex('#252E38'));
    expect(DARK_THEME.pkAreaDivider).toEqual(hex('#8E9BA8'));
  });

  it('PK 영역 구분선은 그룹 기본 테두리가 쓰는 row.keyDivider와 따로 둔다', () => {
    expect(LIGHT_THEME.pkAreaDivider).not.toEqual(LIGHT_THEME.rowKeyDivider);
    expect(DARK_THEME.pkAreaDivider).not.toEqual(DARK_THEME.rowKeyDivider);
  });

  it('기존 토큰 key.pk·key.fk·mark.nn 값은 그대로다', () => {
    expect(LIGHT_THEME.keyPk).toEqual(hex('#946800'));
    expect(LIGHT_THEME.keyFk).toEqual(hex('#2C7A4B'));
    expect(LIGHT_THEME.markNn).toEqual(hex('#A6582A'));
    expect(DARK_THEME.markNn).toEqual(hex('#E0925C'));
  });

  it('호스트 themeTokens로 새 토큰 네 가지를 덮어쓸 수 있다', () => {
    const t = resolveTheme('dark', {
      markUq: '#010203',
      relJunction: '#040506',
      pkAreaFill: '#070809',
      pkAreaDivider: '#0A0B0C',
    });
    expect(t.markUq).toEqual(hex('#010203'));
    expect(t.relJunction).toEqual(hex('#040506'));
    expect(t.pkAreaFill).toEqual(hex('#070809'));
    expect(t.pkAreaDivider).toEqual(hex('#0A0B0C'));
    expect(THEME_TOKEN_NAMES).toEqual(
      expect.arrayContaining(['markUq', 'relJunction', 'pkAreaFill', 'pkAreaDivider']),
    );
  });
});

// T-079 테이블 테두리(design.md §3.3.3, D-18, AC-ENG-017 (6)): 중간·가까이 단계에서 사각형 안쪽 1 CSS px를 그 테이블 머리색
// (Table.color, 없으면 table.header — 인스턴스의 헤더색)으로 그린다. 선택은 2 CSS px selection 선. 테마 table.border는 상자에 쓰지 않는다.
describe('테이블 테두리(T-079)', () => {
  const css = 0.5; // 배율 2: CSS 1px = 월드 0.5
  const base = {
    width: 200,
    height: 120,
    cssPx: css,
    hasPk: true,
    band: 'near' as const,
    theme: LIGHT_THEME,
  };
  const purple = hex('#6B5CA5') as NonNullable<ReturnType<typeof hex>>;

  it('선택하지 않은 테이블: 본문 둘레 안쪽 1 CSS px는 머리색, 그 바로 안쪽은 본문 색', async () => {
    const { tableBoxColorAt } = await import('../../src/render/pipelines/table-box.js');
    const at = (x: number, y: number) =>
      tableBoxColorAt({ ...base, x, y, selected: false, headerColor: purple });
    expect(at(0.5 * css, 80)).toEqual(purple);
    expect(at(1.5 * css, 80)).toEqual(LIGHT_THEME.tableBody);
    expect(at(base.width - 0.5 * css, 80)).toEqual(purple);
    expect(at(100, base.height - 0.5 * css)).toEqual(purple);
    expect(at(100, base.height - 1.5 * css)).toEqual(LIGHT_THEME.tableBody);
    // 머리 둘레는 머리와 같은 색이라 보이지 않는다
    expect(at(100, 0.5 * css)).toEqual(purple);
    expect(at(100, 10)).toEqual(purple);
  });

  it('픽셀 중심 동점: 경계 위 점은 테두리, 경계에서 1 CSS px 떨어진 점은 부동소수 오차가 있어도 늘 몸통 색', async () => {
    // 경계가 장치 픽셀 중심에 걸리면 두 픽셀이 경계에서 0과 정확히 1 CSS px다. 오차(±1e-6 CSS px)로 판정이 갈리면
    // 선이 0·2 픽셀로 흔들린다(.local/verify/border-pixel-center). 배율 1.37처럼 나누어떨어지지 않는 값으로 본다
    const { tableBoxColorAt } = await import('../../src/render/pipelines/table-box.js');
    const zoomCss = 1 / 1.37;
    const at = (x: number, y: number) =>
      tableBoxColorAt({ ...base, cssPx: zoomCss, x, y, selected: false, headerColor: purple });
    for (const e of [-1e-6, 0, 1e-6]) {
      expect(at(e * zoomCss, 80), `left edge ${e}`).toEqual(purple);
      expect(at((1 + e) * zoomCss, 80), `left edge 1 css + ${e}`).toEqual(LIGHT_THEME.tableBody);
      expect(at(base.width - e * zoomCss, 80), `right edge ${e}`).toEqual(purple);
      expect(at(base.width - (1 + e) * zoomCss, 80), `right 1 css + ${e}`).toEqual(
        LIGHT_THEME.tableBody,
      );
      expect(at(100, base.height - (1 + e) * zoomCss), `bottom 1 css + ${e}`).toEqual(
        LIGHT_THEME.tableBody,
      );
    }
  });

  it('머리색이 없으면 table.header(인스턴스 헤더색)로 그린다 — 테마 table.border는 쓰지 않는다', async () => {
    const { tableBoxColorAt } = await import('../../src/render/pipelines/table-box.js');
    for (const theme of [LIGHT_THEME, DARK_THEME]) {
      const c = tableBoxColorAt({
        ...base,
        theme,
        x: 0.5 * css,
        y: 80,
        selected: false,
        headerColor: theme.tableHeader,
      });
      expect(c).toEqual(theme.tableHeader);
      expect(c).not.toEqual(theme.tableBorder);
    }
  });

  it('선택한 테이블: 머리 위쪽 가장자리와 본문 둘레 안쪽 2 CSS px가 selection 선 색', async () => {
    const { tableBoxColorAt } = await import('../../src/render/pipelines/table-box.js');
    const at = (x: number, y: number) =>
      tableBoxColorAt({ ...base, x, y, selected: true, headerColor: purple });
    expect(at(100, 0.5 * css)).toEqual(LIGHT_THEME.selectionLine);
    expect(at(100, 1.5 * css)).toEqual(LIGHT_THEME.selectionLine);
    expect(at(100, 2.5 * css)).toEqual(purple);
    expect(at(1.5 * css, 80)).toEqual(LIGHT_THEME.selectionLine);
    expect(at(2.5 * css, 80)).toEqual(LIGHT_THEME.tableBody);
  });

  it('머리색이 선택 선 색과 같은 테이블도 굵기(1 대 2)로 갈린다', async () => {
    const { tableBoxColorAt } = await import('../../src/render/pipelines/table-box.js');
    const orange = LIGHT_THEME.selectionLine;
    const at = (selected: boolean, x: number) =>
      tableBoxColorAt({ ...base, x, y: 80, selected, headerColor: orange });
    expect(at(false, 0.5 * css)).toEqual(orange);
    expect(at(false, 1.5 * css)).toEqual(LIGHT_THEME.tableBody);
    expect(at(true, 1.5 * css)).toEqual(orange);
  });

  it('멀리 단계는 따로 테두리를 그리지 않는다: 상자 전체 머리색 + 위쪽 금색 키 띠, 선택이면 둘레만 선택색', async () => {
    const { tableBoxColorAt } = await import('../../src/render/pipelines/table-box.js');
    const far = { ...base, band: 'far' as const, cssPx: 4, headerColor: purple };
    // 키 띠 높이 = max(6, 2 CSS px) = 8
    expect(tableBoxColorAt({ ...far, x: 100, y: 7, selected: false })).toEqual(LIGHT_THEME.keyPk);
    expect(tableBoxColorAt({ ...far, x: 100, y: 9, selected: false })).toEqual(purple);
    expect(tableBoxColorAt({ ...far, x: 2, y: 80, selected: false })).toEqual(purple);
    expect(tableBoxColorAt({ ...far, x: 100, y: 7, selected: false, hasPk: false })).toEqual(
      purple,
    );
    expect(tableBoxColorAt({ ...far, x: 2, y: 80, selected: true })).toEqual(
      LIGHT_THEME.selectionLine,
    );
    expect(tableBoxColorAt({ ...far, x: 100, y: 80, selected: true })).toEqual(purple);
  });

  it('조각 셰이더는 선택하지 않은 테두리를 인스턴스 헤더색으로 칠하고 u_border(table.border)를 읽지 않는다', async () => {
    const { TABLE_BOX_FS } = await import('../../src/render/pipelines/table-box.js');
    expect(TABLE_BOX_FS).not.toContain('u_border');
    expect(TABLE_BOX_FS).toContain('selected ? u_select : v_color');
    expect(THEME_TOKEN_NAMES).toContain('tableBorder');
  });
});
