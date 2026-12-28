/** 명령창 문구. 호스트가 일부만 바꿔 넣을 수 있다 */
export interface AiPanelLabels {
  readonly title: string;
  readonly placeholder: string;
  readonly followUp: string;
  readonly hint: string;
  readonly wholeDiagram: string;
  readonly target: string;
  readonly clearTarget: string;
  readonly send: string;
  readonly stop: string;
  readonly close: string;
  readonly reset: string;
  readonly history: string;
  readonly noHistory: string;
  /** {n}이 요청 수로 바뀐다 */
  readonly requests: string;
  readonly forget: string;
  /** 결과에서 누른 요소가 지금 없을 때 */
  readonly missing: string;
  /** {name}이 서비스 이름으로 바뀐다 */
  readonly connect: string;
  readonly disconnect: string;
  /** 키 대신 로그인하는 서비스 */
  readonly signIn: string;
  readonly signOut: string;
  readonly answerHint: string;
  /** 모델 설정 대화상자의 이름 */
  readonly model: string;
  /** 대화상자를 닫는 단추. 고른 것은 누르는 즉시 적용된다 */
  readonly done: string;
  readonly noModel: string;
  readonly pickFirst: string;
  readonly noModels: string;
  readonly effort: string;
  readonly context: string;
  readonly settingsHint: string;
  readonly defaultValue: string;
  /** 깊이의 이름. 없는 것은 받은 값을 그대로 보인다 */
  readonly efforts: Readonly<Record<string, string>>;
  readonly undo: string;
  /** {sent}·{received}가 토큰 수로 바뀐다 */
  readonly tokens: string;
  readonly thinking: string;
  readonly drawing: string;
  readonly asking: string;
  readonly stopped: string;
  readonly failed: string;
  readonly removed: string;
  readonly added: string;
  readonly changed: string;
  /** {n}이 수로 바뀐다 */
  readonly more: string;
}

export const AI_LABELS: AiPanelLabels = {
  title: 'AI에게 요청',
  placeholder: '만들 시스템이나 고칠 것을 말해 주세요',
  followUp: '이어서 고칠 것을 말해 주세요',
  hint: 'Enter 보내기 · Shift+Enter 줄 바꿈 · Esc 닫기',
  wholeDiagram: '다이어그램 전체',
  target: '대상',
  clearTarget: '선택 해제',
  send: '보내기',
  stop: '멈추기',
  close: '닫기',
  reset: '새 대화',
  history: '기록',
  noHistory: '아직 기록이 없어요.',
  requests: '요청 {n}개',
  forget: '이 대화 지우기',
  missing: '지금은 다이어그램에 없어요',
  connect: '{name} API 키 연결',
  disconnect: '{name} API 키 지우기',
  signIn: '{name} 로그인',
  signOut: '{name} 로그아웃',
  answerHint: '고르거나 직접 답을 써 주세요',
  model: 'AI 모델 설정',
  done: '완료',
  noModel: '모델 고르기',
  pickFirst: '먼저 쓸 모델을 골라 주세요. 쓰던 글은 그대로 있어요.',
  noModels:
    '쓸 수 있는 AI 모델이 없어요. GitHub Copilot에 로그인하거나 아래에서 다른 AI 서비스를 연결해 주세요.',
  effort: '생각 깊이',
  context: '컨텍스트 크기',
  settingsHint: '모델이 지원하지 않는 깊이를 고르면 기본값으로 답해요.',
  defaultValue: '기본',
  efforts: {
    low: '낮음',
    medium: '보통',
    high: '높음',
    xhigh: '매우 높음',
    max: '최대',
    none: '끔',
  },
  undo: '되돌리기',
  tokens: '토큰 약 {sent} 보냄 · {received} 받음',
  thinking: '생각하고 있어요…',
  drawing: '다이어그램을 그리고 있어요…',
  asking: '골라 주세요',
  stopped: '멈췄어요. 바뀐 것은 없어요.',
  failed: '요청하지 못했어요.',
  removed: '지움',
  added: '더함',
  changed: '바꿈',
  more: '외 {n}개',
};
