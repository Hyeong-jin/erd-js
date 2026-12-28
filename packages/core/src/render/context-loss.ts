// 컨텍스트 손실·복원 이벤트 연결 (SPEC-ENGINE-001 T-058, design.md §8, REQ-ENG-011·025).
// webglcontextlost에서 preventDefault()로 복원을 요청하고 onLost를, webglcontextrestored에서 onRestored를 부른다.
// GPU 리소스를 다시 만드는 일은 부르는 쪽(create-erd.ts)이 한다: 렌더러를 새로 만들어 CPU 쪽 데이터 전체를 다시 올린다.
// detach()는 두 이벤트 연결을 끊는다. 끊은 뒤의 손실 이벤트는 기본 동작을 막지 않으므로 브라우저가 복원을 시도하지 않는다(release).
// 모듈 최상위에는 함수 정의만 둔다(REQ-ENG-024).

export interface ContextLossHandlers {
  /** 손실 이벤트에서 preventDefault() 직후에 부른다 */
  onLost(): void;
  /** 복원 이벤트에서 부른다 */
  onRestored(): void;
}

export interface ContextLossWatch {
  /** 손실 이벤트를 받고 아직 복원 이벤트를 받지 않았는가 */
  readonly lost: boolean;
  /** 연결을 끊는다(여러 번 불러도 된다) */
  detach(): void;
}

export function watchContextLoss(
  canvas: HTMLCanvasElement,
  handlers: ContextLossHandlers,
): ContextLossWatch {
  let lost = false;
  let attached = true;
  const onLost = (event: Event): void => {
    // 기본 동작을 막아야 브라우저가 복원 이벤트를 보낸다(복원 요청)
    event.preventDefault();
    lost = true;
    handlers.onLost();
  };
  const onRestored = (): void => {
    lost = false;
    handlers.onRestored();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  return {
    get lost() {
      return lost;
    },
    detach() {
      if (!attached) return;
      attached = false;
      canvas.removeEventListener('webglcontextlost', onLost);
      canvas.removeEventListener('webglcontextrestored', onRestored);
    },
  };
}
