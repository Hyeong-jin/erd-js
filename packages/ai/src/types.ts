// AI 명령창의 공개 타입.
// 연결(AiProvider)은 서비스마다 하나씩 호스트가 준다. 이 패키지는 네트워크와 비밀 값을 다루지 않는다.

/** AI가 부를 수 있는 도구. inputSchema는 JSON Schema */
export interface AiTool {
  readonly name: string;
  readonly description: string;
  readonly inputSchema: object;
}

export interface AiToolCall {
  readonly type: 'toolCall';
  readonly id: string;
  readonly name: string;
  readonly input: unknown;
}

/** 응답 조각 */
export type AiPart =
  | { readonly type: 'text'; readonly text: string }
  | AiToolCall
  /** 서비스가 준 원본. 진행 코드는 읽지 않고, 같은 요청의 다음 호출에 그대로 돌려보낸다(생각 이어 가기) */
  | { readonly type: 'raw'; readonly data: unknown }
  /** 서비스가 알려 준 이번 호출의 토큰 수 */
  | { readonly type: 'usage'; readonly sent: number; readonly received: number };

export type AiMessage =
  | { readonly role: 'user'; readonly text: string }
  | { readonly role: 'assistant'; readonly parts: readonly AiPart[] }
  /** 앞 assistant의 도구 호출마다 결과 하나 */
  | {
      readonly role: 'tool';
      readonly results: readonly { readonly id: string; readonly text: string }[];
    };

/** 한 서비스의 한 모델과 잇는 연결 */
export interface AiProvider {
  /** 요청을 보내고 응답 조각을 흘려보낸다. 실패하면 사용자에게 보일 문구를 담아 던진다 */
  send(request: {
    readonly instructions: string;
    readonly messages: readonly AiMessage[];
    readonly tools: readonly AiTool[];
    readonly signal: AbortSignal;
  }): AsyncIterable<AiPart>;
  /** 이 모델 기준의 토큰 수. 세지 못하거나 usage 조각으로 알려 주는 연결이면 없다 */
  count?(text: string): Promise<number>;
}

/** 서비스가 고르게 해 주는 모델 하나 */
export type AiModel = Omit<AiModelOption, keyof AiModelSettings>;

/** 모델을 고르고 부르는 곳. 웹에서는 서버가 AI 서비스를, 브라우저가 서버를 이 모양으로 본다 */
export interface AiBackend {
  models(): Promise<readonly AiModel[]>;
  connect(model: string, settings: AiModelSettings): AiProvider;
}

/** 바뀐 요소 하나. id가 있으면 화면에서 찾아갈 수 있다(지운 것은 없다) */
export interface AiChange {
  readonly kind: 'removed' | 'added' | 'changed';
  readonly label: string;
  readonly id?: string;
}

/** 대화의 요청 하나와 그 결과. 화면에 그대로 그린다 */
export interface AiTurn {
  readonly id: number;
  readonly request: string;
  /** 요청할 때 고른 요소의 이름 */
  readonly targets: readonly string[];
  readonly status: 'thinking' | 'drawing' | 'asking' | 'done' | 'stopped' | 'failed';
  readonly question?: { readonly text: string; readonly choices: readonly string[] };
  /** 되물은 것과 사용자의 답 */
  readonly asked?: readonly { readonly question: string; readonly answer: string }[];
  readonly answer?: string;
  readonly changes: readonly AiChange[];
  /** 주고받은 토큰 수. 알 수 있을 때만 있다. VS Code 모델 API로 센 값은 어림값이고 모델의 생각이 들어 있지 않다 */
  readonly tokens?: { readonly sent: number; readonly received: number };
}

/** 모델마다 따로 기억하는 설정. null이면 서비스가 정한 기본값 */
export interface AiModelSettings {
  /** 답하기 전에 생각하는 깊이 */
  readonly effort: string | null;
  /** 한 번에 읽는 양(토큰) */
  readonly context: number | null;
}

