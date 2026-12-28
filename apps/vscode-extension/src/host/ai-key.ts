// 사용자가 넣은 API 키로 잇는 AI 서비스들(OpenAI, Gemini, Anthropic). 키는 VS Code 비밀 저장소에만 둔다.
import type { AiModel, AiModelSettings, AiProvider, AiService } from '@erd-js/ai';
import { anthropicKeyProblem, anthropicModels, anthropicProvider } from '@erd-js/ai/anthropic';
import { geminiKeyModels, geminiKeyProblem, geminiModels, geminiProvider } from '@erd-js/ai/gemini';
import { keyProblem, openAiKeyModels, openAiModels, openAiProvider } from '@erd-js/ai/openai';
import * as vscode from 'vscode';

interface KeyRequest {
  readonly key: string;
  readonly fetch: typeof fetch;
  readonly url?: string;
}

/** 키로 잇는 서비스 하나. T는 키를 확인할 때 읽어 저장해 두는 값(쓸 수 있는 모델) */
interface KeyService<T> {
  readonly id: string;
  readonly name: string;
  /** 비밀 저장소에서 키를 찾는 이름 */
  readonly secret: string;
  /** 쓸 수 있는 모델을 저장하는 이름 */
  readonly available: string;
  readonly placeholder: string;
  /** 키를 넣기 전에 더 알릴 것 */
  readonly note?: string;
  /** 시험용 주소를 담는 환경 변수 */
  readonly testUrl: string;
  readonly problem: (key: string) => string | null;
  readonly read: (request: KeyRequest) => Promise<T>;
  readonly models: (available: T | undefined) => readonly AiModel[];
  readonly provider: (request: KeyRequest, model: string, settings: AiModelSettings) => AiProvider;
}

const OPENAI: KeyService<string[] | null> = {
  id: 'openai',
  name: 'OpenAI',
  secret: 'erdJs.openAiKey',
  available: 'erdJs.openAiModels',
  placeholder: 'sk-…',
  testUrl: 'ERD_JS_OPENAI_URL',
  problem: keyProblem,
  read: openAiModels,
  models: (available) => openAiKeyModels(available ?? null),
  provider: openAiProvider,
};
const GEMINI: KeyService<string[]> = {
  id: 'gemini',
  name: 'Gemini',
  secret: 'erdJs.geminiKey',
  available: 'erdJs.geminiModels',
  placeholder: 'Google AI Studio에서 만든 키',
  note: '무료로 쓰는 키면 Google이 보낸 내용을 제품 개선에 쓰고, 사람이 읽을 수도 있어요.',
  testUrl: 'ERD_JS_GEMINI_URL',
  problem: geminiKeyProblem,
  read: geminiModels,
  models: (available) => geminiKeyModels(available ?? []),
  provider: geminiProvider,
};
const ANTHROPIC: KeyService<AiModel[]> = {
  id: 'anthropic',
  name: 'Anthropic',
  secret: 'erdJs.anthropicKey',
  available: 'erdJs.anthropicModels',
  placeholder: 'sk-ant-…',
  testUrl: 'ERD_JS_ANTHROPIC_URL',
  problem: anthropicKeyProblem,
  read: anthropicModels,
  models: (available) => available ?? [],
  provider: anthropicProvider,
};

/** 화면에 보이는 차례대로, 저장하는 모델 ID의 접두사와 함께. OpenAI의 접두사는 전에 저장한 모델을 읽도록 바꾸지 않는다 */
export const keyServices = (
  context: vscode.ExtensionContext,
  warn: (text: string) => void,
): readonly (readonly [AiService, string])[] => [
  [keyService(OPENAI, context, warn), 'openai-key/'],
  [keyService(GEMINI, context, warn), 'gemini-key/'],
  [keyService(ANTHROPIC, context, warn), 'anthropic-key/'],
];

function keyService<T>(
  service: KeyService<T>,
  context: vscode.ExtensionContext,
  warn: (text: string) => void,
): AiService {
  const { id, name } = service;
  const { secrets, globalState } = context;

  /** 비밀 저장소를 못 여는 환경(잠긴 키체인 등)에서는 키가 없는 것으로 본다 */
  async function savedKey(): Promise<string | undefined> {
    try {
      return await secrets.get(service.secret);
    } catch (error) {
      warn(`secret storage: ${String(error)}`);
      return undefined;
    }
  }
  const models = (): readonly AiModel[] => service.models(globalState.get<T>(service.available));

  function request(key: string): KeyRequest {
    // 1.82보다 옛 VS Code의 Node에는 fetch가 없다
    if (typeof fetch !== 'function') {
      throw new Error(`${name} 연결은 VS Code를 새 버전으로 올려야 쓸 수 있어요.`);
    }
    // 시험용 주소는 개발·시험 모드에서만 받는다: 배포한 확장에서 키가 다른 곳으로 가면 안 된다
    const url =
      context.extensionMode === vscode.ExtensionMode.Production
        ? undefined
        : process.env[service.testUrl];
    return { key, fetch, ...(url && { url }) };
  }

  /** 키를 묻고, 서비스에 확인한 뒤에만 저장한다. 키는 웹뷰와 기록을 지나지 않는다 */
  async function connect(): Promise<void> {
    const typed = await vscode.window.showInputBox({
      title: `${name} API 키 연결`,
      prompt: `키는 이 컴퓨터의 VS Code 비밀 저장소에만 둬요. 이 모델로 요청하면 요청과 다이어그램 내용이 ${name} 서버로 가고, 쓴 만큼 요금이 나와요.${service.note ? ` ${service.note}` : ''}`,
      placeHolder: service.placeholder,
      password: true,
      ignoreFocusOut: true,
      validateInput: (value) => (value === '' ? null : service.problem(value)),
    });
    const key = typed?.trim() ?? '';
    if (key === '') return;
    try {
      const available = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Window,
          title: `${name} API 키를 확인하고 있어요`,
        },
        () => service.read(request(key)),
      );
      await globalState.update(service.available, available);
      await secrets.store(service.secret, key);
    } catch (error) {
      void vscode.window.showErrorMessage(
        `${name} API 키를 연결하지 못했어요. ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    if (models().length === 0) {
      void vscode.window.showWarningMessage(
        `키는 맞지만, 이 키로 쓸 수 있는 모델이 없어요. ${name} 쪽의 모델 권한을 확인해 주세요.`,
      );
    }
  }

  async function disconnect(): Promise<void> {
    const remove = '지우기';
    const picked = await vscode.window.showWarningMessage(
      `이 컴퓨터에 저장한 ${name} API 키를 지울까요?`,
      {
        modal: true,
        detail: `다시 쓰려면 키를 새로 붙여 넣어야 해요. ${name} 쪽의 키는 그대로 남아요.`,
      },
      remove,
    );
    if (picked !== remove) return;
    await secrets.delete(service.secret);
    await globalState.update(service.available, undefined);
  }

  return {
    id,
    name,
    account: {
      kind: 'key',
      connected: async () => (await savedKey()) !== undefined,
      connect,
      disconnect,
    },
    models: async () => ((await savedKey()) === undefined ? [] : models()),
    async connect(model, settings) {
      const key = await savedKey();
      if (key === undefined) throw new Error(`${name} API 키를 다시 연결해 주세요.`);
      return service.provider(request(key), model, settings);
    },
    // 다른 창에서 키를 넣거나 지워도 목록이 바뀐다
    onDidChange: (listener) =>
      secrets.onDidChange(({ key }) => {
        if (key === service.secret) listener();
      }),
  };
}
