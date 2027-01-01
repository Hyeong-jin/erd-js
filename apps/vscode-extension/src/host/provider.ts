// ERD 편집기 공급자 (SPEC-VSCODE-001 design.md §1.4 접착 모듈, §2 동기화, §4.1 CSP, §4.5 테마, §4.6 클립보드, §5.4 시험 모드, plan.md M1~M3).
//
// 문서마다 동기화 상태 기계(src/logic/host-sync.ts) 하나를 두고 그 문서의 모든 패널이 함께 쓴다. 이 모듈은 vscode API를 잇기만 한다:
//   - 웹뷰 옵션: 스크립트 켜기, 리소스는 확장 dist/만, retainContextWhenHidden 없음. HTML은 src/logic/csp.ts(패널마다 새 nonce)
//   - 웹뷰 메시지 → src/logic/protocol.ts 검사기 → ready·edit는 host-sync, 나머지(실행 취소 명령, 클립보드, 명령 실행)는 여기서
//   - 실행 취소(design.md §3.2 경로 M): undo·redo 메시지 → vscode.commands.executeCommand('undo' | 'redo') 한 번
//   - 클립보드(design.md §4.6 확장 호스트 쪽): clipboardWrite → vscode.env.clipboard.writeText,
//     clipboardRead → readText → clipboardText. 웹뷰 쪽 단축키·툴바 가로채기는 src/logic/intercept.ts다
//   - onDidChangeActiveColorTheme(패널마다 구독 하나) → theme{themeKind}. 웹뷰가 엔진 setTheme을 부른다
//   - onDidChangeTextDocument(문서마다 구독 하나) → host-sync.documentChanged
//   - host-sync의 전체 교체 → WorkspaceEdit 하나(= VS Code 실행 취소 한 단계)
//   - 편집기 동작 명령(erdJs.<동작>, src/logic/actions.ts) → 활성 패널 하나에 action 메시지(ActionRouter)
//   - 숨김 → 시험 모드 기다림을 다시 걸어 둠(다시 보이면 웹뷰가 ready → init으로 문서에서 다시 만든다, design.md §2.6)
// 진단(diagnostics)은 시험·개발 모드나 스파이크 빌드(__ERD_SPIKE__)에서만 켠다(plan.md M1).
import { randomBytes } from 'node:crypto';
import type { AiService } from '@erd-js/ai';
import * as vscode from 'vscode';
import { AiHost } from './ai';
import { ActionRouter, type EditorAction } from '../logic/actions';
import { webviewHtml } from '../logic/csp';
import { documentFormat, lineChange, normalizeEol } from '../logic/format';
import {
  HostSync,
  panelWebviewOptions,
  type SyncDocument,
  type TextRange,
} from '../logic/host-sync';
import {
  isToolPlacement,
  parseWebviewMessage,
  type HostCommand,
  type HostMessage,
  type SpikeReport,
} from '../logic/protocol';
import { UndoTracker } from '../logic/undo-tracker';

declare const __ERD_SPIKE__: boolean;

export type { SpikeReport } from '../logic/protocol';

/** 이 확장의 사용자 지정 편집기 두 개: 복합 확장자(default)와 일반 JSON·YAML(option). 같은 공급자를 쓴다 */
export const VIEW_TYPES = ['erdJs.erdEditor', 'erdJs.erdEditorOption'] as const;

/** 시험 모드 도우미가 기다리는 문서 상태 */
interface DocumentWaiters {
  /** ready가 이미 풀렸는가 */
  settled: boolean;
  ready: Promise<void>;
  resolveReady: () => void;
  spike: Promise<SpikeReport>;
  resolveSpike: (report: SpikeReport) => void;
  /** 이 문서의 패널들이 보낸 ready 수(숨김 뒤 다시 만들었는지 확인) */
  readyCount: number;
}

/** 문서 하나의 동기화와 그 구독 */
interface SyncedDocument {
  readonly sync: HostSync;
  readonly subscription: vscode.Disposable;
  readonly document: vscode.TextDocument;
}

