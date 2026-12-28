// 마크다운 미리보기 이미지 저장소의 IndexedDB 백엔드 (SPEC-MDVIEW-001 REQ-MDV-019, design.md §7.6, 스파이크 S4). 접착 모듈이다:
// 판단(메모리 층, 접두사, 항목 상한, 실패 시 메모리만)은 src/logic/image-store.ts가 하고 여기는 IndexedDB 호출만 잇는다.
// 데이터베이스 erd-js-preview, 저장소 images(키 = `erd-js:<캐시 키>`, 값 { blob, usedAt }), usedAt 색인으로 오래된 순 키를 읽는다.
// 미리보기 origin은 다른 미리보기 스크립트와 함께 쓰므로 읽은 값은 모양을 확인하고, 모르는 값은 "없음"으로 본다.
import type { ImageBackend } from '../logic/image-store';

const DB_NAME = 'erd-js-preview';
const STORE = 'images';
const BY_AGE = 'usedAt';

interface Entry {
  readonly blob: Blob;
  readonly usedAt: number;
}

const isEntry = (value: unknown): value is Entry =>
  typeof value === 'object' && value !== null && (value as Entry).blob instanceof Blob;

function settle<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

function backendOf(db: IDBDatabase): ImageBackend {
  // 다른 탭이 판을 올리려 하면 막지 않고 닫는다(그 뒤 호출은 실패 → 저장소가 메모리 층만 쓴다)
  db.onversionchange = () => db.close();
  const write = async (work: (store: IDBObjectStore) => void): Promise<void> => {
    const tx = db.transaction(STORE, 'readwrite');
    work(tx.objectStore(STORE));
    await committed(tx);
  };
  return {
    async get(key) {
      const value = await settle(db.transaction(STORE, 'readonly').objectStore(STORE).get(key));
      return isEntry(value) ? value.blob : null;
    },
    put: (key, blob, usedAt) => write((store) => store.put({ blob, usedAt } satisfies Entry, key)),
    async keysByAge() {
      const store = db.transaction(STORE, 'readonly').objectStore(STORE);
      const keys = await settle(store.index(BY_AGE).getAllKeys());
      return keys.filter((k): k is string => typeof k === 'string');
    },
    remove: (keys) =>
      write((store) => {
        for (const key of keys) store.delete(key);
      }),
  };
}

/** IndexedDB 백엔드를 연다. 없거나 열 수 없으면 null(메모리 층만 쓴다) */
export function openImageBackend(
  factory: IDBFactory | undefined = globalThis.indexedDB,
): Promise<ImageBackend | null> {
  if (factory === undefined) return Promise.resolve(null);
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DB_NAME, 1);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE).createIndex(BY_AGE, 'usedAt');
    };
    request.onsuccess = () => resolve(backendOf(request.result));
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}
