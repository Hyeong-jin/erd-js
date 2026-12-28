// VS Code 모델 API(Copilot 등)를 AI 서비스 하나로 잇는다. 로그인은 VS Code와 Copilot이 맡고, 여기서는 그 창을 열기만 한다.
// 모델 API는 확장이 지원하는 가장 낮은 VS Code(1.74)에 없으므로 필요한 부분만 적고, 없으면 안내한다.
import type { AiMessage, AiModelSettings, AiPart, AiProvider, AiService } from '@erd-js/ai';
import * as vscode from 'vscode';
import {
  modelErrorText,
  modelKey,
  modelOption,
  requestConfiguration,
  usableModels,
  type ModelInfo,
} from '../logic/ai-models';

/** 이 파일이 쓰는 모델 API(vscode.d.ts 1.95부터, @types/vscode 1.74에는 없다) */
interface ChatModel extends ModelInfo {
  readonly family: string;
  countTokens(text: string): Thenable<number>;
  sendRequest(
    messages: readonly unknown[],
    options: { justification: string; tools: readonly object[]; configuration?: object },
    token: vscode.CancellationToken,
  ): Thenable<{ readonly stream: AsyncIterable<unknown> }>;
}
interface ModelApi {
  readonly lm?: {
    selectChatModels?(): Thenable<ChatModel[]>;
    readonly onDidChangeChatModels?: vscode.Event<void>;
  };
  readonly LanguageModelChatMessage: {
    User(content: string | readonly unknown[]): unknown;
    Assistant(content: string | readonly unknown[]): unknown;
  };
  readonly LanguageModelTextPart: new (value: string) => { readonly value: string };
  readonly LanguageModelToolCallPart?: new (
    callId: string,
    name: string,
    input: unknown,
  ) => { readonly callId: string; readonly name: string; readonly input: unknown };
  readonly LanguageModelToolResultPart: new (
    callId: string,
    content: readonly unknown[],
  ) => unknown;
}
const api = vscode as unknown as ModelApi;

const JUSTIFICATION = '말로 요청한 대로 ERD를 그리고 고치는 데 써요.';

/** 대화를 모델 API의 메시지로 바꾼다. 시스템 메시지가 없으므로 안내문은 첫 사용자 메시지로 보낸다 */
function toChatMessages(instructions: string, messages: readonly AiMessage[]): unknown[] {
  const { LanguageModelChatMessage: Message, LanguageModelTextPart: Text } = api;
  const Call = api.LanguageModelToolCallPart;
  return [
    Message.User(instructions),
    ...messages.map((m) => {
      switch (m.role) {
        case 'user':
          return Message.User(m.text);
        case 'assistant':
          return Message.Assistant(
            m.parts.flatMap((p) => {
              if (p.type === 'text') return new Text(p.text);
              return p.type === 'toolCall' && Call ? new Call(p.id, p.name, p.input) : [];
            }),
          );
        case 'tool':
          // 글이 없는 메시지는 자동 고르기(copilot/auto)가 거부하므로(2026-12-24 실험) 짧은 글을 붙인다
          return Message.User([
            ...m.results.map((r) => new api.LanguageModelToolResultPart(r.id, [new Text(r.text)])),
            new Text('These are the tool results. Continue with the request.'),
          ]);
      }
    }),
  ];
}

// @MX:NOTE: [AUTO] configuration은 공개 문서(vscode.d.ts)에 없는 요청 옵션이다. VS Code 1.147은 요청 옵션을 그대로 모델 제공자에게 넘기고
//   Copilot이 reasoningEffort·contextSize를 읽는다. 읽지 않는 버전에서는 무시되어 기본값으로 답한다
function providerOf(model: ChatModel, settings: AiModelSettings): AiProvider {
  const configuration = requestConfiguration(settings);
  return {
    count: async (text) => model.countTokens(text),
    async *send({ instructions, messages, tools, signal }): AsyncGenerator<AiPart> {
      const cancel = new vscode.CancellationTokenSource();
      const stop = (): void => cancel.cancel();
      signal.addEventListener('abort', stop, { once: true });
      try {
        const response = await model.sendRequest(
          toChatMessages(instructions, messages),
          { justification: JUSTIFICATION, tools, ...(configuration && { configuration }) },
          cancel.token,
        );
        for await (const part of response.stream) {
          if (part instanceof api.LanguageModelTextPart) yield { type: 'text', text: part.value };
          else if (api.LanguageModelToolCallPart && part instanceof api.LanguageModelToolCallPart) {
            yield { type: 'toolCall', id: part.callId, name: part.name, input: part.input };
          }
        }
      } catch (error) {
        throw new Error(modelErrorText(error), { cause: error });
      } finally {
        signal.removeEventListener('abort', stop);
        cancel.dispose();
      }
    },
  };
}

/** 쓸 수 있는 모델. 모델 API가 없는 옛 VS Code면 null */
async function chatModels(): Promise<ChatModel[] | null> {
  if (!api.lm?.selectChatModels || !api.LanguageModelToolCallPart) return null;
  return usableModels(await api.lm.selectChatModels());
}

export function vsCodeService(): AiService {
  const changed = api.lm?.onDidChangeChatModels;
  return {
    id: 'vscode',
    name: 'VS Code',
    models: async () => ((await chatModels()) ?? []).map(modelOption),
    // 로그아웃은 VS Code의 계정 메뉴가 맡는다. 모델 API가 없는 옛 VS Code에서는 이을 수 없다
    ...(api.lm?.selectChatModels && {
      account: {
        kind: 'login',
        label: 'GitHub Copilot 로그인',
        connected: async () =>
          ((await chatModels()) ?? []).some((model) => model.vendor === 'copilot'),
        connect: signInCopilot,
      },
    }),
    async connect(id, settings) {
      const model = (await chatModels())?.find((m) => modelKey(m) === id);
      if (!model) throw new Error(modelErrorText({ code: 'NotFound' }));
      return providerOf(model, settings);
    },
    // Copilot이 늦게 켜지거나 로그인하면 목록이 바뀐다
    ...(changed && { onDidChange: (listener) => changed(listener) }),
  };
}

async function signInCopilot(): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.chat.triggerSetup');
}

/** 쓸 모델이 하나도 없을 때 할 일을 안내하고, 명령창에 보일 까닭을 돌려준다 */
export function noModelError(): Error {
  if (!api.lm?.selectChatModels || !api.LanguageModelToolCallPart) {
    return new Error('AI 기능은 VS Code를 새 버전으로 올려야 쓸 수 있어요.');
  }
  // 알림은 기다리지 않는다: 닫을 때까지 요청이 끝나지 않으면 안 된다
  void vscode.window
    .showInformationMessage('AI를 쓰려면 GitHub Copilot에 로그인해 주세요.', '로그인')
    .then((pick) => (pick ? signInCopilot() : undefined));
  return new Error(
    '쓸 수 있는 AI 모델이 없어요. GitHub Copilot에 로그인하거나, 명령창 아래의 "모델 고르기"에서 다른 AI 서비스를 연결해 주세요.',
  );
}