/** PNG 하나. reduced면 너무 커서 배율을 낮췄다 */
export interface CapturedImage {
  readonly data: Uint8Array;
  readonly reduced: boolean;
}

/** 답을 기다리는 PNG 요청 */
interface PendingImage {
  readonly panelId: string;
  readonly resolve: (image: CapturedImage) => void;
  readonly reject: (error: Error) => void;
}

/** 웹뷰가 PNG로 답하기를 기다리는 한도 */
const IMAGE_TIMEOUT_MS = 120_000;

/** 그리기 도구 막대의 자리를 기억하는 열쇠(모든 창이 함께 쓴다) */
const TOOLS_KEY = 'erdJs.toolPlacement';

export class ErdEditorProvider implements vscode.CustomTextEditorProvider {
  private readonly waiters = new Map<string, DocumentWaiters>();
  private readonly documents = new Map<string, SyncedDocument>();
  private readonly undoStates = new Map<string, UndoTracker>();
  private nextPanel = 0;
  /** 열린 패널: 문서 열쇠와 패널(PNG 요청을 받을 웹뷰를 고른다) */
  private readonly panels = new Map<string, { key: string; panel: vscode.WebviewPanel }>();
  private readonly images = new Map<number, PendingImage>();
  private nextImage = 0;
  /** 편집기 동작 명령을 받을 열린 패널들 */
  private readonly actions = new ActionRouter();
  private readonly ai: AiHost;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel,
  ) {
    this.ai = new AiHost(context, {
      post: (uri, state) => {
        const key = uri.toString();
        for (const { key: of, panel } of this.panels.values()) {
          if (of !== key) continue;
          void panel.webview.postMessage({ type: 'aiState', state } satisfies HostMessage);
        }
      },
      replace: async (document, text) => (await this.replaceText(document, text)) === 'ack',
      warn: (text) => this.warn(text),
    });
    // 실행 취소 기록은 패널이 닫힌 동안에도 이어지므로 문서 변경을 공급자가 내내 듣는다
    context.subscriptions.push(
      vscode.workspace.onDidChangeTextDocument((event) => {
        if (event.contentChanges.length === 0 || documentFormat(event.document.fileName) === null)
          return;
        this.undoFor(event.document).changed(
          event.reason === vscode.TextDocumentChangeReason.Undo
            ? 'undo'
            : event.reason === vscode.TextDocumentChangeReason.Redo
              ? 'redo'
              : 'edit',
        );
      }),
    );
  }

  /** 시험 모드: 툴바 단추에 알리는 값(없는 문서는 둘 다 false) */
  undoState(uri: vscode.Uri): { undo: boolean; redo: boolean } {
    const tracker = this.undoStates.get(uri.toString());
    return { undo: tracker?.canUndo ?? false, redo: tracker?.canRedo ?? false };
  }

  /** 문서의 실행 취소 기록 추적. 처음 보는 문서가 고쳐진 상태면 되돌릴 것이 있다고 본다 */
  private undoFor(document: vscode.TextDocument): UndoTracker {
    const key = document.uri.toString();
    let tracker = this.undoStates.get(key);
    if (!tracker) this.undoStates.set(key, (tracker = new UndoTracker(document.isDirty)));
    return tracker;
  }

  /** 진단 보고·관찰 기록을 켜는가: 시험·개발 모드 또는 스파이크 빌드 */
  get diagnostics(): boolean {
    return (
      this.context.extensionMode !== vscode.ExtensionMode.Production ||
      (typeof __ERD_SPIKE__ !== 'undefined' && __ERD_SPIKE__)
    );
  }

  private log(line: string): void {
    if (!this.diagnostics) return;
    this.output.appendLine(`[${new Date().toISOString()}] ${line}`);
    // 스모크 시험 출력에도 남긴다(출력 채널은 시험 실행기에서 보이지 않는다)
    if (this.context.extensionMode === vscode.ExtensionMode.Test) console.log(`erd-js: ${line}`);
  }

  /** 모드와 상관없이 출력 채널에 한 줄 남긴다(버린 메시지 등, design.md §2.1) */
  private warn(line: string): void {
    this.output.appendLine(`[${new Date().toISOString()}] ${line}`);
    if (this.context.extensionMode === vscode.ExtensionMode.Test) console.log(`erd-js: ${line}`);
  }

  private waitersFor(uri: vscode.Uri): DocumentWaiters {
    const key = uri.toString();
    let waiters = this.waiters.get(key);
    if (!waiters) {
      let resolveReady = (): void => undefined;
      let resolveSpike: (report: SpikeReport) => void = () => undefined;
      const ready = new Promise<void>((resolve) => (resolveReady = resolve));
      const spike = new Promise<SpikeReport>((resolve) => (resolveSpike = resolve));
      const created: DocumentWaiters = {
        settled: false,
        ready,
        resolveReady: () => {
          created.settled = true;
          resolveReady();
        },
        spike,
        resolveSpike,
        readyCount: 0,
      };
      waiters = created;
      this.waiters.set(key, waiters);
    }
    return waiters;
  }

  /** 이미 풀린 기다림을 새로 건다(같은 문서의 새 패널, 숨김 뒤 다시 보임). 시험이 먼저 기다리기 시작한 것은 그대로 둔다 */
  private rearm(uri: vscode.Uri): void {
    const key = uri.toString();
    const current = this.waiters.get(key);
    if (current?.settled !== true) return;
    this.waiters.delete(key);
    this.waitersFor(uri).readyCount = current.readyCount;
  }

  /** 편집기 동작 명령: 활성 ERD 편집기 패널의 엔진에서 실행한다. 활성 패널이 없으면 false */
  runAction(action: EditorAction): boolean {
    const sent = this.actions.run(action);
    this.log(`action ${action} → ${sent ? 'active panel' : 'no active panel'}`);
    return sent;
  }

  /** 활성 ERD 편집기의 AI 명령창을 열거나 닫는다. 활성 패널이 없으면 false */
  toggleAi(): boolean {
    return this.actions.post({ type: 'aiToggle' });
  }

  /**
   * 이 문서를 보이는 웹뷰에 PNG를 만들게 한다(subjectAreaId null이면 전체). 보이는 패널이 없거나 웹뷰가 만들지 못하면 이유를 담아 던진다.
   * 숨은 패널은 웹뷰가 없으므로(retainContextWhenHidden 없음) 고르지 않는다
   */
  captureImage(uri: vscode.Uri, subjectAreaId: string | null): Promise<CapturedImage> {
    const key = uri.toString();
    const found = [...this.panels].find(([, p]) => p.key === key && p.panel.visible);
    if (!found) return Promise.reject(new Error('ERD 편집기가 화면에 보여야 합니다'));
    const [panelId, { panel }] = found;
    const id = (this.nextImage += 1);
    return new Promise<CapturedImage>((resolve, reject) => {
      const timer = setTimeout(
        () => this.images.get(id)?.reject(new Error('시간이 너무 오래 걸려 그만뒀습니다')),
        IMAGE_TIMEOUT_MS,
      );
      const finish = (): void => {
        clearTimeout(timer);
        this.images.delete(id);
      };
      this.images.set(id, {
        panelId,
        resolve: (image) => {
          finish();
          resolve(image);
        },
        reject: (error) => {
          finish();
          reject(error);
        },
      });
      void panel.webview.postMessage({
        type: 'captureImage',
        id,
        subjectAreaId,
      } satisfies HostMessage);
    });
  }

  /** 패널의 웹뷰가 사라지면 그 패널에 건 PNG 요청을 끝낸다 */
  private dropImages(panelId: string): void {
    for (const pending of [...this.images.values()]) {
      if (pending.panelId === panelId) pending.reject(new Error('ERD 편집기가 닫혔습니다'));
    }
  }

  /** 시험 모드: 패널이 ready를 보내고 init을 받을 때까지 기다린다 */
  whenReady(uri: vscode.Uri): Promise<void> {
    return this.waitersFor(uri).ready;
  }

  /** 다른 확장이 AI 명령창에 서비스를 더한다 */
  registerAiService(service: AiService): vscode.Disposable {
    return this.ai.register(service);
  }

  /** 시험 모드: 이 문서의 패널들이 지금까지 보낸 ready 수 */
  readyCount(uri: vscode.Uri): number {
    return this.waiters.get(uri.toString())?.readyCount ?? 0;
  }

  /** 시험 모드: 웹뷰의 스파이크 보고(WebGL2·워커)를 기다린다 */
  spikeReport(uri: vscode.Uri): Promise<SpikeReport> {
    return this.waitersFor(uri).spike;
  }

  /**
   * 시험 모드: 웹뷰 편집 하나를 흉내 낸다(design.md §5.4). 시험용 패널을 잠깐 붙여 지금 버전을 기준으로 edit를 보내므로
   * 실제 웹뷰 편집과 같은 경로(충돌 판정 → 전체 교체 → ack, 다른 패널에는 update)를 탄다. 시험용 패널이 받은 답의 종류를 돌려준다.
   */
  async simulateEdit(uri: vscode.Uri, text: string): Promise<'ack' | 'update'> {
    const synced = this.documents.get(uri.toString());
    if (!synced) throw new Error(`no ERD editor panel is open for ${uri.toString()}`);
    return this.editThroughSync(synced, 'simulated', text);
  }

  /**
   * 문서 전체를 text로 바꾼다(가져오기 명령, design.md §5.2). 웹뷰 편집과 같은 host-sync 경로(충돌 판정 → WorkspaceEdit 하나 → 다른 패널에 update)를
   * 탄다. 열린 패널이 없으면 이 문서의 동기화를 잠깐 만들고 끝나면 치운다. 적용했으면 'ack', 버려졌거나 실패했으면 'update'
   */
  async replaceText(document: vscode.TextDocument, text: string): Promise<'ack' | 'update'> {
    const key = document.uri.toString();
    const synced = this.syncFor(document);
    try {
      return await this.editThroughSync(synced, 'command', text);
    } finally {
      if (synced.sync.panelCount === 0 && this.documents.get(key) === synced) {
        synced.subscription.dispose();
        this.documents.delete(key);
      }
    }
  }

  /** 잠깐 붙인 패널로 지금 버전을 기준 삼아 edit 하나를 보낸다. 그 패널이 받은 답의 종류를 돌려준다 */
  private async editThroughSync(
    synced: SyncedDocument,
    prefix: string,
    text: string,
  ): Promise<'ack' | 'update'> {
    const id = `${prefix}-${(this.nextPanel += 1)}`;
    let answer: 'ack' | 'update' = 'update';
    synced.sync.addPanel({
      id,
      post: (message: HostMessage) => {
        if (message.type === 'ack' || message.type === 'update') answer = message.type;
        return true;
      },
    });
    try {
      await synced.sync.receive(id, {
        type: 'edit',
        text,
        baseVersion: synced.document.version,
      });
    } finally {
      synced.sync.removePanel(id);
    }
    return answer;
  }

  /** 문서의 동기화를 얻는다(없으면 만들고 문서 변경을 구독한다) */
  private syncFor(document: vscode.TextDocument): SyncedDocument {
    const key = document.uri.toString();
    const existing = this.documents.get(key);
    if (existing) return existing;
    const name = document.uri.path.split('/').pop() ?? key;
    const adapter: SyncDocument = {
      fileName: document.fileName,
      get version() {
        return document.version;
      },
      getText: () => document.getText(),
      replace: (range, text) => this.applyReplace(document, range, text),
    };
    const sync = new HostSync(adapter, {
      themeKind: () => vscode.window.activeColorTheme.kind,
      diagnostics: this.diagnostics,
      log: (line) => this.log(`sync ${name}: ${line}`),
    });
    const subscription = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() !== key || event.contentChanges.length === 0) return;
      sync.documentChanged();
    });
    const synced: SyncedDocument = { sync, subscription, document };
    this.documents.set(key, synced);
    return synced;
  }

  /** host-sync의 전체 교체를 WorkspaceEdit 하나로 적용한다. 문서에는 달라진 줄만 쓴다 */
  private async applyReplace(
    document: vscode.TextDocument,
    range: TextRange,
    text: string,
  ): Promise<boolean> {
    const end = document.lineAt(document.lineCount - 1).range.end;
    // host-sync가 텍스트로 센 끝 위치와 문서의 끝이 다르면 문서의 끝을 쓴다(교체 뒤 남는 글자가 없게)
    if (range.end.line !== end.line || range.end.character !== end.character) {
      this.warn(
        `full-range mismatch: computed ${range.end.line}:${range.end.character}, document ${end.line}:${end.character}`,
      );
    }
    const edit = new vscode.WorkspaceEdit();
    // VS Code 문서는 줄바꿈이 한 가지다. 넣을 글을 그 줄바꿈에 맞춰야 바뀌지 않은 줄이 같다고 나온다
    const lf = normalizeEol(text);
    const next = document.eol === vscode.EndOfLine.CRLF ? lf.replace(/\n/g, '\r\n') : lf;
    const change = lineChange(document.getText(), next);
    const changed = new vscode.Range(
      document.positionAt(change.start),
      document.positionAt(change.end),
    );
    edit.replace(document.uri, changed, change.text);
    return vscode.workspace.applyEdit(edit);
  }

  resolveCustomTextEditor(document: vscode.TextDocument, panel: vscode.WebviewPanel): void {
    const dist = vscode.Uri.joinPath(this.context.extensionUri, 'dist');
    const webview = panel.webview;
    webview.options = panelWebviewOptions(dist);
    webview.html = webviewHtml({
      nonce: randomBytes(16).toString('base64'),
      cspSource: webview.cspSource,
      scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(dist, 'webview.js')).toString(),
    });
    const key = document.uri.toString();
    this.rearm(document.uri);
    const name = document.uri.path.split('/').pop() ?? key;
    this.log(`open ${name} v${document.version}`);

    const synced = this.syncFor(document);
    const panelId = `panel-${(this.nextPanel += 1)}`;
    synced.sync.addPanel({ id: panelId, post: (message) => webview.postMessage(message) });
    this.panels.set(panelId, { key, panel });
    this.actions.add(panelId, {
      get active() {
        return panel.active;
      },
      post: (message) => webview.postMessage(message),
    });

    const undo = this.undoFor(document);
    const postHistory = (): void => {
      void webview.postMessage({
        type: 'history',
        undo: undo.canUndo,
        redo: undo.canRedo,
      } satisfies HostMessage);
    };
    const offHistory = undo.subscribe(postHistory);

    const onMessage = webview.onDidReceiveMessage(async (raw: unknown) => {
      const message = parseWebviewMessage(raw);
      if (message === null) {
        const type =
          typeof raw === 'object' && raw !== null ? String(Reflect.get(raw, 'type')) : typeof raw;
        this.warn(`dropped malformed webview message (type ${type.slice(0, 40)}) from ${name}`);
        return;
      }
      switch (message.type) {
        case 'ready': {
          const placement = this.context.globalState.get(TOOLS_KEY);
          if (isToolPlacement(placement))
            void webview.postMessage({ type: 'tools', placement } satisfies HostMessage);
          await synced.sync.receive(panelId, message);
          postHistory();
          const ai = this.ai.state(document.uri);
          if (ai) void webview.postMessage({ type: 'aiState', state: ai } satisfies HostMessage);
          const waiters = this.waitersFor(document.uri);
          waiters.readyCount += 1;
          waiters.resolveReady();
          return;
        }
        case 'edit':
          await synced.sync.receive(panelId, message);
          return;
        case 'undo':
        case 'redo':
          this.log(`webview ${message.type} message → executeCommand('${message.type}')`);
          {
            const before = document.version;
            await vscode.commands.executeCommand(message.type);
            // 문서가 그대로면 기록이 비어 있다(추적 값이 실제보다 컸던 경우를 바로잡는다)
            if (document.version === before) undo.exhausted(message.type);
          }
          return;
        case 'clipboardWrite':
          this.log(`clipboardWrite (${message.text.length} chars)`);
          await vscode.env.clipboard.writeText(message.text);
          return;
        case 'clipboardRead': {
          const text = await vscode.env.clipboard.readText();
          this.log(`clipboardRead (${text.length} chars)`);
          void webview.postMessage({ type: 'clipboardText', text } satisfies HostMessage);
          return;
        }
        case 'tools':
          await this.context.globalState.update(TOOLS_KEY, message.placement);
          return;
        case 'runCommand':
          await this.runCommand(message.command, document.uri);
          return;
        case 'ai':
          await this.ai.handle(document, message.action);
          return;
        case 'image':
          this.images.get(message.id)?.resolve({ data: message.data, reduced: message.reduced });
          return;
        case 'imageFailed':
          this.images.get(message.id)?.reject(new Error(message.reason));
          return;
        case 'spike':
          this.log(
            `spike ${name}: webgl2=${message.webgl2} worker=${message.worker} ` +
              `mainThreadWarning=${message.mainThreadWarning} rendered=${message.rendered} ` +
              `loadErrors=${message.loadErrors}`,
          );
          this.waitersFor(document.uri).resolveSpike({
            webgl2: message.webgl2,
            worker: message.worker,
            mainThreadWarning: message.mainThreadWarning,
            rendered: message.rendered,
            loadErrors: message.loadErrors,
          });
          return;
        case 'log':
          this.log(`webview ${name}: ${message.text}`);
          return;
      }
    });

    // 숨기면 VS Code가 웹뷰를 버린다(retainContextWhenHidden 없음). 다시 보이면 ready가 다시 온다
    const onViewState = panel.onDidChangeViewState(() => {
      if (!panel.visible) {
        this.rearm(document.uri);
        this.dropImages(panelId);
      }
      this.log(`panel ${panelId} ${name} visible=${panel.visible}`);
    });

    // 테마 바뀜 → 이 패널에 theme. 숨은 패널은 받지 못하지만 다시 보일 때 init이 지금 테마를 싣는다(design.md §4.5)
    const onTheme = vscode.window.onDidChangeActiveColorTheme((theme) => {
      this.log(`theme ${theme.kind} → panel ${panelId} ${name}`);
      void webview.postMessage({ type: 'theme', themeKind: theme.kind } satisfies HostMessage);
    });

    panel.onDidDispose(() => {
      onMessage.dispose();
      offHistory();
      onViewState.dispose();
      onTheme.dispose();
      synced.sync.removePanel(panelId);
      this.actions.remove(panelId);
      this.panels.delete(panelId);
      this.dropImages(panelId);
      if (synced.sync.panelCount === 0) {
        synced.subscription.dispose();
        this.documents.delete(key);
      }
    });
  }

  /**
   * 웹뷰가 요청한 명령(검사기가 HostCommand 셋으로 좁혔다: 가져오기·내보내기·텍스트로 다시 열기). 이 문서의 URI를 넘겨
   * 등록한 명령(src/host/commands.ts)을 실행한다. 결과는 명령이 알림과 출력 채널로 보이므로 여기서는 예외만 남긴다
   */
  private async runCommand(command: HostCommand, uri: vscode.Uri): Promise<void> {
    try {
      await vscode.commands.executeCommand(command, uri);
    } catch (error) {
      this.warn(
        `command ${command} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
