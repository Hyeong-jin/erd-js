// 웹뷰 ↔ 확장 호스트 메시지 규약 (SPEC-VSCODE-001 design.md §2.1, plan.md §D).
// 두 방향의 메시지 타입과 모양 검사기다. 웹뷰는 신뢰할 수 없는 입력원이므로 확장 호스트는 parseWebviewMessage를 통과한 값만 처리하고,
// 웹뷰도 parseHostMessage를 통과한 값만 쓴다. 검사기는 알려진 필드만 담은 새 객체를 돌려준다(남는 필드는 버린다).
// `log`·`spike`는 진단 모드(시험·개발 모드, 스파이크 빌드)에서만 쓰는 메시지다(plan.md M1).
// vscode를 import하지 않는다(REQ-VSC-024).
import type { UiToolPlacement } from '@erd-js/core/ui';
import type { AiAction, AiState } from '@erd-js/ai';
import { EDITOR_ACTIONS, type EditorAction } from './actions.ts';
import type { DocumentFormat } from './format.ts';

/** 웹뷰가 실행을 요청할 수 있는 명령(호스트 부품·오류 띠·미지원 안내의 동작) */
export type HostCommand = 'erdJs.import' | 'erdJs.export' | 'erdJs.reopenAsText';

/** 진단 모드의 스파이크 보고(M1-1·M1-4·M1-7) */
export interface SpikeReport {
  readonly webgl2: boolean;
  readonly worker: 'module' | 'classic' | 'failed' | 'none';
  readonly mainThreadWarning: boolean;
  readonly rendered: boolean;
  /** 첫 load의 문법 오류 수. 읽지 못했으면(ok:false) -1, 엔진을 만들지 않았으면 null */
  readonly loadErrors: number | null;
}

/** 웹뷰 → 확장 호스트 */
export type WebviewMessage =
  | { readonly type: 'ready' }
  | { readonly type: 'edit'; readonly text: string; readonly baseVersion: number }
  | { readonly type: 'undo' }
  | { readonly type: 'redo' }
  | { readonly type: 'clipboardWrite'; readonly text: string }
  | { readonly type: 'clipboardRead' }
  | { readonly type: 'runCommand'; readonly command: HostCommand }
  | { readonly type: 'log'; readonly text: string }
  /** 도구 막대의 자리를 바꿨다(다음에 여는 편집기도 그 자리에 둔다) */
  | { readonly type: 'tools'; readonly placement: UiToolPlacement }
  /** captureImage의 답: PNG 바이트. reduced면 너무 커서 배율을 낮췄다 */
  | {
      readonly type: 'image';
      readonly id: number;
      readonly data: Uint8Array;
      readonly reduced: boolean;
    }
  | { readonly type: 'imageFailed'; readonly id: number; readonly reason: string }
  /** AI 명령창에서 누른 것(src/host/ai.ts) */
  | { readonly type: 'ai'; readonly action: AiAction }
  | ({ readonly type: 'spike' } & SpikeReport);

/** 확장 호스트 → 웹뷰 */
export type HostMessage =
  | {
      readonly type: 'init';
      readonly text: string;
      readonly version: number;
      /** 파일 이름으로 형식을 정하지 못하면 null(웹뷰는 오류 상태로 연다) */
      readonly format: DocumentFormat | null;
      readonly themeKind: number;
      /** 진단 보고를 켜는가(시험·개발 모드, 스파이크 빌드) */
      readonly diagnostics: boolean;
    }
  | { readonly type: 'update'; readonly text: string; readonly version: number }
  | { readonly type: 'ack'; readonly version: number }
  | { readonly type: 'theme'; readonly themeKind: number }
  /** 문서에 되돌릴 것·다시 실행할 것이 있는가(툴바 단추 켜짐, src/logic/undo-tracker.ts) */
  | { readonly type: 'history'; readonly undo: boolean; readonly redo: boolean }
  | { readonly type: 'clipboardText'; readonly text: string }
  /** VS Code 명령(erdJs.<동작>)을 이 패널의 엔진에서 실행한다(src/logic/actions.ts) */
  | { readonly type: 'action'; readonly action: EditorAction }
  /** 기억한 도구 막대의 자리. init보다 먼저 온다 */
  | { readonly type: 'tools'; readonly placement: UiToolPlacement }
  /** AI 명령창 열기·닫기(명령 erdJs.ai) */
  | { readonly type: 'aiToggle' }
  /** AI 명령창에 보일 상태 전체 */
  | { readonly type: 'aiState'; readonly state: AiState }
  /** 다이어그램(subjectAreaId null이면 전체)을 PNG로 만들어 image로 답한다(@erd-js/core/image) */
  | {
      readonly type: 'captureImage';
      readonly id: number;
      readonly subjectAreaId: string | null;
    };

