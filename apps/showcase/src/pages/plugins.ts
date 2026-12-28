// 플러그인 (SPEC-PLUGIN-002 REQ-PLG2-022·019, design.md §7.4·§8, SITE-003 0.1.5 개정 /plugins): 도메인 플러그인을 코드로 등록한
// 내장 UI 편집기, 안전 모드(주소 ?safe=1 또는 설정 체크 상자), 개발자 모드 폴더 싣기. 아무것도 저장하지 않는다(설정은 새로 열면 꺼진다).
// 마운트는 동기다: 런타임 약속이 정리 뒤나 새 런타임 뒤에 풀리면 그 결과는 버린다(page.ts 계약).
import type { ErdEditor } from '@erd-js/core';
import { createCodeSnippet } from '../components/code-snippet';
import { createViewerScope } from '../components/code-viewer';
import { createCheckbox } from '../components/controls';
import { createDemoLayout, createStatusLine } from '../components/demo-block';
import { createDocSection, createRelated, docControls } from '../components/doc-section';
import { createErdFrame } from '../components/erd-frame';
import { createPageHead } from '../components/page-head';
import { DOC_PAGES, sectionId } from '../content/doc-pages';
import { PLUGINS_DEMOS, type RuntimeReport } from '../demos/plugins-demos';
import { THEME_DEMOS } from '../demos/theme-demos';
import { fill } from '../i18n/i18n';
import type { PageModule } from '../page';

const PATH = '/plugins';
/** 안전 모드를 켜는 주소 값(?safe=1) */
const SAFE_PARAM = 'safe';

const withInputId = (wrap: HTMLElement, id: string): HTMLElement => {
  const input = wrap.querySelector('input');
  if (input) input.id = id;
  return wrap;
};

