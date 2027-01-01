// 웹뷰 시작 (SPEC-VSCODE-001 design.md §1.4 접착 모듈, §2.5·§2.6, §3.2, §4.2, §4.4, §4.5, §4.6, §4.7, plan.md M1·M2·M3).
//
// 하는 일: 스크립트 시작 → ready(패널 제어기 start). init을 받으면 패널 제어기(src/logic/panel-controller.ts)가 WebGL2를 확인하고
// (별도 캔버스, 없으면 엔진을 만들지 않고 미지원 안내), 엔진 만들기 함수로 엔진을 만든다. 엔진 옵션(design.md §4.7):
// YAML 어댑터, 글꼴 대기 끔(webFonts: []), init.themeKind 테마, 오류 상태면 readOnly, 내장 UI(erdUi) 기본 부품·기본 한국어 문구에
// 툴바의 파일·되돌리기·편집 묶음은 뺀다(편집기 제목줄과 VS Code 단축키에 있다).
// 동기화 상태 기계(editable·error·unsupported, 편집 보내기, 메아리 막기, 표준 모양 알림, 화면 위치 보관, 테마)는 제어기가,
// 오류 띠·알림 띠·미지원 안내 DOM은 createDomView가 맡는다.
// 실행 취소·클립보드 가로채기(src/logic/intercept.ts, design.md §3.2·§4.6)는 시작할 때 window 캡처 단계에 단다(오류 상태에서도 같다).
// 실행 취소는 경로 M만 쓴다: 단축키·툴바 버튼 → undo·redo 메시지 → 확장 호스트 executeCommand. 엔진 undo()·redo()는 부르지 않는다.
//
// 진단(init.diagnostics, 시험·개발 모드나 스파이크 빌드에서만 참)일 때만:
//   - 스파이크 보고(M1-1·M1-4): WebGL2, 워커(모듈·고전·실패·없음), 메인 스레드 경고, 그림이 그려졌는지(readFrame)를 확장 호스트에 보낸다.
//   - 관찰 기록: 엔진 만들기·불러오기·변경, 가로챈 키·버튼·클립보드 사건을 log 메시지로 출력 채널에 남긴다(합성 입력 확인에 쓴다).
// 편집기 동작 명령(src/logic/actions.ts): VS Code 단축키·명령 → action 메시지 → 엔진 공개 API 또는 다리 키. VS Code가 키를 가진
// 동작은 엔진 keymap(WEBVIEW_KEYMAP)에서 기본 키를 꺼 키 한 번에 두 번 실행되지 않게 한다. 실행 취소·다시 실행은 위 경로 M 그대로다.
// 사용자 문자열은 텍스트 노드로만 넣는다. 들어온 메시지는 protocol.ts 검사기를 통과한 것만 쓴다.
import type { AiState } from '@erd-js/ai';
import { createAiPanel, createResultFit } from '@erd-js/ai/ui';
import { DEFAULT_KEYMAP, createErd, type ErdEditor, type KeymapOverrides } from '@erd-js/core';
import { ImageError, captureImage, type ImageErrorCode } from '@erd-js/core/image';
import { UI_LABELS, erdUi, showWingTab, type UiToolPlacement } from '@erd-js/core/ui';
import { yamlAdapter } from '@erd-js/core/yaml';
import { mermaidAdapter } from '@erd-js/mermaid';
import type { EngineTheme } from '@erd-js/vscode-common/theme';
import {
  EDITOR_ACTIONS,
  WEBVIEW_KEYMAP,
  isEditable,
  isSelectAllKey,
  runEditorAction,
} from '../logic/actions';
import { installIntercept, isMacPlatform } from '../logic/intercept';
import { PanelController, createDomView, type ControllerEngine } from '../logic/panel-controller';
import { parseHostMessage, type HostMessage } from '../logic/protocol';

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): unknown;
  setState(state: unknown): void;
}
declare function acquireVsCodeApi(): VsCodeApi;

/** 워커 관찰: 엔진이 연 워커 종류, 실패, 응답, 메인 스레드 경고 */
interface WorkerWatch {
  created: 'module' | 'classic' | null;
  failed: boolean;
  responded: boolean;
  warned: boolean;
}

