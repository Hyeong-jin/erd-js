// 스모크: 마크다운 미리보기 기여 (SPEC-MDVIEW-001 AC-MDV-017 스모크 부분, AC-MDV-021 문서 불변, design.md §7.1·§7.8).
// 스모크는 미리보기 DOM과 엔진을 볼 수 없다. markdown.api.render로 플러그인 연결을, 미리보기를 연 뒤 문서 상태로 문서 불변을 본다.
// 스파이크 S6(2026-11-18): --disable-extensions에서도 내장 마크다운 확장이 켜져 있고 기여 플러그인을 거친다.
import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';
import type { MarkdownExtensionApi } from '../src/logic/extension-api';
import { EXTENSION_ID, closeAll, fixture, sleep } from './helpers';

const SOURCE = '```erd\nerd 1\ntable a {\n}\n```\n';

async function render(): Promise<string> {
  const html = await vscode.commands.executeCommand<unknown>('markdown.api.render', SOURCE);
  return typeof html === 'string' ? html : '';
}

suite('markdown preview contribution (AC-MDV-017, AC-MDV-021)', () => {
  teardown(closeAll);

  test('markdown.api.render passes an erd fence through the contributed markdown-it plugin', async () => {
    let html = await render();
    if (!html.includes('data-erd-js="1"')) {
      // 내장 마크다운 확장이 늦게 켜질 수 있다: 마크다운 문서를 열어 깨운 뒤 한 번 더 본다
      const doc = await vscode.workspace.openTextDocument({
        language: 'markdown',
        content: '# x\n',
      });
      await vscode.window.showTextDocument(doc);
      await sleep(1500);
      html = await render();
    }
    assert.ok(html.includes('<div class="erd-js-block" data-erd-js="1"'), html);
    assert.ok(html.includes('class="language-erd"'), html);
  });

  test('activate returns only extendMarkdownIt and registers no commands of its own', async () => {
    const extension = vscode.extensions.getExtension<MarkdownExtensionApi>(EXTENSION_ID);
    assert.ok(extension);
    const api = await extension.activate();
    assert.deepEqual(Object.keys(api), ['extendMarkdownIt']);
    assert.equal(typeof api.extendMarkdownIt, 'function');
    // ERD 편집기(erd-js-vscode)의 erdJs.* 명령과 겹치지 않게 이 확장은 명령을 두지 않는다
    const commands = await vscode.commands.getCommands(true);
    assert.deepEqual(
      commands.filter((id) => id.startsWith('erdJs.')),
      [],
    );
  });

  // SPEC-MERMAID-001 AC-MMD-019, 스파이크 S1(1)·(2): 우리 fence 감싸기가 내장 Mermaid보다 먼저 erDiagram 펜스를 잡고,
  // 다른 mermaid 펜스는 내장 Mermaid가 그대로 그린다
  test('markdown.api.render turns erDiagram fences into erd blocks and leaves other mermaid fences to the built-in Mermaid', async () => {
    const source = Buffer.from(await vscode.workspace.fs.readFile(fixture('mermaid.md'))).toString(
      'utf8',
    );
    const renderSource = async (): Promise<string> => {
      const html = await vscode.commands.executeCommand<unknown>('markdown.api.render', source);
      return typeof html === 'string' ? html : '';
    };
    let html = await renderSource();
    if (!html.includes('data-erd-js="1"')) {
      // 내장 마크다운 확장이 늦게 켜질 수 있다: 마크다운 문서를 열어 깨운 뒤 한 번 더 본다
      const doc = await vscode.workspace.openTextDocument({
        language: 'markdown',
        content: '# x\n',
      });
      await vscode.window.showTextDocument(doc);
      await sleep(1500);
      html = await renderSource();
    }
    assert.equal(html.match(/data-erd-js="1"/g)?.length ?? 0, 2, html);
    const mermaidElements = [
      ...html.matchAll(/<(\w+)[^>]*\bclass="mermaid"[^>]*>([\s\S]*?)<\/\1>/g),
    ].map((m) => m[2] ?? '');
    for (const name of ['MEMBER', 'PURCHASE', 'AUTHOR', 'BOOK']) {
      assert.equal(mermaidElements.filter((body) => body.includes(name)).length, 0, html);
    }
    const flowchart = mermaidElements.filter(
      (body) => body.includes('flowchart LR') && body.includes('START_NODE'),
    );
    const sequence = mermaidElements.filter(
      (body) => body.includes('sequenceDiagram') && body.includes('ALICE_ACTOR'),
    );
    assert.equal(flowchart.length, 1, html);
    assert.equal(sequence.length, 1, html);
  });

  test('opening the preview of blocks.md leaves the document unchanged', async () => {
    const uri = fixture('blocks.md');
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc);
    const version = doc.version;
    await vscode.commands.executeCommand('markdown.showPreviewToSide', uri);
    await sleep(2000);
    assert.equal(doc.isDirty, false);
    assert.equal(doc.version, version);
  });
});
