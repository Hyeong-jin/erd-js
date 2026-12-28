// DB 타입과 DDL (REQ-SITE-008, AC-SITE-008a·008b): DDL 어댑터 다섯 개를 등록한 편집기 하나를 이 페이지의 컨트롤로 다룬다.
// 대상 DB 고르기, customer.email 타입 재정의, DDL 내보내기(읽기 전용 출력 + 경고 목록 + 복사), DDL 가져오기(붙여 넣은 SQL → 다이어그램).
// 컨트롤은 demos/ddl-demos.ts의 run을 부르고, 블록마다 같은 데모의 snippet을 보인다.
import type { CommandResult } from '@erd-js/core';
import type { DatabaseId } from '@erd-js/core/model';
import { copyText, createCodeSnippet } from '../components/code-snippet';
import { createCodeViewer, createViewerScope } from '../components/code-viewer';
import { createButton, createCheckbox, createRadioGroup } from '../components/controls';
import { createDemoBlock, createDemoLayout, createStatusLine } from '../components/demo-block';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import {
  DDL_DEMOS,
  DDL_TARGETS,
  INITIAL_TARGET,
  SAMPLE_IMPORT_SQL,
  ddlWarnings,
  targetName,
} from '../demos/ddl-demos';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';

/** 제목 한 줄 + 항목 목록(경고, 건너뛴 문). 항목이 없으면 empty 문장만 보인다 */
function renderList(
  box: HTMLElement,
  listId: string,
  title: string,
  items: readonly string[],
  empty: string | null,
): void {
  const head = document.createElement('p');
  if (items.length === 0) {
    head.textContent = empty ?? '';
    box.replaceChildren(...(empty === null ? [] : [head]));
    return;
  }
  head.textContent = title;
  const list = document.createElement('ul');
  list.id = listId;
  for (const text of items) {
    const item = document.createElement('li');
    item.textContent = text;
    list.append(item);
  }
  box.replaceChildren(head, list);
}

