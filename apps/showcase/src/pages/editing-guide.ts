// 편집 가이드: 플레이그라운드 체험마다 한 절. 편집기는 띄우지 않고 쓰는 법, API 조각, 체험 링크를 둔다.
// 단추 이름은 라벨 표에서(REQ-DOC-017), 단축키는 core 기본 키 지도에서, 조각은 시험(test/snippets.test.ts)이 지키는 데모 파일에서 읽는다.
import { COLUMN_STYLE_COLORS, DEFAULT_KEYMAP } from '@erd-js/core';
import { docPage, type DocCode, type DocSection } from '../components/doc-page';
import { uiLabel, withUiLabels, type UiLabelKey } from '../content/ui-label';
import { COLUMN_STYLE_DEMOS } from '../demos/column-style-demos';
import { RELATIONSHIP_DEMOS } from '../demos/relationships-demos';
import { TABLE_EDITING_DEMOS } from '../demos/table-editing-demos';
import { TOOLBAR_SEARCH_DEMOS } from '../demos/toolbar-search-demos';
import type { MessageKey } from '../i18n/i18n';

/** 꾸밈 단축키 동작과 그 동작의 팝오버 단추 이름 */
const STYLE_SHORTCUTS = [
  ['toggleBold', 'styleBold'],
  ['toggleItalic', 'styleItalic'],
  ['toggleUnderline', 'styleUnderline'],
  ['toggleStrike', 'styleStrike'],
] as const satisfies readonly (readonly [keyof typeof DEFAULT_KEYMAP, UiLabelKey])[];

/** 팔레트 이름 → 내장 UI의 색 이름 키(red → colorRed) */
const colorLabelKey = (name: string): UiLabelKey =>
  `color${name.charAt(0).toUpperCase()}${name.slice(1)}` as UiLabelKey;

const code = (demo: { readonly snippet: string }): DocCode => ({
  text: demo.snippet,
  language: 'ts',
});

