// 명령 다섯 개 (SPEC-VSCODE-001 REQ-VSC-004·020~023, design.md §1.4 접착 모듈, §5.1·§5.3)와 편집기 동작 명령(erdJs.<동작>,
// src/logic/actions.ts: 활성 ERD 편집기의 엔진에서 실행, package.json keybindings로 단축키를 바꿀 수 있다).
// 선택 창·대화 상자·파일 읽고 쓰기·편집기 열기만 하고 변환 규칙은 src/logic/convert.ts에 맡긴다.
// 모든 명령은 결과를 반환값 CommandResult로 돌려준다(시험과 자동화가 이 값으로 판정, design.md §5.3). 실패하면 알림도 보이지만
// 알림은 기다리지 않는다(닫을 때까지 명령이 끝나지 않으면 안 된다). 사용자가 닫으면 { ok: false, reason: '취소됨' }이다.
// 인자: 객체면 프로그램 호출(검사기 통과만 받음), vscode.Uri면 그 문서(제목 표시줄 메뉴·호스트 부품), 없으면 활성 편집기.
import { areaTargets, type ImageTarget } from '@erd-js/core/image';
import * as vscode from 'vscode';
import { EDITOR_ACTIONS } from '../logic/actions';
import {
  defaultExportName,
  documentAreas,
  emptyDiagramText,
  exportDocument,
  imageBaseName,
  importDocument,
  importSourceOf,
  newDiagramFormat,
  skippedReport,
} from '../logic/convert';
import { documentFormat, type DocumentFormat } from '../logic/format';
import {
  DIALECTS,
  EXPORT_FORMATS,
  parseExportArgs,
  parseImageArgs,
  parseImportArgs,
  parseNewDiagramArgs,
  type CommandResult,
  type Dialect,
  type ExportFormat,
  type ReadIssue,
} from '../logic/protocol';
import { VIEW_TYPES, type ErdEditorProvider } from './provider';

const CANCELLED: CommandResult = { ok: false, reason: '취소됨' };
const VIEW_TYPE_LIST: readonly string[] = VIEW_TYPES;

/** 프로그램 호출 인자의 URI: vscode.Uri 그대로, 또는 스킴이 있는 URI 문자열 */
function toUri(value: unknown): vscode.Uri | null {
  if (value instanceof vscode.Uri) return value;
  if (typeof value !== 'string') return null;
  try {
    return vscode.Uri.parse(value, true);
  } catch {
    return null;
  }
}

const isProgrammatic = (arg: unknown): boolean => arg !== undefined && !(arg instanceof vscode.Uri);
const fileName = (uri: vscode.Uri): string => uri.path.split('/').pop() ?? uri.toString();

/** 인자 URI, 없으면 활성 탭의 ERD 편집기 문서 */
function erdDocumentUri(arg: unknown): vscode.Uri | undefined {
  if (arg instanceof vscode.Uri) return arg;
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputCustom && VIEW_TYPE_LIST.includes(input.viewType)) {
    return input.uri;
  }
  return undefined;
}

/** 인자 URI, 없으면 활성 텍스트 편집기 문서 */
function textDocumentUri(arg: unknown): vscode.Uri | undefined {
  if (arg instanceof vscode.Uri) return arg;
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputText) return input.uri;
  return vscode.window.activeTextEditor?.document.uri;
}

/** 문서와 같은 폴더(제목 없는 문서면 첫 작업 공간 폴더)의 이름 */
function besideDocument(document: vscode.Uri, name: string): vscode.Uri | undefined {
  if (document.scheme !== 'untitled') return vscode.Uri.joinPath(document, '..', name);
  const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
  return folder ? vscode.Uri.joinPath(folder, name) : undefined;
}

/** 대화 상자 기본 위치(없으면 넣지 않는다: exactOptionalPropertyTypes) */
const defaultUri = (uri: vscode.Uri | undefined): { defaultUri?: vscode.Uri } =>
  uri ? { defaultUri: uri } : {};

async function exists(uri: vscode.Uri): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    return true;
  } catch {
    return false;
  }
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

