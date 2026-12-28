// 확장 진입점 (SPEC-VSCODE-001 design.md §1.4 접착 모듈, §5.1 명령, §5.4 시험 모드 내보내기, plan.md M1·M2·M4).
// 공급자를 두 viewType(복합 확장자 default, 일반 JSON·YAML option)에 같은 인스턴스로 등록한다(retainContextWhenHidden 없음, §2.6).
// 명령 다섯 개(src/host/commands.ts)를 등록한다. 변환은 src/logic/convert.ts가 core model·yaml과 @erd-js/ddl로 한다.
// core 루트 진입점(렌더러)은 확장 호스트 번들에 넣지 않는다.
// 시험 모드 도우미: whenReady·readyCount(패널 준비), simulateEdit(웹뷰 편집 흉내, §2.3 경로), spikeReport·convert(M1 스파이크).
// 시험 모드가 아니면 도우미 없이 다른 확장이 쓰는 것(ErdExtensionApi)만 돌려준다(조립은 logic/extension-api.ts). 마크다운 미리보기의 erd 블록(SPEC-MDVIEW-001)은
// 따로 나눈 확장 erd-js-markdown(apps/vscode-markdown)이 맡는다
import type { AiService } from '@erd-js/ai';
import * as vscode from 'vscode';
import { formatAdapter } from '../logic/convert';
import { testModeApi } from '../logic/extension-api';
import { editorRegistrationOptions } from '../logic/host-sync';
import { registerCommands } from './commands';
import { ErdEditorProvider, VIEW_TYPES, type SpikeReport } from './provider';

/** 시험 모드에서만 activate가 돌려주는 도우미(design.md §5.4) */
export interface ErdTestApi {
  whenReady(uri: vscode.Uri): Promise<void>;
  /** 이 문서의 패널들이 지금까지 보낸 ready 수(숨김 뒤 다시 만들어졌는지 확인, AC-VSC-013) */
  readyCount(uri: vscode.Uri): number;
  /** 웹뷰 편집 흉내: design.md §2.3 경로를 그대로 탄다. 시험용 패널이 받은 답(ack·update)을 돌려준다 */
  simulateEdit(uri: vscode.Uri, text: string): Promise<'ack' | 'update'>;
  /** 툴바 실행 취소·다시 실행 단추에 알리는 값 */
  undoState(uri: vscode.Uri): { undo: boolean; redo: boolean };
  spikeReport(uri: vscode.Uri): Promise<SpikeReport>;
  /** 형식 이름(erd·json·yaml·<db>.sql)으로 읽고 다른 형식으로 쓴다(스파이크 M1-5) */
  convert(text: string, from: string, to: string): string;
}

/** 다른 확장이 쓰는 것. 아직 실험이라 바뀔 수 있다(README "AI 서비스 더하기") */
export interface ErdExtensionApi {
  readonly experimental: {
    /** AI 명령창에 서비스를 더한다. 돌려준 것을 dispose하면 빠진다 */
    registerAiService(service: AiService): vscode.Disposable;
  };
}

export function activate(context: vscode.ExtensionContext): ErdExtensionApi & Partial<ErdTestApi> {
  const output = vscode.window.createOutputChannel('erd-js');
  const provider = new ErdEditorProvider(context, output);
  context.subscriptions.push(output);
  for (const viewType of VIEW_TYPES) {
    context.subscriptions.push(
      vscode.window.registerCustomEditorProvider(viewType, provider, editorRegistrationOptions()),
    );
  }
  registerCommands(context, provider, output);
  const helpers = testModeApi<ErdTestApi>(context.extensionMode, () => ({
    whenReady: (uri) => provider.whenReady(uri),
    readyCount: (uri) => provider.readyCount(uri),
    simulateEdit: (uri, text) => provider.simulateEdit(uri, text),
    undoState: (uri) => provider.undoState(uri),
    spikeReport: (uri) => provider.spikeReport(uri),
    convert(text, from, to) {
      const source = formatAdapter(from);
      const schema = source.read ? source.read(text).schema : source.parse(text);
      return formatAdapter(to).serialize(schema);
    },
  }));
  return {
    experimental: { registerAiService: (service) => provider.registerAiService(service) },
    ...helpers,
  };
}

export function deactivate(): void {
  // 정리는 context.subscriptions가 한다
}