const dbDdl: PageModule = {
  mount(container, { t, lang }) {
    const frame = createErdFrame({ label: t('ddl.editorLabel'), size: 'panel' });
    const status = createStatusLine();
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });
    let target: DatabaseId = INITIAL_TARGET;

    const rejected = (result: CommandResult): boolean => {
      if (result.ok) return false;
      status.textContent = fill(t('engine.status.rejected'), { code: result.reason.code });
      return true;
    };

    // ── 대상 DB
    const targetGroup = createRadioGroup<DatabaseId>({
      legend: t('ddl.target.title'),
      name: 'ddl-target',
      options: DDL_TARGETS.map((db) => ({ value: db, label: targetName(db) })),
      value: target,
      onChange: (db) => {
        if (rejected(DDL_DEMOS.target.run(editor, db))) return;
        target = db;
        importLabel.textContent = fill(t('ddl.import.label'), { db: targetName(db) });
        status.textContent = fill(t('ddl.status.target'), { db: targetName(db) });
      },
    });
    targetGroup.classList.add('demo-segment--wrap');

    // ── 타입 재정의
    const overrideBox = createCheckbox({
      label: t('ddl.override.label'),
      checked: false,
      onChange: (on) => {
        if (rejected(DDL_DEMOS.override.run(editor, on))) {
          overrideInput.checked = !on;
          return;
        }
        status.textContent = t(on ? 'ddl.status.overrideOn' : 'ddl.status.overrideOff');
      },
    });
    const overrideInput = overrideBox.querySelector('input') as HTMLInputElement;
    // 블록 제목 id(ddl-override)와 겹치지 않게 한다
    overrideInput.id = 'ddl-override-input';

    // ── 내보내기: 읽기 전용 출력 + 복사 + 경고 목록
    const output = document.createElement('figure');
    output.className = 'ddl-output';
    const outputBar = document.createElement('div');
    outputBar.className = 'ddl-output-bar';
    const outputLabel = document.createElement('label');
    outputLabel.id = 'ddl-output-label';
    outputLabel.htmlFor = 'ddl-output';
    outputLabel.textContent = fill(t('ddl.export.outputLabel'), { db: targetName(target) });
    // 읽기 전용 SQL 뷰어(SPEC-SITE-003 spec §1.5 결정 7). 이름은 지금 <label> 글을 따라간다(aria-labelledby)
    const outputText = scope.track(
      createCodeViewer({
        doc: '',
        language: 'sql',
        readOnly: true,
        wrap: false,
        rows: 14,
        id: 'ddl-output',
        labelledBy: outputLabel.id,
        placeholder: t('ddl.export.empty'),
      }),
    );
    const copyStatus = document.createElement('p');
    copyStatus.className = 'snippet-status';
    copyStatus.setAttribute('role', 'status');
    const copyButton = createButton(t('snippet.copy'), () => {
      void copyText(outputText.getText(), globalThis.navigator?.clipboard).then((result) => {
        if (result === 'copied') {
          copyStatus.textContent = t('snippet.copied');
          return;
        }
        // 직접 복사하도록 출력을 골라 둔다
        outputText.selectAll();
        copyStatus.textContent = t('snippet.copyFailed');
      });
    });
    copyButton.disabled = true;
    outputBar.append(outputLabel, copyButton);
    output.append(outputBar, outputText.root, copyStatus);
    const warningBox = document.createElement('div');
    warningBox.className = 'result-list';
    warningBox.setAttribute('aria-live', 'polite');

    const exportButton = createButton(t('ddl.export.button'), () => {
      const ddl = DDL_DEMOS.export.run(editor, target);
      const warnings = ddlWarnings(ddl).map((w) =>
        w.element === '' ? w.reason : `${w.element} — ${w.reason}`,
      );
      const db = targetName(target);
      outputText.setText(ddl);
      outputLabel.textContent = fill(t('ddl.export.outputLabel'), { db });
      copyButton.disabled = false;
      copyStatus.textContent = '';
      renderList(
        warningBox,
        'ddl-warnings',
        t('ddl.export.warnings'),
        warnings,
        fill(t('ddl.export.noWarnings'), { db }),
      );
      status.textContent = fill(t('ddl.status.exported'), { db, count: warnings.length });
    });

    // ── 가져오기: SQL 칸 + 단추 + 건너뛴 문 목록
    const importArea = document.createElement('div');
    importArea.className = 'ddl-import';
    const importLabel = document.createElement('label');
    importLabel.id = 'ddl-import-label';
    importLabel.htmlFor = 'ddl-import-sql';
    importLabel.className = 'format-pane-label';
    importLabel.textContent = fill(t('ddl.import.label'), { db: targetName(target) });
    const sql = scope.track(
      createCodeViewer({
        doc: SAMPLE_IMPORT_SQL,
        language: 'sql',
        readOnly: false,
        wrap: false,
        rows: 14,
        id: 'ddl-import-sql',
        labelledBy: importLabel.id,
      }),
    );
    const issueBox = document.createElement('div');
    issueBox.className = 'result-list';
    issueBox.setAttribute('aria-live', 'polite');
    const importButton = createButton(t('ddl.import.button'), () => {
      const db = targetName(target);
      const result = DDL_DEMOS.import.run(editor, target, sql.getText());
      if (!result.ok) {
        renderList(
          issueBox,
          'ddl-import-issues',
          t('ddl.import.issues'),
          [result.reason.message],
          null,
        );
        status.textContent = fill(t('ddl.status.importFailed'), { code: result.reason.code });
        return;
      }
      const issues = result.errors.map((e) =>
        fill(t('formats.error.issue'), { line: e.line, column: e.column, message: e.message }),
      );
      renderList(issueBox, 'ddl-import-issues', t('ddl.import.issues'), issues, null);
      // 가져온 스키마에는 customer.email 재정의가 없다
      overrideInput.checked = false;
      status.textContent = fill(t('ddl.status.imported'), { db, count: issues.length });
    });
    importArea.append(importLabel, sql.root, importButton);

    const blocks = [
      createDemoBlock({
        id: 'ddl-create',
        title: t('ddl.create.title'),
        description: t('ddl.create.description'),
        snippet: snippet(DDL_DEMOS.create.snippet),
      }),
      createDemoBlock({
        id: 'ddl-target',
        title: t('ddl.target.title'),
        description: t('ddl.target.description'),
        controls: [targetGroup],
        snippet: snippet(DDL_DEMOS.target.snippet),
      }),
      createDemoBlock({
        id: 'ddl-override',
        title: t('ddl.override.title'),
        description: t('ddl.override.description'),
        controls: [overrideBox],
        snippet: snippet(DDL_DEMOS.override.snippet),
      }),
      createDemoBlock({
        id: 'ddl-export',
        title: t('ddl.export.title'),
        description: t('ddl.export.description'),
        controls: [exportButton],
        body: [output, warningBox],
        snippet: snippet(DDL_DEMOS.export.snippet),
      }),
      createDemoBlock({
        id: 'ddl-import',
        title: t('ddl.import.title'),
        description: t('ddl.import.description'),
        body: [importArea, issueBox],
        snippet: snippet(DDL_DEMOS.import.snippet),
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.dbDdl.title'),
        description: t('page.dbDdl.description'),
      }),
      createDemoLayout([frame.root, status], blocks),
    );

    // 컨트롤 처리기는 클릭 때 이 값을 읽는다
    const editor = DDL_DEMOS.create.run(frame.host, lang);
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06)
    const stopTheme = THEME_DEMOS.follow.run(editor);
    return () => {
      stopTheme();
      scope.destroyAll();
      editor.release();
    };
  },
};

export default dbDdl;
