// 페이지 마운트·정리 순서를 지키는 자리 (page.ts 계약의 실행 쪽).
import type { PageCleanup, PageContext, PageLoader, PageModule } from './page';

export interface PageHost {
  /** 페이지를 불러와 마운트한다. 불러오는 사이 다른 show가 시작되면 이 결과는 버린다. */
  show(load: PageLoader): Promise<void>;
  /** 지금 페이지를 정리하고 새 컨텍스트로 다시 마운트한다(언어 변경) */
  remount(): void;
  /** 지금 페이지를 정리하고 이후 호출을 모두 무시한다 */
  dispose(): void;
}

// @MX:ANCHOR: [AUTO] 모든 데모 페이지의 정리(엔진 destroy) 호출이 이 한 곳을 지난다
// @MX:REASON: 이전 페이지 정리를 건너뛰면 WebGL2 컨텍스트가 새어 브라우저 한도(8~16개)를 넘는다(plan.md §B·§G)
export function createPageHost(container: HTMLElement, getContext: () => PageContext): PageHost {
  let current: PageModule | null = null;
  let cleanup: PageCleanup | null = null;
  let generation = 0;
  let disposed = false;

  const unmount = (): void => {
    const previous = cleanup;
    cleanup = null;
    try {
      previous?.();
    } catch (error) {
      // 한 페이지의 정리 실패가 사이트 이동을 막지 않게 한다
      console.error(error);
    }
    container.replaceChildren();
  };

  const mount = (page: PageModule): void => {
    unmount();
    current = page;
    cleanup = page.mount(container, getContext());
  };

  return {
    async show(load) {
      if (disposed) return;
      const token = ++generation;
      const page = await load();
      if (disposed || token !== generation) return;
      mount(page);
    },
    remount() {
      if (disposed || !current) return;
      mount(current);
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unmount();
      current = null;
    },
  };
}
