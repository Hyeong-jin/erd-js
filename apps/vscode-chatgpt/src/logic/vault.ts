// 로그인 정보를 두는 곳. 내용은 VS Code 비밀 저장소에 두고, 여러 창이 갱신 토큰을 함께 쓰지 않게 잠금 파일로 차례를 세운다.
// 갱신 토큰은 한 번 쓰면 끝난다: 두 창이 같은 토큰으로 갱신하면 로그인이 풀린다. vscode를 import하지 않는다
import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ChatGptRegistration, ChatGptTokens } from '@erd-js/ai/chatgpt';

export interface SavedLogin {
  /** 저장할 때마다 커진다. 다른 창이 저장한 것이 여기까지 왔는지 본다 */
  readonly version: number;
  /** 허락한 등록들. 로그아웃해도 남는다. 맨 앞이 마지막에 쓴 것 */
  readonly accounts: readonly ChatGptRegistration[];
  /** 맨 앞 등록의 토큰. 로그아웃했으면 null */
  readonly tokens: ChatGptTokens | null;
}
export const NO_LOGIN: SavedLogin = { version: 0, accounts: [], tokens: null };

export interface Vault {
  read(): Promise<SavedLogin>;
  /** 다른 창과 겹치지 않게 읽고 쓴다 */
  change<T>(
    run: (saved: SavedLogin, write: (next: SavedLogin) => Promise<void>) => Promise<T>,
  ): Promise<T>;
}

/** 비밀 저장소에서 쓰는 부분 */
export interface SecretStore {
  get(): Promise<string | undefined>;
  set(value: string): Promise<void>;
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** 잠근 창이 꺼졌다고 보는 시간. 토큰 요청 하나의 제한 시간보다 길어야 한다 */
const STALE = 90_000;
/** 다른 창이 저장한 것이 이 창에 오기를 기다리는 시간 */
const ARRIVE = 3_000;

function parse(text: string | undefined): SavedLogin {
  try {
    const saved = JSON.parse(text ?? 'null') as Partial<SavedLogin> | null;
    return saved && typeof saved.version === 'number' && Array.isArray(saved.accounts)
      ? { version: saved.version, accounts: saved.accounts, tokens: saved.tokens ?? null }
      : NO_LOGIN;
  } catch {
    return NO_LOGIN;
  }
}

/** folder에는 잠금 파일과 버전 번호만 둔다. 비밀 값은 없다 */
export function createVault(
  store: SecretStore,
  folder: string,
  times: { readonly stale: number; readonly arrive: number } = { stale: STALE, arrive: ARRIVE },
): Vault {
  const lock = join(folder, 'login.lock');
  const mark = join(folder, 'login.version');
  const read = async (): Promise<SavedLogin> => parse(await store.get());

  async function acquire(): Promise<() => Promise<void>> {
    await mkdir(folder, { recursive: true });
    for (;;) {
      try {
        await (await open(lock, 'wx')).close();
        return () => rm(lock, { force: true });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      }
      const made = await stat(lock).catch(() => null);
      if (made && Date.now() - made.mtimeMs > times.stale) await rm(lock, { force: true });
      else await wait(100);
    }
  }

  return {
    read,
    async change(run) {
      const release = await acquire();
      try {
        const expected = Number(await readFile(mark, 'utf8').catch(() => '0')) || 0;
        let saved = await read();
        for (const end = Date.now() + times.arrive; saved.version < expected && Date.now() < end;) {
          await wait(50);
          saved = await read();
        }
        return await run(saved, async (next) => {
          const version = Math.max(saved.version, expected) + 1;
          await store.set(JSON.stringify({ ...next, version }));
          await writeFile(mark, String(version));
        });
      } finally {
        await release();
      }
    },
  };
}
