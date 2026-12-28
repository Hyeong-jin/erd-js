// AI 대화 기록을 확장의 저장 폴더(globalStorageUri)에 둔다. 작업 폴더 없이 연 파일도 기록이 남고, 여러 창이 서로의 문서 기록을 덮지 않는다.
// 이 컴퓨터에만 있고 .erd 파일이나 설정 동기화에는 들어가지 않는다.
import type { AiHistoryStore } from '@erd-js/ai';
import * as vscode from 'vscode';
import {
  historyFileName,
  movedUri,
  readHistory,
  writeHistory,
  type HistoryFile,
} from '../logic/ai-history';

export class AiHistory {
  private readonly folder: vscode.Uri;
  /** 읽기와 쓰기는 부른 차례대로 한다(닫자마자 다시 연 문서가 옛 기록을 읽지 않게) */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    context: vscode.ExtensionContext,
    private readonly warn: (text: string) => void,
  ) {
    this.folder = vscode.Uri.joinPath(context.globalStorageUri, 'ai-history');
    context.subscriptions.push(
      // 바뀐 이름으로 문서가 다시 열리기 전에 기록부터 옮긴다
      vscode.workspace.onWillRenameFiles((event) => {
        event.waitUntil(
          this.move(event.files.map((f) => [f.oldUri.toString(), f.newUri.toString()] as const)),
        );
      }),
    );
  }

  store(document: vscode.Uri): AiHistoryStore | undefined {
    // 저장하지 않은 새 문서의 주소는 다른 문서가 다시 쓴다
    if (document.scheme === 'untitled') return undefined;
    const uri = document.toString();
    return {
      load: () =>
        this.next(async () => (await this.read(historyFileName(uri)))?.conversations ?? []),
      save: (conversations) => {
        void this.next(() => this.write({ uri, conversations }));
      },
    };
  }

  private next<T>(work: () => Promise<T>): Promise<T> {
    const result = this.queue.then(work);
    this.queue = result.catch((error: unknown) => this.warn(`ai history: ${String(error)}`));
    return result;
  }

  private async read(name: string): Promise<HistoryFile | null> {
    try {
      const bytes = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(this.folder, name));
      return readHistory(new TextDecoder().decode(bytes));
    } catch {
      return null;
    }
  }

  private async write(file: HistoryFile): Promise<void> {
    const target = vscode.Uri.joinPath(this.folder, historyFileName(file.uri));
    if (file.conversations.length === 0) {
      if (await this.read(historyFileName(file.uri))) await vscode.workspace.fs.delete(target);
      return;
    }
    await vscode.workspace.fs.createDirectory(this.folder);
    await vscode.workspace.fs.writeFile(target, new TextEncoder().encode(writeHistory(file)));
  }

  private move(renamed: readonly (readonly [string, string])[]): Promise<void> {
    return this.next(async () => {
      let names: [string, vscode.FileType][];
      try {
        names = await vscode.workspace.fs.readDirectory(this.folder);
      } catch {
        return; // 기록이 아직 없다
      }
      for (const [name] of names) {
        const file = await this.read(name);
        if (!file) continue;
        for (const [from, to] of renamed) {
          const uri = movedUri(file.uri, from, to);
          if (uri === null) continue;
          await this.write({ ...file, uri });
          await vscode.workspace.fs.delete(vscode.Uri.joinPath(this.folder, name));
          break;
        }
      }
    }).catch(() => undefined);
  }
}
