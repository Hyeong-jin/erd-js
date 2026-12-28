// Mermaid (SPEC-SITE-003 REQ-DOC-013·014 §3.4 /mermaid, 근거 SPEC-MERMAID-001): mermaidAdapter의 read·parse·serialize,
// 잃는 필드, VS Code 미리 보기의 mermaid 블록 바꾸기, 설치(게시 예정). 편집 칸의 Mermaid 글을 입력을 멈춘 뒤 브라우저에서
// .erd 글과 다이어그램으로 바꾸고, 이슈를 줄·열과 함께 보인다(design.md §8.1).
import type { ErdSyntaxIssue } from '@erd-js/core/model';
import { createCodeSnippet } from '../components/code-snippet';
import { createCodeViewer, createViewerScope } from '../components/code-viewer';
import { createDebouncer } from '../components/debounce';
import { createStatusLine } from '../components/demo-block';
import { createDocSection, createRelated, docList } from '../components/doc-section';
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
    sourcePane.append(sourceLabel, source.root);

    // 오른쪽: 다이어그램(내장 UI 없는 엔진)과 .erd 결과(읽기 전용)
    const resultPane = document.createElement('div');
    resultPane.className = 'md-pane';
    const diagramLabel = document.createElement('p');
    diagramLabel.className = 'md-pane-label';
    diagramLabel.textContent = t('mermaid.convert.diagramLabel');
    const frame = createErdFrame({ label: t('mermaid.convert.diagramLabel'), size: 'panel' });
    const resultLabel = document.createElement('p');
    resultLabel.className = 'md-pane-label';
    resultLabel.textContent = t('mermaid.convert.resultLabel');
    const result = scope.track(
      createCodeViewer({
        doc: '',
        language: 'erd',
        readOnly: true,
        wrap: true,
        ariaLabel: t('mermaid.convert.resultLabel'),
      }),
    );
    result.root.classList.add('mermaid-result');
    resultPane.append(diagramLabel, frame.root, resultLabel, result.root);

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
          snippet(MERMAID_DEMOS.convert.snippet),
          snippet(MERMAID_DEMOS.create.snippet),
          snippet(MERMAID_DEMOS.load.snippet),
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
          t('mermaid.vscode.text'),
          createCodeSnippet({
            code: mermaidFenceSample(lang),
            caption: t('mermaid.vscode.caption'),
            language: 'markdown',
            t,
            scope,
          }),
          t('mermaid.vscode.columns'),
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

    /** 지금 다이어그램이 보이는 테이블 수(마지막으로 불러온 변환 결과) */
    let tables = 0;
    const update = (text: string): void => {
      const converted = MERMAID_DEMOS.convert.run(text);
      if (!converted.ok) {
        // erDiagram이 아니거나 읽지 못하면 문구만 바꾸고 다이어그램·.erd 글은 앞의 것을 둔다
        issueList.replaceChildren();
        status.textContent =
          converted.code === 'INVALID_SCHEMA'
            ? fill(t('mermaid.status.notErDiagram'), { tables })
            : fill(t('mermaid.status.failed'), { message: converted.message });
        return;
      }
      result.setText(converted.erd);
      if (MERMAID_DEMOS.load.run(editor, converted.erd).ok) tables = converted.tables;
      status.textContent = fill(t('mermaid.status.converted'), {
        tables,
        issues: converted.issues.length,
      });
      issueList.replaceChildren(
        ...converted.issues.map((issue) => {
          const item = document.createElement('li');
          item.textContent = issueText(issue);
          return item;
        }),
      );
    };

    // 틀이 문서에 붙은 뒤 엔진을 만들고 처음 글을 바꾼다
    const editor = MERMAID_DEMOS.create.run(frame.host);
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06)
    const stopTheme = THEME_DEMOS.follow.run(editor);
    update(source.getText());

    return () => {
      // 정리 뒤에 예약된 변환이 오지 않게 먼저 버린다(AC-DOC-014 (5))
      debouncer.cancel();
      stopTheme();
      scope.destroyAll();
      MERMAID_DEMOS.release.run(editor);
    };
  },
};

export default mermaid;
