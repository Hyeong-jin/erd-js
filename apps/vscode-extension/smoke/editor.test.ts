// 스모크: 사용자 지정 편집기 열기와 암묵적 활성화 (SPEC-VSCODE-001 AC-VSC-002 스모크 부분).
import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import { EXTENSION_ID, activeTabInput, closeAll, fixture, testApi, until, within } from './helpers';

suite('ERD editor opens .erd files (AC-VSC-002)', () => {
  teardown(closeAll);

  test('vscode.open on positioned.erd opens erdJs.erdEditor and activates the extension', async () => {
    const uri = fixture('positioned.erd');
    await vscode.commands.executeCommand('vscode.open', uri);
    const input = await until(() => {
      const tab = activeTabInput();
      return tab instanceof vscode.TabInputCustom ? tab : undefined;
    }, 'a custom editor tab');
    assert.equal(input.viewType, 'erdJs.erdEditor');
    assert.equal(input.uri.toString(), uri.toString());
    assert.equal(vscode.extensions.getExtension(EXTENSION_ID)?.isActive, true);
    const api = await testApi();
    await within(api.whenReady(uri), 'panel ready');
    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    assert.equal(doc?.isDirty, false);
  });
});