const vscode = acquireVsCodeApi();
// 시작 중 오류도 확장 호스트에 알린다(확장 호스트는 진단 모드에서만 기록한다)
window.addEventListener('error', (event) =>
  vscode.postMessage({ type: 'log', text: `webview error: ${String(event.message)}` }),
);
const host = document.getElementById('erd') as HTMLElement;
/** 지금 엔진(제어기가 editable·error 전환 때 바꾼다). 가로채기(복사·붙여넣기)와 스파이크 보고(readFrame)가 쓴다 */
let editor: ErdEditor | null = null;
let diagnostics = false;
let started = false;
/** 첫 load의 문법 오류 수(ok:false면 -1, 엔진을 만들지 않았으면 null) */
let firstLoadErrors: number | null = null;
let firstLoadSeen = false;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function log(text: string): void {
  if (diagnostics) vscode.postMessage({ type: 'log', text });
}

// 실행 취소·클립보드 가로채기: 엔진을 만들기 전, 시작할 때 단다(엔진의 대상 단계 듣개보다 먼저 돌아야 한다)
const mac = isMacPlatform(navigator.platform);
const intercept = installIntercept(window, {
  mac,
  labels: UI_LABELS,
  engine: () => editor,
  post: (message) => vscode.postMessage(message),
  log,
});

// 전체 선택 키는 VS Code가 가진다(엔진 keymap에서 끔): 브라우저 기본 동작(웹뷰 글자 전체 선택)만 막고 전파는 그대로 둔다
window.addEventListener(
  'keydown',
  (event) => {
    if (!isEditable(event.target as HTMLElement | null) && isSelectAllKey(event, mac)) {
      event.preventDefault();
    }
  },
  true,
);

/** createErd 전에 별도 캔버스에서 webgl2를 시험하고 그 컨텍스트는 바로 돌려준다(design.md §4.4) */
function probeWebgl2(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** 진단 모드: 엔진이 여는 워커와 메인 스레드 대체 경고를 관찰한다(엔진 동작은 바꾸지 않는다) */
function watchWorker(): WorkerWatch {
  const watch: WorkerWatch = { created: null, failed: false, responded: false, warned: false };
  const target = window as unknown as { Worker?: typeof Worker };
  const Original = target.Worker;
  if (typeof Original === 'function') {
    target.Worker = class WatchedWorker extends Original {
      constructor(url: string | URL, options?: WorkerOptions) {
        try {
          super(url, options);
        } catch (error) {
          watch.failed = true;
          throw error;
        }
        watch.created = options?.type === 'module' ? 'module' : 'classic';
        this.addEventListener('error', () => {
          watch.failed = true;
        });
        this.addEventListener('message', () => {
          watch.responded = true;
        });
      }
    };
  }
  const warn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    if (args.some((a) => typeof a === 'string' && a.includes('Web Worker is unavailable'))) {
      watch.warned = true;
    }
    warn(...args);
  };
  return watch;
}

/** 한 프레임을 읽어 균일하지 않은 픽셀이 있으면 무언가 그려졌다고 본다 */
function frameHasContent(target: ErdEditor): boolean {
  const frame = target.readFrame();
  if (!frame) return false;
  const { data } = frame;
  for (let i = 4; i < data.length; i += 16) {
    if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) return true;
  }
  return false;
}

async function reportSpike(webgl2: boolean, watch: WorkerWatch | null): Promise<void> {
  const start = Date.now();
  // 자동 배치가 있으면 워커 응답·실패·메인 스레드 경고까지 기다리고, 워커를 열지 않으면 잠깐만 기다린다
  while (watch && Date.now() - start < 10_000) {
    await wait(50);
    if (watch.responded || watch.failed || watch.warned) break;
    if (watch.created === null && Date.now() - start > 1500) break;
  }
  await wait(200);
  const worker = !watch ? 'none' : watch.failed ? 'failed' : (watch.created ?? 'none');
  const report = {
    type: 'spike',
    webgl2,
    worker,
    mainThreadWarning: watch?.warned ?? false,
    rendered: editor !== null && frameHasContent(editor),
    loadErrors: firstLoadErrors,
  };
  vscode.postMessage(report);
  log(
    `spike: webgl2=${webgl2} worker=${worker} warning=${report.mainThreadWarning} ` +
      `rendered=${report.rendered} loadErrors=${firstLoadErrors}`,
  );
}

/** 문서의 실행 취소 기록(확장 호스트 history 메시지). 엔진 기록은 쓰지 않으므로 툴바 단추 켜짐은 이 값을 본다 */
const history = {
  undo: false,
  redo: false,
  listeners: new Set<() => void>(),
  set(undo: boolean, redo: boolean): void {
    history.undo = undo;
    history.redo = redo;
    for (const listener of [...history.listeners]) listener();
  },
};

