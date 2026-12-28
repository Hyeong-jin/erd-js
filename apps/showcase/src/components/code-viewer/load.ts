// CM6 묶음과 언어를 한 번만 불러오는 캐시 (SPEC-SITE-003 REQ-DOC-007, design.md §3.1). 형만 정적으로 가져온다.
// @MX:WARN: [AUTO] CM6을 정적으로 가져오는 줄이 이 파일·index.ts·languages.ts에 하나라도 생기면 CM6이 모든 페이지의 첫 청크로 샌다.
// @MX:REASON: REQ-DOC-007 — CM6은 import('./cm')와 언어별 동적 import로만 들어온다. 결과를 버림 표시 없이 붙이면 정리 뒤 편집기가 생긴다(index.ts가 버림을 맡음).
import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { LANGUAGE_LOADERS, type LanguageName } from './languages';

export type CmModule = typeof import('./cm');

/** 뷰어 하나를 올릴 때 필요한 것: CM6 묶음과 (plain이 아니면) 그 언어 지원 */
export interface ViewerModules {
  readonly cm: CmModule;
  readonly language: Extension | null;
}

export type ViewerLoader = (language: LanguageName) => Promise<ViewerModules>;

let core: Promise<CmModule> | null = null;
const languages = new Map<LanguageName, Promise<Extension>>();

/** 첫 호출 때 한 번 import('./cm'). 실패하면 캐시를 비워 다음 페이지에서 다시 시도한다 */
export const loadCore = (): Promise<CmModule> => {
  if (!core) {
    core = import('./cm');
    core.catch(() => {
      core = null;
    });
  }
  return core;
};

/** 언어 지원을 한 번만 만든다. 실패하면 캐시를 비운다 */
export const loadLanguage = (name: Exclude<LanguageName, 'plain'>): Promise<Extension> => {
  let pending = languages.get(name);
  if (!pending) {
    pending = LANGUAGE_LOADERS[name]();
    languages.set(name, pending);
    pending.catch(() => languages.delete(name));
  }
  return pending;
};

export const defaultLoader: ViewerLoader = async (name) => {
  const [cm, language] = await Promise.all([
    loadCore(),
    name === 'plain' ? null : loadLanguage(name),
  ]);
  return { cm, language };
};

let current: ViewerLoader = defaultLoader;

export const loadViewer: ViewerLoader = (language) => current(language);

/** 시험 고리: 불러오기를 멈추거나 실패시키거나 바로 끝낸다. null이면 기본으로 돌아간다. 배포 코드는 부르지 않는다 */
export function setLoaderForTests(loader: ViewerLoader | null): void {
  current = loader ?? defaultLoader;
}

const views = new WeakMap<object, () => EditorView | null>();

/** index.ts가 뷰어마다 등록한다(EditorView를 뷰어 밖에 내놓지 않으려고 입구에는 두지 않는다) */
export function registerViewForTests(viewer: object, read: () => EditorView | null): void {
  views.set(viewer, read);
}

/** 시험 고리: 뷰어 안의 EditorView(올리기 전·정리 뒤 null). 배포 코드는 부르지 않는다(design.md §2.2 N23) */
export function viewForTests(viewer: object): EditorView | null {
  return views.get(viewer)?.() ?? null;
}
