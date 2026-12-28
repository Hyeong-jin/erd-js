// 마크다운 미리보기 이미지 저장소 어댑터 (SPEC-MDVIEW-001 REQ-MDV-019, design.md §7.6, 스파이크 S4).
// @erd-js/markdown의 ErdImageStore를 만든다: 최근 이미지를 메모리 층에 두고(갱신마다 다시 렌더하므로 효과의 대부분), 백엔드
// (미리보기의 IndexedDB, src/preview/idb.ts)에 `erd-js:` 접두사 키로 남긴다. 미리보기 origin은 모든 마크다운 미리보기와 다른 확장의
// 미리보기 스크립트가 함께 쓰므로 접두사를 둔다. 백엔드가 열리지 않거나 한 번이라도 실패하면 그 뒤로는 메모리 층만 쓴다.
// S4(2026-11-18): IndexedDB는 닫았다 다시 열기·창 다시 불러오기·정상 종료 뒤에는 남지만 강제 종료 뒤 origin이 바뀌어 사라질 수 있다.
// 그래서 사라질 수 있는 캐시로 다룬다. 이 모듈은 판단만 하고 IndexedDB를 직접 부르지 않는다. vscode를 import하지 않는다.
import type { ErdImageStore } from '@erd-js/markdown';

/** 백엔드 키 접두사 */
export const IMAGE_KEY_PREFIX = 'erd-js:';
/** 메모리 층에 두는 최근 이미지 수 */
export const MEMORY_LIMIT = 64;
/** 백엔드에 두는 항목 상한. 넘으면 가장 오래 쓰지 않은 것부터 지운다 */
export const ENTRY_LIMIT = 200;

/** 영구 저장 백엔드(IndexedDB 접착). 모든 함수는 실패하면 거부한다 */
export interface ImageBackend {
  get(key: string): Promise<Blob | null>;
  /** 이미지와 마지막으로 쓴 시각을 쓴다(같은 키면 바꾼다) */
  put(key: string, image: Blob, usedAt: number): Promise<void>;
  /** 모든 키를 마지막으로 쓴 시각이 이른 것부터 */
  keysByAge(): Promise<readonly string[]>;
  remove(keys: readonly string[]): Promise<void>;
}

export interface ImageStoreOptions {
  /** 백엔드(여는 중이면 Promise). null이거나 거부하면 메모리 층만 쓴다 */
  readonly backend: ImageBackend | Promise<ImageBackend | null> | null;
  /** 시각(ms). 기본 Date.now */
  readonly now?: () => number;
}

export function createImageStore(options: ImageStoreOptions): ErdImageStore {
  const now = options.now ?? (() => Date.now());
  const memory = new Map<string, Blob>();
  let backend: Promise<ImageBackend | null> = Promise.resolve(options.backend).catch(() => null);

  const remember = (key: string, image: Blob): void => {
    memory.delete(key);
    memory.set(key, image);
    if (memory.size > MEMORY_LIMIT) memory.delete(memory.keys().next().value as string);
  };
  /** 백엔드 작업을 하고, 실패하면 백엔드를 끈다 */
  const withBackend = async <T>(work: (b: ImageBackend) => Promise<T>): Promise<T | null> => {
    const b = await backend;
    if (b === null) return null;
    try {
      return await work(b);
    } catch {
      backend = Promise.resolve(null);
      return null;
    }
  };
  const trim = async (b: ImageBackend): Promise<void> => {
    const keys = (await b.keysByAge()).filter((k) => k.startsWith(IMAGE_KEY_PREFIX));
    if (keys.length > ENTRY_LIMIT) await b.remove(keys.slice(0, keys.length - ENTRY_LIMIT));
  };

  return {
    async get(key) {
      const cached = memory.get(key);
      if (cached !== undefined) {
        remember(key, cached);
        return cached;
      }
      const stored = await withBackend(async (b) => {
        const image = await b.get(IMAGE_KEY_PREFIX + key);
        if (image !== null) await b.put(IMAGE_KEY_PREFIX + key, image, now());
        return image;
      });
      if (stored === null) return null;
      remember(key, stored);
      return stored;
    },
    async set(key, image) {
      remember(key, image);
      await withBackend(async (b) => {
        await b.put(IMAGE_KEY_PREFIX + key, image, now());
        await trim(b);
      });
    },
  };
}