export function registerCommands(
  context: vscode.ExtensionContext,
  provider: ErdEditorProvider,
  output: vscode.OutputChannel,
): void {
  const log = (line: string): void => output.appendLine(`[${new Date().toISOString()}] ${line}`);

  /** 실패: 출력 채널에 남기고 알림을 띄운다(기다리지 않음) */
  const fail = (command: string, reason: string, errors?: readonly ReadIssue[]): CommandResult => {
    log(`${command}: ${reason}`);
    for (const e of errors ?? [])
      log(`  ${e.line === undefined ? '' : `${e.line}행: `}${e.message}`);
    void vscode.window.showErrorMessage(`ERD: ${reason}`);
    return errors === undefined ? { ok: false, reason } : { ok: false, reason, errors };
  };

  // REQ-VSC-020: default 선택자 이름에만 빈 다이어그램을 쓴다. 이미 있는 파일은 저장 대화 상자가 확인했을 때만 바꾼다
  async function newDiagram(arg?: unknown): Promise<CommandResult> {
    let target: vscode.Uri;
    let confirmed = false;
    if (isProgrammatic(arg)) {
      const args = parseNewDiagramArgs(arg, toUri);
      if (args === null) return fail('newDiagram', '인자가 { target } 모양이 아닙니다');
      target = args.target;
    } else {
      const folder = vscode.workspace.workspaceFolders?.[0]?.uri;
      const picked = await vscode.window.showSaveDialog({
        title: 'ERD: 새 다이어그램',
        ...defaultUri(folder && vscode.Uri.joinPath(folder, 'diagram.erd')),
        filters: { 'ERD 다이어그램': ['erd', 'erd.json', 'erd.yaml', 'erd.yml', 'mmd'] },
      });
      if (!picked) return CANCELLED;
      target = picked;
      confirmed = true;
    }
    const format = newDiagramFormat(target.path);
    if (format === null) {
      return fail(
        'newDiagram',
        `이름이 .erd·.erd.json·.erd.yaml·.erd.yml·.mmd로 끝나야 합니다: ${fileName(target)}`,
      );
    }
    if (!confirmed && (await exists(target))) {
      return fail('newDiagram', `이미 있는 파일이라 쓰지 않았습니다: ${fileName(target)}`);
    }
    await vscode.workspace.fs.writeFile(target, encode(emptyDiagramText(format)));
    await vscode.commands.executeCommand('vscode.openWith', target, 'erdJs.erdEditor');
    return { ok: true, target: target.toString() };
  }

  // REQ-VSC-021: 형식이 있는 파일만 ERD 편집기(erdJs.erdEditor)로 연다. 선택자 우선순위와 상관없다
  async function openInErdEditor(arg?: unknown): Promise<CommandResult> {
    const uri = textDocumentUri(arg);
    if (!uri) return fail('openInErdEditor', '열 파일이 없습니다');
    if (documentFormat(uri.path) === null) {
      return fail(
        'openInErdEditor',
        `ERD 편집기는 .erd·.json·.yaml·.yml 파일만 엽니다: ${fileName(uri)}`,
      );
    }
    await vscode.commands.executeCommand('vscode.openWith', uri, 'erdJs.erdEditor');
    return { ok: true };
  }

  async function reopenAsText(arg?: unknown): Promise<CommandResult> {
    const uri = erdDocumentUri(arg);
    if (!uri) return fail('reopenAsText', '열린 ERD 편집기가 없습니다');
    await vscode.commands.executeCommand('vscode.openWith', uri, 'default');
    return { ok: true };
  }

  /** PNG 하나를 만들어 쓴다. 실패하면 이유를 담아 던진다 */
  async function writeImage(
    uri: vscode.Uri,
    subjectAreaId: string | null,
    target: vscode.Uri,
  ): Promise<{ reduced: boolean }> {
    const image = await provider.captureImage(uri, subjectAreaId);
    await vscode.workspace.fs.writeFile(target, image.data);
    log(`export ${fileName(uri)} → ${target.toString()} (png)`);
    return image;
  }

  const REDUCED = ' (도면이 커서 배율을 낮췄습니다)';
  const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

  /** PNG로 내보내기: 주제 영역이 있으면 전체, 영역 하나, 모든 영역(영역마다 파일 하나) 가운데 고른다 */
  async function exportImage(
    uri: vscode.Uri,
    document: vscode.TextDocument,
    from: DocumentFormat,
  ): Promise<CommandResult> {
    const read = documentAreas(document.getText(), from);
    if (!read.ok) return fail('export', read.reason, read.errors);
    const base = imageBaseName(document.fileName);
    const areas = areaTargets(base, read.areas);
    const whole: ImageTarget = { subjectAreaId: null, fileName: `${base}.png` };
    let one: ImageTarget = whole;
    if (areas.length > 0) {
      const choice = await vscode.window.showQuickPick(
        [
          { label: '전체', description: '', targets: [whole], all: false },
          ...read.areas.map((area, i) => ({
            label: area.name,
            description: '주제 영역',
            targets: areas.slice(i, i + 1),
            all: false,
          })),
          {
            label: '모든 주제 영역',
            description: `파일 ${areas.length}개`,
            targets: areas,
            all: true,
          },
        ],
        { title: 'ERD: PNG로 내보내기', placeHolder: '내보낼 범위' },
      );
      if (!choice) return CANCELLED;
      if (choice.all) return exportAreas(uri, choice.targets);
      one = choice.targets[0] ?? whole;
    }
    const target = await vscode.window.showSaveDialog({
      title: 'ERD: PNG로 내보내기',
      ...defaultUri(besideDocument(uri, one.fileName)),
      filters: { PNG: ['png'] },
    });
    if (!target) return CANCELLED;
    try {
      const { reduced } = await withProgress('PNG를 만드는 중', () =>
        writeImage(uri, one.subjectAreaId, target),
      );
      void vscode.window.showInformationMessage(
        `ERD: ${fileName(target)}로 내보냈습니다${reduced ? REDUCED : ''}`,
      );
      return { ok: true, target: target.toString() };
    } catch (error) {
      return fail('export', `PNG로 내보내지 못했습니다: ${messageOf(error)}`);
    }
  }

  const withProgress = <T>(title: string, task: () => Promise<T>): Thenable<T> =>
    vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: `ERD: ${title}` },
      task,
    );

  /** 모든 주제 영역을 고른 폴더에 하나씩 쓴다. 이미 있는 파일은 확인을 받고 바꾸며, 만들지 못한 영역은 건너뛰고 알린다 */
  async function exportAreas(
    uri: vscode.Uri,
    targets: readonly ImageTarget[],
  ): Promise<CommandResult> {
    const folder = (
      await vscode.window.showOpenDialog({
        title: 'ERD: PNG를 저장할 폴더',
        openLabel: '여기에 저장',
        canSelectFiles: false,
        canSelectFolders: true,
        ...defaultUri(besideDocument(uri, '')),
      })
    )?.[0];
    if (!folder) return CANCELLED;
    const files = targets.map((t) => ({ ...t, uri: vscode.Uri.joinPath(folder, t.fileName) }));
    const taken: string[] = [];
    for (const file of files) if (await exists(file.uri)) taken.push(file.fileName);
    if (taken.length > 0) {
      const replace = '바꾸기';
      const answer = await vscode.window.showWarningMessage(
        `이미 있는 파일 ${taken.length}개를 바꿀까요?`,
        { modal: true, detail: taken.join('\n') },
        replace,
      );
      if (answer !== replace) return CANCELLED;
    }
    const failed: string[] = [];
    let reduced = false;
    await withProgress(`PNG ${files.length}개를 만드는 중`, async () => {
      for (const file of files) {
        try {
          if ((await writeImage(uri, file.subjectAreaId, file.uri)).reduced) reduced = true;
        } catch (error) {
          failed.push(`${file.fileName}: ${messageOf(error)}`);
        }
      }
    });
    const done = files.length - failed.length;
    if (failed.length > 0) {
      return fail(
        'export',
        `PNG ${done}개를 내보내고 ${failed.length}개는 못 했습니다 — ${failed.join(', ')}`,
      );
    }
    void vscode.window.showInformationMessage(
      `ERD: PNG ${done}개를 내보냈습니다${reduced ? REDUCED : ''}`,
    );
    return { ok: true, target: folder.toString() };
  }

  // REQ-VSC-022: 웹뷰를 거치지 않고 문서 텍스트를 바꿔 쓴다. 읽기 오류가 있으면 아무 파일도 쓰지 않는다
  async function exportCommand(arg?: unknown): Promise<CommandResult> {
    const uri = erdDocumentUri(isProgrammatic(arg) ? undefined : arg);
    if (!uri) return fail('export', '열린 ERD 편집기가 없습니다');
    const document = await vscode.workspace.openTextDocument(uri);
    const from = documentFormat(document.fileName);
    if (from === null) return fail('export', `문서 형식을 정하지 못했습니다: ${fileName(uri)}`);
    let format: ExportFormat;
    let target: vscode.Uri;
    if (isProgrammatic(arg)) {
      const image = parseImageArgs(arg, toUri);
      if (image !== null) {
        try {
          await writeImage(uri, image.subjectAreaId, image.target);
          return { ok: true, target: image.target.toString() };
        } catch (error) {
          return fail('export', `PNG로 내보내지 못했습니다: ${messageOf(error)}`);
        }
      }
      const args = parseExportArgs(arg, toUri);
      if (args === null) return fail('export', '인자가 { format, target } 모양이 아닙니다');
      ({ format, target } = args);
    } else {
      const picked = await vscode.window.showQuickPick(
        [
          ...EXPORT_FORMATS.map((f) => ({ label: f as string, format: f, description: '' })),
          { label: 'png', format: null, description: '이미지' },
        ],
        { title: 'ERD: 내보내기', placeHolder: '내보낼 형식' },
      );
      if (!picked) return CANCELLED;
      if (picked.format === null) return exportImage(uri, document, from);
      format = picked.format;
      const extension = format.split('.').pop() ?? format;
      const saved = await vscode.window.showSaveDialog({
        title: 'ERD: 내보내기',
        ...defaultUri(besideDocument(uri, defaultExportName(document.fileName, format))),
        filters: { [format]: [extension] },
      });
      if (!saved) return CANCELLED;
      target = saved;
    }
    const converted = exportDocument(document.getText(), from, format);
    if (!converted.ok) return fail('export', converted.reason, converted.errors);
    await vscode.workspace.fs.writeFile(target, encode(converted.text));
    log(`export ${fileName(uri)} → ${target.toString()} (${format})`);
    void vscode.window.showInformationMessage(`ERD: ${fileName(target)}로 내보냈습니다`);
    return { ok: true, target: target.toString() };
  }

  // REQ-VSC-023: 읽은 스키마를 문서 형식으로 써서 host-sync 경로의 WorkspaceEdit 하나로 바꾼다(실행 취소 한 단계)
  async function importCommand(arg?: unknown): Promise<CommandResult> {
    const uri = erdDocumentUri(isProgrammatic(arg) ? undefined : arg);
    if (!uri) return fail('import', '열린 ERD 편집기가 없습니다');
    const document = await vscode.workspace.openTextDocument(uri);
    const into = documentFormat(document.fileName);
    if (into === null) return fail('import', `문서 형식을 정하지 못했습니다: ${fileName(uri)}`);
    let source: vscode.Uri;
    let dialect: Dialect | undefined;
    if (isProgrammatic(arg)) {
      const args = parseImportArgs(arg, toUri);
      if (args === null) return fail('import', '인자가 { source, dialect? } 모양이 아닙니다');
      ({ source, dialect } = args);
    } else {
      const picked = await vscode.window.showOpenDialog({
        title: 'ERD: 가져오기',
        canSelectMany: false,
        ...defaultUri(besideDocument(uri, '')),
        filters: { 'ERD·DDL': ['sql', 'erd', 'json', 'yaml', 'yml', 'mmd', 'mermaid'] },
      });
      const first = picked?.[0];
      if (!first) return CANCELLED;
      source = first;
    }
    const kind = importSourceOf(source.path);
    if (kind === null) {
      return fail(
        'import',
        `가져올 수 없는 파일입니다(.sql·.erd·.json·.yaml·.yml·.mmd): ${fileName(source)}`,
      );
    }
    if (kind === 'ddl' && dialect === undefined) {
      if (isProgrammatic(arg)) return fail('import', 'DDL 원본에는 dialect가 필요합니다');
      const picked = await vscode.window.showQuickPick(
        DIALECTS.map((d) => ({ label: d, dialect: d })),
        { title: 'ERD: 가져오기', placeHolder: 'DDL의 DB' },
      );
      if (!picked) return CANCELLED;
      dialect = picked.dialect;
    }
    let sourceText: string;
    try {
      sourceText = new TextDecoder('utf-8').decode(await vscode.workspace.fs.readFile(source));
    } catch (error) {
      return fail(
        'import',
        `파일을 읽지 못했습니다: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    const converted = importDocument(
      sourceText,
      kind === 'ddl' ? { kind, dialect: dialect as Dialect } : { kind: 'format', format: kind },
      into,
    );
    if (!converted.ok) return fail('import', converted.reason, converted.errors);
    const answer = await provider.replaceText(document, converted.text);
    if (answer !== 'ack') {
      return fail('import', '문서가 그사이 바뀌어 가져오기를 적용하지 않았습니다');
    }
    log(`import ${fileName(source)} → ${fileName(uri)} v${document.version}`);
    if (converted.skipped.length > 0) {
      log(`건너뛴 문 ${converted.skipped.length}개 (${fileName(source)}):`);
      output.appendLine(skippedReport(converted.skipped));
      void vscode.window.showWarningMessage(
        `ERD: 가져왔습니다. 건너뛴 문 ${converted.skipped.length}개(출력 "erd-js")`,
      );
    }
    return { ok: true, version: document.version, skipped: converted.skipped };
  }

  const commands: readonly [string, (arg?: unknown) => Promise<CommandResult>][] = [
    ['erdJs.newDiagram', newDiagram],
    ['erdJs.openInErdEditor', openInErdEditor],
    ['erdJs.reopenAsText', reopenAsText],
    ['erdJs.export', exportCommand],
    ['erdJs.import', importCommand],
  ];
  for (const [id, handler] of commands) {
    context.subscriptions.push(vscode.commands.registerCommand(id, handler));
  }
  context.subscriptions.push(
    vscode.commands.registerCommand('erdJs.ai', () => provider.toggleAi()),
  );
  // 편집기 동작: 결과는 활성 패널에 보냈는지(true)뿐이다. 실행 여부는 웹뷰가 정한다(입력칸 초점이면 건너뜀)
  for (const action of EDITOR_ACTIONS) {
    context.subscriptions.push(
      vscode.commands.registerCommand(`erdJs.${action}`, () => provider.runAction(action)),
    );
  }
}
