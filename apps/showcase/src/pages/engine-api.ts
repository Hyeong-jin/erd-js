// 엔진 API (REQ-SITE-005, AC-SITE-005): 내장 UI 없는 편집기 하나를 이 페이지의 컨트롤로 다룬다.
// 컨트롤은 demos/engine-demos.ts의 run을 부르고, 바로 아래 코드 조각은 같은 데모의 snippet이다.
import type { CommandResult, Notation } from '@erd-js/core';
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createButton, createCheckbox, createRadioGroup } from '../components/controls';
import { createDemoBlock, createDemoLayout, createStatusLine } from '../components/demo-block';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import {
  ENGINE_DEMOS,
  columnTarget,
  hasSelectedTable,
  type ThemeName,
} from '../demos/engine-demos';
import { SAMPLE_TABLE_IDS } from '../demos/sample-schema';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';

/** 고른 테이블이 없을 때 컬럼을 더할 테이블(코드 조각의 'customer'와 같다) */
const FALLBACK_TABLE = 'customer';

const engineApi: PageModule = {
  mount(container, { t, lang }) {
    const frame = createErdFrame({ label: t('engine.editorLabel'), size: 'panel' });
    const status = createStatusLine();
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });

    /** 이 페이지가 아는 테이블 ID(예제 + 더한 테이블). 컬럼 추가 대상 후보 */
    const tableIds = [...SAMPLE_TABLE_IDS];
    let addedTables = 0;
    let addedColumns = 0;

    const rejected = (code: string): string => fill(t('engine.status.rejected'), { code });
    const report = (result: CommandResult, done: string): void => {
      status.textContent = result.ok ? done : rejected(result.reason.code);
    };

    const addTableButton = createButton(t('engine.addTable.button'), () => {
      const n = addedTables + 1;
      const result = ENGINE_DEMOS.addTable.run(editor, n);
      if (result.ok) {
        addedTables = n;
        tableIds.push(`note_${n}`);
      }
      report(result, fill(t('engine.status.addedTable'), { name: `note_${n}` }));
    });
    const addColumnButton = createButton(t('engine.addColumn.button'), () => {
      const n = addedColumns + 1;
      // 상태 문장에 넣을 대상 테이블(run 안에서도 같은 규칙으로 고른다)
      const table = columnTarget(editor.getSelection(), tableIds, FALLBACK_TABLE);
      const result = ENGINE_DEMOS.addColumn.run(editor, n, tableIds, FALLBACK_TABLE);
      if (result.ok) addedColumns = n;
      report(result, fill(t('engine.status.addedColumn'), { name: `memo_${n}`, table }));
    });

    // 자동 배치 단추 셋. 고른 테이블이 없으면 core가 선택 배치를 하지 않으므로(layout-client.ts scopedRequest)
    // "시작했습니다" 대신 테이블을 먼저 고르라고 알린다. 읽기 전용인 동안에는 추가 단추처럼 끈다
    const layoutButtons = (
      [
        ['all', 'engine.layout.button'],
        ['selection', 'engine.layout.selection'],
        ['overlaps', 'engine.layout.overlaps'],
      ] as const
    ).map(([target, label]) =>
      createButton(t(label), () => {
        if (target === 'selection' && !hasSelectedTable(editor.getSelection(), tableIds)) {
          status.textContent = t('engine.status.layoutNoSelection');
          return;
        }
        ENGINE_DEMOS.layout.run(editor, target);
        status.textContent = t('engine.status.layout');
      }),
    );

    const themeRadio = createRadioGroup<ThemeName>({
      legend: t('engine.theme.title'),
      name: 'engine-theme',
      options: [
        { value: 'light', label: t('engine.theme.light') },
        { value: 'dark', label: t('engine.theme.dark') },
      ],
      value: 'light',
      onChange: (value) => {
        // 손으로 고른 테마는 사용자가 다시 바꿀 때까지 지킨다: 색 계획 따르기를 멈춘다(SPEC-SITE-003 sync 감사 F5)
        stopTheme();
        ENGINE_DEMOS.theme.run(editor, value);
      },
    });
    /** 색 계획을 따라 바뀐 테마를 라디오에 보인다(checked만 바꾸므로 change가 나지 않는다) */
    const showTheme = (theme: ThemeName): void => {
      const input = themeRadio.querySelector<HTMLInputElement>(`input[value="${theme}"]`);
      if (input) input.checked = true;
    };
    // 테마 블록의 조각 둘: 손으로 바꾸기(라디오) + 페이지 색 계획 따르기(M4 F-06)
    const themeSnippets = document.createElement('div');
    themeSnippets.append(snippet(ENGINE_DEMOS.theme.snippet), snippet(THEME_DEMOS.follow.snippet));

    const blocks = [
      createDemoBlock({
        id: 'engine-create',
        title: t('engine.create.title'),
        description: t('engine.create.description'),
        snippet: snippet(ENGINE_DEMOS.create.snippet),
      }),
      createDemoBlock({
        id: 'engine-add-table',
        title: t('engine.addTable.title'),
        description: t('engine.addTable.description'),
        controls: [addTableButton],
        snippet: snippet(ENGINE_DEMOS.addTable.snippet),
      }),
      createDemoBlock({
        id: 'engine-add-column',
        title: t('engine.addColumn.title'),
        description: t('engine.addColumn.description'),
        controls: [addColumnButton],
        snippet: snippet(ENGINE_DEMOS.addColumn.snippet),
      }),
      createDemoBlock({
        id: 'engine-theme',
        title: t('engine.theme.title'),
        description: t('engine.theme.description'),
        controls: [themeRadio],
        snippet: themeSnippets,
      }),
      createDemoBlock({
        id: 'engine-notation',
        title: t('engine.notation.title'),
        description: t('engine.notation.description'),
        controls: [
          createRadioGroup<Notation>({
            legend: t('engine.notation.title'),
            name: 'engine-notation',
            options: [
              { value: 'ie', label: 'IE' },
              { value: 'idef1x', label: 'IDEF1X' },
            ],
            value: 'ie',
            onChange: (value) => {
              const result = ENGINE_DEMOS.notation.run(editor, value);
              if (!result.ok) status.textContent = rejected(result.reason.code);
            },
          }),
        ],
        snippet: snippet(ENGINE_DEMOS.notation.snippet),
      }),
      createDemoBlock({
        id: 'engine-layout',
        title: t('engine.layout.title'),
        description: t('engine.layout.description'),
        // 단축키·도구 막대·바로 가기 메뉴 안내(SPEC-LAYOUT-001 REQ-LAY-032)
        note: t('engine.layout.keys'),
        controls: layoutButtons,
        snippet: snippet(ENGINE_DEMOS.layout.snippet),
      }),
      createDemoBlock({
        id: 'engine-read-only',
        title: t('engine.readOnly.title'),
        description: t('engine.readOnly.description'),
        // 읽기 전용은 사용자 입력만 막고 호스트의 execute는 그대로 실행된다(create-erd.ts readOnly 설명).
        // 그래서 읽기 전용인 동안 이 페이지의 추가 버튼을 끄고, 그 이유를 한 문장으로 알린다
        note: t('engine.readOnly.hostNote'),
        controls: [
          createCheckbox({
            label: t('engine.readOnly.label'),
            checked: false,
            onChange: (readOnly) => {
              editor = ENGINE_DEMOS.readOnly.run(editor, frame.host, readOnly);
              addTableButton.disabled = readOnly;
              addColumnButton.disabled = readOnly;
              for (const b of layoutButtons) b.disabled = readOnly;
              status.textContent = t(
                readOnly ? 'engine.status.readOnlyOn' : 'engine.status.readOnlyOff',
              );
            },
          }),
        ],
        snippet: snippet(ENGINE_DEMOS.readOnly.snippet),
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.engineApi.title'),
        description: t('page.engineApi.description'),
      }),
      createDemoLayout([frame.root, status], blocks, false, { pinStageOnNarrow: true }),
    );

    // 컨트롤 처리기는 클릭 때 이 값을 읽는다. 읽기 전용 전환은 새 편집기로 바꾼다
    let editor = ENGINE_DEMOS.create.run(frame.host, lang);
    // 페이지 색 계획(밝음·어두움)을 편집기 테마로 따른다(M4 F-06). 읽기 전용 전환이 편집기를 바꿔도
    // 지금 편집기에 걸리도록 setTheme만 넘기는 대역을 준다(새 편집기는 앞 편집기의 테마를 이어받는다)
    const stopTheme = THEME_DEMOS.follow.run(
      { setTheme: (theme) => editor.setTheme(theme) },
      showTheme,
    );
    return () => {
      stopTheme();
      scope.destroyAll();
      editor.release();
    };
  },
};

export default engineApi;
