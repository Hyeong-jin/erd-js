// 플레이그라운드: 편집기 하나에 체험 일곱 개. 체험을 바꾸면 안내만 바뀌고 편집 상태는 그대로다.
// 주소 해시가 체험을 고른다(#relationships 등). 옛 경로(/relationships, /table-editing…)는 router가 여기로 넘긴다.
import type { ErdEditor } from '@erd-js/core';
import { createErdFrame } from '../components/erd-frame';
import { createPlaygroundEditor, reloadExample } from '../demos/playground-editor';
import { clearShared, saveShared } from '../demos/playground-schema';
import type { Lang } from '../i18n/i18n';
import type { PageModule } from '../page';

type TaskId = 'relationships' | 'table' | 'style' | 'search' | 'groups' | 'areas' | 'canvas';

interface Task {
  readonly id: TaskId;
  readonly title: Record<Lang, string>;
  readonly goal: Record<Lang, string>;
  readonly steps: Record<Lang, readonly string[]>;
  /** 더 읽을 문서 */
  readonly doc: string;
}

const TASKS: readonly Task[] = [
  {
    id: 'relationships',
    title: { ko: '관계와 FK 컬럼', en: 'Relationships and FK columns' },
    goal: {
      ko: '관계를 그려 FK 컬럼을 만들고, 되돌려서 둘 다 지웁니다.',
      en: 'Draw a relationship to get an FK column, then undo to remove both.',
    },
    steps: {
      ko: [
        '고객 테이블과 주문 테이블 사이에는 관계가 없고, 주문에는 고객 번호 컬럼이 없습니다.',
        '툴바에서 관계 잇기 도구를 고르거나(C 키) 고객 테이블을 누르고, 이어서 주문 테이블을 누르세요.',
        '아래 “.erd 텍스트”에 관계 한 줄과 주문의 customer_id 컬럼이 생겼는지 확인하세요.',
        'Cmd/Ctrl+Z로 되돌리면 관계와 FK 컬럼이 같이 지워집니다.',
      ],
      en: [
        'Customer and Order have no relationship yet, and Order has no customer number column.',
        'Pick the relationship tool in the toolbar (or press C), click Customer, then click Order.',
        'Look at “.erd text” below: it now has a relationship line and an Order customer_id column.',
        'Press Cmd/Ctrl+Z: the relationship and the FK column go away together.',
      ],
    },
    doc: '/docs/editing#relationships',
  },
  {
    id: 'table',
    title: { ko: '테이블 편집', en: 'Table editing' },
    goal: {
      ko: '캔버스에서 컬럼 이름과 타입을 고칩니다.',
      en: 'Edit column names and types on the canvas.',
    },
    steps: {
      ko: [
        '주문 테이블의 “주문 시각” 칸을 두 번 누르거나, 컬럼에 초점을 두고 F2를 누르세요.',
        'Tab으로 옆 칸(타입)으로 옮겨 다른 타입을 고르세요.',
        'Mod+Enter를 누르면 아래에 컬럼이 추가되고, Alt+↑/↓를 누르면 순서가 바뀝니다.',
        'Cmd/Ctrl+Z를 누르면 한 단계씩 되돌아갑니다.',
      ],
      en: [
        'Double-click the “Ordered at” cell in Order, or focus the column and press F2.',
        'Press Tab to move to the type cell and pick another type.',
        'Mod+Enter adds a column below; Alt+↑/↓ moves it.',
        'Cmd/Ctrl+Z undoes one step at a time.',
      ],
    },
    doc: '/docs/editing#table',
  },
  {
    id: 'style',
    title: { ko: '컬럼 꾸밈', en: 'Column style' },
    goal: {
      ko: '컬럼 글자를 굵게 하거나 색을 바꿉니다.',
      en: 'Make a column bold or change its colors.',
    },
    steps: {
      ko: [
        '고객 테이블의 “이메일” 컬럼을 고르세요.',
        'Mod+B(굵게), Mod+I(기울임), Mod+U(밑줄)를 눌러 보세요.',
        '줄 옆 “꾸밈” 단추를 열어 글자색과 바탕색을 고르세요.',
      ],
      en: [
        'Select the “Email” column in Customer.',
        'Press Mod+B (bold), Mod+I (italic) and Mod+U (underline).',
        'Open the “Style” button beside the row and pick text and background colors.',
      ],
    },
    doc: '/docs/editing#style',
  },
  {
    id: 'search',
    title: { ko: '검색과 이동', en: 'Search and jump' },
    goal: {
      ko: '이름으로 찾고 키보드로 이동합니다.',
      en: 'Find by name and move there with the keyboard.',
    },
    steps: {
      ko: [
        '툴바의 검색 단추를 누르고 “번호”를 입력하세요. 편집기 폭이 좁으면 검색 단추는 툴바 끝 ⋯(더 보기) 안에 있습니다.',
        '↑/↓로 결과를 옮기면 그 요소가 화면 가운데로 옵니다.',
        'Enter로 그 요소를 고르고, Esc로 검색을 닫습니다.',
      ],
      en: [
        'Press the toolbar search button and type “number”. When the editor is narrow, the button is inside ⋯ (More) at the end of the toolbar.',
        'Move through results with ↑/↓; each one is brought to the center.',
        'Press Enter to select it, and Esc to close the search.',
      ],
    },
    doc: '/docs/editing#search',
  },
  {
    id: 'groups',
    title: { ko: '그룹', en: 'Groups' },
    goal: {
      ko: '테이블을 그룹에 넣고 접습니다.',
      en: 'Group related tables and collapse the group.',
    },
    steps: {
      ko: [
        '“주문 처리” 그룹에는 주문과 주문 상품이 들어 있습니다.',
        '상품 테이블을 끌어 그룹 안에 놓아 보세요.',
        '그룹 제목 띠의 접기 단추로 접고 펼칩니다.',
      ],
      en: [
        'The “Ordering” group holds Order and Order item.',
        'Drag the Product table into the group.',
        'Collapse and expand it with the button on the group title bar.',
      ],
    },
    doc: '/docs/editing#groups',
  },
  {
    id: 'areas',
    title: { ko: '주제 영역', en: 'Subject areas' },
    goal: {
      ko: '스키마를 주제별 탭으로 나눠 봅니다.',
      en: 'Split a schema into tabs by subject.',
    },
    steps: {
      ko: [
        '캔버스 아래 탭에서 “판매”를 고르면 고객·주문·주문 상품만 보입니다.',
        '“상품 관리”로 바꾸면 상품과 주문 상품이 보입니다.',
        '“전체”로 돌아오세요. 탭을 바꿔도 스키마 내용은 바뀌지 않습니다.',
      ],
      en: [
        'Pick “Sales” in the tabs below the canvas: only Customer, Order and Order item show.',
        'Switch to “Catalog”: Product and Order item show.',
        'Go back to “All”. Tabs change the view only; the model stays the same.',
      ],
    },
    doc: '/docs/editing#areas',
  },
  {
    id: 'canvas',
    title: { ko: '캔버스 편집', en: 'Canvas objects' },
    goal: {
      ko: '테이블 둘레에 메모·도형·글자·선을 추가합니다.',
      en: 'Add notes, shapes, text and lines around the tables.',
    },
    steps: {
      ko: [
        '툴바에서 메모 도구(N)를 고르고 빈 자리를 눌러 메모를 만드세요.',
        '도형(S)과 글자(X)도 같은 방식이고, 선(L)은 끌어서 그립니다. V를 누르면 고르기 도구로 돌아옵니다.',
        '추가한 것은 아래 노란 메모처럼 .erd 텍스트에 저장됩니다.',
      ],
      en: [
        'Pick the note tool (N) in the toolbar and click an empty spot.',
        'Shapes (S) and text (X) work the same way; draw lines (L) by dragging. V returns to the select tool.',
        'Like the yellow note below, objects are saved in the .erd text too.',
      ],
    },
    doc: '/docs/editing#canvas',
  },
];

