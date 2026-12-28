// 스모크: 명령 다섯 개 (SPEC-VSCODE-001 AC-VSC-004 스모크 부분, AC-VSC-020~023, design.md §5.1·§5.3).
// 명령은 프로그램 호출 인자로 선택 창·대화 상자를 건너뛰고, 결과는 executeCommand의 반환값(CommandResult)으로만 판정한다.
// 출력 채널·알림은 판정하지 않는다. 파일을 쓰는 시험은 .vscode-test/smoke-work/ 아래 시험이 만든 폴더에만 쓴다.
import * as assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { erdAdapter, jsonAdapter, type Schema } from '@erd-js/core/model';
import { yamlAdapter } from '@erd-js/core/yaml';
import { postgresqlDdl } from '@erd-js/ddl';
import * as vscode from 'vscode';
import type { CommandResult } from '../src/logic/protocol';
import {
  activeTabInput,
  closeAll,
  copyFixture,
  extensionRoot,
  fixture,
  sleep,
  testApi,
  until,
  within,
} from './helpers';

const COMMANDS = [
  'erdJs.newDiagram',
  'erdJs.openInErdEditor',
  'erdJs.reopenAsText',
  'erdJs.export',
  'erdJs.import',
];
/** 위치 없는 테이블의 자동 배치가 끝날 만큼 기다린다(그 사이 웹뷰가 편집을 보내면 문서가 바뀐다) */
const SETTLE_MS = 1500;
const lf = (text: string): string => text.replace(/\r\n/g, '\n');
const EMPTY: Schema = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };

const run = (command: string, ...args: unknown[]): Thenable<CommandResult> =>
  vscode.commands.executeCommand<CommandResult>(command, ...args);

