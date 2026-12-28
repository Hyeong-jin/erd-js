// 페이지 모듈 계약 (SPEC-SITE-001 plan.md §D·§G). M2 이후의 모든 데모 페이지가 이 계약을 따른다.
import type { Lang, Translate } from './i18n/i18n';

/** 페이지가 마운트될 때 받는 값. 언어가 바뀌면 새 값으로 다시 마운트된다(page-host.ts remount). */
export interface PageContext {
  readonly lang: Lang;
  readonly t: Translate;
  /** 사이트 안 다른 페이지로 이동한다(history 항목을 쌓는다) */
  readonly navigate: (path: string) => void;
}

/**
 * 페이지가 만든 모든 것을 되돌리는 함수. createErd 인스턴스의 destroy(), React root의 unmount(),
 * 창·문서에 단 이벤트 리스너 제거, 타이머 정리를 여기서 한다. 브라우저의 WebGL2 컨텍스트 수 한도(8~16개)를
 * 넘지 않으려면 엔진 인스턴스를 반드시 여기서 파괴해야 한다.
 */
export type PageCleanup = () => void;

/**
 * 각 페이지 파일(src/pages/*.ts)이 default로 내보내는 모듈.
 * - mount는 container(비어 있는 main 요소)에 내용을 붙이고 정리 함수를 돌려준다.
 * - 라우터는 다음 페이지를 마운트하기 전에 항상 이전 페이지의 정리 함수를 부르고 container를 비운다.
 * - 언어가 바뀌면 같은 페이지를 정리한 뒤 새 PageContext로 다시 마운트한다. 페이지는 언어 변경을 직접 구독하지 않는다.
 * - mount는 동기 함수다. 무거운 데모를 늦게 불러오는 페이지는 정리 함수가 불린 뒤 도착한 결과를 버려야 한다.
 */
export interface PageModule {
  mount(container: HTMLElement, ctx: PageContext): PageCleanup;
}

/** 페이지 파일의 동적 import. 페이지마다 따로 청크로 나뉜다. */
export type PageLoader = () => Promise<PageModule>;