const UI = {
  ko: {
    title: '플레이그라운드',
    lead: '아래 일곱 항목은 같은 편집기를 씁니다. 항목을 바꿔도 편집한 내용이 남습니다.',
    tasks: '항목',
    goal: '목표',
    reload: '예제 다시 불러오기',
    more: '자세한 사용법',
    editorLabel: '플레이그라운드 편집기',
    model: '.erd 텍스트',
    modelHint: '관계와 주문 테이블 부분입니다. 편집할 때마다 갱신됩니다.',
  },
  en: {
    title: 'Playground',
    lead: 'Try seven things with one editor. Switching tasks keeps your edits.',
    tasks: 'Tasks',
    goal: 'Goal',
    reload: 'Reload the example',
    more: 'How it works',
    editorLabel: 'Playground editor',
    model: '.erd text',
    modelHint:
      'The relationship lines and the Order table from the .erd text. They update as you edit.',
  },
} as const;

const taskFromHash = (hash: string): Task =>
  TASKS.find((t) => `#${t.id}` === hash) ?? (TASKS[0] as Task);

/** .erd 텍스트에서 관계 줄과 주문 테이블 블록만 뽑는다 */
function modelExcerpt(editor: ErdEditor): string {
  const lines = editor.serialize('erd').split('\n');
  const out: string[] = [];
  let inOrders = false;
  for (const line of lines) {
    if (line.startsWith('table orders ')) inOrders = true;
    if (inOrders) out.push(line);
    if (inOrders && line === '}') inOrders = false;
    if (line.startsWith('rel ')) out.push(line);
  }
  return out.join('\n');
}

