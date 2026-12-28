// 확장 호스트 동기화 — 문서 하나의 상태 기계 (SPEC-VSCODE-001 REQ-VSC-005~008·013, design.md §2.2~§2.4·§2.6·§2.10).
//
// 텍스트 문서가 원본이고 VS Code가 저장·실행 취소를 가진다(D4). 이 모듈은 문서 하나에 붙은 패널들과 그 문서 사이를 맞춘다:
//   - 패널 목록(panels): 패널마다 마지막으로 보낸 버전(syncedVersion), 그 패널이 앞으로 보낼 수 있는 가장 낮은 기준 버전(floor)
//   - 변경 기록(history): 문서 버전마다 그 변경을 일으킨 쪽(패널 ID 또는 foreign)
//   - 적용 중인 자기 편집(pending)과 편집 큐(queue: 앞 적용이 끝나야 다음을 본다)
// 문서 조작(텍스트 읽기, 전체 교체)과 메시지 보내기는 주입받는다. vscode를 import하지 않는다(REQ-VSC-024).
import { documentFormat, sameText } from './format.ts';
import type { HostMessage, WebviewMessage } from './protocol.ts';

/** 문서 안 위치(0부터, character는 UTF-16 단위 — VS Code Position과 같다) */
export interface TextPosition {
  readonly line: number;
  readonly character: number;
}

export interface TextRange {
  readonly start: TextPosition;
  readonly end: TextPosition;
}

/** 동기화가 쓰는 문서 조작. 공급자가 vscode.TextDocument·WorkspaceEdit로 만든다 */
export interface SyncDocument {
  readonly fileName: string;
  /** 지금 문서 버전(VS Code는 내용 변경마다 1씩 올린다) */
  readonly version: number;
  getText(): string;
  /**
   * range를 text로 바꾸는 WorkspaceEdit 하나를 적용한다(= VS Code 실행 취소 한 단계). 적용됐으면 true.
   * VS Code처럼 적용 도중(약속이 풀리기 전) 문서 변경 알림 → documentChanged()가 올 수 있다.
   */
  replace(range: TextRange, text: string): PromiseLike<boolean>;
}

/** 패널 하나(웹뷰). post는 웹뷰가 메시지를 받았는지 돌려준다(숨은 웹뷰면 false) */
export interface SyncPanel {
  readonly id: string;
  post(message: HostMessage): boolean | PromiseLike<boolean>;
}

export interface HostSyncOptions {
  /** init에 넣는 지금 테마 종류(vscode.ColorThemeKind 숫자) */
  themeKind(): number;
  /** init에 넣는 진단 보고 켜기(시험·개발 모드, 스파이크 빌드) */
  readonly diagnostics?: boolean;
  /** 판정 기록(진단 출력 채널) */
  log?(line: string): void;
}

/** 변경을 일으킨 쪽이 패널이 아님(텍스트 편집기, VS Code 실행 취소, 디스크, 다른 확장) */
const FOREIGN = Symbol('foreign');

interface HistoryEntry {
  readonly version: number;
  readonly source: string | typeof FOREIGN;
}

interface PanelEntry {
  readonly panel: SyncPanel;
  /** 이 패널에 마지막으로 보낸 init·update·ack의 버전 */
  syncedVersion: number;
  /** 이 패널이 앞으로 보낼 수 있는 가장 낮은 기준 버전(init 버전, 받은 편집의 기준 버전 가운데 큰 값) */
  floor: number;
  /** 메시지가 닿지 않았다(숨김). 다시 보일 때 ready → init으로 맞춘다 */
  stale: boolean;
  /** ready마다 늘린다. 그 전에 보낸 메시지의 늦은 "닿지 않음" 결과가 새 상태를 덮지 않게 한다 */
  generation: number;
}

interface PendingEdit {
  readonly panelId: string;
  readonly text: string;
  /** 이 편집이 만든 문서 버전(documentChanged가 자기 편집으로 판정할 때 적는다) */
  version: number | null;
}

/**
 * 변경 기록 상한. 편집을 보내지 않는 패널이 오래 열려 있으면 floor가 오르지 않아 기록이 쌓인다.
 * 상한을 넘으면 오래된 항목부터 버리고, 버린 범위보다 오래된 기준 버전의 편집은 충돌로 본다(안전한 쪽, 편집을 버림).
 */
export const HISTORY_LIMIT = 1000;

