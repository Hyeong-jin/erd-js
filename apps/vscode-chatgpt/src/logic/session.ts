// ChatGPT 로그인의 한살이: 로그인, 쓸 토큰 주기(끝나기 전에 갱신), 로그아웃. vscode를 import하지 않는다
import {
  authorizeUrl,
  finishSignIn,
  newAttempt,
  readCallback,
  refreshTokens,
  revoke,
  SignInError,
  type AccessToken,
  type ChatGptAuth,
  type ChatGptRegistration,
} from '@erd-js/ai/chatgpt';
import { listenForCallback } from './callback-server.ts';
import type { SavedLogin, Vault } from './vault.ts';

/** 끝나기 이만큼 전에 미리 갱신한다 */
const EARLY = 5 * 60_000;
export const SIGN_IN_AGAIN =
  'ChatGPT 로그인이 끝났어요. 명령창 왼쪽 아래의 모델 단추를 눌러 다시 로그인해 주세요.';

export interface SignInUi {
  /** 브라우저로 연다. 사용자가 열지 않겠다고 하면 false */
  open(url: string): Promise<boolean>;
  /** 사용자가 그만두면 부른다 */
  onCancel(stop: () => void): void;
}

export interface LoginSession {
  readonly token: AccessToken;
  connected(): Promise<boolean>;
  accounts(): Promise<readonly ChatGptRegistration[]>;
  /** account가 없으면 새 계정을 등록한다. 사용자가 그만두면 null */
  signIn(
    ui: SignInUi,
    hostId: string,
    account?: ChatGptRegistration,
  ): Promise<ChatGptRegistration | null>;
  /** 로그아웃한다. OpenAI에서도 끊겼는지 확인했으면 true */
  signOut(): Promise<boolean>;
}

const withFirst = (
  { accounts }: SavedLogin,
  account: ChatGptRegistration,
): readonly ChatGptRegistration[] => [
  account,
  ...accounts.filter((a) => a.clientId !== account.clientId),
];

export function createLoginSession(auth: ChatGptAuth, vault: Vault, appName: string): LoginSession {
  /** 요금제 사용을 허락하지 않은 등록. 다음 로그인에서 다시 묻는다 */
  const declined = new Set<string>();

  return {
    async token(rejected) {
      const usable = ({ tokens }: SavedLogin): string | null =>
        tokens && tokens.access !== rejected && tokens.expires - Date.now() > EARLY
          ? tokens.access
          : null;
      const now = usable(await vault.read());
      if (now !== null) return now;
      return vault.change(async (saved, write) => {
        // 차례를 기다리는 동안 다른 요청이나 창이 갱신했을 수 있다
        const fresh = usable(saved);
        if (fresh !== null) return fresh;
        const { tokens, accounts } = saved;
        const [account] = accounts;
        if (!tokens || !account) throw new SignInError(SIGN_IN_AGAIN, true);
        try {
          const next = await refreshTokens(auth, account.clientId, tokens);
          await write({ ...saved, tokens: next });
          return next.access;
        } catch (error) {
          if (error instanceof SignInError && error.ended) {
            await write({ ...saved, tokens: null });
            throw new SignInError(SIGN_IN_AGAIN, true);
          }
          // 잠깐 갱신하지 못했을 뿐이면 남은 시간 동안 지금 것을 쓴다
          if (tokens.access !== rejected && tokens.expires > Date.now()) return tokens.access;
          throw error;
        }
      });
    },
    connected: async () => (await vault.read()).tokens !== null,
    accounts: async () => (await vault.read()).accounts,

    async signIn(ui, hostId, account) {
      const attempt = newAttempt();
      const server = await listenForCallback((params) =>
        readCallback(params, attempt, auth.endpoints, account),
      );
      try {
        const { redirectUri } = server;
        ui.onCancel(() => server.close());
        const url = await authorizeUrl(auth.endpoints, attempt, {
          redirectUri,
          hostId,
          appName,
          ...(account && { account, consent: declined.has(account.clientId) }),
        });
        void ui.open(url).then(
          (opened) => !opened && server.close(),
          () => server.close(),
        );
        const answer = await server.result;
        if (answer === null) return null;
        if (answer instanceof SignInError) throw answer;
        const done = await finishSignIn(auth, {
          ...answer,
          attempt,
          redirectUri,
          ...(account && { account }),
        });
        await vault.change((saved, write) =>
          write({
            ...saved,
            accounts: withFirst(saved, done.account),
            tokens: done.tokens,
          }),
        );
        const { clientId } = done.account;
        if (done.tokens === null) {
          declined.add(clientId);
          throw new SignInError(
            '로그인은 됐지만 ChatGPT 요금제 사용을 허락하지 않아 쓸 수 없어요. 쓰려면 다시 로그인해 허락해 주세요.',
          );
        }
        declined.delete(clientId);
        return done.account;
      } finally {
        server.close();
      }
    },

    signOut: () =>
      vault.change(async (saved, write) => {
        const { tokens, accounts } = saved;
        const [account] = accounts;
        if (!tokens || !account) return true;
        const confirmed = await revoke(auth, account.clientId, tokens.refresh);
        await write({ ...saved, tokens: null });
        return confirmed;
      }),
  };
}
