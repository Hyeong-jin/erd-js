// 그 밖의 변화 (SPEC-SITE-003 REQ-DOC-013 §3.4 /changes, spec.md §1.5 결정 2): SPEC 없이 들어온 엔진·내장 UI 동작 변화를 한 쪽에 모은다.
// 데모 없음. 조각은 그림자를 끈 보기 설정과 그룹 바탕색을 담은 .erd 예(content/changes-samples.ts)다.
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createDocSection, createRelated, docList } from '../components/doc-section';
import { createPageHead } from '../components/page-head';
import { changesSample } from '../content/changes-samples';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { withUiLabels } from '../content/ui-label';
import type { MessageKey } from '../i18n/i18n';
import type { PageModule } from '../page';

const PATH = '/changes';

const changes: PageModule = {
  mount(container, { t, lang }) {
    const tl = (key: MessageKey): string => withUiLabels(t(key), lang);
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();

    const sections = [
      createDocSection({
        id: id('input'),
        title: t('changes.input.title'),
        body: [t('changes.input.text'), t('changes.input.before')],
      }),
      createDocSection({
        id: id('drawing'),
        title: t('changes.drawing.title'),
        body: [
          docList(
            (
              [
                'changes.drawing.shadow',
                'changes.drawing.corners',
                'changes.drawing.names',
                'changes.drawing.pk',
              ] as const
            ).map(tl),
          ),
        ],
      }),
      createDocSection({
        id: id('minimap'),
        title: t('changes.minimap.title'),
        body: [t('changes.minimap.text'), t('changes.minimap.card')],
      }),
      // SPEC-VIEW-001 M6: 키보드 포커스 표시(design.md §7)
      createDocSection({
        id: id('focus'),
        title: t('changes.focus.title'),
        body: [t('changes.focus.text'), t('changes.focus.when')],
      }),
      createDocSection({
        id: id('groups'),
        title: t('changes.groups.title'),
        body: [
          t('changes.groups.text'),
          tl('changes.groups.edit'),
          createCodeSnippet({
            code: changesSample(lang),
            caption: t('changes.groups.caption'),
            language: 'erd',
            t,
            scope,
          }),
        ],
      }),
      createDocSection({
        id: id('colors'),
        title: t('changes.colors.title'),
        body: [tl('changes.colors.text'), tl('changes.colors.menu')],
      }),
    ];

    // 편집기가 없는 쪽: 기능 목록 칸(demo-list)의 세로 간격만 쓴다
    const list = document.createElement('div');
    list.className = 'demo-list';
    list.append(...sections);

    container.append(
      createPageHead({
        title: t('page.changes.title'),
        description: t('page.changes.description'),
      }),
      list,
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    return () => {
      scope.destroyAll();
    };
  },
};

export default changes;