/** 고를 수 있는 모델 하나와 지금 설정 */
export interface AiModelOption extends AiModelSettings {
  readonly id: string;
  readonly name: string;
  /** 모델을 묶어 보일 서비스의 이름. 없으면 묶지 않는다 */
  readonly service?: string;
  /** 고를 수 있는 깊이. 비어 있으면 모델이 알아서 정한다 */
  readonly efforts: readonly string[];
  /** 모델이 지원하는 깊이만 추린 목록인가. 아니면 지원하지 않을 수 있다고 안내한다 */
  readonly effortsExact?: boolean;
  /** 고를 수 있는 크기(작은 것부터). 하나면 고를 것이 없다 */
  readonly contexts: readonly number[];
  /** 이 모델을 고른 동안 명령창에 보일 한 줄과 링크(무엇으로 요금을 내는가 등) */
  readonly notice?: { readonly text: string; readonly link: string; readonly url: string };
}

/** 저장하는 대화 하나 */
export interface AiConversation {
  readonly id: string;
  /** 마지막 요청이 끝난 때(밀리초) */
  readonly updated: number;
  readonly turns: readonly AiTurn[];
}

/** 기록 목록의 한 줄 */
export interface AiConversationInfo {
  readonly id: string;
  readonly updated: number;
  /** 첫 요청 */
  readonly title: string;
  readonly requests: number;
}

/** 사용자가 키를 넣거나 로그인해 잇는 서비스 */
export interface AiConnection {
  readonly id: string;
  readonly name: string;
  readonly connected: boolean;
  readonly kind: 'key' | 'login';
  /** 잇는 단추의 글. 없으면 kind에 따라 정한다 */
  readonly label?: string;
}

export interface AiState {
  /** 쓸 모델의 ID. 아직 고르지 않았으면 null */
  readonly model: string | null;
  readonly models: readonly AiModelOption[];
  readonly connections: readonly AiConnection[];
  /** 지금 고른 요소의 이름(다음 요청의 대상) */
  readonly selected: readonly string[];
  readonly turns: readonly AiTurn[];
  /** 보고 있는 대화의 ID */
  readonly conversation: string;
  /** 이 다이어그램의 대화들(최근 것부터). 요청이 없는 새 대화는 들어 있지 않다 */
  readonly history: readonly AiConversationInfo[];
  /** 마지막 결과를 되돌릴 수 있는가(그 뒤로 문서가 바뀌지 않았다) */
  readonly canUndo: boolean;
}

export const EMPTY_STATE: AiState = {
  model: null,
  models: [],
  connections: [],
  selected: [],
  turns: [],
  conversation: '',
  history: [],
  canUndo: false,
};

/** 화면 → 진행 */
export type AiAction =
  | { readonly action: 'ask'; readonly request: string; readonly selection: readonly string[] }
  /** 고른 것이 바뀌었다 */
  | { readonly action: 'select'; readonly selection: readonly string[] }
  | { readonly action: 'answer'; readonly text: string }
  | { readonly action: 'stop' }
  | { readonly action: 'undo' }
  /** 새 대화를 시작한다. 하던 대화는 기록에 남는다 */
  | { readonly action: 'reset' }
  /** 기록에서 대화를 열거나 지운다 */
  | { readonly action: 'open' | 'forget'; readonly id: string }
  /** 서비스를 잇거나 끊는다. 키는 호스트가 직접 받는다(화면을 지나지 않는다) */
  | { readonly action: 'connect' | 'disconnect'; readonly id: string }
  /** 모델 목록을 새로 읽는다 */
  | { readonly action: 'models' }
  /** 쓸 모델과 그 설정을 정한다 */
  | ({ readonly action: 'setModel'; readonly id: string } & AiModelSettings);

export const isRunning = (turn: AiTurn | undefined): boolean =>
  turn?.status === 'thinking' || turn?.status === 'drawing' || turn?.status === 'asking';
