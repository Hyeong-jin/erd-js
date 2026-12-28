// 스모크 시험 도우미. 실제 VS Code 확장 호스트에서 mocha로 돈다(apps/vscode-extension/smoke/helpers.ts에서 이 확장이 쓰는 것만 옮겼다).
import { join } from 'node:path';
import * as vscode from 'vscode';

export const EXTENSION_ID = 'erd-js.erd-js-markdown';

export function extensionRoot(): string {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  if (!extension) throw new Error(`extension ${EXTENSION_ID} is not installed in the test host`);
  return extension.extensionPath;
}

export function fixture(name: string): vscode.Uri {
  return vscode.Uri.file(join(extensionRoot(), 'smoke', 'fixtures', name));
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 모든 편집기를 닫는다. 이 확장의 시험은 문서를 고치지 않으므로 저장 확인 창이 뜨지 않는다 */
export async function closeAll(): Promise<void> {
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}
