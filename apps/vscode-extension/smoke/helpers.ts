// 스모크 시험 도우미 (SPEC-VSCODE-001 design.md §7.2). 실제 VS Code 확장 호스트에서 mocha로 돈다.
// 고친 내용이 고정 데이터에 남지 않도록, 바꾸는 시험은 고정 데이터를 .vscode-test/smoke-work/(무시 목록) 아래로 복사해 쓴다.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';
import type { ErdExtensionApi, ErdTestApi } from '../src/host/extension';

export const EXTENSION_ID = 'erd-js.erd-js-vscode';

export function extensionRoot(): string {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  if (!extension) throw new Error(`extension ${EXTENSION_ID} is not installed in the test host`);
  return extension.extensionPath;
}

export async function testApi(): Promise<ErdExtensionApi & ErdTestApi> {
  const extension = vscode.extensions.getExtension<ErdExtensionApi & Partial<ErdTestApi>>(
    EXTENSION_ID,
  );
  if (!extension) throw new Error(`extension ${EXTENSION_ID} is not installed in the test host`);
  const api = await extension.activate();
  if (!api.whenReady) throw new Error('the test-mode API is missing (extensionMode is not Test?)');
  return api as ErdExtensionApi & ErdTestApi;
}

export function fixture(name: string): vscode.Uri {
  return vscode.Uri.file(join(extensionRoot(), 'smoke', 'fixtures', name));
}

let copies = 0;
/** 고정 데이터를 작업 폴더에 새 이름으로 복사한다(이름의 확장자는 그대로) */
export function copyFixture(name: string): vscode.Uri {
  const dir = join(extensionRoot(), '.vscode-test', 'smoke-work');
  mkdirSync(dir, { recursive: true });
  copies += 1;
  const target = join(dir, `${Date.now()}-${copies}-${name}`);
  copyFileSync(join(extensionRoot(), 'smoke', 'fixtures', name), target);
  return vscode.Uri.file(target);
}

export const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** 조건이 참이 될 때까지 기다린다 */
export async function until<T>(read: () => T | undefined, what: string, ms = 20_000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = read();
    if (value !== undefined && value !== null && value !== false) return value;
    if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(50);
  }
}

/** 시간 제한이 있는 기다림 */
export function within<T>(promise: Promise<T>, what: string, ms = 20_000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timed out: ${what}`)), ms)),
  ]);
}

export function activeTabInput(): unknown {
  return vscode.window.tabGroups.activeTabGroup.activeTab?.input;
}

/** 모든 편집기를 닫는다. 바뀐 문서는 작업 폴더의 복사본뿐이므로 저장해 닫기 확인 창을 피한다(고정 데이터는 바꾸지 않는다) */
export async function closeAll(): Promise<void> {
  for (const doc of vscode.workspace.textDocuments) {
    if (doc.isDirty && doc.uri.fsPath.includes('smoke-work')) await doc.save();
  }
  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
}
