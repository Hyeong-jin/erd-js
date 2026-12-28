// 점검 패널 (SPEC-PLUGIN-002 REQ-PLG2-015~017·019, design.md §7.1·§7.2). web 단계 런타임이 편집기에 붙을 때 화면 등록부에 패널 erd:checks를
// 모음 첫째로 둔다(점검 기여·싣기 실패·안전 모드·검토 안 됨 중 하나라도 있을 때만). 머리에 상태 줄, 몸통에 결과 단추 목록(500개까지, 나머지는 "외 N개").
// 모델이 바뀐 뒤 300 ms 쉬면 다시 점검한다(패널이 숨어 있어도). 결과 수가 바뀌면 알림 영역에 "점검 결과 N개"를 한 번 쓴다(보이는 토스트 없음).
// 이 모듈은 /plugins 진입점에 있다(S2-12): /ui는 이 파일을 import하지 않고 화면 등록부로만 패널을 그린다.
import type { PluginUiRegistry, RegisteredPanel } from '../editor/plugin-ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import type { PluginCheckRun, PluginFinding } from './checks.js';
import { checksLabels } from './labels.js';
import type { SchemaSnapshot } from './snapshot.js';

/** 모델이 바뀐 뒤 다시 점검하기까지 쉬는 시간(ms, plan.md §I) */
export const CHECKS_DEBOUNCE_MS = 300;
/** 목록에 그리는 결과 수 상한(plan.md §I) */
export const CHECKS_LIST_LIMIT = 500;
/** 점검 패널 id(plan.md §I). 등록부의 pluginId는 빈 글이라 플러그인 패널(id 차례)보다 늘 앞이다 */
export const CHECKS_PANEL_ID = 'erd:checks';

/** 점검 패널이 런타임에서 읽는 것 */
export interface ChecksPanelSource {
  readonly locale: string;
  /** 실린 플러그인 중 점검 기여가 있는가 */
  readonly hasChecks: boolean;
  readonly safeMode: boolean;
  /** 안전 모드로 건너뛴 플러그인 수 */
  readonly skipped: number;
  /** 실린 플러그인(폴더에서 실었으면 source local = 검토 안 됨) */
  readonly loaded: readonly { readonly id: string; readonly source: 'local' | 'code' }[];
  /** 싣지 못한 플러그인(id, 이유 코드). 붙일 때 생긴 실패도 담으려고 그릴 때마다 읽는다 */
  failed(): readonly { readonly id: string; readonly code: string }[];
  schema(): SchemaSnapshot;
  runChecks(schema: SchemaSnapshot): PluginCheckRun;
}

/** 결과 코드 `<pluginId>:<name>`의 플러그인 id */
const pluginOf = (finding: PluginFinding): string => {
  const at = finding.code.indexOf(':');
  return at < 0 ? finding.code : finding.code.slice(0, at);
};

/**
 * 점검 패널을 붙인다. 보일 까닭이 없으면 아무것도 하지 않는다. 돌려준 함수가 패널을 떼고 다시 점검을 멈춘다
 */
export function attachChecksPanel(
  editor: ErdEditor,
  registry: PluginUiRegistry,
  source: ChecksPanelSource,
): () => void {
  const unreviewed = source.loaded.filter((p) => p.source === 'local').map((p) => p.id);
  if (
    !source.hasChecks &&
    !source.safeMode &&
    unreviewed.length === 0 &&
    source.failed().length === 0
  ) {
    return () => undefined;
  }
  const L = checksLabels(source.locale);
  let findings: readonly PluginFinding[] = [];
  let lastCount: number | null = null;
  let body: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const draw = (): void => {
    const target = body;
    if (!target) return;
    const doc = target.ownerDocument;
    const line = (text: string): HTMLElement => {
      const p = doc.createElement('p');
      p.textContent = text;
      return p;
    };
    const status = doc.createElement('div');
    status.dataset.erdChecksStatus = '';
    status.append(
      line(source.safeMode ? L.safeMode(source.skipped) : L.loaded(source.loaded.length)),
    );
    for (const id of unreviewed) status.append(line(L.unreviewed(id)));
    for (const f of source.failed()) status.append(line(L.failed(f.id, f.code)));
    const list = doc.createElement('ul');
    list.dataset.erdChecksList = '';
    if (findings.length === 0)
      list.append(Object.assign(doc.createElement('li'), { textContent: L.empty }));
    for (const finding of findings.slice(0, CHECKS_LIST_LIMIT)) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.dataset.severity = finding.severity;
      button.textContent = `${L.severity[finding.severity]} · ${finding.message} · ${pluginOf(finding)}`;
      button.addEventListener('click', () => select(finding));
      const item = doc.createElement('li');
      item.append(button);
      list.append(item);
    }
    target.replaceChildren(status, list);
    if (findings.length > CHECKS_LIST_LIMIT) {
      const more = line(L.more(findings.length - CHECKS_LIST_LIMIT));
      more.dataset.erdChecksMore = '';
      target.append(more);
    }
  };

  // @MX:NOTE: [AUTO] 결과 누름은 공개 focusElement(대상 id) 하나만 부른다(선택·화면 이동·접힌 그룹 처리를 엔진에 맡김, design.md §7.2).
  // 거짓이면 선택을 건드리지 않고 "요소를 찾을 수 없습니다"만 알린다. 대상 없는 결과는 아무것도 하지 않는다
  const select = (finding: PluginFinding): void => {
    if (!finding.target) return;
    if (!editor.focusElement(finding.target.id)) registry.announce?.(L.notFound);
  };

  const run = (): void => {
    findings = source.runChecks(source.schema()).findings;
    draw();
    if (findings.length !== lastCount) {
      lastCount = findings.length;
      registry.announce?.(L.count(findings.length), true);
    }
  };

  const panel: RegisteredPanel = {
    pluginId: '',
    id: CHECKS_PANEL_ID,
    title: L.title,
    render(el) {
      body = el;
      draw();
      return {
        update: () => undefined,
        destroy: () => {
          if (body === el) body = null;
        },
      };
    },
    focus: null,
  };
  registry.panels.unshift(panel);
  registry.notify();
  run();
  const offChange = editor.on('change', () => {
    clearTimeout(timer);
    timer = setTimeout(run, CHECKS_DEBOUNCE_MS);
  });
  return () => {
    offChange();
    clearTimeout(timer);
    const at = registry.panels.indexOf(panel);
    if (at >= 0) {
      registry.panels.splice(at, 1);
      registry.notify();
    }
  };
}
