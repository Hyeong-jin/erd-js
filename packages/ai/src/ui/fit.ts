// AI가 그린 결과를 화면에 맞추기. VS Code 웹뷰와 웹(@erd-js/ai/web)이 함께 쓴다.
import type { AiState } from '../types.ts';
import { AI_PANEL_WIDTH, type AiPanel } from './index.ts';

/** 화면 맞춤에 쓰는 편집기의 부분(ErdEditor가 그대로 맞는다) */
export interface FitEditor {
  fitAll(): void;
  getViewInsets(): { readonly left: number };
  setViewInsets(insets: { readonly left: number }): void;
}

export interface FitOptions {
  readonly panel: Pick<AiPanel, 'isOpen' | 'inside'>;
  readonly editor: () => FitEditor | null;
  /** 캔버스의 폭(px) */
  readonly width: () => number;
}

/** 전체 보기. 명령창이 열려 있고 자리가 넉넉하면 창 오른쪽의 남은 자리에 맞춘다 */
function fitBeside({ panel, editor: find, width }: FitOptions): void {
  const editor = find();
  if (!editor) return;
  const covered = AI_PANEL_WIDTH + 16;
  // 오른쪽 날개 안의 명령창은 내장 UI가 알린 여백으로 이미 피한다
  if (!panel.isOpen || panel.inside || width() < covered * 2.5) {
    editor.fitAll();
    return;
  }
  const { left } = editor.getViewInsets();
  editor.setViewInsets({ left: Math.max(left, covered) });
  editor.fitAll();
  editor.setViewInsets({ left });
}

/**
 * 상태를 받을 때마다 부를 함수를 만든다. 진행을 본 요청이 끝나고 새로 그린 것이 있으면 한 번 화면을 맞춘다
 * (다시 연 대화의 옛 결과로는 화면을 옮기지 않는다). 문서가 바뀐 뒤에 불러야 한다
 */
export function createResultFit(options: FitOptions): (state: AiState) => void {
  let watched = 0;
  return (state) => {
    const turn = state.turns.at(-1);
    if (!turn) return;
    if (turn.status !== 'done') {
      watched = turn.id;
      return;
    }
    if (turn.id !== watched) return;
    watched = 0;
    if (turn.changes.some((change) => change.kind === 'added')) fitBeside(options);
  };
}
