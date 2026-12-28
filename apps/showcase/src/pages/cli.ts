// 파일 검사 (SPEC-SITE-003 REQ-DOC-013·015 §3.4 /cli, 근거 SPEC-CLI-001·SPEC-AGENT-001): erd check 사용법, --json,
// 종료 코드 0~3, 출력 예(끝 안내 줄 포함), erd syntax, 설치(게시 예정).
// CLI는 Node 명령이다. 이 페이지는 CLI를 브라우저에서 돌리거나 흉내 내지 않고, 명령과 출력 글만 보인다(REQ-DOC-015).
// 출력 글은 content/cli-sample.ts에 있고, 시험이 CLI 소스로 다시 만들어 비교한다(test/cli-sample.test.ts).
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createDocSection, createRelated, docList } from '../components/doc-section';
import { createInstallCommand } from '../components/install-command';
import { createPageHead } from '../components/page-head';
import {
  CLI_COMMAND,
  CLI_EXIT_CODE,
  CLI_FILE,
  CLI_INPUT,
  CLI_JSON_COMMAND,
  CLI_JSON_OUTPUT,
  CLI_OUTPUT,
  CLI_SYNTAX,
  CLI_USAGE,
} from '../content/cli-sample';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';

const PATH = '/cli';

const cli: PageModule = {
  mount(container, { t }) {
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();

    const sections = [
      createDocSection({
        id: id('usage'),
        title: t('cli.usage.title'),
        body: [
          t('cli.usage.text'),
          docList([t('cli.usage.json'), t('cli.usage.format'), t('cli.usage.files')]),
          t('cli.usage.node'),
          createCodeSnippet({ code: CLI_USAGE, language: 'shell', t, scope }),
        ],
      }),
      createDocSection({
        id: id('output'),
        title: t('cli.output.title'),
        body: [
          t('cli.output.text'),
          createCodeSnippet({ code: CLI_INPUT, caption: CLI_FILE, language: 'erd', t, scope }),
          createCodeSnippet({
            code: CLI_OUTPUT,
            caption: CLI_COMMAND,
            language: 'plain',
            t,
            scope,
          }),
          fill(t('cli.output.exit'), { code: CLI_EXIT_CODE }),
          docList([
            t('cli.output.head'),
            t('cli.output.source'),
            t('cli.output.dropped'),
            t('cli.output.hint'),
            t('cli.output.summary'),
            t('cli.output.reference'),
          ]),
        ],
      }),
      createDocSection({
        id: id('json'),
        title: t('cli.json.title'),
        body: [
          t('cli.json.text'),
          t('cli.json.keys'),
          createCodeSnippet({
            code: CLI_JSON_OUTPUT,
            caption: CLI_JSON_COMMAND,
            language: 'json',
            t,
            scope,
          }),
        ],
      }),
      createDocSection({
        id: id('exit-codes'),
        title: t('cli.exit.title'),
        body: [
          docList([t('cli.exit.0'), t('cli.exit.1'), t('cli.exit.2'), t('cli.exit.3')]),
          t('cli.exit.many'),
        ],
      }),
      createDocSection({
        id: id('syntax'),
        title: t('cli.syntax.title'),
        body: [
          t('cli.syntax.text'),
          createCodeSnippet({ code: CLI_SYNTAX, language: 'shell', t, scope }),
          t('cli.syntax.reference'),
        ],
      }),
      createDocSection({
        id: id('install'),
        title: t('cli.install.title'),
        body: [
          t('cli.install.text'),
          createInstallCommand({
            packageId: '@erd-js/cli',
            caption: t('cli.install.caption'),
            t,
            scope,
          }),
        ],
      }),
    ];

    // 편집기가 없는 쪽: 기능 목록 칸(demo-list)의 세로 간격만 쓴다
    const list = document.createElement('div');
    list.className = 'demo-list';
    list.append(...sections);

    container.append(
      createPageHead({
        title: t('page.cli.title'),
        description: t('page.cli.description'),
      }),
      list,
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    return () => {
      scope.destroyAll();
    };
  },
};

export default cli;
