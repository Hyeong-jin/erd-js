// React 시험 페이지가 window.erdReact로 여는 함수(client.tsx)와 시험(react.spec.ts)이 함께 쓰는 타입
export interface ReactPageStats {
  /** 문서의 canvas 수(엔진은 release 때 캔버스를 뗀다 → 살아 있는 엔진 수) */
  readonly canvases: number;
  /** 페이지가 지금까지 만든 WebGL 컨텍스트 수 */
  readonly contexts: number;
  /** 잃지 않은 WebGL 컨텍스트 수 */
  readonly liveContexts: number;
  /** 내장 UI 부품 요소 수(부품 이름 → 개수) */
  readonly parts: Readonly<Record<string, number>>;
  /** ref가 엔진을 가리키는가 */
  readonly hasEditor: boolean;
}

export interface ReactPageApi {
  readonly version: string;
  /** 하이드레이션 직전 #app의 서버 HTML */
  readonly serverHtml: string;
  recoverableErrors(): string[];
  stats(): ReactPageStats;
  /** 앱의 제어 schema 상태를 바꾼다(a: member.name VARCHAR, b: TEXT) */
  setSchema(name: 'a' | 'b'): void;
  /** onChange로 받은 변경 원인 목록 */
  causes(): string[];
  clearCauses(): void;
  /** 결과 읽기: 지금 배율 */
  zoom(): number | null;
  /** 결과 읽기: 엔진이 그리는 member.name 정보의 타입 */
  memberNameType(): string | null;
  /** 결과 읽기: 직렬화한 모델의 member.name 타입 */
  serializedMemberNameType(): string | null;
  /** 실행 취소를 시도한다(기록이 비어 있으면 false) */
  undo(): boolean | null;
  unmount(): void;
  /** createRoot로 StrictMode 앱을 새로 마운트한다 */
  mount(): void;
}

declare global {
  interface Window {
    erdReact: ReactPageApi;
  }
}