// ── 명령 결과와 프로그램 호출 인자 (design.md §5.3) ──

/** @erd-js/ddl의 DB 다섯(어댑터 이름은 `<db>.sql`) */
export const DIALECTS = ['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'] as const;
export type Dialect = (typeof DIALECTS)[number];

/** 내보내기 대상 형식: 문서 형식 넷과 DDL 다섯 */
export type ExportFormat = DocumentFormat | `${Dialect}.sql`;
export const EXPORT_FORMATS: readonly ExportFormat[] = [
  'erd',
  'json',
  'yaml',
  'mermaid',
  ...DIALECTS.map((db): ExportFormat => `${db}.sql`),
];

/** 읽기 오류 하나. line은 읽기 함수가 알려 줄 때만 있다(1부터) */
export interface ReadIssue {
  readonly line?: number;
  readonly message: string;
}

/**
 * 명령 다섯 개가 executeCommand로 돌려주는 값. 스모크 시험은 이 값으로 판정한다(AC-VSC-020~023).
 * reason은 비지 않은 한국어 문구다. errors는 읽기 오류가 원인일 때만 있다.
 */
export type CommandResult =
  | { readonly ok: true }
  | { readonly ok: true; readonly target: string }
  | { readonly ok: true; readonly version: number; readonly skipped: readonly ReadIssue[] }
  | { readonly ok: false; readonly reason: string; readonly errors?: readonly ReadIssue[] };

export interface ExportArgs<U> {
  readonly format: ExportFormat;
  readonly target: U;
}
/** PNG 내보내기 인자. subjectAreaId가 없으면 전체 */
export interface ImageArgs<U> {
  readonly target: U;
  readonly subjectAreaId: string | null;
}
export interface ImportArgs<U> {
  readonly source: U;
  /** DDL(`.sql`) 원본일 때 필요하다 */
  readonly dialect?: Dialect;
}
export interface NewDiagramArgs<U> {
  readonly target: U;
}

/** 값을 URI로 바꾼다(접착 모듈이 vscode.Uri로 주입한다). URI가 아니면 null */
export type ToUri<U> = (value: unknown) => U | null;

const HOST_COMMANDS: readonly HostCommand[] = [
  'erdJs.import',
  'erdJs.export',
  'erdJs.reopenAsText',
];
const WORKERS: readonly SpikeReport['worker'][] = ['module', 'classic', 'failed', 'none'];
const FORMATS: readonly DocumentFormat[] = ['erd', 'json', 'yaml', 'mermaid'];

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string';
/** 문서 버전: 0 이상의 정수 */
const isVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0;
const isOneOf = <T>(list: readonly T[], value: unknown): value is T => list.includes(value as T);

/** 도구 막대의 자리(@erd-js/core/ui의 UiToolPlacement) */
export const isToolPlacement = (value: unknown): value is UiToolPlacement =>
  isText(value) && /^(left|right|top|bottom)(-float)?$/.test(value);

const isTextList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isText);

