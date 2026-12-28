// 시험용 뷰어 불러오기(acceptance.md 공통 조건): 즉시(진짜 CM6 모듈), 멈춤(풀어 줄 때까지 기다림), 실패.
import type { MountedView } from '../src/components/code-viewer/cm';
import {
  defaultLoader,
  setLoaderForTests,
  type ViewerLoader,
} from '../src/components/code-viewer/load';

/** 시험 불러오기로 올라간 뒤 아직 정리되지 않은 편집기 */
const live = new Set<MountedView>();

// 정리되지 않은 편집기는 시험이 끝난 뒤에도 CM6 타이머(초점 바뀜 10ms, 재기·구문 분석 차례)를 남긴다.
// 그 타이머가 시험 파일의 happy-dom 창이 닫힌 뒤 울리면 "requestAnimationFrame is not a function",
// "document is not defined" 같은 잡히지 않은 오류가 엉뚱한 파일 이름으로 난다. 그래서 올린 편집기를 모두 적어 둔다.
const tracking: ViewerLoader = async (language) => {
  const modules = await defaultLoader(language);
  const { cm } = modules;
  return {
    ...modules,
    cm: {
      ...cm,
      createView(spec) {
        const mounted = cm.createView(spec);
        const tracked: MountedView = {
          ...mounted,
          destroy() {
            live.delete(tracked);
            mounted.destroy();
          },
        };
        live.add(tracked);
        return tracked;
      },
    },
  };
};

/** 즉시: 진짜 CM6 모듈과 언어를 돌려준다 */
export const useImmediateLoader = (): void => setLoaderForTests(tracking);

/** 실패: 불러오기가 늘 거절된다 */
export const useFailingLoader = (): void =>
  setLoaderForTests(() => Promise.reject(new Error('chunk load failed (test)')));

/** 멈춤: release()를 부를 때까지 끝나지 않는다. 그 뒤에는 진짜 모듈을 돌려준다 */
export const useStoppedLoader = (): { release: () => void; calls: () => number } => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let count = 0;
  const loader: ViewerLoader = async (language) => {
    count += 1;
    await gate;
    return tracking(language);
  };
  setLoaderForTests(loader);
  return { release, calls: () => count };
};

/**
 * 몇 번의 작업 차례를 흘려 보낸다. "아무 일도 일어나지 않음"을 볼 때만 쓴다.
 * 무엇이 나타나기를 기다릴 때는 vi.waitFor를 쓴다: 진짜 CM6 동적 import는 부하에 따라 걸리는 차례 수가 달라 정해진 횟수로는 모자랄 수 있다.
 */
export const settle = async (rounds = 20): Promise<void> => {
  for (let i = 0; i < rounds; i++) await new Promise<void>((resolve) => setTimeout(resolve, 0));
};

/** 기본 불러오기로 되돌리고, 시험이 정리하지 않은 편집기를 모두 정리한다(afterEach에서 부른다) */
export const resetLoader = (): void => {
  setLoaderForTests(null);
  for (const mounted of [...live]) mounted.destroy();
};
