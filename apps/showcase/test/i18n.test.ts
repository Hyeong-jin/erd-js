import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  LANGS,
  STORAGE_KEY,
  createI18n,
  detectLanguage,
  isLang,
  loadMessages,
  readStoredLang,
  translate,
  writeStoredLang,
  fill,
  type Lang,
  type LangStore,
  type Messages,
} from '../src/i18n/i18n';
import en from '../src/i18n/en.json';
import ko from '../src/i18n/ko.json';

/** 파일 그대로의 문구(시험만 정적으로 읽는다. 사이트는 언어별로 늦게 불러온다) */
const MESSAGES: Readonly<Record<Lang, Readonly<Record<string, string>>>> = { en, ko };

const memoryStore = (
  initial: Record<string, string> = {},
): LangStore & {
  data: Record<string, string>;
} => {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
};

const throwingStore: LangStore = {
  getItem: () => {
    throw new Error('SecurityError');
  },
  setItem: () => {
    throw new Error('QuotaExceededError');
  },
};

describe('locale files (AC-SITE-002)', () => {
  it('English and Korean define exactly the same keys', () => {
    expect(Object.keys(MESSAGES.ko).sort()).toEqual(Object.keys(MESSAGES.en).sort());
  });

  it('no message is empty in either language', () => {
    for (const lang of LANGS) {
      for (const [key, value] of Object.entries(MESSAGES[lang])) {
        expect(value.trim(), `${lang}:${key}`).not.toBe('');
      }
    }
  });

  // M4 F-13: 화면 글의 따옴표는 굽은 따옴표(“ ”)로 맞춘다. `코드` 안(조각·예시 글)은 그대로 둔다
  it('Korean interface text uses curly quotes outside code spans', () => {
    const straight = Object.entries(MESSAGES.ko)
      .filter(([, value]) => value.replace(/`[^`]*`/g, '').includes('"'))
      .map(([key]) => key);
    expect(straight).toEqual([]);
  });
});

describe('translate', () => {
  it('looks a key up in the chosen language', () => {
    expect(translate('en', 'nav.menu')).toBe('Menu');
    expect(translate('ko', 'nav.menu')).toBe('메뉴');
  });
});

describe('detectLanguage', () => {
  it('picks Korean for any ko* browser language', () => {
    expect(detectLanguage('ko')).toBe('ko');
    expect(detectLanguage('ko-KR')).toBe('ko');
    expect(detectLanguage('KO-kr')).toBe('ko');
  });

  it('falls back to English otherwise', () => {
    expect(detectLanguage('en-US')).toBe('en');
    expect(detectLanguage('ja')).toBe('en');
    expect(detectLanguage('')).toBe('en');
    expect(detectLanguage(undefined)).toBe('en');
  });
});

describe('isLang', () => {
  it('accepts only supported language codes', () => {
    expect(isLang('en')).toBe(true);
    expect(isLang('ko')).toBe(true);
    expect(isLang('ja')).toBe(false);
    expect(isLang(null)).toBe(false);
  });
});

describe('persistence', () => {
  it('reads back a stored language', () => {
    expect(readStoredLang(memoryStore({ [STORAGE_KEY]: 'ko' }))).toBe('ko');
  });

  it('ignores a missing store, a missing value, or an unknown value', () => {
    expect(readStoredLang(null)).toBeNull();
    expect(readStoredLang(memoryStore())).toBeNull();
    expect(readStoredLang(memoryStore({ [STORAGE_KEY]: 'fr' }))).toBeNull();
  });

  it('survives a store that throws (private mode, blocked storage)', () => {
    expect(readStoredLang(throwingStore)).toBeNull();
    expect(() => writeStoredLang(throwingStore, 'ko')).not.toThrow();
    expect(() => writeStoredLang(null, 'ko')).not.toThrow();
  });

  it('writes the language under the storage key', () => {
    const store = memoryStore();
    writeStoredLang(store, 'ko');
    expect(store.data[STORAGE_KEY]).toBe('ko');
  });
});

describe('createI18n', () => {
  it('prefers a stored choice over the browser language', async () => {
    const i18n = await createI18n({
      store: memoryStore({ [STORAGE_KEY]: 'en' }),
      navigatorLanguage: 'ko-KR',
    });
    expect(i18n.lang).toBe('en');
  });

  it('uses the browser language when nothing is stored', async () => {
    const i18n = await createI18n({ store: memoryStore(), navigatorLanguage: 'ko-KR' });
    expect(i18n.lang).toBe('ko');
    expect(i18n.t('nav.menu')).toBe('메뉴');
  });

  it('defaults to English when storage is unusable and the browser language is unknown', async () => {
    const i18n = await createI18n({ store: throwingStore, navigatorLanguage: undefined });
    expect(i18n.lang).toBe('en');
  });

  it('setLang switches the language, persists it, and notifies subscribers once', async () => {
    const store = memoryStore();
    const i18n = await createI18n({ store, navigatorLanguage: 'en-US' });
    const listener = vi.fn();
    i18n.subscribe(listener);
    await i18n.setLang('ko');
    expect(i18n.lang).toBe('ko');
    expect(i18n.t('nav.menu')).toBe('메뉴');
    expect(store.data[STORAGE_KEY]).toBe('ko');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith('ko');
    await i18n.setLang('ko');
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('unsubscribe stops notifications', async () => {
    const i18n = await createI18n({ store: null, navigatorLanguage: 'en' });
    const listener = vi.fn();
    const unsubscribe = i18n.subscribe(listener);
    unsubscribe();
    await i18n.setLang('ko');
    expect(listener).not.toHaveBeenCalled();
  });
});

// design.md §9 개정 L1(M4 F-07): 두 언어 문구를 첫 청크에 넣지 않고 언어마다 따로 불러온다
describe('messages load per language (SPEC-SITE-003 M4 F-07)', () => {
  /** 부를 때마다 언어를 적고, 손으로 끝내는 불러오기 대역 */
  const controlledLoader = () => {
    const calls: Lang[] = [];
    const waiting = new Map<Lang, { resolve: () => void; reject: (e: Error) => void }>();
    const load = (lang: Lang): Promise<Messages> => {
      calls.push(lang);
      return new Promise((resolve, reject) => {
        waiting.set(lang, {
          resolve: () => resolve(MESSAGES[lang] as Messages),
          reject,
        });
      });
    };
    return { calls, load, waiting };
  };

  it('the i18n module imports no locale file statically; each loads with a dynamic import', () => {
    const source = readFileSync('src/i18n/i18n.ts', 'utf8');
    expect(source).not.toMatch(/^import\s+(?!type\b)[^;]*from\s+'\.\/(en|ko)\.json'/m);
    expect(source).toContain("import('./en.json')");
    expect(source).toContain("import('./ko.json')");
  });

  it('a fresh module knows no messages until the language is loaded, then loads it once', async () => {
    vi.resetModules();
    const fresh = await import('../src/i18n/i18n');
    expect(() => fresh.translate('ko', 'nav.menu')).toThrow(/not loaded/);
    const first = fresh.loadMessages('ko');
    expect(fresh.loadMessages('ko')).toBe(first);
    await first;
    expect(fresh.translate('ko', 'nav.menu')).toBe('메뉴');
    expect(() => fresh.translate('en', 'nav.menu')).toThrow(/not loaded/);
  });

  it('createI18n resolves only after the first language arrives (no raw keys on the first render)', async () => {
    vi.resetModules();
    const fresh = await import('../src/i18n/i18n');
    const loader = controlledLoader();
    let ready = false;
    const pending = fresh
      .createI18n({ store: memoryStore(), navigatorLanguage: 'ko', load: loader.load })
      .then((i18n) => {
        ready = true;
        return i18n;
      });
    await Promise.resolve();
    expect(loader.calls).toEqual(['ko']);
    expect(ready).toBe(false);
    loader.waiting.get('ko')?.resolve();
    const i18n = await pending;
    expect(i18n.t('nav.menu')).toBe('메뉴');
  });

  it('switching waits for the other language, and only the last choice wins', async () => {
    vi.resetModules();
    const fresh = await import('../src/i18n/i18n');
    const loader = controlledLoader();
    const store = memoryStore({ [STORAGE_KEY]: 'en' });
    const start = fresh.createI18n({ store, navigatorLanguage: 'en', load: loader.load });
    loader.waiting.get('en')?.resolve();
    const i18n = await start;
    const listener = vi.fn();
    i18n.subscribe(listener);
    const toKo = i18n.setLang('ko');
    // 한국어 파일이 오기 전에는 영어 그대로
    expect(i18n.lang).toBe('en');
    // 오기 전에 다시 영어를 고르면 늦게 온 한국어는 버린다
    const back = i18n.setLang('en');
    loader.waiting.get('ko')?.resolve();
    await Promise.all([toKo, back]);
    expect(i18n.lang).toBe('en');
    expect(listener).not.toHaveBeenCalled();
    expect(store.data[STORAGE_KEY]).toBe('en');
  });

  it('a failed load keeps the current language and can be retried', async () => {
    vi.resetModules();
    const fresh = await import('../src/i18n/i18n');
    const loader = controlledLoader();
    const start = fresh.createI18n({ store: null, navigatorLanguage: 'en', load: loader.load });
    loader.waiting.get('en')?.resolve();
    const i18n = await start;
    const failed = i18n.setLang('ko');
    loader.waiting.get('ko')?.reject(new Error('chunk failed'));
    await expect(failed).rejects.toThrow('chunk failed');
    expect(i18n.lang).toBe('en');
    const retry = i18n.setLang('ko');
    loader.waiting.get('ko')?.resolve();
    await retry;
    expect(loader.calls).toEqual(['en', 'ko', 'ko']);
    expect(i18n.lang).toBe('ko');
  });

  it('the shared loader reads both real locale files', async () => {
    for (const lang of LANGS) {
      expect((await loadMessages(lang))['nav.menu']).toBe(MESSAGES[lang]['nav.menu']);
    }
  });
});

describe('fill', () => {
  it('replaces each {name} placeholder with its value', () => {
    expect(fill('Added {name} to {table}.', { name: 'memo_1', table: 'orders' })).toBe(
      'Added memo_1 to orders.',
    );
  });

  it('keeps placeholders that have no value and accepts numbers', () => {
    expect(fill('{n} selected, {missing}', { n: 2 })).toBe('2 selected, {missing}');
  });
});