function parseAiAction(value: unknown): AiAction | null {
  if (!isFields(value)) return null;
  switch (value.action) {
    case 'ask':
      return isText(value.request) && isTextList(value.selection)
        ? { action: 'ask', request: value.request, selection: value.selection }
        : null;
    case 'select':
      return isTextList(value.selection) ? { action: 'select', selection: value.selection } : null;
    case 'answer':
      return isText(value.text) ? { action: 'answer', text: value.text } : null;
    case 'stop':
    case 'undo':
    case 'reset':
    case 'models':
      return { action: value.action };
    case 'open':
    case 'forget':
    case 'connect':
    case 'disconnect':
      return isText(value.id) ? { action: value.action, id: value.id } : null;
    case 'setModel': {
      const { id, effort, context } = value;
      return isText(id) &&
        (effort === null || isText(effort)) &&
        (context === null || isVersion(context))
        ? { action: 'setModel', id, effort, context }
        : null;
    }
    default:
      return null;
  }
}

// @MX:ANCHOR: [AUTO] 확장 호스트로 들어오는 모든 웹뷰 메시지의 경계 검사
// @MX:REASON: 공급자(provider.ts)는 이 함수를 통과한 값만 host-sync·명령·클립보드로 넘긴다. 검사를 느슨하게 하면 잘못된 baseVersion·텍스트가 문서 전체 교체 경로로 들어간다
/** 웹뷰 메시지 모양을 검사한다. 모르는 종류·잘못된 필드면 null */
export function parseWebviewMessage(value: unknown): WebviewMessage | null {
  if (!isFields(value) || !isText(value.type)) return null;
  switch (value.type) {
    case 'ready':
    case 'undo':
    case 'redo':
    case 'clipboardRead':
      return { type: value.type };
    case 'edit':
      return isText(value.text) && isVersion(value.baseVersion)
        ? { type: 'edit', text: value.text, baseVersion: value.baseVersion }
        : null;
    case 'clipboardWrite':
      return isText(value.text) ? { type: 'clipboardWrite', text: value.text } : null;
    case 'log':
      return isText(value.text) ? { type: 'log', text: value.text } : null;
    case 'tools':
      return isToolPlacement(value.placement)
        ? { type: 'tools', placement: value.placement }
        : null;
    case 'runCommand':
      return isOneOf(HOST_COMMANDS, value.command)
        ? { type: 'runCommand', command: value.command }
        : null;
    case 'image':
      return isVersion(value.id) &&
        value.data instanceof Uint8Array &&
        typeof value.reduced === 'boolean'
        ? { type: 'image', id: value.id, data: value.data, reduced: value.reduced }
        : null;
    case 'imageFailed':
      return isVersion(value.id) && isText(value.reason)
        ? { type: 'imageFailed', id: value.id, reason: value.reason }
        : null;
    case 'ai': {
      const action = parseAiAction(value.action);
      return action && { type: 'ai', action };
    }
    case 'spike':
      return typeof value.webgl2 === 'boolean' &&
        isOneOf(WORKERS, value.worker) &&
        typeof value.mainThreadWarning === 'boolean' &&
        typeof value.rendered === 'boolean' &&
        (value.loadErrors === null || typeof value.loadErrors === 'number')
        ? {
            type: 'spike',
            webgl2: value.webgl2,
            worker: value.worker,
            mainThreadWarning: value.mainThreadWarning,
            rendered: value.rendered,
            loadErrors: value.loadErrors,
          }
        : null;
    default:
      return null;
  }
}

// @MX:NOTE: [AUTO] 프로그램 호출 인자 검사기(design.md §5.3). 웹뷰 메시지와 같은 규칙으로 알려진 필드만 담은 새 객체를 돌려준다.
// 객체가 아닌 인자(메뉴·호스트 부품이 넘기는 문서 URI, 명령 팔레트의 인자 없음)는 대화형 호출로 보고 접착 모듈이 먼저 가른다
/** erdJs.export 인자 `{ format, target }`. 맞지 않으면 null */
export function parseExportArgs<U>(value: unknown, toUri: ToUri<U>): ExportArgs<U> | null {
  if (!isFields(value) || !isOneOf(EXPORT_FORMATS, value.format)) return null;
  const target = toUri(value.target);
  return target === null ? null : { format: value.format, target };
}

