// 홈: 제목, 바로 켜지는 편집기, 사양 표.
// 메뉴를 다시 나열하지 않고 코드도 두지 않는다(코드는 /start). 편집 상태는 플레이그라운드로 이어진다.
import { createErdFrame, type ErdFrame } from '../components/erd-frame';
import type { PlaygroundEditor } from '../demos/playground-editor';
import { saveShared } from '../demos/playground-schema';
import type { Lang } from '../i18n/i18n';
import type { PageModule } from '../page';

const TEXT = {
  ko: {
    title: '웹 페이지에 넣는 ERD 편집기',
    lead: '테이블 사이에 관계를 그으면 자식 테이블에 FK 컬럼이 추가되고, 되돌리면 같이 지워집니다. 다이어그램은 .erd 텍스트로 저장되므로 Git에서 변경 내용을 줄 단위로 볼 수 있습니다.',
    ctaTry: '플레이그라운드 열기',
    ctaEmbed: '설치 방법',
    ctaAgents: 'AI 에이전트용 안내',
    editorLabel: '예제 스키마를 띄운 ERD 편집기',
    hint: '휠은 화면 이동, Cmd/Ctrl+휠은 확대·축소입니다. 컬럼 칸을 두 번 누르면 고칠 수 있습니다.',
    wheel: '편집기를 클릭하면 휠로 다이어그램이 움직입니다',
    touch: '편집하기',
    fullscreen: '전체 화면으로 보기',
    fullscreenHint: '나올 때는 Esc 키나 오른쪽 아래 전체 화면 끝내기 단추를 누릅니다.',
    continue: '이 상태로 플레이그라운드 열기',
    factsTitle: '사양',
    facts: [
      ['읽고 쓰는 형식', '.erd, JSON, YAML, SQL DDL, Mermaid erDiagram', '/formats', '데이터 변환'],
      [
        'DDL 대상 DB',
        'Oracle, SQL Server, PostgreSQL, MySQL, SQLite',
        '/formats/ddl',
        'DB 타입과 DDL',
      ],
      [
        '쓸 수 있는 곳',
        '웹 페이지, React, Next.js, Markdown, VS Code, 터미널',
        '/integrations',
        '연동 도구',
      ],
      [
        '그리기',
        'WebGL2. 테이블 1,000개, 5,000개, 10,000개로 속도를 재는 페이지가 있습니다.',
        '/performance',
        '성능',
      ],
      [
        '배포 상태',
        'npm에는 아직 올리지 않았습니다. VS Code 확장은 파일로 받을 수 있습니다.',
        '/integrations/vscode',
        'VS Code',
      ],
    ],
  },
  en: {
    title: 'An ERD editor for your web page',
    lead: 'Draw a relationship and the child table gets an FK column; undo removes both. Diagrams are saved as .erd text, so Git shows what changed line by line.',
    ctaTry: 'Open the playground',
    ctaEmbed: 'How to install',
    ctaAgents: 'Notes for AI agents',
    editorLabel: 'ERD editor with the example schema',
    hint: 'The wheel pans and Cmd/Ctrl+wheel zooms. Double-click a column cell to edit it.',
    wheel: 'Click the editor to move the diagram with the wheel',
    touch: 'Edit',
    fullscreen: 'View full screen',
    fullscreenHint: 'To leave, press Esc or the exit button at the bottom right.',
    continue: 'Open this in the playground',
    factsTitle: 'Specifications',
    facts: [
      ['Formats', '.erd, JSON, YAML, SQL DDL, Mermaid erDiagram', '/formats', 'Formats'],
      [
        'DDL targets',
        'Oracle, SQL Server, PostgreSQL, MySQL, SQLite',
        '/formats/ddl',
        'DB types and DDL',
      ],
      [
        'Works in',
        'Web pages, React, Next.js, Markdown, VS Code, the terminal',
        '/integrations',
        'Integrations',
      ],
      [
        'Rendering',
        'WebGL2. One page measures speed with 1,000, 5,000 and 10,000 tables.',
        '/performance',
        'Performance',
      ],
      [
        'Status',
        'Not on npm yet. The VS Code extensions can be downloaded as files.',
        '/integrations/vscode',
        'VS Code',
      ],
    ],
  },
} as const satisfies Record<Lang, unknown>;

const link = (href: string, text: string, className: string): HTMLAnchorElement => {
  const a = document.createElement('a');
  a.href = href;
  a.className = className;
  a.textContent = text;
  return a;
};

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
};

