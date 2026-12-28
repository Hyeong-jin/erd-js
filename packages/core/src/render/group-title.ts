// 그룹 제목 탭의 크기와 자리 (2026-12-28 사용자 결정: 배율과 관계없이 화면에서 늘 같은 크기). 순수 계산만 둔다(REQ-ENG-024).
// 글리프(glyph-atlas/instances.ts)·이름 사각형(api-overlay.ts)·누름 판정(controller.ts, group-move.ts)이 이 함수를, 셰이더(pipelines/group-box.ts)가
// 같은 상수로 같은 식을 쓴다.
//  - 펼친 그룹: 탭 높이·글자·여백이 모두 화면 px 고정이다. 폴더 탭처럼 언제나 상자 윗변 위에 얹힌다(2026-12-28 사용자 결정 C안).
//  - 접힌 그룹: 제목이 곧 그룹이라 언제나 보인다. 축소해 월드 크기 상자가 제목보다 작아지면 상자가 가운데를 지키며 제목 크기에서 멈춘다.

/** 펼친 그룹 탭(화면 px): 글자 크기, 탭 높이, 글자 왼쪽, 글자 오른쪽 여백, 접기 표시(10×10)의 왼쪽 */
export const TITLE_PX = 13;
export const TAB_PX = { height: 26, textLeft: 27, right: 9, chevron: 10 } as const;
/** 상자가 화면에서 이보다 좁으면 탭을 그리지 않는다(글자가 거의 들어가지 않는다) */
export const TAB_MIN_WIDTH_PX = 48;
/** 접힌 상자를 잰 글자 크기와 그때의 글자 왼쪽·세로 가운데(월드 px) */
export const FOLDED = { text: 14, textLeft: 30, center: 20 } as const;
/** 접힌 상자(화면 px): 접기 표시 왼쪽 끝에서 글자까지, 양옆 여백 */
export const FOLDED_PX = { textFrom: 17, pad: 10 } as const;

export interface GroupTitleLayout {
  /** 글자 크기(월드) */
  readonly size: number;
  /** 글자 왼쪽과 세로 가운데(상자 왼쪽 위에서) */
  readonly left: number;
  readonly centerY: number;
  /** 글자가 쓸 수 있는 너비 */
  readonly room: number;
  /** 접기 표시 가운데와 크기 비율(1 = 10×10) */
  readonly chevronX: number;
  readonly scale: number;
  /** 제목을 그리는 자리(상자 왼쪽 위에서): 펼친 그룹의 탭, 접힌 그룹의 상자 */
  readonly plate: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

/**
 * 상자 너비 width(월드), 제목 너비 label(월드 FOLDED.text px로 잰 값)인 그룹의 제목 자리. unit = 화면 1px의 월드 크기. 그리지 않으면 null
 */
export function groupTitleLayout(
  unit: number,
  width: number,
  label: number,
  collapsed: boolean,
): GroupTitleLayout | null {
  const size = TITLE_PX * unit;
  const text = (label * size) / FOLDED.text;
  if (collapsed) {
    const content = FOLDED_PX.textFrom * unit + text;
    const w = Math.max(width, content + 2 * FOLDED_PX.pad * unit);
    const h = Math.max(2 * FOLDED.center, TAB_PX.height * unit);
    const start = (width - content) / 2;
    return {
      size,
      left: start + FOLDED_PX.textFrom * unit,
      centerY: FOLDED.center,
      // 글자 폭을 잰 값과 그린 값의 작은 차이로 끝이 잘리지 않게 조금 남긴다
      room: text + 4 * unit,
      chevronX: start + 5 * unit,
      scale: unit,
      plate: { x: (width - w) / 2, y: FOLDED.center - h / 2, w, h },
    };
  }
  if (width < TAB_MIN_WIDTH_PX * unit) return null;
  const h = TAB_PX.height * unit;
  const sides = (TAB_PX.textLeft + TAB_PX.right) * unit;
  return {
    size,
    left: TAB_PX.textLeft * unit,
    centerY: -h / 2,
    room: width - sides,
    chevronX: (TAB_PX.chevron + 5) * unit,
    scale: unit,
    plate: { x: 0, y: -h, w: Math.min(sides + text, width), h },
  };
}