/** 텍스트의 끝 위치. 줄 구분은 VS Code 텍스트 모델과 같이 CRLF·LF·CR이다 */
export function endPosition(text: string): TextPosition {
  const lines = text.split(/\r\n|\r|\n/);
  return { line: lines.length - 1, character: (lines.at(-1) ?? '').length };
}

/** 웹뷰 옵션: 스크립트 켜기, 리소스는 확장 dist/만(design.md §4.1). retainContextWhenHidden은 쓰지 않는다(§2.6, S1) */
export function panelWebviewOptions<U>(distRoot: U): {
  enableScripts: true;
  localResourceRoots: U[];
} {
  return { enableScripts: true, localResourceRoots: [distRoot] };
}

// @MX:NOTE: [AUTO] retainContextWhenHidden을 일부러 두지 않는다(design.md §2.6, S1): 숨기면 웹뷰를 버리고 다시 보일 때 문서에서 다시 만든다
/** registerCustomEditorProvider 옵션. 숨은 패널의 웹뷰를 붙잡지 않는다 */
export function editorRegistrationOptions(): {
  webviewOptions: { retainContextWhenHidden?: boolean };
} {
  return { webviewOptions: {} };
}

export class HostSync {
  private readonly panels = new Map<string, PanelEntry>();
  private history: HistoryEntry[] = [];
  /** 이 버전까지의 기록은 버렸다(이보다 오래된 기준 버전은 판정할 수 없다) */
  private prunedThrough: number;
  private pending: PendingEdit | null = null;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    private readonly document: SyncDocument,
    private readonly options: HostSyncOptions,
  ) {
    this.prunedThrough = document.version;
  }

  get panelCount(): number {
    return this.panels.size;
  }

  addPanel(panel: SyncPanel): void {
    const version = this.document.version;
    this.panels.set(panel.id, {
      panel,
      syncedVersion: version,
      floor: version,
      stale: false,
      generation: 0,
    });
  }

  removePanel(id: string): void {
    this.panels.delete(id);
    this.prune();
  }

  /** 이 패널이 메시지를 받지 못해 다시 맞춰야 하는가(시험·진단용) */
  needsResync(id: string): boolean {
    return this.panels.get(id)?.stale ?? false;
  }

  /** 패널에서 온(모양 검사를 마친) 메시지를 처리한다. ready·edit만 여기서 다루고 나머지는 공급자가 다룬다 */
  receive(panelId: string, message: WebviewMessage): Promise<void> {
    const entry = this.panels.get(panelId);
    if (!entry) {
      this.options.log?.(`message ${message.type} from unknown panel ${panelId} ignored`);
      return Promise.resolve();
    }
    if (message.type === 'ready') {
      this.ready(entry);
      return Promise.resolve();
    }
    if (message.type !== 'edit') return Promise.resolve();
    const run = this.queue.then(() => this.applyEdit(panelId, message.text, message.baseVersion));
    this.queue = run.catch(() => undefined);
    return run;
  }

  // @MX:WARN: [AUTO] 자기 편집 판정은 비동기 applyEdit 도중 오는 변경 알림의 순서에 기댄다
  // @MX:REASON: VS Code는 applyEdit 약속이 풀리기 전에 onDidChangeTextDocument를 낸다. 그때 pending과 줄바꿈 맞춤 비교로 같으면 자기 편집이다. 비교에서 줄바꿈 맞춤을 빼면 CRLF 문서에서 자기 편집이 foreign으로 판정되어 보낸 패널에 메아리(update)가 돌아간다. 알림이 늦게 오면 foreign으로 판정되지만 그 패널은 lastText와 같아 다시 불러오지 않는다
  /** 문서 내용이 바뀌었다(onDidChangeTextDocument, 내용 변경이 있을 때만 부른다) */
  documentChanged(): void {
    const version = this.document.version;
    const text = this.document.getText();
    const pending = this.pending;
    if (pending !== null && pending.version === null && sameText(text, pending.text)) {
      pending.version = version;
      this.record({ version, source: pending.panelId });
      this.options.log?.(`v${version} self (${pending.panelId})`);
      for (const entry of this.panels.values()) {
        if (entry.panel.id !== pending.panelId) this.send(entry, { type: 'update', text, version });
      }
    } else {
      this.record({ version, source: FOREIGN });
      this.options.log?.(`v${version} foreign`);
      for (const entry of this.panels.values()) this.send(entry, { type: 'update', text, version });
    }
    this.prune();
  }

  private ready(entry: PanelEntry): void {
    entry.generation += 1;
    entry.stale = false;
    const version = this.document.version;
    entry.floor = version;
    this.send(entry, {
      type: 'init',
      text: this.document.getText(),
      version,
      format: documentFormat(this.document.fileName),
      themeKind: this.options.themeKind(),
      diagnostics: this.options.diagnostics === true,
    });
    this.prune();
  }

  // @MX:ANCHOR: [AUTO] 웹뷰 편집을 문서에 쓰는 유일한 경로(충돌 판정 → 전체 교체 → ack/update)
  // @MX:REASON: 공급자의 웹뷰 메시지, 시험 모드 simulateEdit, 가져오기 명령(commands.ts → provider.replaceText)이 모두 이 경로로 문서를 바꾼다(fan-in 3). 충돌 판정이 틀리면 다른 쪽의 변경을 덮어쓴다(REQ-VSC-008)
  private async applyEdit(panelId: string, text: string, baseVersion: number): Promise<void> {
    const entry = this.panels.get(panelId);
    // 큐에서 기다리는 동안 패널이 닫혔다
    if (!entry) return;
    const current = this.document.version;
    if (baseVersion <= current) entry.floor = Math.max(entry.floor, baseVersion);
    if (this.conflicts(panelId, baseVersion)) {
      this.options.log?.(
        `edit from ${panelId} on v${baseVersion} discarded (document v${current})`,
      );
      this.send(entry, { type: 'update', text: this.document.getText(), version: current });
      return;
    }
    const before = this.document.getText();
    if (sameText(text, before)) {
      // 바꿀 것이 없다: 실행 취소 단계를 만들지 않는다
      this.send(entry, { type: 'ack', version: current });
      return;
    }
    const pending: PendingEdit = { panelId, text, version: null };
    this.pending = pending;
    let applied = false;
    try {
      applied = await this.document.replace(
        { start: { line: 0, character: 0 }, end: endPosition(before) },
        text,
      );
    } catch (error) {
      // 적용하지 못한 것으로 본다(applied는 false 그대로)
      this.options.log?.(`applyEdit from ${panelId} threw: ${String(error)}`);
    } finally {
      this.pending = null;
    }
    const target = this.panels.get(panelId);
    if (!target) return;
    if (applied) {
      // 자기 편집 알림이 아직 오지 않았으면 지금 버전으로 답한다(늦은 알림은 foreign으로 와도 lastText와 같다)
      this.send(target, { type: 'ack', version: pending.version ?? this.document.version });
    } else {
      this.send(target, {
        type: 'update',
        text: this.document.getText(),
        version: this.document.version,
      });
    }
    this.prune();
  }

  /** 기준 버전 뒤에 그 패널이 아닌 쪽의 변경이 있는가(판정할 수 없는 기준 버전도 충돌로 본다) */
  private conflicts(panelId: string, baseVersion: number): boolean {
    if (baseVersion > this.document.version || baseVersion < this.prunedThrough) return true;
    return this.history.some((h) => h.version > baseVersion && h.source !== panelId);
  }

  private record(entry: HistoryEntry): void {
    this.history.push(entry);
  }

  /** 모든 패널이 더는 기준으로 쓸 수 없는 오래된 기록과, 상한을 넘은 기록을 버린다 */
  private prune(): void {
    let floor = this.document.version;
    for (const entry of this.panels.values()) floor = Math.min(floor, entry.floor);
    const overflow = this.history.at(-HISTORY_LIMIT - 1);
    if (overflow !== undefined) floor = Math.max(floor, overflow.version);
    if (floor <= this.prunedThrough) return;
    this.history = this.history.filter((h) => h.version > floor);
    this.prunedThrough = floor;
  }

  private send(entry: PanelEntry, message: HostMessage): void {
    if (message.type === 'init' || message.type === 'update' || message.type === 'ack') {
      entry.syncedVersion = message.version;
    }
    const generation = entry.generation;
    const markStale = (delivered: boolean): void => {
      if (!delivered && entry.generation === generation) {
        entry.stale = true;
        this.options.log?.(`panel ${entry.panel.id} did not receive ${message.type} (hidden)`);
      }
    };
    const result = entry.panel.post(message);
    if (typeof result === 'boolean') markStale(result);
    else result.then(markStale, () => markStale(false));
  }
}
