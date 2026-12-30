// AI 명령창의 확장 호스트 쪽. 문서마다 대화 하나(@erd-js/ai)를 두고, 등록된 AI 서비스와 잇는다.
// 웹뷰에는 상태만 보낸다: 모델 호출과 문서 쓰기는 모두 여기서 한다(웹뷰 CSP에 connect-src가 없는 그대로).
// 처음부터 있는 서비스는 VS Code 모델(./ai-vscode, 기본은 Copilot)과 API 키로 잇는 셋(./ai-key)이고, 다른 확장이 더할 수 있다(register).
import {
  AiServices,
  createAiSession,
  type AiAction,
  type AiModelSettings,
  type AiProvider,
  type AiService,
  type AiSession,
  type AiState,
} from '@erd-js/ai';
import * as vscode from 'vscode';
import { externalService } from '../logic/ai-api';
import { defaultModel } from '../logic/ai-models';
import { readDocument, writeDocument } from '../logic/convert';
import { documentFormat } from '../logic/format';
import { AiHistory } from './ai-history';
import { keyServices } from './ai-key';
import { noModelError, vsCodeService } from './ai-vscode';

const MODEL_KEY = 'erdJs.aiModel';
/** 모델마다 고른 생각 깊이와 컨텍스트 크기 */
const SETTINGS_KEY = 'erdJs.aiModelSettings';

export interface AiHostDeps {
  /** 이 문서를 보이는 웹뷰들에 상태를 보낸다 */
  readonly post: (uri: vscode.Uri, state: AiState) => void;
  /** 문서 전체를 한 번에 바꾼다(실행 취소 한 단계). 못 바꿨으면 false */
  readonly replace: (document: vscode.TextDocument, text: string) => Promise<boolean>;
  readonly warn: (text: string) => void;
}

export class AiHost {
  private readonly sessions = new Map<string, AiSession>();
  private readonly history: AiHistory;
  private readonly services: AiServices;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly deps: AiHostDeps,
  ) {
    this.history = new AiHistory(context, deps.warn);
    this.services = new AiServices({
      saved: () => ({
        model: context.globalState.get<string>(MODEL_KEY),
        settings: this.settings(),
      }),
      onChange: () => this.refreshModels(),
      fallback: { service: 'vscode', pick: defaultModel },
      forget: async () => context.globalState.update(MODEL_KEY, undefined),
      warn: deps.warn,
    });
    // 저장해 둔 모델 이름표를 그대로 읽도록 접두사는 바꾸지 않는다
    for (const [service, prefix] of [
      [vsCodeService(), ''],
      ...keyServices(context, deps.warn),
    ] as const) {
      context.subscriptions.push({ dispose: this.services.add(service, prefix) });
    }
    context.subscriptions.push(
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.contentChanges.length === 0) return;
        this.sessions.get(event.document.uri.toString())?.documentChanged();
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        const key = document.uri.toString();
        this.sessions.get(key)?.dispose();
        this.sessions.delete(key);
      }),
    );
  }

  /** 다른 확장이 서비스를 더한다. 돌려준 것을 dispose하면 빠진다 */
  register(service: AiService): vscode.Disposable {
    return new vscode.Disposable(this.services.add(externalService(service)));
  }

  /** 새로 뜬 웹뷰에 보일 지금 상태. 대화한 적이 없으면 undefined */
  state(uri: vscode.Uri): AiState | undefined {
    return this.sessions.get(uri.toString())?.state();
  }

  handle(document: vscode.TextDocument, action: AiAction): Promise<void> {
    return this.sessionFor(document).handle(action);
  }

  private sessionFor(document: vscode.TextDocument): AiSession {
    const key = document.uri.toString();
    let session = this.sessions.get(key);
    if (!session) {
      const format = (): NonNullable<ReturnType<typeof documentFormat>> => {
        const found = documentFormat(document.fileName);
        if (found === null) throw new Error('이 파일 형식은 다룰 수 없어요.');
        return found;
      };
      const history = this.history.store(document.uri);
      session = createAiSession({
        document: {
          read: () => {
            const read = readDocument(document.getText(), format());
            if (!read.ok) throw new Error(`${read.reason}. 먼저 고쳐 주세요.`);
            return read.schema;
          },
          version: () => document.version,
          write: (schema) =>
            this.deps.replace(document, writeDocument(schema, format(), document.getText())),
          undo: async () => {
            await vscode.commands.executeCommand('undo');
          },
        },
        provider: () => this.provider(),
        models: () => this.services.list(),
        connect: async (id, on) => {
          try {
            await this.services.setConnected(id, on);
          } catch (error) {
            void vscode.window.showErrorMessage(
              `AI 서비스를 ${on ? '연결' : '해제'}하지 못했어요. ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        },
        setModel: (id, settings) => this.setModel(id, settings),
        onState: (state) => this.deps.post(document.uri, state),
        ...(history && { history }),
      });
      this.sessions.set(key, session);
    }
    return session;
  }

  private settings(): Record<string, AiModelSettings> {
    return this.context.globalState.get<Record<string, AiModelSettings>>(SETTINGS_KEY) ?? {};
  }

  private async setModel(id: string, settings: AiModelSettings): Promise<void> {
    const { globalState } = this.context;
    await globalState.update(MODEL_KEY, id);
    await globalState.update(SETTINGS_KEY, { ...this.settings(), [id]: settings });
    // 나란히 열린 다른 문서의 명령창도 같은 모델을 보인다
    this.refreshModels();
  }

  private refreshModels(): void {
    for (const session of this.sessions.values()) void session.handle({ action: 'models' });
  }

  /** 저장해 둔 모델과 설정으로 연결을 만든다. 쓸 수 없으면 이유를 담아 던진다 */
  private async provider(): Promise<AiProvider> {
    const provider = await this.services.provider();
    if (provider) return provider;
    const { models, connections } = await this.services.list();
    if (models.length === 0 && !connections.some((c) => c.connected)) throw noModelError();
    throw new Error('명령창 아래의 "모델 고르기"에서 쓸 모델을 먼저 골라 주세요.');
  }
}