/**
 * 편집기를 클릭하기 전에는 휠이 페이지를 내린다(Cmd/Ctrl+휠·핀치는 바로 편집기로 간다).
 * 편집기 밖을 누르면 다시 페이지로 돌아간다. 터치 화면은 덮개를 눌러야 편집기가 손짓을 받는다.
 */
function guardScroll(root: HTMLElement, x: { wheel: string; touch: string }): () => void {
  const hint = el('p', 'wheel-hint', x.wheel);
  hint.hidden = true;
  const cover = el('div', 'touch-cover');
  const open = el('button', 'button button--primary', x.touch);
  open.type = 'button';
  cover.append(open);
  root.append(hint, cover);
  let active = false;
  let timer = 0;
  const onWheel = (e: WheelEvent): void => {
    if (active || document.fullscreenElement === root || e.ctrlKey || e.metaKey) return;
    e.stopPropagation();
    hint.hidden = false;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      hint.hidden = true;
    }, 1600);
  };
  const onDown = (e: PointerEvent): void => {
    active = root.contains(e.target as Node);
    if (active) hint.hidden = true;
  };
  const onOpen = (): void => cover.remove();
  // 전체 화면을 켰으면 편집하려는 것이므로 덮개를 걷는다
  const onFullscreen = (): void => {
    if (document.fullscreenElement === root) onOpen();
  };
  root.addEventListener('wheel', onWheel, { capture: true, passive: true });
  document.addEventListener('pointerdown', onDown, true);
  open.addEventListener('click', onOpen);
  document.addEventListener('fullscreenchange', onFullscreen);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('fullscreenchange', onFullscreen);
  };
}

/** 전체 화면을 켜는 단추와 안내. 편집기 안 전체 화면 단추와 같은 요소를 띄우므로 상태가 저절로 맞는다 */
function fullscreenRow(
  { root, host }: ErdFrame,
  x: { fullscreen: string; fullscreenHint: string },
) {
  const row = el('p', 'home-fullscreen');
  const button = el('button', 'button', x.fullscreen);
  button.type = 'button';
  button.addEventListener('click', () => {
    // 거부(정책 등)되면 아무 일도 일어나지 않은 것으로 둔다
    root.requestFullscreen().then(
      // 단축키가 바로 듣게 초점을 캔버스로 옮긴다
      () => host.focus({ preventScroll: true }),
      () => undefined,
    );
  });
  row.append(button, el('span', '', x.fullscreenHint));
  // 아이폰처럼 요소 전체 화면이 없는 브라우저에서는 보이지 않는다(편집기 안 단추도 숨는다)
  row.hidden = !document.fullscreenEnabled;
  return row;
}

const home: PageModule = {
  mount(container, { lang }) {
    const x = TEXT[lang];

    const intro = el('div', 'home-intro');
    const ctas = el('div', 'home-ctas');
    ctas.append(
      link('/playground', x.ctaTry, 'button button--primary'),
      link('/start', x.ctaEmbed, 'text-link'),
      link('/start/agents', x.ctaAgents, 'text-link'),
    );
    intro.append(el('h1', '', x.title), el('p', 'home-lead', x.lead), ctas);

    const frame = createErdFrame({ label: x.editorLabel, size: 'hero' });
    const below = el('div', 'home-below-editor');
    below.append(
      fullscreenRow(frame, x),
      el('p', 'demo-hint', x.hint),
      link('/playground', x.continue, 'text-link'),
    );
    const editorColumn = el('div', 'home-editor');
    editorColumn.append(frame.root, below);
    const top = el('section', 'home-top');
    top.append(intro, editorColumn);

    const facts = el('table', 'home-facts');
    for (const [name, value, href, label] of x.facts) {
      const row = facts.insertRow();
      const th = document.createElement('th');
      th.scope = 'row';
      th.textContent = name;
      row.append(th);
      row.insertCell().textContent = value;
      row.insertCell().append(link(href, label, 'text-link'));
    }
    const factsSection = el('section', 'home-what');
    factsSection.append(el('h2', '', x.factsTitle), facts);
    container.append(top, factsSection);

    let running: PlaygroundEditor | null = null;
    let left = false;
    const stopGuard = guardScroll(frame.root, x);
    // 글이 먼저 그려진 다음 편집기 코드를 받아 켠다
    void import('../demos/playground-editor').then(({ createPlaygroundEditor }) => {
      if (!left) running = createPlaygroundEditor(frame.host, lang);
    });

    return () => {
      left = true;
      stopGuard();
      if (running) {
        saveShared(running.editor, lang);
        running.release();
      }
    };
  },
};

export default home;