const playground: PageModule = {
  mount(container, { lang }) {
    const x = UI[lang];

    const head = document.createElement('header');
    head.className = 'playground-head';
    const h1 = document.createElement('h1');
    h1.textContent = x.title;
    const lead = document.createElement('p');
    lead.textContent = x.lead;
    head.append(h1, lead);

    // 왼쪽: 체험 목록 + 지금 체험 안내
    const rail = document.createElement('aside');
    rail.className = 'playground-rail';
    const list = document.createElement('ol');
    list.className = 'task-list';
    list.setAttribute('aria-label', x.tasks);
    const taskLinks = new Map<TaskId, HTMLAnchorElement>();
    for (const task of TASKS) {
      const a = document.createElement('a');
      a.href = `#${task.id}`;
      a.textContent = task.title[lang];
      taskLinks.set(task.id, a);
      const li = document.createElement('li');
      li.append(a);
      list.append(li);
    }
    const guide = document.createElement('section');
    guide.className = 'task-guide';
    guide.setAttribute('aria-live', 'polite');
    rail.append(list, guide);

    // 오른쪽: 편집기 + 모델 확인
    const stage = document.createElement('div');
    stage.className = 'playground-stage';
    const frame = createErdFrame({ label: x.editorLabel, size: 'panel' });
    const model = document.createElement('section');
    model.className = 'model-check';
    const modelTitle = document.createElement('h2');
    modelTitle.textContent = x.model;
    const modelHint = document.createElement('p');
    modelHint.textContent = x.modelHint;
    const pre = document.createElement('pre');
    pre.className = 'model-check-text';
    model.append(modelTitle, modelHint, pre);
    stage.append(frame.root, model);

    const body = document.createElement('div');
    body.className = 'playground-layout';
    body.append(rail, stage);
    container.append(head, body);

    const running = createPlaygroundEditor(frame.host, lang);
    const { editor } = running;
    const renderModel = (): void => {
      pre.textContent = modelExcerpt(editor);
    };
    renderModel();
    const stopChange = editor.on('change', renderModel);

    const renderTask = (): void => {
      const task = taskFromHash(location.hash);
      for (const [id, a] of taskLinks) {
        if (id === task.id) a.setAttribute('aria-current', 'step');
        else a.removeAttribute('aria-current');
      }
      const h2 = document.createElement('h2');
      h2.textContent = task.title[lang];
      const goal = document.createElement('p');
      goal.className = 'task-goal';
      const goalLabel = document.createElement('strong');
      goalLabel.textContent = `${x.goal} `;
      goal.append(goalLabel, task.goal[lang]);
      const steps = document.createElement('ol');
      steps.className = 'task-steps';
      for (const step of task.steps[lang]) {
        const li = document.createElement('li');
        li.textContent = step;
        steps.append(li);
      }
      const actions = document.createElement('div');
      actions.className = 'task-actions';
      const reload = document.createElement('button');
      reload.type = 'button';
      reload.className = 'button';
      reload.textContent = x.reload;
      reload.addEventListener('click', () => {
        clearShared();
        reloadExample(editor, frame.host, lang);
        renderModel();
      });
      const more = document.createElement('a');
      more.className = 'text-link';
      more.href = task.doc;
      more.textContent = x.more;
      actions.append(reload, more);
      guide.replaceChildren(h2, goal, steps, actions);
    };
    renderTask();
    window.addEventListener('hashchange', renderTask);

    return () => {
      window.removeEventListener('hashchange', renderTask);
      stopChange();
      saveShared(editor, lang);
      running.release();
    };
  },
};

export default playground;