let folders = 0;
/** 이 시험만 쓰는 빈 폴더(작업 폴더 아래, 무시 목록) */
function emptyFolder(): string {
  folders += 1;
  const dir = join(extensionRoot(), '.vscode-test', 'smoke-work', `cmd-${Date.now()}-${folders}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

async function openInErdEditor(uri: vscode.Uri): Promise<vscode.TextDocument> {
  const api = await testApi();
  await vscode.commands.executeCommand('vscode.openWith', uri, 'erdJs.erdEditor');
  await within(api.whenReady(uri), `ready ${uri.path}`);
  return vscode.workspace.openTextDocument(uri);
}

const customTab = (): vscode.TabInputCustom | undefined => {
  const input = activeTabInput();
  return input instanceof vscode.TabInputCustom ? input : undefined;
};
const textTab = (): vscode.TabInputText | undefined => {
  const input = activeTabInput();
  return input instanceof vscode.TabInputText ? input : undefined;
};
const erdTabs = (): number =>
  vscode.window.tabGroups.all
    .flatMap((group) => group.tabs)
    .filter((tab) => tab.input instanceof vscode.TabInputCustom)
    .filter((tab) => (tab.input as vscode.TabInputCustom).viewType === 'erdJs.erdEditor').length;

suite('M4 commands are registered (AC-VSC-004)', () => {
  test('getCommands lists all five command IDs', async () => {
    await testApi();
    const all = await vscode.commands.getCommands(true);
    for (const id of COMMANDS) assert.ok(all.includes(id), `missing ${id}`);
  });
});

suite('M4 newDiagram (AC-VSC-020)', () => {
  teardown(closeAll);

  test('writes the canonical empty diagram for the four ERD names, refuses other names and existing files', async () => {
    const api = await testApi();
    const dir = emptyFolder();
    const expected: Record<string, string> = {
      'n.erd': erdAdapter.serialize(EMPTY),
      'n.erd.json': jsonAdapter.serialize(EMPTY),
      'n.erd.yaml': yamlAdapter.serialize(EMPTY),
      'n.erd.yml': yamlAdapter.serialize(EMPTY),
    };
    for (const [name, text] of Object.entries(expected)) {
      const target = vscode.Uri.file(join(dir, name));
      const result = await run('erdJs.newDiagram', { target });
      assert.deepEqual(result, { ok: true, target: target.toString() }, name);
      assert.equal(readFileSync(target.fsPath, 'utf8'), text, `${name} content`);
      const tab = await until(customTab, `${name} custom editor tab`);
      assert.equal(tab.viewType, 'erdJs.erdEditor');
      assert.equal(tab.uri.toString(), target.toString());
      await within(api.whenReady(target), `${name} ready`);
      const doc = await vscode.workspace.openTextDocument(target);
      assert.equal(doc.isDirty, false, `${name} dirty`);
    }
    assert.ok(expected['n.erd']?.startsWith('erd 1'));

    const txt = vscode.Uri.file(join(dir, 'n.txt'));
    const refused = await run('erdJs.newDiagram', { target: txt });
    assert.equal(refused.ok, false);
    assert.equal(existsSync(txt.fsPath), false);

    const erd = vscode.Uri.file(join(dir, 'n.erd'));
    const before = readFileSync(erd.fsPath);
    const again = await run('erdJs.newDiagram', { target: erd });
    assert.equal(again.ok, false);
    assert.deepEqual(readFileSync(erd.fsPath), before);
  });
});

suite('M4 openInErdEditor and reopenAsText (AC-VSC-021)', () => {
  teardown(closeAll);

  test('(가) a plain .json opens in the ERD editor on request and goes back to text', async () => {
    const api = await testApi();
    const uri = copyFixture('plain.json');
    await vscode.commands.executeCommand('vscode.open', uri);
    await until(() => textTab()?.uri.toString() === uri.toString(), 'plain.json text tab');
    const doc = await vscode.workspace.openTextDocument(uri);

    const opened = await run('erdJs.openInErdEditor', uri);
    assert.deepEqual(opened, { ok: true });
    const tab = await until(customTab, 'ERD editor tab');
    assert.equal(tab.viewType, 'erdJs.erdEditor');
    assert.equal(tab.uri.toString(), uri.toString());
    await within(api.whenReady(uri), 'plain.json ready');
    await sleep(SETTLE_MS);
    assert.equal(doc.isDirty, false, 'dirty after openInErdEditor');

    const reopened = await run('erdJs.reopenAsText', uri);
    assert.deepEqual(reopened, { ok: true });
    await until(() => textTab()?.uri.toString() === uri.toString(), 'text tab again');
    assert.equal(doc.isDirty, false, 'dirty after reopenAsText');
  });

  for (const name of ['notes.txt', 'golden.sql']) {
    test(`(나) ${name} has no format: stays in the text editor with a reason`, async () => {
      await testApi();
      const uri = fixture(name);
      await vscode.commands.executeCommand('vscode.open', uri);
      await until(() => textTab()?.uri.toString() === uri.toString(), `${name} text tab`);

      const result = await run('erdJs.openInErdEditor', uri);
      assert.equal(result.ok, false);
      assert.ok(!result.ok && result.reason !== '', 'empty reason');
      await sleep(300);
      assert.equal(textTab()?.uri.toString(), uri.toString());
      assert.equal(erdTabs(), 0);
    });
  }
});

suite('M4 export (AC-VSC-022)', () => {
  teardown(closeAll);

  test('golden.erd exports to PostgreSQL DDL; broken.erd writes nothing and returns error lines', async () => {
    const dir = emptyFolder();
    const source = join(extensionRoot(), '../../packages/ddl/test/fixtures/golden.erd');
    const golden = vscode.Uri.file(join(dir, 'golden.erd'));
    await vscode.workspace.fs.copy(vscode.Uri.file(source), golden);
    const doc = await openInErdEditor(golden);
    const text = doc.getText();

    const t1 = vscode.Uri.file(join(dir, 'out.postgresql.sql'));
    const first = await run('erdJs.export', { format: 'postgresql.sql', target: t1 });
    assert.deepEqual(first, { ok: true, target: t1.toString() });
    const schema = erdAdapter.read?.(text).schema as Schema;
    assert.equal(readFileSync(t1.fsPath, 'utf8'), postgresqlDdl.serialize(schema));
    assert.equal(doc.isDirty, false);

    await closeAll();
    const broken = copyFixture('broken.erd');
    await openInErdEditor(broken);
    const t2 = vscode.Uri.file(join(dir, 'broken.json'));
    const second = await run('erdJs.export', { format: 'json', target: t2 });
    assert.equal(second.ok, false);
    assert.deepEqual(!second.ok && second.errors?.map((e) => e.line), [3, 5]);
    assert.equal(existsSync(t2.fsPath), false);
  });
});

suite('PNG export', () => {
  teardown(closeAll);

  /** PNG 머리에서 읽은 크기 */
  const sizeOf = (uri: vscode.Uri): [number, number] => {
    const bytes = readFileSync(uri.fsPath);
    assert.equal(bytes.subarray(1, 4).toString('latin1'), 'PNG');
    return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
  };

  test('writes the whole diagram and one subject area without touching the document', async () => {
    const dir = emptyFolder();
    const source = join(extensionRoot(), '../../packages/ddl/test/fixtures/golden.erd');
    const schema = erdAdapter.read?.(readFileSync(source, 'utf8')).schema as Schema;
    const [first] = schema.tables;
    assert.ok(first);
    schema.tables.forEach((t, i) => (t.position = { x: i * 500, y: i * 100 }));
    schema.subjectAreas = [{ id: 'one', name: '하나', tableIds: [first.id] }];
    const uri = vscode.Uri.file(join(dir, 'shop.erd'));
    await vscode.workspace.fs.writeFile(
      uri,
      new TextEncoder().encode(erdAdapter.serialize(schema)),
    );
    const doc = await openInErdEditor(uri);
    const area = (erdAdapter.read?.(doc.getText()).schema as Schema).subjectAreas[0]?.id;
    const whole = vscode.Uri.file(join(dir, 'shop.png'));
    const one = vscode.Uri.file(join(dir, 'shop.one.png'));
    const png = (target: vscode.Uri, subjectAreaId?: string): Thenable<CommandResult> =>
      run('erdJs.export', { format: 'png', target, subjectAreaId });
    assert.deepEqual(await png(whole), { ok: true, target: whole.toString() });
    assert.deepEqual(await png(one, area), { ok: true, target: one.toString() });
    const [w, h] = sizeOf(whole);
    const [aw, ah] = sizeOf(one);
    assert.ok(w > 2 * 1500 && h > 2 * 300, `whole ${w}x${h}`);
    assert.ok(aw > 200 && aw < w / 2 && ah < h, `area ${aw}x${ah}`);
    assert.equal(doc.isDirty, false);

    const none = vscode.Uri.file(join(dir, 'none.png'));
    assert.equal((await png(none, 'no-such-area')).ok, false);
    assert.equal(existsSync(none.fsPath), false);
  });
});

suite('M4 import (AC-VSC-023)', () => {
  teardown(closeAll);

  test('DDL replaces the document in one undoable edit; unreadable sources leave it alone', async () => {
    const uri = copyFixture('positioned.erd');
    const doc = await openInErdEditor(uri);
    const t0 = doc.getText();
    const v0 = doc.version;

    const sqlUri = fixture('golden.sql');
    const sql = readFileSync(sqlUri.fsPath, 'utf8');
    const viewLine = sql.split('\n').findIndex((line) => line.startsWith('CREATE VIEW')) + 1;
    const imported = await run('erdJs.import', { source: sqlUri, dialect: 'postgresql' });
    assert.equal(imported.ok, true, JSON.stringify(imported));
    assert.ok(imported.ok && 'skipped' in imported);
    assert.equal(imported.skipped.length, 1);
    assert.equal(imported.skipped[0]?.line, viewLine);
    const expected = erdAdapter.serialize(postgresqlDdl.read?.(sql).schema as Schema);
    assert.equal(lf(doc.getText()), lf(expected));
    assert.equal(erdAdapter.parse(doc.getText()).tables.length, 3);
    assert.equal(imported.version, doc.version);
    await sleep(SETTLE_MS);
    assert.equal(doc.version, v0 + 1, 'version must grow exactly once');

    await vscode.commands.executeCommand('undo');
    await until(() => doc.getText() === t0, 'undo back to T0');

    const beforeNoTable = { text: doc.getText(), version: doc.version };
    const noTable = await run('erdJs.import', {
      source: fixture('no-table.sql'),
      dialect: 'postgresql',
    });
    assert.equal(noTable.ok, false);
    assert.ok(!noTable.ok && noTable.reason !== '');
    assert.equal(doc.getText(), beforeNoTable.text);
    assert.equal(doc.version, beforeNoTable.version);

    const broken = await run('erdJs.import', { source: fixture('broken.erd') });
    assert.equal(broken.ok, false);
    assert.deepEqual(!broken.ok && broken.errors?.map((e) => e.line), [3, 5]);
    assert.equal(doc.getText(), t0);
    assert.equal(doc.version, beforeNoTable.version);
  });
});
