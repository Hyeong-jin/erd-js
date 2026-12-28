// 선 끝 대상 테이블의 그린 외곽 (SPEC-CANVAS-001 design.md §3, M6).
// 테이블 폭은 글자 배치로 정해져 모델에 없으므로 렌더링 데이터에서 읽는다. 접힌 그룹의 숨은 소속은 그 그룹 제목 상자에 붙는다.
// 장면(선 그리기), 명령 연쇄(자유 끝으로 바꿀 때의 점), 누르기 판정이 같은 값을 쓴다.
import type { TargetBox, TargetBoxOf } from './canvas-geometry.js';
import { HIDDEN_BIT } from './render-data/field.js';
import type { RenderData } from './render-data/index.js';

/**
 * 렌더 데이터 기준 선 끝 대상 외곽: 지금 탭에 보이는 메모·도형(모델 상자, over가 있으면 그 값 먼저)과 그린 테이블.
 * 누르기 판정·초점 사각형·명령 연쇄가 쓴다(장면이 없는 때도 같은 값)
 */
export function lineTargetBoxes(
  data: RenderData,
  over?: (id: string) => TargetBox | null | undefined,
): TargetBoxOf {
  const area = data.view.subjectAreaId;
  return (id) => {
    const shown = over?.(id);
    if (shown) return shown;
    const o = data.schema.canvasObjects?.find((c) => c.id === id);
    if (o) {
      if ((o.area ?? null) !== area || (o.kind !== 'note' && o.kind !== 'shape')) return null;
      const shape = o.kind === 'shape' ? (o.shape ?? 'rect') : 'rect';
      return { x: o.x, y: o.y, w: o.w, h: o.h ?? 0, shape };
    }
    return tableTargetBox(data, id);
  };
}

/** 지금 그린 테이블 외곽. 그리지 않은(없거나 숨은) 테이블이면 null */
export function tableTargetBox(data: RenderData, id: string): TargetBox | null {
  const group = data.collapsedGroupOf(id);
  if (group !== null) {
    const g = data.groups.indexOf(group);
    if (g < 0) return null;
    const r = data.groups.rect(g);
    return { x: r.x, y: r.y, w: r.w, h: r.h, shape: 'rect' };
  }
  const i = data.tables.indexOf(id);
  if (i < 0 || ((data.tables.flags.array[i] as number) & HIDDEN_BIT) !== 0) return null;
  const r = data.tables.rect(i);
  return { x: r.x, y: r.y, w: r.w, h: r.h, shape: 'rect' };
}
