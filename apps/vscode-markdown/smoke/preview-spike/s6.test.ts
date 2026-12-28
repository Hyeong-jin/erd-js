// 스파이크 S6 (SPEC-MDVIEW-001 plan.md §F M3, R10, design.md §7.8): 스모크 실행 환경에서 markdown.api.render가 있고
// 기여한 markdown-it 플러그인을 거치는지 본다. 관찰값은 "SPIKE-OBSERVE <json>" 줄로 남기고 판정만 assert로 건다.
// smoke/preview-spike/vscode-test.mjs의 두 구성(--disable-extensions / 격리 폴더 대체)이 이 파일을 돌린다. 기본 스모크(out/smoke)에는 들지 않는다.
import * as assert from 'node:assert/strict';
import * as vscode from 'vscode';

const SPIKE_ID = 'erd-js.erd-js-preview-spike';
const MARKDOWN_ID = 'vscode.markdown-language-features';
const SOURCE = '```erd\nerd 1\ntable a {\n}\n```\n';
const label = process.env.ERD_S6_LABEL ?? 'unknown';
const observe = (name: string, value: unknown): void =>
  console.log(`SPIKE-OBSERVE ${JSON.stringify({ name, label, value })}`);

async function renderOnce(): Promise<{ html: string | null; error: string | null }> {
  try {
    const html = await vscode.commands.executeCommand<unknown>('markdown.api.render', SOURCE);
    return { html: typeof html === 'string' ? html : JSON.stringify(html ?? null), error: null };
  } catch (error) {
    return { html: null, error: error instanceof Error ? error.message : String(error) };
  }
}

function snapshot(): Record<string, unknown> {
  const markdown = vscode.extensions.getExtension(MARKDOWN_ID);
  const spike = vscode.extensions.getExtension(SPIKE_ID);
  return {
    vscode: vscode.version,
    markdownInstalled: markdown !== undefined,
    markdownActive: markdown?.isActive ?? null,
    spikeInstalled: spike !== undefined,
    spikeActive: spike?.isActive ?? null,
  };
}

suite(`S6 markdown.api.render (${label})`, () => {
  test('the contributed markdown-it plugin turns an erd fence into the placeholder', async () => {
    const commands = await vscode.commands.getCommands(true);
    const before = { ...snapshot(), commandListed: commands.includes('markdown.api.render') };
    const first = await renderOnce();
    observe('S6 first render', { before, ...first, after: snapshot() });

    let result = first;
    if (first.html === null || !first.html.includes('data-erd-js="1"')) {
      // 늦은 활성화일 수 있다: 마크다운 문서를 열어 onLanguage:markdown으로 깨운 뒤 한 번 더 본다
      const doc = await vscode.workspace.openTextDocument({
        language: 'markdown',
        content: '# s6\n',
      });
      await vscode.window.showTextDocument(doc);
      await new Promise((r) => setTimeout(r, 1500));
      result = await renderOnce();
      const listed = (await vscode.commands.getCommands(true)).includes('markdown.api.render');
      observe('S6 render after opening a markdown document', {
        ...result,
        listed,
        after: snapshot(),
      });
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }

    assert.equal(result.error, null, `markdown.api.render failed: ${result.error}`);
    assert.ok(
      result.html?.includes('<div class="erd-js-block" data-erd-js="1"'),
      result.html ?? '',
    );
    assert.ok(result.html?.includes('class="language-erd"'), result.html ?? '');
  });
});