/** VS Code가 대신 받는 단축키(package.json keybindings 기본값 = 엔진 기본 키). 메뉴·툴팁에 이 키를 보인다 */
const SHOWN_KEYS: KeymapOverrides = Object.fromEntries(
  EDITOR_ACTIONS.map((action) => [action, DEFAULT_KEYMAP[action]]),
);

/** 도구 막대의 자리(확장 호스트가 기억한다). 없으면 기본 자리 */
let toolPlacement: UiToolPlacement | undefined;

/** AI 명령창(@erd-js/ai/ui)과 그것이 든 오른쪽 날개의 탭 내용. 다시 만드는 엔진과 상관없이 하나를 계속 쓴다 */
const aiTab = document.createElement('div');
const aiPanel = createAiPanel(aiTab, {
  reveal: () => editor && showWingTab(editor, 'ai'),
  onAction: (action) => vscode.postMessage({ type: 'ai', action }),
  selection: () => editor?.getSelection() ?? [],
  clearSelection: () => editor?.clearSelection(),
  onReveal: (id) => editor?.focusElement(id) ?? false,
  onClose: () => host.focus(),
});
/** 새로 그린 테이블이 화면 밖에 있지 않게 한다. 문서 갱신(update)은 이 상태보다 먼저 온다 */
const fitResult = createResultFit({
  panel: aiPanel,
  editor: () => editor,
  width: () => host.clientWidth,
});
function showAiState(state: AiState): void {
  aiPanel.setState(state);
  fitResult(state);
}

/** 제어기에 주입하는 엔진 만들기: ErdEditor를 제어기의 엔진 부분 인터페이스로 감싼다(design.md §4.7) */
function createEngine(options: {
  readonly readOnly: boolean;
  readonly theme: EngineTheme;
}): ControllerEngine {
  const created = createErd(host, {
    formats: [yamlAdapter, mermaidAdapter],
    fonts: { webFonts: [] },
    theme: options.theme,
    readOnly: options.readOnly,
    keymap: WEBVIEW_KEYMAP,
    // 다른 부품과 문구는 기본값(내장 부품, 기본 한국어). 내장 메뉴의 내려받기·붙여 넣는 가져오기는 쓰지 않는다
    ui: erdUi({
      wingTabs: [{ id: 'ai', title: 'AI', content: aiTab, onShow: () => aiPanel.open() }],
      // 가져오기·내보내기는 편집기 제목줄에, 실행 취소와 편집은 VS Code 단축키에 있다
      importExportMenu: false,
      toolbarHide: ['history', 'edit'],
      ...(toolPlacement && { toolPlacement }),
      onToolPlacement: (placement) => {
        toolPlacement = placement;
        vscode.postMessage({ type: 'tools', placement });
      },
      shortcuts: SHOWN_KEYS,
      history: {
        canUndo: () => history.undo,
        canRedo: () => history.redo,
        subscribe(listener) {
          history.listeners.add(listener);
          return () => history.listeners.delete(listener);
        },
      },
    }),
  });
  editor = created;
  aiPanel.setTheme(options.theme);
  // 툴바의 테마 단추로 바꾼 것도 따른다
  created.on('themechange', (theme) => aiPanel.setTheme(theme));
  created.on('selectionchange', () => aiPanel.selectionChanged());
  log(`engine created (readOnly=${options.readOnly})`);
  return {
    load(input) {
      const result = created.load(input);
      if (!firstLoadSeen) {
        firstLoadSeen = true;
        firstLoadErrors = result.ok ? result.errors.length : -1;
      }
      log(
        result.ok
          ? `load ok (errors=${result.errors.length})`
          : `load failed: ${result.reason.message}`,
      );
      return result;
    },
    serialize: (format, previous) => created.serialize(format, previous),
    // 탭 읽기(SPEC-AREA-001 A9). load 입력의 subjectAreaId는 위 load가 그대로 엔진에 넘긴다
    getSubjectAreaId: () => created.getView().subjectAreaId,
    // 탭은 load가 따로 넘기므로 보기 설정에서 뺀다
    getViewOptions: () => ({ ...created.getView(), subjectAreaId: null }),
    setViewOptions: (view) => void created.setView(view),
    onChange(listener) {
      created.on('change', (event) => {
        if (event.cause !== 'replace') log(`engine change (${event.cause})`);
        listener(event.cause);
      });
    },
    onViewportChange(listener) {
      created.on('viewportchange', (viewport) => listener(viewport));
    },
    getViewport: () => created.getViewport(),
    fitAll: () => created.fitAll(),
    setViewport: (viewport) =>
      created.setViewport({ x: viewport.x, y: viewport.y, zoom: viewport.zoom }),
    setTheme(next) {
      created.setTheme(next);
      log(`theme → ${next}`);
    },
    release() {
      if (editor === created) editor = null;
      created.release();
    },
  };
}

