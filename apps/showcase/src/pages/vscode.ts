// VS Code 확장 (SPEC-SITE-003 REQ-DOC-013 §3.4 /vscode, 근거 SPEC-VSCODE-001·SPEC-MDVIEW-001·확장 나눔 #67):
// 확장 셋과 Marketplace ID, ERD 편집기, 마크다운 미리 보기(누르면 살아 있는 보기, 이미지 저장, mermaid 블록), 요구 사항,
// 확장 파일 내려받기, 설치(게시 예정). 확장은 브라우저에서 돌지 않으므로 데모 없이 설명·조각·설치 명령만 둔다.
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createDocSection, createRelated, docControls, docList } from '../components/doc-section';
import { createInstallCommand } from '../components/install-command';
import { createPageHead } from '../components/page-head';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { mermaidFenceSample } from '../content/mermaid-samples';
import { vscodePreviewSample } from '../content/vscode-samples';
import { VSIX_DOWNLOADS, vsixPath } from '../content/vsix-downloads';
import type { PageModule } from '../page';

const PATH = '/vscode';

const vscode: PageModule = {
  mount(container, { t, lang }) {
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();

    const sections = [
      createDocSection({
        id: id('extensions'),
        title: t('vscode.extensions.title'),
        body: [
          t('vscode.extensions.text'),
          docList([
            t('vscode.extensions.editor'),
            t('vscode.extensions.markdown'),
            t('vscode.extensions.pack'),
          ]),
          t('vscode.extensions.together'),
        ],
      }),
      createDocSection({
        id: id('editor'),
        title: t('vscode.editor.title'),
        body: [
          t('vscode.editor.text'),
          docList([
            t('vscode.editor.files'),
            t('vscode.editor.other'),
            t('vscode.editor.document'),
            t('vscode.editor.export'),
            t('vscode.editor.import'),
            t('vscode.editor.commands'),
          ]),
        ],
      }),
      createDocSection({
        id: id('preview'),
        title: t('vscode.preview.title'),
        body: [
          t('vscode.preview.text'),
          createCodeSnippet({
            code: vscodePreviewSample(lang),
            caption: t('vscode.preview.erdCaption'),
            language: 'markdown',
            t,
            scope,
          }),
          docList([
            t('vscode.preview.image'),
            t('vscode.preview.click'),
            t('vscode.preview.escape'),
            t('vscode.preview.cache'),
            t('vscode.preview.theme'),
          ]),
          t('vscode.preview.mermaid'),
          createCodeSnippet({
            code: mermaidFenceSample(lang),
            caption: t('vscode.preview.mermaidCaption'),
            language: 'markdown',
            t,
            scope,
          }),
          t('vscode.preview.mermaidRules'),
        ],
      }),
      createDocSection({
        id: id('requirements'),
        title: t('vscode.requirements.title'),
        body: [
          docList([
            t('vscode.requirements.version'),
            t('vscode.requirements.webgl'),
            t('vscode.requirements.remote'),
            t('vscode.requirements.settings'),
            t('vscode.requirements.security'),
          ]),
        ],
      }),
      createDocSection({
        id: id('download'),
        title: t('vscode.download.title'),
        body: [
          t('vscode.download.text'),
          docControls(
            VSIX_DOWNLOADS.map(({ label, file }) => {
              const a = document.createElement('a');
              a.className = 'text-link';
              a.href = vsixPath(file);
              a.download = file;
              a.textContent = `${t(label)} (${file})`;
              return a;
            }),
          ),
          docList([
            t('vscode.download.menu'),
            t('vscode.download.command'),
            t('vscode.download.update'),
          ]),
        ],
      }),
      createDocSection({
        id: id('install'),
        title: t('vscode.install.title'),
        body: [
          t('vscode.install.text'),
          createInstallCommand({
            packageId: 'erd-js.erd-js-pack',
            caption: t('vscode.install.pack'),
            t,
            scope,
          }),
          createInstallCommand({
            packageId: 'erd-js.erd-js-vscode',
            caption: t('vscode.install.editor'),
            t,
            scope,
          }),
          createInstallCommand({
            packageId: 'erd-js.erd-js-markdown',
            caption: t('vscode.install.markdown'),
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
        title: t('page.vscode.title'),
        description: t('page.vscode.description'),
      }),
      list,
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    return () => {
      scope.destroyAll();
    };
  },
};

export default vscode;
