// M2 데모 페이지의 DOM 연결 확인(happy-dom, 진짜 엔진). happy-dom에는 WebGL2가 없어서 엔진은 "표시할 수 없음" 안내를 넣고
// 그리지 않지만, 명령·직렬화·내장 UI는 그대로 돈다. 그리기·자동 배치 결과는 브라우저 확인 대상이다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LANGS, fill, translate, type Lang } from '../src/i18n/i18n';
import type { PageContext, PageModule } from '../src/page';
import engineApi from '../src/pages/engine-api';
import builtInUi from '../src/pages/built-in-ui';
import dataFormats from '../src/pages/data-formats';
import dbDdl from '../src/pages/db-ddl';
import reactPage from '../src/pages/react';
import markdownPage from '../src/pages/markdown';
import performancePage from '../src/pages/performance';
import { SAMPLE_IMPORT_SQL } from '../src/demos/ddl-demos';
import { act } from 'react';
import { language as languageFacet } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { resetLoader, useImmediateLoader, useStoppedLoader } from './viewer-loaders';

const ctx = (lang: Lang): PageContext => ({
  lang,
  t: (key) => translate(lang, key),
  navigate: () => undefined,
});

const mountPage = (page: PageModule, lang: Lang): { main: HTMLElement; cleanup: () => void } => {
  const main = document.createElement('main');
  document.body.append(main);
  return { main, cleanup: page.mount(main, ctx(lang)) };
};

const button = (main: HTMLElement, text: string): HTMLButtonElement => {
  const found = [...main.querySelectorAll('button')].find((b) => b.textContent === text);
  if (!found) throw new Error(`no button "${text}"`);
  return found;
};

// SPEC-SITE-003 §D.2: 코드 조각과 입력칸은 CM6을 늦게 올린다. 아래 기존 시험은 불러오기를 멈춘 대체 요소(textarea·pre)에서
// 같은 뜻을 잰다(AC-DOC-002 (6)). 올린 뒤의 같은 흐름은 끝의 "AC-DOC-002" 묶음이 잰다.
beforeEach(() => {
  useStoppedLoader();
});

afterEach(() => {
  resetLoader();
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.head.querySelectorAll('style[data-erd-js-ui]').forEach((s) => s.remove());
});

describe('engine API page', () => {
  it('runs every control against one editor and releases it on cleanup', () => {
    const { main, cleanup } = mountPage(engineApi, 'en');
    const status = main.querySelector('.demo-status') as HTMLElement;
    const t = ctx('en').t;

    button(main, t('engine.addTable.button')).click();
    expect(status.textContent).toBe('Added table note_1.');
    button(main, t('engine.addColumn.button')).click();
    expect(status.textContent).toBe('Added column memo_1 to customer.');
    button(main, t('engine.layout.button')).click();
    expect(status.textContent).toBe(t('engine.status.layout'));
    // 선택 배치·겹침 풀기 단추와 단축키 안내(SPEC-LAYOUT-001)
    // 고른 테이블이 없으면 선택 배치는 시작 문장 대신 먼저 고르라는 문장을 보인다(core도 아무것도 하지 않는다)
    status.textContent = '';
    button(main, t('engine.layout.selection')).click();
    expect(status.textContent).toBe(t('engine.status.layoutNoSelection'));
    status.textContent = '';
    button(main, t('engine.layout.overlaps')).click();
    expect(status.textContent).toBe(t('engine.status.layout'));
    expect(main.textContent).toContain('Shift+Alt+L');
    // 선택 배치 설명은 주변 테이블을 밀어낸다는 것도 알린다(README 자동 배치 절과 같은 뜻)
    expect(main.textContent).toContain('pushed aside');

    const notation = main.querySelector('input[name="engine-notation"][value="idef1x"]');
    (notation as HTMLInputElement).click();
    const theme = main.querySelector('input[name="engine-theme"][value="dark"]');
    (theme as HTMLInputElement).click();

    const readOnly = main.querySelector('.demo-check input') as HTMLInputElement;
    readOnly.click();
    expect(status.textContent).toBe(t('engine.status.readOnlyOn'));
    // 다시 만든 편집기도 캔버스 호스트에 하나뿐이다
    expect(main.querySelector('.erd-canvas')?.childElementCount).toBe(1);
    // 읽기 전용은 사용자 입력만 막고 호스트 execute는 그대로 실행되므로, 이 페이지의 추가 버튼을 끈다(문장으로도 알린다)
    expect(button(main, t('engine.addTable.button')).disabled).toBe(true);
    expect(button(main, t('engine.addColumn.button')).disabled).toBe(true);
    const layoutKeys = [
      'engine.layout.button',
      'engine.layout.selection',
      'engine.layout.overlaps',
    ] as const;
    for (const key of layoutKeys) expect(button(main, t(key)).disabled, key).toBe(true);
    expect(main.textContent).toContain(t('engine.readOnly.hostNote'));
    readOnly.click();
    expect(status.textContent).toBe(t('engine.status.readOnlyOff'));
    expect(button(main, t('engine.addTable.button')).disabled).toBe(false);
    for (const key of layoutKeys) expect(button(main, t(key)).disabled, key).toBe(false);
    button(main, t('engine.addColumn.button')).click();
    expect(status.textContent).toBe('Added column memo_2 to customer.');

    // 블록 일곱의 조각 일곱 + 테마 블록의 "색 계획 따르기" 조각 하나(SPEC-SITE-003 M4 F-06, §D.2 겨냥 바꾸기)
    expect(main.querySelectorAll('.demo-block .snippet')).toHaveLength(8);
    cleanup();
    expect(main.querySelector('.erd-canvas')?.childElementCount).toBe(0);
  });
});

