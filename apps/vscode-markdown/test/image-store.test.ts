// 미리보기 이미지 저장소 어댑터 시험 (SPEC-MDVIEW-001 AC-MDV-018 저장소 부분, REQ-MDV-019, design.md §7.6).
// 가짜 IndexedDB 형 백엔드가 키와 호출을 기록하고 실패를 주입한다.
import { describe, expect, it, vi } from 'vitest';
import {
  ENTRY_LIMIT,
  IMAGE_KEY_PREFIX,
  MEMORY_LIMIT,
  createImageStore,
  type ImageBackend,
} from '../src/logic/image-store.ts';

/** 가짜 백엔드: 키 → { image, usedAt } */
function fakeBackend() {
  const entries = new Map<string, { image: Blob; usedAt: number }>();
  const calls: string[] = [];
  let failing = false;
  const guard = (what: string) => {
    calls.push(what);
    if (failing) return Promise.reject(new Error(`${what} failed`));
    return null;
  };
  const backend: ImageBackend = {
    get(key) {
      return guard(`get ${key}`) ?? Promise.resolve(entries.get(key)?.image ?? null);
    },
    put(key, image, usedAt) {
      const failed = guard(`put ${key}`);
      if (failed) return failed;
      entries.set(key, { image, usedAt });
      return Promise.resolve();
    },
    keysByAge() {
      const failed = guard('keysByAge');
      if (failed) return failed;
      return Promise.resolve(
        [...entries.entries()].sort((a, b) => a[1].usedAt - b[1].usedAt).map(([k]) => k),
      );
    },
    remove(keys) {
      const failed = guard(`remove ${keys.length}`);
      if (failed) return failed;
      for (const k of keys) entries.delete(k);
      return Promise.resolve();
    },
  };
  return {
    backend,
    entries,
    calls,
    fail: () => {
      failing = true;
    },
  };
}

const image = (n: number) => new Blob([`png-${n}`], { type: 'image/png' });
const clock = () => {
  let t = 0;
  return () => ++t;
};

describe('createImageStore (AC-MDV-018 store, design.md §7.6)', () => {
  it('prefixes every backend key with erd-js:, keeps at most 200 entries and drops the least recently used first', async () => {
    const b = fakeBackend();
    const store = createImageStore({ backend: b.backend, now: clock() });
    for (let i = 1; i <= 210; i++) await store.set(`k${i}`, image(i));
    expect(b.entries.size).toBeLessThanOrEqual(ENTRY_LIMIT);
    expect(b.entries.size).toBe(200);
    for (const key of b.entries.keys()) expect(key.startsWith(IMAGE_KEY_PREFIX)).toBe(true);
    for (const call of b.calls.filter((c) => c.startsWith('put ') || c.startsWith('get ')))
      expect(call.split(' ')[1]?.startsWith('erd-js:')).toBe(true);
    expect(b.entries.has('erd-js:k1')).toBe(false);
    expect(await store.get('k1')).toBeNull();
    expect(b.entries.has('erd-js:k11')).toBe(true);
  });

  it('answers keys in the memory layer without reading the backend', async () => {
    const b = fakeBackend();
    const store = createImageStore({ backend: b.backend, now: clock() });
    const blob = image(1);
    await store.set('a', blob);
    b.calls.length = 0;
    expect(await store.get('a')).toBe(blob);
    expect(b.calls).toEqual([]);
  });

  it('keeps the 64 most recently used images in memory and reads older ones from the backend, refreshing their age', async () => {
    const b = fakeBackend();
    const store = createImageStore({ backend: b.backend, now: clock() });
    for (let i = 1; i <= MEMORY_LIMIT + 1; i++) await store.set(`k${i}`, image(i));
    b.calls.length = 0;
    const old = await store.get('k1');
    expect(await old?.text()).toBe('png-1');
    expect(b.calls).toContain('get erd-js:k1');
    expect(b.calls).toContain('put erd-js:k1');
    // 백엔드에서 읽은 것은 다시 메모리 층에 있다
    b.calls.length = 0;
    expect(await store.get('k1')).toBe(old);
    expect(b.calls).toEqual([]);
    // 메모리 층은 k3..k65, k1 순서다. 읽기는 순서를 새로 한다: k3을 읽으면 k4가 가장 오래되어 다음 쓰기에 메모리에서 빠진다
    await store.get('k3');
    await store.set('k99', image(99));
    b.calls.length = 0;
    await store.get('k3');
    expect(b.calls).toEqual([]);
    await store.get('k4');
    expect(b.calls).toContain('get erd-js:k4');
    expect(await store.get('missing')).toBeNull();
  });

  it('falls back to memory only when every backend call fails, without throwing', async () => {
    const b = fakeBackend();
    const store = createImageStore({ backend: b.backend, now: clock() });
    b.fail();
    const blob = image(1);
    await expect(store.set('a', blob)).resolves.toBeUndefined();
    await expect(store.get('a')).resolves.toBe(blob);
    await expect(store.get('nothing')).resolves.toBeNull();
    // 한 번 실패하면 백엔드를 더 부르지 않는다
    const before = b.calls.length;
    await store.set('b', image(2));
    await store.get('zzz');
    expect(b.calls.length).toBe(before);
  });

  it('treats a failing read as a miss', async () => {
    const b = fakeBackend();
    b.fail();
    const store = createImageStore({ backend: b.backend });
    await expect(store.get('x')).resolves.toBeNull();
  });

  it('works memory-only when the backend could not be opened (null or a rejected promise)', async () => {
    for (const backend of [null, Promise.resolve(null), Promise.reject(new Error('open failed'))]) {
      const store = createImageStore({ backend });
      const blob = image(1);
      await store.set('a', blob);
      expect(await store.get('a')).toBe(blob);
      expect(await store.get('b')).toBeNull();
    }
  });

  it('uses Date.now for ages by default', async () => {
    const b = fakeBackend();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1234);
    await createImageStore({ backend: b.backend }).set('a', image(1));
    expect(b.entries.get('erd-js:a')?.usedAt).toBe(1234);
    now.mockRestore();
  });
});
