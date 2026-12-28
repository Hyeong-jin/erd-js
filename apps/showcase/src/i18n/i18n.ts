// 다국어(영어·한국어) 키 조회와 언어 선택 (SPEC-SITE-001 REQ-SITE-002). i18n 라이브러리 없이 JSON 키 조회만 한다(plan.md §G).
// 문구 파일은 언어마다 따로 불러온다(SPEC-SITE-003 design.md §9 개정 L1, M4 F-07): 첫 청크에는 두 언어 문구가 없고 지금 언어 파일만 받는다.
// 영어 파일은 형만 가져온다(키 기준). 실제 문구는 아래 LOADERS의 동적 import로만 들어온다
import type en from './en.json';

export type Lang = 'en' | 'ko';
export const LANGS: readonly Lang[] = ['en', 'ko'];

/** 영어 파일의 키가 기준이다. 한국어 파일에 키가 빠지면 아래 LOADERS의 반환형에서 타입 오류가 난다. */
export type MessageKey = keyof typeof en;
export type Messages = Readonly<Record<MessageKey, string>>;
export type Translate = (key: MessageKey) => string;

/** 한 언어의 문구 파일을 불러온다. 시험은 끝을 손으로 정하는 대역을 넘긴다 */
export type MessageLoader = (lang: Lang) => Promise<Messages>;

/** 언어별 청크. Vite가 JSON 동적 import마다 청크를 따로 만든다 */
const LOADERS: Readonly<Record<Lang, () => Promise<Messages>>> = {
  en: () => import('./en.json').then((m): Messages => m.default),
  ko: () => import('./ko.json').then((m): Messages => m.default),
};
const importMessages: MessageLoader = (lang) => LOADERS[lang]();

/** 불러온 문구와 불러오는 중인 약속 */
const loaded = new Map<Lang, Messages>();
const pending = new Map<Lang, Promise<Messages>>();

/**
 * 한 언어의 문구를 한 번만 불러온다(같은 언어를 다시 부르면 같은 약속). 실패하면 기억을 비워 다음 호출이 다시 시도한다
 * (배포 직후 옛 청크·끊긴 회선)
 */
export function loadMessages(lang: Lang, load: MessageLoader = importMessages): Promise<Messages> {
  const ready = loaded.get(lang);
  if (ready) return Promise.resolve(ready);
  let promise = pending.get(lang);
  if (!promise) {
    promise = load(lang).then(
      (messages) => {
        loaded.set(lang, messages);
        pending.delete(lang);
        return messages;
      },
      (error: unknown) => {
        pending.delete(lang);
        throw error;
      },
    );
    pending.set(lang, promise);
  }
  return promise;
}

/** 사용자가 고른 언어를 저장하는 localStorage 키 */
export const STORAGE_KEY = 'erd-js-showcase:lang';

/** localStorage 가운데 이 모듈이 쓰는 부분. 시험은 메모리 구현을 넘긴다. */
export interface LangStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'ko';
}

/** 브라우저 언어(navigator.language)가 ko로 시작하면 한국어, 그 밖에는 영어 */
export function detectLanguage(tag: string | null | undefined): Lang {
  return tag?.toLowerCase().startsWith('ko') ? 'ko' : 'en';
}

// 저장소 접근은 사생활 보호 모드·차단된 사이트 데이터에서 예외를 던질 수 있다. 그때는 저장 없이 동작한다.
export function readStoredLang(store: LangStore | null): Lang | null {
  try {
    const value = store?.getItem(STORAGE_KEY);
    return isLang(value) ? value : null;
  } catch {
    return null;
  }
}

export function writeStoredLang(store: LangStore | null, lang: Lang): void {
  try {
    store?.setItem(STORAGE_KEY, lang);
  } catch {
    // 저장하지 못해도 이번 방문 동안은 고른 언어로 보인다
  }
}

/** 불러온 언어에서 키를 찾는다. 아직 불러오지 않은 언어면 문구 키를 그대로 보이지 않도록 예외를 던진다 */
export function translate(lang: Lang, key: MessageKey): string {
  const messages = loaded.get(lang);
  if (!messages) throw new Error(`messages for "${lang}" are not loaded`);
  return messages[key];
}

/** 문구 안의 {이름} 자리를 값으로 바꾼다. 값이 없는 자리는 그대로 둔다 */
export function fill(text: string, values: Readonly<Record<string, string | number>>): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in values ? String(values[name]) : match,
  );
}

export interface I18n {
  readonly lang: Lang;
  readonly t: Translate;
  /**
   * 그 언어 문구를 불러온 뒤 언어를 바꾸고 저장한다. 실제로 바뀐 경우에만 구독자에게 알린다.
   * 불러오는 사이 다른 언어를 고르면 마지막 선택만 적용한다. 불러오기에 실패하면 지금 언어 그대로 거부한다
   */
  setLang(lang: Lang): Promise<void>;
  subscribe(listener: (lang: Lang) => void): () => void;
}

export interface I18nOptions {
  readonly store: LangStore | null;
  readonly navigatorLanguage: string | undefined;
  /** 시험 고리: 문구 불러오기 대역. 배포 코드는 넘기지 않는다(언어별 동적 import) */
  readonly load?: MessageLoader;
}

/** 첫 언어: 저장된 선택 → 브라우저 언어 → 영어. 그 언어 문구가 온 뒤에 돌려준다(첫 화면에 문구 키가 보이지 않게) */
export async function createI18n({ store, navigatorLanguage, load }: I18nOptions): Promise<I18n> {
  let lang: Lang = readStoredLang(store) ?? detectLanguage(navigatorLanguage);
  await loadMessages(lang, load);
  /** 마지막으로 고른 언어. 앞 선택의 불러오기가 늦게 끝나도 이 값만 적용한다 */
  let wanted: Lang = lang;
  const listeners = new Set<(lang: Lang) => void>();
  return {
    get lang() {
      return lang;
    },
    t: (key) => translate(lang, key),
    async setLang(next) {
      wanted = next;
      await loadMessages(next, load);
      if (wanted !== next || next === lang) return;
      lang = next;
      writeStoredLang(store, next);
      for (const listener of listeners) listener(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