describe('built-in UI page', () => {
  it('turns a part off and on, swaps the inspector and the labels, and cleans up', () => {
    const { main, cleanup } = mountPage(builtInUi, 'ko');
    const frame = main.querySelector('.erd-frame') as HTMLElement;
    const slot = (part: string) => frame.querySelector(`[data-erd-slot="${part}"]`);
    expect(slot('minimap')).not.toBe(null);

    const partBox = (part: string) =>
      [...main.querySelectorAll('.demo-checks label')]
        .find((l) => l.textContent === part)
        ?.querySelector('input') as HTMLInputElement;
    partBox('minimap').click();
    expect(slot('minimap')).toBe(null);
    expect(slot('toolbar')).not.toBe(null);
    partBox('minimap').click();
    expect(slot('minimap')).not.toBe(null);

    const custom = main.querySelector('#ui-custom')?.parentElement?.querySelector('input');
    (custom as HTMLInputElement).click();
    expect(slot('inspector')?.querySelector('.selection-summary')?.textContent).toBe('0개 선택');

    expect(slot('toolbar')?.textContent).toMatch(/[가-힣]/);
    (main.querySelector('input[name="ui-labels"][value="en"]') as HTMLInputElement).click();
    expect(slot('toolbar')?.textContent).not.toMatch(/[가-힣]/);

    cleanup();
    expect(frame.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
  });
});

describe('data formats page', () => {
  it('syncs the other panes after a valid edit, keeps them on an error, and cleans up', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { main, cleanup } = mountPage(dataFormats, 'en');
    const t = ctx('en').t;
    const pane = (name: string) => main.querySelector(`#format-${name}`) as HTMLTextAreaElement;
    const error = (name: string) => main.querySelector(`#format-${name}-error`) as HTMLElement;
    const status = main.querySelector('.demo-status') as HTMLElement;
    const type = (name: string, text: string) => {
      pane(name).value = text;
      pane(name).dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(400);
    };

    // 처음부터 세 칸이 같은 스키마를 보인다
    expect(JSON.parse(pane('json').value).tables).toHaveLength(4);
    expect(pane('yaml').value).toContain('physicalName: customer');
    expect(main.querySelector('.erd-canvas')?.childElementCount).toBe(1);

    // .erd에 테이블을 더하면 JSON·YAML이 따라온다
    type(
      'erd',
      pane('erd').value.replace('rel customer', 'table note {\n  id BIGINT [pk]\n}\nrel customer'),
    );
    expect(JSON.parse(pane('json').value).tables).toHaveLength(5);
    expect(pane('yaml').value).toContain('physicalName: note');
    expect(status.textContent).toBe(fill(t('formats.status.synced'), { source: '.erd' }));

    // 깨진 JSON: 그 칸에 오류, 다른 두 칸은 그대로
    const erdBefore = pane('erd').value;
    const yamlBefore = pane('yaml').value;
    type('json', '{ "version": 1,');
    expect(error('json').hidden).toBe(false);
    expect(error('json').textContent).toContain(t('formats.error.INVALID_JSON'));
    expect(error('json').textContent).toContain('Invalid JSON');
    expect(pane('erd').value).toBe(erdBefore);
    expect(pane('yaml').value).toBe(yamlBefore);

    // YAML을 고치면 JSON 칸이 올바른 값으로 돌아오고 오류가 사라진다
    type('yaml', yamlBefore.replace('physicalName: note', 'physicalName: memo'));
    expect(error('json').hidden).toBe(true);
    expect(JSON.parse(pane('json').value).tables).toHaveLength(5);
    expect(pane('erd').value).toContain('table memo');

    // 정리 전에 예약된 입력 처리는 정리 뒤에 실행되지 않는다
    const jsonBefore = pane('json').value;
    pane('erd').value = 'erd 1\n';
    pane('erd').dispatchEvent(new Event('input'));
    cleanup();
    vi.advanceTimersByTime(400);
    expect(pane('json').value).toBe(jsonBefore);
    expect(main.querySelector('.erd-canvas')?.childElementCount).toBe(0);
    expect(main.querySelectorAll('.demo-block .snippet').length).toBeGreaterThanOrEqual(4);
  });
});

