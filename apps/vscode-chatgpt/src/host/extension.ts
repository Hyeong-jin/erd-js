// erd-js ERD 편집기의 AI 명령창에 "ChatGPT" 서비스를 더하는 확장.
// 사용자의 ChatGPT 요금제로 쓴다. 로그인 정보는 VS Code 비밀 저장소에만 두고 다른 확장에 넘기지 않는다.
// 저장소를 열기 전에는 배포하지 않는다
import { randomUUID } from 'node:crypto';
import type { AiService } from '@erd-js/ai';
import {
  CHATGPT_USAGE_URL,
  chatGptEndpoints,
  chatGptErrorText,
  chatGptModels,
  chatGptProvider,
  signedFetch,
  type ChatGptRegistration,
} from '@erd-js/ai/chatgpt';
import * as vscode from 'vscode';
import { createLoginSession, type SignInUi } from '../logic/session';
import { createVault } from '../logic/vault';

const SECRET = 'erdJsChatGpt.login';
const HOST_ID = 'erdJsChatGpt.hostId';
const WELCOMED = 'erdJsChatGpt.welcomed';
const MANAGE = '사용량 관리';
const NOTICE = { text: 'ChatGPT 요금제로 쓰는 중', link: MANAGE, url: CHATGPT_USAGE_URL };

