/** 명령창 문구. 호스트가 일부만 바꿔 넣을 수 있다 */
export interface AiPanelLabels {
  readonly title: string;
  readonly placeholder: string;
  readonly followUp: string;
  readonly hint: string;
  /** 호스트의 칸 안에 있을 때의 안내(Esc는 캔버스로 돌아간다) */
  readonly hintInside: string;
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
  /** 기록의 날짜를 적을 말(BCP 47). 없으면 브라우저의 말 */
  readonly locale?: string;
  /** 첫 화면의 예. 누르면 그대로 요청한다 */
  readonly suggestions: readonly string[];
  /** 바뀐 것 묶음의 제목 */
  readonly change: string;
  readonly welcome: string;
  readonly welcomeHint: string;
  readonly retry: string;
  readonly changeModel: string;
  readonly today: string;
  readonly earlier: string;
  readonly findModel: string;
  /** 모델을 서비스가 고르는 항목의 설명 */
  readonly autoPick: string;
  readonly connections: string;
  readonly noModelsTitle: string;
  /** 키를 넣어 쓰는 서비스의 모델 묶음 */
  readonly ownKey: string;
  readonly keyOn: string;
  readonly keyOff: string;
  readonly loginOn: string;
  readonly loginOff: string;
  /** 연결 줄의 짧은 단추 글. 온전한 이름은 connect·disconnect·signIn·signOut */
  readonly addKey: string;
  readonly dropKey: string;
  readonly login: string;
  readonly logout: string;
}

export const AI_LABELS: AiPanelLabels = {
  title: 'AI에게 요청',
  placeholder: '만들 시스템이나 고칠 것을 말해 주세요',
  followUp: '이어서 고칠 것을 말해 주세요',
  hint: 'Enter 보내기 · Shift+Enter 줄 바꿈 · Esc 닫기',
  hintInside: 'Enter 보내기 · Shift+Enter 줄 바꿈 · Esc 캔버스로',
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
  noModels: 'GitHub Copilot에 로그인하거나 아래에서 다른 AI 서비스를 연결해 주세요',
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
  locale: 'ko',
  suggestions: ['쇼핑몰 주문 모델 만들기', '빠진 관계 찾아 잇기', '논리명에 맞춰 물리명 채우기'],
  change: '바뀐 내용',
  welcome: '무엇을 만들까요?',
  welcomeHint: '만들 시스템이나 고칠 것을 말하면 다이어그램에 바로 적용합니다',
  retry: '다시 시도',
  changeModel: '모델 바꾸기',
  today: '오늘',
  earlier: '이전',
  findModel: '모델 찾기',
  autoPick: '자동 선택',
  connections: '연결',
  noModelsTitle: '쓸 수 있는 AI 모델이 없어요',
  ownKey: '{name} (내 키)',
  keyOn: 'API 키 연결됨',
  keyOff: '연결 안 됨',
  loginOn: '로그인됨',
  loginOff: '로그인 안 됨',
  addKey: 'API 키 연결',
  dropKey: '키 지우기',
  login: '로그인',
  logout: '로그아웃',
};