describe('DB types & DDL page', () => {
  it('switches the target, overrides a type, exports with warnings, imports SQL, and cleans up', () => {
    const { main, cleanup } = mountPage(dbDdl, 'ko');
    const t = ctx('ko').t;
    const status = main.querySelector('.demo-status') as HTMLElement;
    const output = main.querySelector('#ddl-output') as HTMLTextAreaElement;
    const warnings = () =>
      [...main.querySelectorAll('#ddl-warnings li')].map((li) => li.textContent);

    (main.querySelector('input[name="ddl-target"][value="oracle"]') as HTMLInputElement).click();
    expect(status.textContent).toBe(fill(t('ddl.status.target'), { db: 'Oracle' }));
    button(main, t('ddl.export.button')).click();
    expect(output.value).toContain('CREATE TABLE');
    expect(output.value).toContain('-- erd-js ddl: oracle');
    expect(warnings().some((w) => w?.includes('orders.delivery_slot'))).toBe(true);

    (
      main.querySelector('input[name="ddl-target"][value="postgresql"]') as HTMLInputElement
    ).click();
    (main.querySelector('#ddl-override-input') as HTMLInputElement).click();
    expect(status.textContent).toBe(t('ddl.status.overrideOn'));
    button(main, t('ddl.export.button')).click();
    expect(output.value).toContain('varchar(320)');
    expect(warnings()).toEqual([]);
    expect(main.textContent).toContain(fill(t('ddl.export.noWarnings'), { db: 'PostgreSQL' }));

    const sql = main.querySelector('#ddl-import-sql') as HTMLTextAreaElement;
    expect(sql.value).toBe(SAMPLE_IMPORT_SQL);
    button(main, t('ddl.import.button')).click();
    expect(main.querySelectorAll('#ddl-import-issues li')).toHaveLength(1);
    button(main, t('ddl.export.button')).click();
    expect(output.value).toMatch(/CREATE TABLE "?book/);
    expect(output.value).not.toMatch(/CREATE TABLE "?customer/);

    // CREATE TABLE이 없는 SQL은 다이어그램을 비우지 않고 이유만 알린다
    sql.value = 'SELECT 1;';
    button(main, t('ddl.import.button')).click();
    expect(status.textContent).toBe(fill(t('ddl.status.importFailed'), { code: 'INVALID_SCHEMA' }));
    expect(main.querySelector('#ddl-import-issues li')?.textContent).toContain(
      'no CREATE TABLE statement found',
    );
    button(main, t('ddl.export.button')).click();
    expect(output.value).toMatch(/CREATE TABLE "?book/);

    expect(main.querySelectorAll('.demo-block .snippet')).toHaveLength(5);
    cleanup();
    expect(main.querySelector('.erd-canvas')?.childElementCount).toBe(0);
  });
});

describe('React page', () => {
  it('mounts controlled and uncontrolled ErdEditor, follows and resets parent state, and unmounts', async () => {
    // React가 act 안의 갱신을 바로 반영하게 한다(시험 환경 표시)
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const t = ctx('en').t;
    let mounted!: { main: HTMLElement; cleanup: () => void };
    await act(async () => {
      mounted = mountPage(reactPage, 'en');
    });
    const { main, cleanup } = mounted;
    const frames = [...main.querySelectorAll('.erd-frame')] as HTMLElement[];
    expect(frames).toHaveLength(2);
    // ErdEditor 루트마다 엔진이 만든 캔버스 호스트 하나. 내장 UI는 붙이지 않는다(나란히 놓인 좁은 틀)
    for (const frame of frames) {
      expect(frame.childElementCount).toBe(1);
      expect(frame.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
    }
    const addButtons = [...main.querySelectorAll('button')].filter(
      (b) => b.textContent === t('react.addTable'),
    );
    expect(addButtons).toHaveLength(2);
    const addTable = (index: number) => addButtons[index] as HTMLButtonElement;
    const state = main.querySelector('#react-controlled-state') as HTMLElement;
    const stateText = (tables: number, changes: number) =>
      fill(t('react.controlled.state'), { tables, changes });
    expect(state.textContent).toBe(stateText(4, 0));

    // 제어: 편집하면 부모 상태가 따라오고, Reset이 처음 스키마로 되돌린다
    await act(async () => addTable(0).click());
    expect(state.textContent).toBe(stateText(5, 1));
    await act(async () => addTable(0).click());
    expect(state.textContent).toBe(stateText(6, 2));
    await act(async () => button(main, t('react.controlled.reset')).click());
    expect(state.textContent).toBe(stateText(4, 0));
    // 되돌린 모델이 편집기에도 들어갔다: 다시 더하면 5개(6개가 아니다)
    await act(async () => addTable(0).click());
    expect(state.textContent).toBe(stateText(5, 1));

    // 비제어: 부모는 ref로 물어볼 때만 안다
    await act(async () => addTable(1).click());
    const read = main.querySelector('#react-uncontrolled-state') as HTMLElement;
    expect(read.textContent).toBe('');
    await act(async () => button(main, t('react.uncontrolled.read')).click());
    expect(read.textContent).toBe(fill(t('react.uncontrolled.state'), { tables: 5 }));

    expect(main.querySelectorAll('.demo-block .snippet')).toHaveLength(2);
    act(() => cleanup());
    // React 루트를 내리면 ErdEditor가 엔진을 해제하고 자기 요소를 지운다
    expect(main.querySelectorAll('.erd-frame')).toHaveLength(0);
    expect(main.querySelectorAll('[data-erd-slot]')).toHaveLength(0);
  });
});

describe('Markdown page', () => {
  it('renders erd blocks, renders again after an edit, drops a pending edit on cleanup', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { main, cleanup } = mountPage(markdownPage, 'ko');
    const t = ctx('ko').t;
    const preview = main.querySelector('.md-preview') as HTMLElement;
    const source = main.querySelector('#md-source') as HTMLTextAreaElement;
    const status = main.querySelector('.demo-status') as HTMLElement;

    expect(preview.querySelectorAll('[data-erd-js]')).toHaveLength(2);
    expect(preview.querySelectorAll('.erd-js-frame')).toHaveLength(2);
    expect(preview.querySelector('h2')?.textContent).toMatch(/[가-힣]/);
    expect(status.textContent).toBe(fill(t('markdown.status.rendered'), { count: 2 }));

    source.value += '\n```erd\nerd 1\ntable extra {\n  id INT [pk]\n}\n```\n';
    source.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(600);
    expect(preview.querySelectorAll('.erd-js-frame')).toHaveLength(3);
    expect(status.textContent).toBe(fill(t('markdown.status.rendered'), { count: 3 }));

    const before = preview.innerHTML;
    source.value = 'no diagrams';
    source.dispatchEvent(new Event('input'));
    cleanup();
    vi.advanceTimersByTime(600);
    expect(preview.querySelectorAll('.erd-js-frame')).toHaveLength(0);
    expect(preview.innerHTML).not.toBe(before);
    expect(preview.textContent).not.toContain('no diagrams');
    expect(main.querySelectorAll('.demo-block .snippet').length).toBeGreaterThanOrEqual(2);
  });

  it('adds a click activation demo with its own preview, rendered from the same source and released on cleanup (SPEC-MDVIEW-001 REQ-MDV-024)', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { main, cleanup } = mountPage(markdownPage, 'en');
    const t = ctx('en').t;
    const block = main.querySelector('section[aria-labelledby="markdown-click"]') as HTMLElement;
    expect(block).not.toBe(null);
    expect(block.querySelector('h2')?.textContent).toBe(t('markdown.click.title'));
    const clickPreview = block.querySelector('.md-preview') as HTMLElement;
    expect(clickPreview.querySelectorAll('[data-erd-js]')).toHaveLength(2);
    expect(clickPreview.querySelector('.erd-js-still')?.getAttribute('aria-label')).toBe(
      fill(t('markdown.click.label.image'), { n: 1 }),
    );
    const source = main.querySelector('#md-source') as HTMLTextAreaElement;
    source.value += '\n```erd\nerd 1\ntable extra {\n  id INT [pk]\n}\n```\n';
    source.dispatchEvent(new Event('input'));
    vi.advanceTimersByTime(600);
    expect(clickPreview.querySelectorAll('[data-erd-js]')).toHaveLength(3);
    // 기존 render 데모 블록은 그대로 둘이다
    expect(main.querySelectorAll('.md-blocks .demo-block')).toHaveLength(3);
    cleanup();
    expect(clickPreview.querySelectorAll('.erd-js-frame')).toHaveLength(0);
  });
});

describe('Performance page without WebGL2 (SPEC-SITE-002 AC-PERF-009)', () => {
  it.each(LANGS)(
    '%s: disables load and run, explains why, shows the disclaimer and method, and leaves nothing behind',
    (lang) => {
      // happy-dom에는 WebGL2가 없다(getContext('webgl2') → null). 페이지가 단 리스너와 예약한 프레임을 지켜본다
      const listeners: { target: string; type: string; listener: unknown }[] = [];
      const removed: { target: string; type: string; listener: unknown }[] = [];
      for (const [name, target] of [
        ['document', document],
        ['window', window],
      ] as const) {
        const add = target.addEventListener.bind(target);
        const remove = target.removeEventListener.bind(target);
        vi.spyOn(target, 'addEventListener').mockImplementation((type, listener, options) => {
          listeners.push({ target: name, type, listener });
          add(type, listener, options);
        });
        vi.spyOn(target, 'removeEventListener').mockImplementation((type, listener, options) => {
          removed.push({ target: name, type, listener });
          remove(type, listener, options);
        });
      }
      const pendingFrames = new Set<number>();
      const raf = globalThis.requestAnimationFrame.bind(globalThis);
      const caf = globalThis.cancelAnimationFrame.bind(globalThis);
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
        const id = raf((time) => {
          pendingFrames.delete(id);
          callback(time);
        });
        pendingFrames.add(id);
        return id;
      });
      vi.spyOn(globalThis, 'cancelAnimationFrame').mockImplementation((id) => {
        pendingFrames.delete(id);
        caf(id);
      });

      const { main, cleanup } = mountPage(performancePage, lang);
      const t = ctx(lang).t;

      // 불러오기와 세 측정 단추는 모두 꺼져 있다
      expect(button(main, t('perf.load.button')).disabled).toBe(true);
      for (const key of ['perf.run.panzoom', 'perf.run.edits', 'perf.run.layout'] as const)
        expect(button(main, t(key)).disabled).toBe(true);

      // WebGL2를 쓸 수 없다는 안내가 사이트 언어로 보인다
      const unavailable = main.querySelector('.perf-unavailable') as HTMLElement;
      expect(unavailable).not.toBe(null);
      expect(unavailable.hidden).toBe(false);
      expect(unavailable.textContent).toBe(t('perf.unavailable'));
      if (lang === 'ko') expect(unavailable.textContent).toMatch(/[가-힣]/);
      else expect(unavailable.textContent).not.toMatch(/[가-힣]/);

      // 기준 기기를 밝히되 기준 숫자는 싣지 않는다
      const disclaimer = main.querySelector('.perf-disclaimer')?.textContent ?? '';
      expect(disclaimer).toContain('ThinkPad T580');
      expect(disclaimer).toContain('UHD Graphics 620');
      expect(disclaimer).not.toMatch(/\d+(\.\d+)?\s*ms/);

      // 측정 방법 안내와 "메인 스레드 근사" 표시가 있다
      expect(main.querySelector('.perf-method')?.textContent).toContain(t('perf.method.text'));
      expect(main.textContent).toContain(t('perf.results.approximation'));
      // 환경 패널: GPU 이름은 "사용할 수 없음", 기기 픽셀 비율은 그대로
      const env = main.querySelector('.perf-env')?.textContent ?? '';
      expect(env).toContain(t('perf.env.unavailable'));
      expect(env).toContain(String(window.devicePixelRatio));

      // 엔진 캔버스는 만들지 않는다, 코드 조각도 없다(결정 D10)
      expect(main.querySelector('canvas')).toBe(null);
      expect(main.querySelectorAll('.snippet')).toHaveLength(0);

      cleanup();

      // 정리 뒤에는 페이지가 단 리스너도, 예약한 프레임도 남지 않는다
      for (const entry of listeners)
        expect(
          removed.some(
            (r) =>
              r.target === entry.target && r.type === entry.type && r.listener === entry.listener,
          ),
          `${entry.target} ${entry.type} listener removed`,
        ).toBe(true);
      expect(pendingFrames.size).toBe(0);

      // 늦게 온 visibilitychange는 아무것도 던지지 않고 아무것도 바꾸지 않는다
      const before = main.innerHTML;
      const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      expect(() => document.dispatchEvent(new Event('visibilitychange'))).not.toThrow();
      visibility.mockRestore();
      expect(() => document.dispatchEvent(new Event('visibilitychange'))).not.toThrow();
      expect(main.innerHTML).toBe(before);
    },
  );
});

