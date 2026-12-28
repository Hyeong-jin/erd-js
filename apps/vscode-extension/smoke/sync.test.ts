// 스모크: 문서 동기화 (SPEC-VSCODE-001 AC-VSC-005, AC-VSC-009·010·013 스모크 부분, design.md §2.3·§2.6·§2.7·§5.4).
// 실제 VS Code에서 문서가 원본이고 VS Code가 실행 취소·저장을 가지는지, 열기·숨김·다시 보임·오류 텍스트가 문서를 바꾸지 않는지 본다.
// 웹뷰 편집은 시험 모드 도우미 simulateEdit(design.md §2.3 경로)로 흉내 낸다. 바꾸는 시험은 고정 데이터의 복사본을 쓴다.
import * as assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as vscode from 'vscode';
import { closeAll, copyFixture, fixture, sleep, testApi, until, within } from './helpers';

const lf = (text: string): string => text.replace(/\r\n/g, '\n');
/** 위치 없는 테이블의 자동 배치(워커)가 끝날 만큼 기다린다. 이 동안 웹뷰가 편집을 보내면 문서가 바뀐다 */
const SETTLE_MS = 1500;

async function openInErdEditor(uri: vscode.Uri): Promise<vscode.TextDocument> {
  const api = await testApi();
  await vscode.commands.executeCommand('vscode.openWith', uri, 'erdJs.erdEditor');
  await within(api.whenReady(uri), `ready ${uri.path}`);
  return vscode.workspace.openTextDocument(uri);
}

const ADDED_TABLE = 'table extra "추가" {\n  extra_id "추가번호" INTEGER [pk]\n}\n';
/** positioned.erd 표준 모양에 테이블 하나를 더한 텍스트(관계 줄 앞에 넣는다) */
const withExtraTable = (t0: string): string =>
  lf(t0).replace('rel member', `${ADDED_TABLE}rel member`);

suite('M2 sync: the text document is the source of truth (AC-VSC-005)', () => {
  teardown(closeAll);

  test('a webview edit is one full replacement; VS Code undo, redo and save own the document', async () => {
    const api = await testApi();
    const uri = copyFixture('positioned.erd');
    const doc = await openInErdEditor(uri);
    const t0 = doc.getText();
    const v0 = doc.version;
    const t1 = withExtraTable(t0);
    assert.notEqual(lf(t1), lf(t0));
    assert.equal(doc.isDirty, false);

    const answer = await api.simulateEdit(uri, t1);
    assert.equal(answer, 'ack');
    assert.equal(doc.isDirty, true);
    assert.equal(lf(doc.getText()), lf(t1));
    assert.equal(doc.version, v0 + 1);

    await vscode.commands.executeCommand('undo');
    await until(() => lf(doc.getText()) === lf(t0), 'undo back to T0');
    await vscode.commands.executeCommand('redo');
    await until(() => lf(doc.getText()) === lf(t1), 'redo to T1');

    await vscode.commands.executeCommand('workbench.action.files.save');
    await until(() => !doc.isDirty, 'saved (not dirty)');
    assert.equal(lf(readFileSync(uri.fsPath, 'utf8')), lf(t1));
  });

  test('the toolbar undo/redo state follows the VS Code undo stack', async () => {
    const api = await testApi();
    const uri = copyFixture('positioned.erd');
    const doc = await openInErdEditor(uri);
    const t0 = doc.getText();
    const t1 = withExtraTable(t0);
    assert.deepEqual(api.undoState(uri), { undo: false, redo: false });
    await api.simulateEdit(uri, t1);
    assert.deepEqual(api.undoState(uri), { undo: true, redo: false });
    await vscode.commands.executeCommand('undo');
    await until(() => lf(doc.getText()) === lf(t0), 'undo back to T0');
    assert.deepEqual(api.undoState(uri), { undo: false, redo: true });
    await vscode.commands.executeCommand('redo');
    await until(() => lf(doc.getText()) === lf(t1), 'redo to T1');
    assert.deepEqual(api.undoState(uri), { undo: true, redo: false });
  });

  // 낡은 기준 버전의 편집을 버리는 판정 표는 단위 시험(test/host-sync.test.ts, AC-VSC-008)이 맡는다.
  // 여기서는 외부 편집 뒤 새 기준 버전의 웹뷰 편집이 실제 VS Code에서 받아들여지는지만 본다
  test('after a foreign edit, a webview edit on the new version is applied as one replacement', async () => {
    const api = await testApi();
    const uri = copyFixture('positioned.erd');
    const doc = await openInErdEditor(uri);
    const t0 = doc.getText();
    // 웹뷰와 상관없는 외부 편집(옆 텍스트 편집기와 같은 경로): 끝에 빈 줄 하나
    const external = new vscode.WorkspaceEdit();
    external.insert(uri, doc.lineAt(doc.lineCount - 1).range.end, '\n');
    assert.equal(await vscode.workspace.applyEdit(external), true);
    const afterForeign = doc.getText();
    assert.notEqual(afterForeign, t0);

    // simulateEdit는 지금 버전을 기준으로 보낸다: 외부 편집 뒤의 기준이라 받아들여진다
    const answer = await api.simulateEdit(uri, withExtraTable(t0));
    assert.equal(answer, 'ack');
    assert.equal(lf(doc.getText()), lf(withExtraTable(t0)));
  });
});

suite(
  'M2 sync: opening, hiding and showing do not modify the document (AC-VSC-009, AC-VSC-013)',
  () => {
    teardown(closeAll);

    for (const name of ['unpositioned.erd', 'positioned.erd', 'crlf.erd']) {
      test(`${name}: not dirty after open and after hide/show, rebuilt from the document on show`, async () => {
        const api = await testApi();
        const uri = copyFixture(name);
        const doc = await openInErdEditor(uri);
        const opened = doc.version;
        await sleep(SETTLE_MS);
        assert.equal(doc.isDirty, false, 'dirty after open');
        assert.equal(doc.version, opened, 'version changed after open');
        const readyBefore = api.readyCount(uri);
        assert.ok(readyBefore >= 1);

        // 같은 편집기 그룹에 다른 파일을 열어 ERD 패널을 숨긴다
        const other = await vscode.workspace.openTextDocument(fixture('notes.txt'));
        await vscode.window.showTextDocument(other, { preview: false });
        await sleep(300);
        // 다시 보인다: 웹뷰가 처음처럼 ready → init으로 문서에서 다시 만든다(retainContextWhenHidden 없음)
        await vscode.commands.executeCommand('vscode.openWith', uri, 'erdJs.erdEditor');
        await until(() => api.readyCount(uri) > readyBefore, 'ready again after show');
        await within(api.whenReady(uri), 'whenReady after show');
        await sleep(SETTLE_MS);

        assert.equal(doc.isDirty, false, 'dirty after hide/show');
        assert.equal(doc.version, opened, 'version changed after hide/show');
        if (name === 'crlf.erd') {
          assert.ok(doc.getText().includes('\r\n'), 'document text lost CRLF');
          assert.ok(readFileSync(uri.fsPath, 'utf8').includes('\r\n'), 'disk lost CRLF');
        }
      });
    }
  },
);

suite('M2 sync: broken text opens read-only without modifying the document (AC-VSC-010)', () => {
  teardown(closeAll);

  test('broken.erd opens in the ERD editor and stays not dirty', async () => {
    const uri = copyFixture('broken.erd');
    const doc = await openInErdEditor(uri);
    const opened = doc.version;
    await sleep(SETTLE_MS);
    assert.equal(doc.isDirty, false);
    assert.equal(doc.version, opened);
  });
});