interface ErdApi {
  readonly experimental?: { registerAiService?(service: AiService): vscode.Disposable };
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const openUsage = (): void => void vscode.env.openExternal(vscode.Uri.parse(CHATGPT_USAGE_URL));

/** 등록한 계정이 있으면 이어 쓸지 묻는다. 그만두면 null */
async function pickAccount(
  accounts: readonly ChatGptRegistration[],
): Promise<{ readonly account?: ChatGptRegistration } | null> {
  if (accounts.length === 0) return {};
  const picked = await vscode.window.showQuickPick(
    [
      ...accounts.map((account) => ({
        label: account.email ?? account.clientId,
        // 같은 이메일로 다른 작업 공간을 등록할 수 있어 끝 글자로 구별한다
        description: `이 계정으로 계속 · ${account.clientId.slice(-6)}`,
        choice: { account },
      })),
      { label: '다른 계정으로 로그인', description: '', choice: {} },
    ],
    { title: 'ChatGPT로 계속하기', placeHolder: '쓸 ChatGPT 계정을 골라 주세요' },
  );
  return picked?.choice ?? null;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const erd = await vscode.extensions.getExtension<ErdApi>('erd-js.erd-js-vscode')?.activate();
  const register = erd?.experimental?.registerAiService;
  const output = vscode.window.createOutputChannel('erd-js ChatGPT');
  const changed = new vscode.EventEmitter<void>();
  context.subscriptions.push(output, changed);
  if (!register) {
    output.appendLine(
      '설치된 ERD 편집기 확장에 AI 서비스를 더하는 창구가 없어요. 새 버전으로 올려 주세요.',
    );
    return;
  }
  const { secrets, globalState } = context;
  // 시험용 주소는 개발·시험 모드에서만 받는다: 배포한 확장에서 토큰이 다른 곳으로 가면 안 된다
  const base =
    context.extensionMode === vscode.ExtensionMode.Production
      ? undefined
      : process.env.ERD_JS_CHATGPT_URL;
  const endpoints = chatGptEndpoints(base);
  /** 거절된 요청은 상태와 요청 번호만 남긴다(본문, 토큰, 로그인 주소는 남기지 않는다) */
  const logged: typeof fetch = async (input, init) => {
    const response = await fetch(input, init);
    if (!response.ok) {
      const { pathname } = new URL(response.url);
      const id = response.headers.get('x-request-id') ?? '-';
      output.appendLine(`${new Date().toISOString()} ${response.status} ${pathname} ${id}`);
    }
    return response;
  };
  const session = createLoginSession(
    { endpoints, fetch: logged },
    createVault(
      {
        get: async () => secrets.get(SECRET),
        set: async (value) => secrets.store(SECRET, value),
      },
      context.globalStorageUri.fsPath,
    ),
    'erd-js ERD Editor',
  );
  const signed = signedFetch(logged, session.token);

  /** 이 컴퓨터를 가리키는 값. 누구인지는 알 수 없는 무작위 값이고, 처음 로그인하기 전에 정한다 */
  async function hostId(): Promise<string> {
    const saved = globalState.get<string>(HOST_ID);
    if (saved !== undefined) return saved;
    const made = `urn:uuid:${randomUUID()}`;
    await globalState.update(HOST_ID, made);
    return made;
  }

  async function connect(): Promise<void> {
    // 돌아오는 주소(127.0.0.1)가 브라우저가 있는 컴퓨터를 가리켜야 한다
    if (vscode.env.remoteName !== undefined) {
      throw new Error('원격(SSH, 컨테이너 등)으로 연 창에서는 아직 쓸 수 없어요.');
    }
    const picked = await pickAccount(await session.accounts());
    if (!picked) return;
    const id = await hostId();
    const account = await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: '브라우저에서 ChatGPT 로그인을 마쳐 주세요',
        cancellable: true,
      },
      (_progress, cancel) => {
        const ui: SignInUi = {
          // 글 그대로 넘긴다: Uri로 바꾸면 주소 안의 특수 문자를 다시 적어 로그인 서버가 못 읽을 수 있다
          open: async (url) => vscode.env.openExternal(url as unknown as vscode.Uri),
          onCancel: (stop) => void cancel.onCancellationRequested(stop),
        };
        return session.signIn(ui, id, picked.account);
      },
    );
    if (!account) return;
    // 목록을 못 읽으면 명령창에는 모델이 없다고만 보이므로, 까닭을 여기서 알린다
    if ((await chatGptModels(endpoints, signed)).length === 0) {
      throw new Error('로그인은 됐지만 이 계정으로 쓸 수 있는 모델이 없어요.');
    }
    if (globalState.get<boolean>(WELCOMED)) return;
    await globalState.update(WELCOMED, true);
    // 기다리지 않는다: 닫기 전에도 모델을 고를 수 있어야 한다
    void vscode.window
      .showInformationMessage(
        '이제 ChatGPT 요금제로 써요',
        {
          modal: true,
          detail:
            'ChatGPT 모델을 고르고 요청하면 요청과 다이어그램 내용이 OpenAI로 가고, ChatGPT 요금제의 사용량이나 크레딧을 써요. 얼마나 썼는지 보거나 이 앱의 한도를 정하는 일은 ChatGPT 설정에서 해요.',
        },
        { title: '알겠어요', isCloseAffordance: true },
        { title: MANAGE },
      )
      .then((pick) => {
        if (pick?.title === MANAGE) openUsage();
      });
  }

  async function disconnect(): Promise<void> {
    if (await session.signOut()) return;
    void vscode.window
      .showWarningMessage(
        '이 컴퓨터에서는 로그아웃했지만, OpenAI에서도 끊겼는지 확인하지 못했어요. ChatGPT 설정에서 이 앱의 연결을 끊을 수 있어요.',
        'ChatGPT 설정 열기',
      )
      .then((pick) => {
        if (pick) openUsage();
      });
  }

  const service: AiService = {
    id: 'chatgpt',
    name: 'ChatGPT',
    account: {
      kind: 'login',
      label: 'ChatGPT로 계속하기',
      connected: session.connected,
      connect,
      disconnect,
    },
    async models() {
      if (!(await session.connected())) return [];
      const models = await chatGptModels(endpoints, signed);
      return models.map((m) => ({ ...m, notice: NOTICE }));
    },
    connect: (model, settings) =>
      chatGptProvider(endpoints, signed, model, settings, (status, code) => {
        if (code === 'subscription_sharing_usage_limit_exceeded') {
          void vscode.window
            .showWarningMessage('ChatGPT 사용 한도에 닿았어요.', MANAGE)
            .then((pick) => {
              if (pick) openUsage();
            });
        }
        return chatGptErrorText(status, code);
      }),
    // 이 창이나 다른 창에서 로그인·로그아웃하면 목록이 바뀐다. 토큰만 갱신한 것은 알리지 않는다
    onDidChange: changed.event,
  };
  let was = await session.connected().catch(() => false);
  context.subscriptions.push(
    secrets.onDidChange(({ key }) => {
      if (key !== SECRET) return;
      void session.connected().then(
        (now) => {
          if (now === was) return;
          was = now;
          changed.fire();
        },
        (error: unknown) => output.appendLine(messageOf(error)),
      );
    }),
    register(service),
  );
}
