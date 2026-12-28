// 스모크: M1 스파이크 자동 확인 (SPEC-VSCODE-001 plan.md M1-1, M1-2 경로 M, M1-4, M1-5, M1-7).
// 관찰값은 "SPIKE-OBSERVE <json>" 줄로 남기고(progress.md §E.2 M1 근거), 성공 판정만 assert로 건다.
// ERD_SMOKE_GPU=disabled(--disable-gpu로 띄운 구성)에서는 WebGL2·그림 결과를 판정하지 않고 기록만 한다.
import * as assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { erdAdapter, jsonAdapter } from '@erd-js/core/model';
import { postgresqlDdl } from '@erd-js/ddl';
import * as vscode from 'vscode';
import { activeTabInput, closeAll, copyFixture, fixture, testApi, until, within } from './helpers';

const gpuDisabled = process.env.ERD_SMOKE_GPU === 'disabled';
const observe = (name: string, value: unknown): void =>
  console.log(`SPIKE-OBSERVE ${JSON.stringify({ name, gpu: process.env.ERD_SMOKE_GPU, value })}`);
const sha = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, 16);

async function openInErdEditor(
  uri: vscode.Uri,
  viewType = 'erdJs.erdEditor',
): Promise<vscode.TextDocument> {
  const api = await testApi();
  await vscode.commands.executeCommand('vscode.openWith', uri, viewType);
  await within(api.whenReady(uri), `ready ${uri.path}`);
  return vscode.workspace.openTextDocument(uri);
}

function fullReplace(doc: vscode.TextDocument, text: string): vscode.WorkspaceEdit {
  const edit = new vscode.WorkspaceEdit();
  const end = doc.lineAt(doc.lineCount - 1).range.end;
  edit.replace(doc.uri, new vscode.Range(0, 0, end.line, end.character), text);
  return edit;
}

const ADDED_TABLE = 'table extra "추가" {\n  extra_id "추가번호" INTEGER [pk]\n}\n';
/** positioned.erd 표준 모양에 테이블 하나를 더한 텍스트(관계 줄 앞에 넣는다) */
const withExtraTable = (t0: string): string =>
  t0.replace(/\r\n/g, '\n').replace('rel member', `${ADDED_TABLE}rel member`);

suite('M1 spike: webview runtime (M1-1 WebGL2, M1-4 worker)', () => {
  teardown(closeAll);

  test('M1-1: positioned.erd renders with WebGL2 in the webview', async () => {
    const api = await testApi();
    const uri = copyFixture('positioned.erd');
    const report = api.spikeReport(uri);
    await openInErdEditor(uri);
    const result = await within(report, 'spike report (positioned)', 30_000);
    observe('M1-1 positioned.erd', result);
    if (gpuDisabled) return;
    assert.equal(result.webgl2, true);
    assert.equal(result.rendered, true);
    assert.equal(result.loadErrors, 0);
  });

  test('M1-4: unpositioned.erd lays out in a blob: module worker without the main-thread warning', async () => {
    const api = await testApi();
    const uri = copyFixture('unpositioned.erd');
    const report = api.spikeReport(uri);
    await openInErdEditor(uri);
    const result = await within(report, 'spike report (unpositioned)', 30_000);
    observe('M1-4 unpositioned.erd', result);
    if (gpuDisabled && !result.webgl2) return;
    assert.equal(result.worker, 'module');
    assert.equal(result.mainThreadWarning, false);
  });
});

