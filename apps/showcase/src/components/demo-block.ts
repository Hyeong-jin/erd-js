// 기능 하나를 설명하는 블록: 제목, 한 문장 설명, 그 기능을 실행하는 컨트롤, 같은 호출을 보여 주는 코드 조각.
// 컨트롤 바로 아래에 코드가 있어 "이 버튼이 이 코드를 부른다"가 한눈에 보이게 한다.

export interface DemoBlockOptions {
  /** 제목 요소 id(aria-labelledby) */
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** 설명 아래에 강조해 둘 한 문장(주의할 점) */
  readonly note?: string;
  readonly controls?: readonly HTMLElement[];
  /** 컨트롤 줄 아래, 코드 조각 위에 놓을 결과 영역(DDL 출력, 가져오기 칸 등) */
  readonly body?: readonly HTMLElement[];
  readonly snippet: HTMLElement;
}

export function createDemoBlock(options: DemoBlockOptions): HTMLElement {
  const section = document.createElement('section');
  section.className = 'demo-block';
  section.setAttribute('aria-labelledby', options.id);

  const h2 = document.createElement('h2');
  h2.id = options.id;
  h2.textContent = options.title;
  const text = document.createElement('p');
  text.className = 'demo-block-text';
  text.textContent = options.description;
  section.append(h2, text);
  if (options.note) {
    const note = document.createElement('p');
    note.className = 'demo-note';
    note.textContent = options.note;
    section.append(note);
  }

  if (options.controls && options.controls.length > 0) {
    const bar = document.createElement('div');
    bar.className = 'demo-controls';
    bar.append(...options.controls);
    section.append(bar);
  }
  if (options.body) section.append(...options.body);
  section.append(options.snippet);
  return section;
}

/** 데모 결과를 읽어 주는 줄(role=status) */
export function createStatusLine(): HTMLParagraphElement {
  const status = document.createElement('p');
  status.className = 'demo-status';
  status.setAttribute('role', 'status');
  return status;
}

export interface DemoLayoutOptions {
  /**
   * 좁은 화면(64rem 미만)에서 편집기 칸을 사이트 머리 아래에 붙여 둔다. 아래 절의 단추를 눌러도 결과가 화면에 보인다
   * (SPEC-SITE-003 M4 F-09). 규칙은 styles.css의 `.demo-layout--pin`
   */
  readonly pinStageOnNarrow?: boolean;
}

/**
 * 붙인 편집기 칸의 높이를 `<html>`의 `--pinned-stage-height`로 알린다. 좁은 화면의 초점 스크롤 여백(styles.css)이 그만큼 더 비켜
 * 키보드 초점이 붙은 칸 밑에 가려지지 않는다(WCAG 2.4.11). 칸이 문서에서 떨어지면(페이지 이동) 관찰을 멈춘다
 */
function reportPinnedHeight(stage: HTMLElement): void {
  if (typeof ResizeObserver === 'undefined') return;
  const observer = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      if (!target.isConnected) {
        observer.unobserve(target);
        continue;
      }
      const height = Math.ceil(target.getBoundingClientRect().height);
      document.documentElement.style.setProperty('--pinned-stage-height', `${height}px`);
    }
  });
  observer.observe(stage);
}

/** 페이지 본문을 편집기 칸(넓은 화면에서 따라 내려옴)과 기능 목록 칸으로 나눈다 */
export function createDemoLayout(
  stage: readonly HTMLElement[],
  blocks: readonly HTMLElement[],
  /** 편집기를 본문 폭 전체로 두고 기능 목록을 아래에 둔다(내장 UI처럼 편집기 안에 부품이 많을 때) */
  stacked = false,
  { pinStageOnNarrow = false }: DemoLayoutOptions = {},
): HTMLElement {
  const layout = document.createElement('div');
  layout.className = stacked ? 'demo-layout demo-layout--stacked' : 'demo-layout';
  const stageEl = document.createElement('div');
  stageEl.className = 'demo-stage';
  stageEl.append(...stage);
  const list = document.createElement('div');
  list.className = 'demo-list';
  list.append(...blocks);
  layout.append(stageEl, list);
  if (pinStageOnNarrow) {
    layout.classList.add('demo-layout--pin');
    reportPinnedHeight(stageEl);
  }
  return layout;
}