export default docPage((lang, t) => {
  const ko = lang === 'ko';
  const tl = (key: MessageKey): string => withUiLabels(t(key), lang);
  const texts = (...keys: readonly MessageKey[]): readonly string[] => keys.map(tl);
  const tryIt = (id: string): NonNullable<DocSection['link']> => ({
    href: `/playground#${id}`,
    text: ko ? '플레이그라운드에서 해 보기' : 'Try it in the playground',
  });
  return {
    path: '/docs/editing',
    title: ko ? '편집 가이드' : 'Editing guide',
    lead: ko
      ? '플레이그라운드 체험마다 쓰는 법과 그 뒤의 API를 한곳에 모았습니다.'
      : 'How each playground task works and the API behind it, in one place.',
    contents: ko ? '이 페이지의 절' : 'On this page',
    sections: [
      {
        id: 'relationships',
        title: ko ? '관계와 모델 일관성' : 'Relationships and model consistency',
        paragraphs: [t('page.relationships.description')],
        parts: [
          {
            title: t('relationships.handles.title'),
            body: texts(
              'relationships.handles.text',
              'relationships.handles.kinds',
              'relationships.handles.select',
            ),
          },
          {
            title: t('relationships.commands.title'),
            body: [
              tl('relationships.commands.text'),
              code(RELATIONSHIP_DEMOS.commands),
              code(RELATIONSHIP_DEMOS.undo),
            ],
          },
          {
            title: t('relationships.menu.title'),
            body: texts('relationships.menu.text', 'relationships.menu.rKey'),
          },
          {
            title: t('relationships.routeLabel.title'),
            body: texts('relationships.routeLabel.text', 'relationships.routeLabel.inspector'),
          },
          {
            title: t('relationships.constraint.title'),
            body: [tl('relationships.constraint.text'), code(RELATIONSHIP_DEMOS.constraint)],
          },
        ],
        link: tryIt('relationships'),
      },
      {
        id: 'table',
        title: t('page.tableEditing.title'),
        paragraphs: [t('page.tableEditing.description')],
        parts: [
          {
            title: t('tableEditing.keys.title'),
            body: [
              tl('tableEditing.keys.text'),
              texts(
                'tableEditing.keys.upDown',
                'tableEditing.keys.leftRight',
                'tableEditing.keys.enter',
                'tableEditing.keys.typing',
                'tableEditing.keys.space',
                'tableEditing.keys.delete',
                'tableEditing.keys.insert',
                'tableEditing.keys.reorder',
                'tableEditing.keys.tab',
              ),
              tl('tableEditing.keys.note'),
            ],
          },
          {
            title: t('tableEditing.toolbar.title'),
            body: texts(
              'tableEditing.toolbar.text',
              'tableEditing.toolbar.panels',
              'tableEditing.toolbar.overflow',
            ),
          },
          {
            title: t('tableEditing.inspector.title'),
            body: texts(
              'tableEditing.inspector.text',
              'tableEditing.inspector.editor',
              'tableEditing.inspector.addRow',
            ),
          },
          {
            title: t('tableEditing.cellApi.title'),
            body: [
              tl('tableEditing.cellApi.text'),
              code(TABLE_EDITING_DEMOS.cellApi),
              tl('tableEditing.cellApi.reorder'),
            ],
          },
          {
            title: t('tableEditing.events.title'),
            body: [tl('tableEditing.events.text'), code(TABLE_EDITING_DEMOS.events)],
          },
        ],
        link: tryIt('table'),
      },
      {
        id: 'style',
        title: t('page.columnStyle.title'),
        paragraphs: [t('page.columnStyle.description')],
        parts: [
          {
            title: t('columnStyle.styles.title'),
            body: [
              ...texts('columnStyle.styles.text', 'columnStyle.styles.palette'),
              COLUMN_STYLE_COLORS.map(
                (name) => `\`${name}\`: ${uiLabel(lang, colorLabelKey(name))}`,
              ),
              tl('columnStyle.styles.rules'),
            ],
          },
          {
            title: t('columnStyle.format.title'),
            body: [tl('columnStyle.format.text'), code(COLUMN_STYLE_DEMOS.style)],
          },
          {
            title: t('columnStyle.popover.title'),
            body: texts('columnStyle.popover.text', 'columnStyle.popover.more'),
          },
          {
            title: t('columnStyle.shortcuts.title'),
            body: [
              tl('columnStyle.shortcuts.text'),
              [
                ...STYLE_SHORTCUTS.map(
                  ([action, label]) =>
                    `\`${DEFAULT_KEYMAP[action].join(' · ')}\`: ${uiLabel(lang, label)}`,
                ),
                tl('columnStyle.shortcuts.open'),
              ],
              ...texts('columnStyle.shortcuts.targets', 'columnStyle.shortcuts.browsers'),
            ],
          },
        ],
        link: tryIt('style'),
      },
      {
        id: 'search',
        title: ko ? '검색과 이동' : 'Search and jump',
        paragraphs: [t('page.toolbarSearch.description')],
        parts: [
          {
            title: t('toolbarSearch.open.title'),
            body: [
              ...texts('toolbarSearch.open.text', 'toolbarSearch.open.engine'),
              code(TOOLBAR_SEARCH_DEMOS.search),
            ],
          },
          {
            title: t('toolbarSearch.keys.title'),
            body: [
              tl('toolbarSearch.keys.text'),
              texts(
                'toolbarSearch.keys.enter',
                'toolbarSearch.keys.move',
                'toolbarSearch.keys.choose',
                'toolbarSearch.keys.escape',
              ),
            ],
          },
          {
            title: t('toolbarSearch.owner.title'),
            body: texts('toolbarSearch.owner.text', 'toolbarSearch.owner.api'),
          },
        ],
        link: tryIt('search'),
      },
      {
        id: 'groups',
        title: ko ? '그룹' : 'Groups',
        paragraphs: [
          ko
            ? '.erd의 group 줄이 테이블을 묶습니다. 편집기에서는 테이블을 끌어 넣고 그룹을 접을 수 있습니다. 코드에서는 `addGroup`·`updateGroup`·`removeGroup` 명령을 씁니다.'
            : 'A group line in .erd bundles tables. In the editor you drag tables in and collapse the group. In code, use the `addGroup`, `updateGroup` and `removeGroup` commands.',
        ],
        code: { text: 'group ordering "Ordering" { orders, order_item }', language: 'erd' },
        link: tryIt('groups'),
      },
      {
        id: 'areas',
        title: ko ? '주제 영역' : 'Subject areas',
        paragraphs: [
          ko
            ? 'area 줄이 주제 영역 탭을 만듭니다. 탭은 보기만 거르고 모델은 바꾸지 않습니다. 코드에서는 `addSubjectArea`·`updateSubjectArea`·`moveSubjectArea`·`removeSubjectArea` 명령을 씁니다.'
            : 'An area line makes a subject-area tab. Tabs filter the view and never change the model. In code, use the `addSubjectArea`, `updateSubjectArea`, `moveSubjectArea` and `removeSubjectArea` commands.',
        ],
        code: { text: 'area sales "Sales" { customer, orders, order_item }', language: 'erd' },
        link: tryIt('areas'),
      },
      {
        id: 'canvas',
        title: ko ? '캔버스 물건' : 'Canvas objects',
        paragraphs: [
          ko
            ? '메모·도형·글자·선은 note·shape·text·line 줄로 저장됩니다. 코드에서는 `addCanvasObject`·`updateCanvasObject`·`removeCanvasObject` 명령을 씁니다.'
            : 'Notes, shapes, text and lines are saved as note, shape, text and line lines. In code, use the `addCanvasObject`, `updateCanvasObject` and `removeCanvasObject` commands.',
        ],
        code: {
          text: 'note memo "Leave notes here"\n---\n@box memo 700 0 220 96',
          language: 'erd',
        },
        link: tryIt('canvas'),
      },
    ],
  };
});
