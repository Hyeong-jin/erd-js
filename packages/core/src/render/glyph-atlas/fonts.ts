// 글꼴 흐름 상태 기계 (SPEC-ENGINE-001 T-029, design.md §4 글꼴 흐름 1~4, REQ-ENG-006 둘째~넷째 문장).
//   waiting  ─(상한 전 웹 글꼴 도착)→ web
//   waiting  ─(상한 지남, 요청 실패 포함)→ fallback ─(웹 글꼴 늦게 도착)→ web (generation + 1 → 아틀라스 비우고 재생성)
// t = 0은 엔진을 컨테이너에 붙인 시점(마운트)이다. 상한 판정은 font()를 물을 때 시계로 한다(타이머 없음):
// 기다리는 동안 보이는 글자가 있으면 렌더러가 glyphPending으로 프레임을 이어 걸기 때문에, 상한이 지난 첫 프레임에서 바로 바뀐다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024). document.fonts는 createDocumentFontLoader 안에서만 읽는다.

// @MX:NOTE: [AUTO] 글꼴 대기 시간 상한 기본 3초(마운트부터, design.md §4·REQ-ENG-006). 요청이 일찍 실패해도 상한까지 기다린다
export const FONT_WAIT_MS = 3_000;

/** design-direction.md §4 본문 글꼴 목록의 웹 글꼴 부분 */
export const DEFAULT_WEB_FONTS: readonly string[] = ['Pretendard Variable', 'Pretendard'];
/** design-direction.md §4 본문 글꼴 목록의 시스템 글꼴 부분(웹 글꼴을 뺀 나머지) = 대체 글꼴 */
export const DEFAULT_FALLBACK_FONT =
  '"Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif';

export type FontState = 'waiting' | 'web' | 'fallback';

export interface FontFlowOptions {
  /** 웹 글꼴로 만들 때 쓸 CSS font-family 목록. null이면 웹 글꼴을 정하지 않은 것(기다리지 않음) */
  readonly webFont: string | null;
  /** 대체 글꼴 CSS font-family 목록 */
  readonly fallbackFont: string;
  /** 대기 시간 상한(ms). 기본 3초 */
  readonly timeoutMs?: number;
  /** ms 단위 시계 */
  readonly now: () => number;
  /** 웹 글꼴 로딩. 다 불러오면 true, 실패하면 false(또는 거부) */
  readonly load: () => Promise<boolean>;
  /** 웹 글꼴이 도착해 생성 글꼴이 바뀌었을 때(다음 프레임을 걸게 한다) */
  readonly onChange?: () => void;
}

export interface FontFlow {
  /** 상한 판정을 반영한 현재 상태 */
  readonly state: FontState;
  /** 대체 → 웹으로 바뀐 횟수. 바뀌면 렌더러가 아틀라스를 비우고 보이는 글자를 다시 만든다 */
  readonly generation: number;
  /** 웹 글꼴 요청이 실패했는가 */
  readonly webFailed: boolean;
  /** 글리프를 만들 글꼴. 기다리는 동안 null(글리프를 만들지 않는다) */
  font(): string | null;
  dispose(): void;
}

// @MX:WARN: [AUTO] 웹 글꼴 로딩 약속이 마운트 뒤 언제든 끝난다 — 해제(dispose) 뒤 도착은 무시해야 한다
// @MX:REASON: 늦게 도착한 글꼴이 해제한 엔진의 그리기 일정을 다시 깨우면 release() 뒤 프레임이 생긴다(REQ-ENG-025)
export function createFontFlow(options: FontFlowOptions): FontFlow {
  const { webFont, fallbackFont, now, onChange } = options;
  const timeoutMs = options.timeoutMs ?? FONT_WAIT_MS;
  const mountedAt = now();
  let state: FontState = webFont === null ? 'fallback' : 'waiting';
  let generation = 0;
  let webFailed = false;
  let disposed = false;

  const applyTimeout = (): void => {
    if (state === 'waiting' && now() - mountedAt >= timeoutMs) state = 'fallback';
  };

  if (webFont !== null) {
    const settle = (ok: boolean): void => {
      if (disposed) return;
      if (!ok) {
        webFailed = true;
        return;
      }
      applyTimeout();
      if (state === 'fallback') generation++;
      state = 'web';
      onChange?.();
    };
    options.load().then(settle, () => settle(false));
  }

  return {
    get state() {
      applyTimeout();
      return state;
    },
    get generation() {
      return generation;
    },
    get webFailed() {
      return webFailed;
    },
    font() {
      applyTimeout();
      if (state === 'waiting') return null;
      return state === 'web' ? (webFont as string) : fallbackFont;
    },
    dispose() {
      disposed = true;
    },
  };
}

/** CSS font-family 목록용 이름 인용 */
export const quoteFamily = (family: string): string => `"${family.replace(/"/g, '\\"')}"`;

/**
 * 문서의 FontFaceSet(document.fonts)으로 웹 글꼴을 불러온다. 마운트 뒤에만 만든다(REQ-ENG-024).
 * 정한 글꼴 가운데 하나라도 @font-face가 있고 모두 불러오면 true. 하나도 선언되지 않았거나 요청이 실패하면 false.
 */
export function createDocumentFontLoader(
  doc: Document,
  families: readonly string[],
  fontPx: number,
): () => Promise<boolean> {
  return async () => {
    const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
    if (!fonts || typeof fonts.load !== 'function') return false;
    const results = await Promise.allSettled(
      families.map((family) => fonts.load(`${fontPx}px ${quoteFamily(family)}`)),
    );
    if (results.some((r) => r.status === 'rejected')) return false;
    return results.some((r) => r.status === 'fulfilled' && r.value.length > 0);
  };
}