describe('AC-DOC-002 code input panes as CodeMirror 6 editors (loading immediate)', () => {
  /** 모든 뷰어가 올라갈 때까지 기다린 뒤(진짜 타이머) 대기 타이머만 가짜로 바꾼다 */
  const mountUpgraded = async (page: PageModule, lang: Lang) => {
    useImmediateLoader();
    const mounted = mountPage(page, lang);
    await vi.waitFor(
      () => {
        expect(mounted.main.querySelectorAll('.code-viewer').length).toBeGreaterThan(0);
        expect(
          mounted.main.querySelector('.code-viewer > pre, .code-viewer > textarea'),
        ).toBeNull();
      },
      { timeout: 15000, interval: 20 },
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return mounted;
  };
  const viewOf = (main: HTMLElement, id: string): EditorView =>
    EditorView.findFromDOM(main.querySelector(`#${id}`) as HTMLElement) as EditorView;
  /** 사용자 입력 거래(텍스트 칸에 친 것과 같은 바뀜) */
  const userEdit = (view: EditorView, from: number, to: number, insert: string) =>
    view.dispatch({ changes: { from, to, insert }, userEvent: 'input' });
  const expectPaneEditor = (main: HTMLElement, id: string, language: string) => {
    const view = viewOf(main, id);
    expect(view.state.facet(languageFacet)?.name).toBe(language);
    expect(view.dom.querySelector('.cm-gutters .cm-lineNumbers')).not.toBeNull();
    expect(view.dom.querySelector('.cm-lineWrapping')).toBeNull();
  };

  it('(1)(2) data formats: a user edit syncs the other editors; a broken JSON shows the error in place', async () => {
    const { main, cleanup } = await mountUpgraded(dataFormats, 'en');
    const t = ctx('en').t;
    const status = main.querySelector('.demo-status') as HTMLElement;
    const text = (id: string) => viewOf(main, id).state.doc.toString();
    expectPaneEditor(main, 'format-erd', 'erd');
    expectPaneEditor(main, 'format-json', 'json');
    expectPaneEditor(main, 'format-yaml', 'yaml');

    const erd = viewOf(main, 'format-erd');
    const at = erd.state.doc.toString().indexOf('rel customer');
    const inserted = 'table note {\n  id BIGINT [pk]\n}\n';
    userEdit(erd, at, at, inserted);
    const typed = erd.state.doc.toString();
    vi.advanceTimersByTime(400);
    expect(JSON.parse(text('format-json')).tables).toHaveLength(5);
    expect(text('format-yaml')).toContain('physicalName: note');
    expect(text('format-erd')).toBe(typed);
    expect(status.textContent).toBe(fill(t('formats.status.synced'), { source: '.erd' }));

    const yamlBefore = text('format-yaml');
    const json = viewOf(main, 'format-json');
    userEdit(json, 0, json.state.doc.length, '{ "version": 1,');
    vi.advanceTimersByTime(400);
    expect((main.querySelector('#format-json-error') as HTMLElement).hidden).toBe(false);
    expect(main.querySelector('#format-json')?.getAttribute('aria-invalid')).toBe('true');
    expect(text('format-erd')).toBe(typed);
    expect(text('format-yaml')).toBe(yamlBefore);
    cleanup();
  }, 30000);

  it('(3)(4) DB DDL: export fills the read-only SQL view; an edited import reports INVALID_SCHEMA', async () => {
    const { main, cleanup } = await mountUpgraded(dbDdl, 'ko');
    const t = ctx('ko').t;
    const status = main.querySelector('.demo-status') as HTMLElement;
    expectPaneEditor(main, 'ddl-import-sql', 'sql');
    expectPaneEditor(main, 'ddl-output', 'sql');
    (main.querySelector('input[name="ddl-target"][value="oracle"]') as HTMLInputElement).click();
    button(main, t('ddl.export.button')).click();
    const output = viewOf(main, 'ddl-output');
    expect(output.state.doc.toString()).toContain('CREATE TABLE');
    expect(output.state.doc.toString()).toContain('-- erd-js ddl: oracle');
    expect(main.querySelector('#ddl-output')?.getAttribute('aria-readonly')).toBe('true');

    const sql = viewOf(main, 'ddl-import-sql');
    userEdit(sql, 0, sql.state.doc.length, 'SELECT 1;');
    button(main, t('ddl.import.button')).click();
    expect(status.textContent).toBe(fill(t('ddl.status.importFailed'), { code: 'INVALID_SCHEMA' }));
    cleanup();
  }, 30000);

  it('(3) DB DDL: when copying fails, the whole output is selected and the message is shown', async () => {
    const { main, cleanup } = await mountUpgraded(dbDdl, 'en');
    const t = ctx('en').t;
    Object.defineProperty(globalThis.navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('NotAllowedError')) },
      configurable: true,
    });
    button(main, t('ddl.export.button')).click();
    (main.querySelector('.ddl-output button') as HTMLButtonElement).click();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(main.querySelector('.ddl-output .snippet-status')?.textContent).toBe(
      t('snippet.copyFailed'),
    );
    const output = viewOf(main, 'ddl-output');
    expect([output.state.selection.main.from, output.state.selection.main.to]).toEqual([
      0,
      output.state.doc.length,
    ]);
    Reflect.deleteProperty(globalThis.navigator, 'clipboard');
    cleanup();
  }, 30000);

  it('(5) markdown: a user edit adding an erd block renders a third diagram', async () => {
    const { main, cleanup } = await mountUpgraded(markdownPage, 'ko');
    const preview = main.querySelector('.md-preview') as HTMLElement;
    expectPaneEditor(main, 'md-source', 'markdown');
    const source = viewOf(main, 'md-source');
    const end = source.state.doc.length;
    userEdit(source, end, end, '\n```erd\nerd 1\ntable extra {\n  id INT [pk]\n}\n```\n');
    vi.advanceTimersByTime(600);
    expect(preview.querySelectorAll('.erd-js-frame')).toHaveLength(3);
    cleanup();
  }, 30000);

  it('AC-DOC-011 (4): the markdown preview keeps markdown-it’s plain output for non-erd fences', async () => {
    const { main, cleanup } = await mountUpgraded(markdownPage, 'en');
    const preview = main.querySelector('.md-preview') as HTMLElement;
    expect(preview.querySelector('pre > code.language-sql')).not.toBeNull();
    expect(preview.querySelector('.cm-editor')).toBeNull();
    cleanup();
  }, 30000);
});