const plugins: PageModule = {
  mount(container, { t, lang }) {
    const id = (section: string): string => sectionId(PATH, section);
    const scope = createViewerScope();
    const snippet = (code: string) => createCodeSnippet({ code, language: 'ts', t, scope });

    /** 개발자 모드에서 고른 폴더의 파일들. 메모리에만 둔다 */
    let files: readonly File[] | null = null;
    let disposed = false;
    /** 런타임을 새로 만들 때마다 오른다. 늦게 풀린 앞 런타임은 버린다 */
    let generation = 0;
    let detach: (() => void) | null = null;
    const detachNow = (): void => {
      detach?.();
      detach = null;
    };

    const safeBox = withInputId(
      createCheckbox({
        label: t('plugins.settings.safe'),
        checked: new URLSearchParams(window.location.search).get(SAFE_PARAM) === '1',
        onChange: () => {
          syncFolderField();
          rebuild();
        },
      }),
      'plugins-safe',
    );
    const developerBox = withInputId(
      createCheckbox({
        label: t('plugins.settings.developer'),
        checked: false,
        onChange: (on) => {
          syncFolderField();
          if (!on && files) {
            files = null;
            folderInput.value = '';
            rebuild();
          }
        },
      }),
      'plugins-developer',
    );
    const safeInput = safeBox.querySelector('input') as HTMLInputElement;
    const developerInput = developerBox.querySelector('input') as HTMLInputElement;

    const folderInput = document.createElement('input');
    folderInput.id = 'plugins-folder';
    folderInput.type = 'file';
    folderInput.multiple = true;
    folderInput.setAttribute('webkitdirectory', '');
    const folderLabel = document.createElement('label');
    folderLabel.className = 'demo-field';
    folderLabel.htmlFor = folderInput.id;
    folderLabel.append(t('plugins.settings.folder'), folderInput);
    // 감추기는 바깥 문단의 hidden이 맡는다(.demo-field의 display가 hidden을 덮지 않게 한 겹 둔다)
    const folderField = document.createElement('p');
    folderField.className = 'plugins-folder';
    folderField.append(folderLabel);
    // @MX:WARN: [AUTO] 고른 폴더의 부분 파일을 이 페이지와 같은 출처에서 실행한다(Blob URL import)
    // @MX:REASON: Q3 경계(design.md §8) — 데모 페이지에서만, 개발자 모드가 켜진 동안만, 로컬 폴더만, 새로 열면 꺼진다. 저장하지 않는다
    folderInput.addEventListener('change', () => {
      const picked = [...(folderInput.files ?? [])];
      files = picked.length > 0 ? picked : null;
      rebuild();
    });
    const syncFolderField = (): void => {
      folderField.hidden = !developerInput.checked;
      // 안전 모드가 이긴다: 켜져 있으면 폴더를 고를 수 없다
      folderInput.disabled = safeInput.checked;
    };
    syncFolderField();

    const settings = document.createElement('div');
    settings.className = 'plugins-settings';
    settings.append(docControls([safeBox, developerBox]), folderField);

    // 검토 안 된 플러그인 띠와 싣기 실패 줄(점검 패널 머리에도 같은 내용이 있다)
    const band = createStatusLine();
    band.classList.add('plugins-unreviewed');
    const failures = createStatusLine();
    failures.classList.add('plugins-failures');
    const show = ({ unreviewed, failed }: RuntimeReport): void => {
      band.hidden = unreviewed.length === 0;
      band.textContent = band.hidden
        ? ''
        : fill(t('plugins.unreviewed'), { ids: unreviewed.join(', ') });
      failures.hidden = failed.length === 0;
      failures.textContent = failures.hidden
        ? ''
        : fill(t('plugins.failures'), {
            list: failed.map((f) => `${f.id} (${f.code})`).join(', '),
          });
    };
    show({ unreviewed: [], failed: [] });

    const frame = createErdFrame({ label: t('plugins.editorLabel'), size: 'panel' });

    const sections = [
      createDocSection({
        id: id('register'),
        title: t('plugins.register.title'),
        body: [
          t('plugins.register.text'),
          t('plugins.register.parts'),
          snippet(PLUGINS_DEMOS.runtime.snippet),
          snippet(PLUGINS_DEMOS.attach.snippet),
          snippet(THEME_DEMOS.follow.snippet),
          snippet(PLUGINS_DEMOS.release.snippet),
        ],
      }),
      createDocSection({
        id: id('domains'),
        title: t('plugins.domains.title'),
        body: [
          t('plugins.domains.text'),
          t('plugins.domains.data'),
          snippet(PLUGINS_DEMOS.editor.snippet),
        ],
      }),
      createDocSection({
        id: id('checks'),
        title: t('plugins.checks.title'),
        body: [t('plugins.checks.text'), t('plugins.checks.head')],
      }),
      createDocSection({
        id: id('safe-mode'),
        title: t('plugins.safeMode.title'),
        body: [t('plugins.safeMode.text'), t('plugins.safeMode.address')],
      }),
      createDocSection({
        id: id('folders'),
        title: t('plugins.folders.title'),
        body: [
          t('plugins.folders.text'),
          t('plugins.folders.selfContained'),
          t('plugins.folders.nothingStored'),
        ],
      }),
    ];

    container.append(
      createPageHead({
        title: t('page.plugins.title'),
        description: t('page.plugins.description'),
      }),
      createDemoLayout([settings, band, failures, frame.root], sections, true),
      createRelated(t('doc.related'), DOC_PAGES[PATH].specs, t('doc.relatedNone')),
    );

    // 틀을 문서에 붙인 뒤에 만든다: 내장 UI가 캔버스 호스트의 부모(틀)에 부품 자리를 넣는다
    const editor: ErdEditor = PLUGINS_DEMOS.editor.run(frame.host, lang);
    const stopTheme = THEME_DEMOS.follow.run(editor);

    /** 지금 설정으로 런타임을 새로 만들어 붙인다. 앞 런타임은 바로 떼고, 늦게 풀린 결과는 버린다 */
    function rebuild(): void {
      generation += 1;
      const mine = generation;
      detachNow();
      show({ unreviewed: [], failed: [] });
      PLUGINS_DEMOS.runtime
        .run({
          lang,
          safeMode: safeInput.checked,
          files: developerInput.checked ? files : null,
        })
        .then(
          (runtime) => {
            if (disposed || mine !== generation) return;
            detach = PLUGINS_DEMOS.attach.run(runtime, editor, show);
          },
          () => undefined,
        );
    }
    rebuild();

    return () => {
      disposed = true;
      stopTheme();
      scope.destroyAll();
      PLUGINS_DEMOS.release.run(editor, detachNow);
    };
  },
};

export default plugins;
