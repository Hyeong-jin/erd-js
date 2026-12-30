// Mermaid (SPEC-SITE-003 REQ-DOC-013·014 §3.4 /mermaid, 근거 SPEC-MERMAID-001): mermaidAdapter의 read·parse·serialize,
// 잃는 필드, VS Code 미리 보기의 mermaid 블록 바꾸기, 설치(게시 예정). 편집 칸의 Mermaid 글을 입력을 멈춘 뒤 편집기에
// 불러오고, 편집기에서 고치면 글의 바뀐 곳만 고친다. 이슈는 줄·열과 함께 보인다(design.md §8.1).
import type { ErdSyntaxIssue } from '@erd-js/core/model';
import { createCodeSnippet } from '../components/code-snippet';
import { createCodeViewer, createViewerScope } from '../components/code-viewer';
import { createDebouncer } from '../components/debounce';
import { createStatusLine } from '../components/demo-block';
import { createDocSection, createRelated, docList } from '../components/doc-section';
import { createCopyViewer } from '../components/copy-viewer';
import { createErdFrame } from '../components/erd-frame';
import { createInstallCommand } from '../components/install-command';
import { createPageHead } from '../components/page-head';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { MERMAID_API_SAMPLE, mermaidFenceSample } from '../content/mermaid-samples';
import { MERMAID_DEMOS, mermaidSample } from '../demos/mermaid-demos';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';

const PATH = '/mermaid';
/** 입력을 멈춘 뒤 변환하기까지 기다리는 시간(데이터 형식 페이지와 같은 값) */
const CONVERT_DELAY_MS = 300;