/** erdJs.export의 PNG 인자 `{ format: 'png', target, subjectAreaId? }`. 맞지 않으면 null */
export function parseImageArgs<U>(value: unknown, toUri: ToUri<U>): ImageArgs<U> | null {
  if (!isFields(value) || value.format !== 'png') return null;
  const target = toUri(value.target);
  const area = value.subjectAreaId ?? null;
  return target === null || (area !== null && !isText(area))
    ? null
    : { target, subjectAreaId: area };
}

/** erdJs.import 인자 `{ source, dialect? }`. 맞지 않으면 null */
export function parseImportArgs<U>(value: unknown, toUri: ToUri<U>): ImportArgs<U> | null {
  if (!isFields(value)) return null;
  const source = toUri(value.source);
  if (source === null) return null;
  if (value.dialect === undefined) return { source };
  return isOneOf(DIALECTS, value.dialect) ? { source, dialect: value.dialect } : null;
}

/** erdJs.newDiagram 인자 `{ target }`. 맞지 않으면 null */
export function parseNewDiagramArgs<U>(value: unknown, toUri: ToUri<U>): NewDiagramArgs<U> | null {
  if (!isFields(value)) return null;
  const target = toUri(value.target);
  return target === null ? null : { target };
}

/** 확장 호스트 메시지 모양을 검사한다(웹뷰 쪽). 모르는 종류·잘못된 필드면 null */
export function parseHostMessage(value: unknown): HostMessage | null {
  if (!isFields(value) || !isText(value.type)) return null;
  switch (value.type) {
    case 'init':
      return isText(value.text) &&
        isVersion(value.version) &&
        (value.format === null || isOneOf(FORMATS, value.format)) &&
        typeof value.themeKind === 'number' &&
        (value.diagnostics === undefined || typeof value.diagnostics === 'boolean')
        ? {
            type: 'init',
            text: value.text,
            version: value.version,
            format: value.format,
            themeKind: value.themeKind,
            diagnostics: value.diagnostics === true,
          }
        : null;
    case 'tools':
      return isToolPlacement(value.placement)
        ? { type: 'tools', placement: value.placement }
        : null;
    case 'update':
      return isText(value.text) && isVersion(value.version)
        ? { type: 'update', text: value.text, version: value.version }
        : null;
    case 'ack':
      return isVersion(value.version) ? { type: 'ack', version: value.version } : null;
    case 'theme':
      return typeof value.themeKind === 'number'
        ? { type: 'theme', themeKind: value.themeKind }
        : null;
    case 'history':
      return typeof value.undo === 'boolean' && typeof value.redo === 'boolean'
        ? { type: 'history', undo: value.undo, redo: value.redo }
        : null;
    case 'clipboardText':
      return isText(value.text) ? { type: 'clipboardText', text: value.text } : null;
    case 'action':
      return isOneOf(EDITOR_ACTIONS, value.action)
        ? { type: 'action', action: value.action }
        : null;
    case 'aiToggle':
      return { type: 'aiToggle' };
    case 'aiState':
      // 우리 확장 호스트가 만든 상태다. 그리는 데 필요한 큰 모양만 본다
      return isFields(value.state) &&
        Array.isArray(value.state.turns) &&
        Array.isArray(value.state.models) &&
        Array.isArray(value.state.connections) &&
        Array.isArray(value.state.history) &&
        Array.isArray(value.state.selected)
        ? { type: 'aiState', state: value.state as unknown as AiState }
        : null;
    case 'captureImage':
      return isVersion(value.id) && (value.subjectAreaId === null || isText(value.subjectAreaId))
        ? { type: 'captureImage', id: value.id, subjectAreaId: value.subjectAreaId }
        : null;
    default:
      return null;
  }
}