// 오류 띠·알림 띠는 캔버스 위 맨 위에 겹친다
const bands = document.createElement('div');
bands.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483646';
document.body.append(bands);
const controller: PanelController = new PanelController({
  createEngine,
  supportsWebgl2: probeWebgl2,
  post: (message) => vscode.postMessage(message),
  state: vscode,
  view: createDomView(bands, () => controller.reopenAsText()),
});

function begin(init: Extract<HostMessage, { type: 'init' }>): void {
  diagnostics = init.diagnostics;
  // 워커 관찰은 엔진을 만들기 전에 건다(제어기가 init 안에서 WebGL2를 확인하고 엔진을 만든다)
  const watch = diagnostics ? watchWorker() : null;
  controller.handle(init);
  const webgl2 = controller.state !== 'unsupported';
  log(`panel state ${controller.state}`);
  if (diagnostics) void reportSpike(webgl2, webgl2 ? watch : null);
}

const IMAGE_ERRORS: Partial<Record<ImageErrorCode, string>> = {
  area: '주제 영역을 찾지 못했습니다',
  empty: '그릴 테이블이 없습니다',
  layout: '자동 배치가 끝나지 않았습니다',
  draw: '화면을 읽거나 PNG로 바꾸지 못했습니다',
};

/** 확장 호스트의 PNG 요청: 지금 엔진의 문서와 테마로 만들어 답한다 */
async function answerCapture(id: number, subjectAreaId: string | null): Promise<void> {
  try {
    if (!editor) throw new Error('다이어그램을 그릴 수 없는 상태입니다');
    const { blob, reduced } = await captureImage({
      text: editor.serialize('erd'),
      theme: editor.getTheme(),
      fonts: { webFonts: [] },
      subjectAreaId,
    });
    const data = new Uint8Array(await blob.arrayBuffer());
    vscode.postMessage({ type: 'image', id, data, reduced });
  } catch (error) {
    const known = error instanceof ImageError ? IMAGE_ERRORS[error.code] : undefined;
    const reason = known ?? (error instanceof Error ? error.message : String(error));
    vscode.postMessage({ type: 'imageFailed', id, reason });
  }
}

window.addEventListener('message', (event: MessageEvent<unknown>) => {
  const message = parseHostMessage(event.data);
  if (message === null) return;
  switch (message.type) {
    case 'init':
      if (started) return;
      started = true;
      begin(message);
      return;
    case 'update':
    case 'ack':
      controller.handle(message);
      if (message.type === 'update') log(`update v${message.version} → ${controller.state}`);
      return;
    case 'clipboardText':
      // clipboardRead 응답: 비어 있지 않으면 지금 엔진에 한 번 붙여 넣는다(design.md §4.6)
      intercept.clipboardText(message.text);
      return;
    case 'action': {
      // VS Code 명령(단축키·명령 팔레트) → 지금 엔진에서 실행
      const done = runEditorAction(message.action, {
        engine: editor,
        activeElement: document.activeElement as HTMLElement | null,
        dispatchKey: (key) =>
          host.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: key.key,
              code: key.code,
              ctrlKey: true,
              altKey: true,
              shiftKey: true,
              metaKey: true,
              bubbles: true,
              cancelable: true,
            }),
          ),
      });
      log(`action ${message.action} → ${done ? 'run' : 'skipped'}`);
      return;
    }
    case 'tools':
      toolPlacement = message.placement;
      return;
    case 'aiToggle':
      aiPanel.toggle();
      return;
    case 'aiState':
      showAiState(message.state);
      return;
    case 'captureImage':
      void answerCapture(message.id, message.subjectAreaId);
      return;
    case 'history':
      history.set(message.undo, message.redo);
      return;
    case 'theme':
      // VS Code 테마 바뀜(REQ-VSC-018): 제어기가 엔진 setTheme을 한 번 부른다. 문서는 바뀌지 않는다
      controller.handle(message);
      return;
  }
});

controller.start();