const mermaid: PageModule = {
  mount(container, { t, lang }) {
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();
    const debouncer = createDebouncer(CONVERT_DELAY_MS);
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });

    // 왼쪽: 고칠 수 있는 Mermaid 칸(공식 CM6 Mermaid 언어가 없어 색칠 없는 plain, spec.md §1.5 결정 9)
    const sourcePane = document.createElement('div');
    sourcePane.className = 'md-pane';
    const sourceLabel = document.createElement('label');
    sourceLabel.id = 'mermaid-source-label';
    sourceLabel.className = 'md-pane-label';
    sourceLabel.htmlFor = 'mermaid-source';
    sourceLabel.textContent = t('mermaid.convert.sourceLabel');
    const source = scope.track(
      createCodeViewer({
        doc: mermaidSample(lang),
        language: 'plain',
        readOnly: false,
        wrap: false,
        rows: 16,
        id: 'mermaid-source',
        labelledBy: sourceLabel.id,
        onChange: (text) => debouncer.schedule(() => update(text)),
      }),
    );
    const copy = createCopyViewer(source, t);
    const sourceBar = document.createElement('div');
    sourceBar.className = 'ddl-output-bar';
    sourceBar.append(sourceLabel, copy.button);
    sourcePane.append(sourceBar, source.root, copy.status);

    // 오른쪽: 내장 UI가 있는 편집기. 여기서 고치면 왼쪽 글이 따라 바뀐다
    const resultPane = document.createElement('div');
    resultPane.className = 'md-pane';
    const diagramLabel = document.createElement('p');
    diagramLabel.className = 'md-pane-label';
    diagramLabel.textContent = t('mermaid.convert.diagramLabel');
    const frame = createErdFrame({ label: t('mermaid.convert.diagramLabel'), size: 'panel' });
    resultPane.append(diagramLabel, frame.root);

    const workbench = document.createElement('div');
    workbench.className = 'md-workbench';
    workbench.append(sourcePane, resultPane);

    const status = createStatusLine();
    status.classList.add('mermaid-status');
    const issueList = document.createElement('ul');
    issueList.className = 'doc-list mermaid-issues';
    issueList.setAttribute('aria-label', t('mermaid.convert.issuesLabel'));

    const sections = [
      createDocSection({
        id: id('convert'),
        title: t('mermaid.convert.title'),
        body: [
          t('mermaid.convert.text'),
          workbench,
          status,
          issueList,
          snippet(MERMAID_DEMOS.create.snippet),
          snippet(MERMAID_DEMOS.load.snippet),
          snippet(MERMAID_DEMOS.write.snippet),
          // 페이지가 부르는 색 계획 따르기도 조각으로 보인다(REQ-DOC-014, sync 감사 F1)
          snippet(THEME_DEMOS.follow.snippet),
          snippet(MERMAID_DEMOS.release.snippet),
        ],
      }),
      createDocSection({
        id: id('api'),
        title: t('mermaid.api.title'),
        body: [
          t('mermaid.api.text'),
          docList([t('mermaid.api.read'), t('mermaid.api.parse'), t('mermaid.api.serialize')]),
          t('mermaid.api.issues'),
          snippet(MERMAID_API_SAMPLE),
        ],
      }),
      createDocSection({
        id: id('lossy'),
        title: t('mermaid.lossy.title'),
        body: [
          t('mermaid.lossy.text'),
          docList([
            t('mermaid.lossy.schema'),
            t('mermaid.lossy.tables'),
            t('mermaid.lossy.columns'),
            t('mermaid.lossy.relationships'),
          ]),
          t('mermaid.lossy.kept'),
        ],
      }),
      createDocSection({
        id: id('vscode'),
        title: t('mermaid.vscode.title'),
        body: [
          t('mermaid.vscode.file'),
          t('mermaid.vscode.text'),
          createCodeSnippet({
            code: mermaidFenceSample(lang),
            caption: t('mermaid.vscode.caption'),
            language: 'markdown',
            t,
            scope,
          }),
        ],
      }),
      createDocSection({
        id: id('install'),
        title: t('mermaid.install.title'),
        body: [
          t('mermaid.install.text'),
          createInstallCommand({
            packageId: '@erd-js/mermaid',
            caption: t('mermaid.install.caption'),
            t,
            scope,
          }),
        ],
      }),
    ];

    const list = document.createElement('div');
    list.className = 'demo-list';
    list.append(...sections);

    container.append(
      createPageHead({
        title: t('page.mermaid.title'),
        description: t('page.mermaid.description'),
      }),
      list,
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    const issueText = (issue: ErdSyntaxIssue): string =>
      fill(t('mermaid.issue'), {
        line: issue.line,
        column: issue.column,
        message: issue.message,
        kind: issue.detail?.[0] ?? '',
      });

    const showIssues = (issues: readonly ErdSyntaxIssue[]): void => {
      status.textContent = fill(t('mermaid.status.converted'), { issues: issues.length });
      issueList.replaceChildren(
        ...issues.map((issue) => {
          const item = document.createElement('li');
          item.textContent = issueText(issue);
          return item;
        }),
      );
    };
    const update = (text: string): void => {
      const loaded = MERMAID_DEMOS.load.run(editor, text);
      if (loaded.ok) {
        showIssues(loaded.errors);
        return;
      }
      // erDiagram이 아니거나 읽지 못하면 문구만 바꾸고 다이어그램은 앞의 것을 둔다
      issueList.replaceChildren();
      status.textContent =
        loaded.reason.code === 'INVALID_SCHEMA'
          ? t('mermaid.status.notErDiagram')
          : fill(t('mermaid.status.failed'), { message: loaded.reason.message });
    };

    // 틀이 문서에 붙은 뒤 엔진을 만들고 처음 글을 불러온다
    const editor = MERMAID_DEMOS.create.run(frame.host, lang);
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06)
    const stopTheme = THEME_DEMOS.follow.run(editor);
    update(source.getText());
    const stopWriting = MERMAID_DEMOS.write.run(editor, source.getText, (text) => {
      // 입력하던 글을 아직 불러오지 않았으면 그 글이 먼저다
      debouncer.cancel();
      source.setText(text);
      copy.status.textContent = '';
      showIssues([]);
    });

    return () => {
      // 정리 뒤에 예약된 변환이 오지 않게 먼저 버린다(AC-DOC-014 (5))
      debouncer.cancel();
      stopWriting();
      stopTheme();
      scope.destroyAll();
      MERMAID_DEMOS.release.run(editor);
    };
  },
};

export default mermaid;