suite('M1 spike: document behaviour', () => {
  teardown(closeAll);

  test('M1-2 route M: executeCommand undo/redo reverts a custom text editor document', async function () {
    if (gpuDisabled) this.skip();
    const uri = copyFixture('positioned.erd');
    const doc = await openInErdEditor(uri);
    const input = activeTabInput();
    assert.ok(input instanceof vscode.TabInputCustom && input.viewType === 'erdJs.erdEditor');
    const t0 = doc.getText();
    const v0 = doc.version;
    const t1 = withExtraTable(t0);
    assert.equal(await vscode.workspace.applyEdit(fullReplace(doc, t1)), true);
    assert.equal(doc.getText(), t1);
    assert.equal(doc.version, v0 + 1);
    assert.equal(doc.isDirty, true);

    await vscode.commands.executeCommand('undo');
    await until(() => doc.getText() === t0 || undefined, 'undo to revert the document', 5000);
    const afterUndo = { text: doc.getText() === t0, version: doc.version, dirty: doc.isDirty };
    await vscode.commands.executeCommand('redo');
    await until(() => doc.getText() === t1 || undefined, 'redo to reapply the edit', 5000);
    observe('M1-2 route M', { v0, afterEdit: v0 + 1, afterUndo, afterRedo: doc.version });
    assert.equal(afterUndo.text, true);
    assert.equal(afterUndo.dirty, false);
  });

  test('M1-7: a full replace with LF text keeps a CRLF document CRLF; the engine reads CRLF text', async function () {
    if (gpuDisabled) this.skip();
    const api = await testApi();
    const uri = copyFixture('crlf.erd');
    const report = api.spikeReport(uri);
    const doc = await openInErdEditor(uri);
    const opened = await within(report, 'spike report (crlf)', 30_000);
    assert.equal(doc.eol, vscode.EndOfLine.CRLF);
    const t1 = withExtraTable(doc.getText());
    assert.equal(t1.includes('\r\n'), false);
    assert.equal(await vscode.workspace.applyEdit(fullReplace(doc, t1)), true);
    const after = doc.getText();
    const observation = {
      engineLoadErrors: opened.loadErrors,
      eolAfterReplace: doc.eol === vscode.EndOfLine.CRLF ? 'CRLF' : 'LF',
      crlfCount: after.split('\r\n').length - 1,
      loneLfCount: after.replace(/\r\n/g, '').split('\n').length - 1,
      equalsLfTextNormalized: after.replace(/\r\n/g, '\n') === t1,
    };
    await doc.save();
    const disk = readFileSync(uri.fsPath, 'utf8');
    observe('M1-7 crlf.erd', {
      ...observation,
      diskHasCrlf: disk.includes('\r\n'),
      diskLoneLf: disk.replace(/\r\n/g, '').includes('\n'),
    });
    assert.equal(opened.loadErrors, 0);
    assert.equal(observation.eolAfterReplace, 'CRLF');
    assert.equal(observation.loneLfCount, 0);
    assert.equal(observation.equalsLfTextNormalized, true);
  });

  test('M1-5: the extension host bundle reads and serializes with core model/yaml and @erd-js/ddl', async () => {
    const api = await testApi();
    const text = readFileSync(fixture('positioned.erd').fsPath, 'utf8');
    const schema = erdAdapter.parse(text);
    const json = api.convert(text, 'erd', 'json');
    const ddl = api.convert(text, 'erd', 'postgresql.sql');
    const yaml = api.convert(text, 'erd', 'yaml');
    observe('M1-5 convert sha256/16', { json: sha(json), postgresql: sha(ddl), yaml: sha(yaml) });
    assert.equal(json, jsonAdapter.serialize(schema));
    assert.equal(ddl, postgresqlDdl.serialize(schema));
    assert.ok(yaml.startsWith('version: 1\n'));
  });

  test('observation: openWith erdJs.erdEditor on a plain .json the selector does not claim', async () => {
    const uri = copyFixture('plain.json');
    await vscode.commands.executeCommand('vscode.openWith', uri, 'erdJs.erdEditor');
    const input = await until(() => activeTabInput() ?? undefined, 'an active tab', 10_000).catch(
      () => undefined,
    );
    observe('openWith erdJs.erdEditor on plain.json', {
      kind:
        input instanceof vscode.TabInputCustom
          ? `custom:${input.viewType}`
          : input instanceof vscode.TabInputText
            ? 'text'
            : String(input),
    });
  });
});
