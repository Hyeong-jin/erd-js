// @vitest-environment happy-dom
// SPEC-CANVAS-001 아래 편집 도구 막대 (REQ-CAN-020·013, design.md §13). 위 툴바에서 옮겨 온 테이블 추가(U-01)·그룹 만들기(U-20)
// 규칙도 여기서 본다. happy-dom에는 WebGL 엔진이 없으므로 툴팁 글자는 도구 통로 대역(registerCanvasTools)이 준다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  editorHost,
  registerCanvasTools,
  type CanvasToolChannel,
} from '../../src/editor/ui-host.js';
import { LABELS } from '../../src/ui/labels.js';
import { UI_STYLE_TEXT } from '../../src/ui/style.js';
import { key, type Kit, modelOf, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

/** 엔진 기본 키 지도의 도구 글자(design.md §4.7) */
const TOOL_KEYS: Readonly<Record<string, string>> = {
  select: 'V',
  hand: 'H',
  table: 'T',
  relationship: 'R',
  note: 'N',
  shape: 'S',
  text: 'X',
  line: 'L',
};

/** 막대가 통로에 단 "켜져 있는 도구의 키를 다시 누름" 듣개 */
let toolAgain: Parameters<CanvasToolChannel['onToolAgain']>[0] = null;

const kit = (options: Parameters<typeof mountKit>[0] = {}): Kit => {
  const k = mountKit({
    ...options,
    beforeMount: (editor) => {
      const channel: CanvasToolChannel = {
        run: () => false,
        selectTables: () => undefined,
        onConnectHandles: () => undefined,
        onConnectPreset: () => undefined,
        setShapeKind: () => undefined,
        setLineStyle: () => undefined,
        setConnectPreset: () => undefined,
        setBarBottom: () => undefined,
        visibleBand: () => ({ top: 0, bottom: 900 }),
        onToolAgain: (listener) => {
          toolAgain = listener;
        },
        mac: false,
        actionKeys: (action) => {
          const letter = TOOL_KEYS[action.slice(4).toLowerCase()];
          return action.startsWith('tool') && letter ? [letter] : [];
        },
        canUndo: () => false,
        canRedo: () => false,
      };
      const host = editorHost(editor)?.canvasHost;
      if (host) registerCanvasTools(host, channel);
      options.beforeMount?.(editor);
    },
  });
  kits.push(k);
  return k;
};
const bar = (k: Kit): HTMLElement => k.part('editTools');
const button = (k: Kit, label: string): HTMLButtonElement => {
  const found = bar(k).querySelector<HTMLButtonElement>(`:scope > [aria-label="${label}"]`);
  if (!found) throw new Error(`no edit-tools button ${label}`);
  return found;
};
const tool = (k: Kit, name: string): HTMLButtonElement =>
  bar(k).querySelector<HTMLButtonElement>(`[data-erd-tool="${name}"]`) as HTMLButtonElement;
const callsOf = (k: Kit, name: string) => k.calls.filter((c) => c.name === name);

describe('AC-CAN-020 아래 편집 도구 막대', () => {
  it('(1) 직속 자식 차례: 고르기, 손바닥, 구분선, 테이블 추가, 그룹 만들기, 관계 잇기, 구분선, 메모, 도형, 글자, 선(그 뒤 고르기 메뉴)', () => {
    const k = kit();
    expect(bar(k).getAttribute('role')).toBe('toolbar');
    expect(bar(k).getAttribute('aria-label')).toBe(LABELS.editToolsBar);
    const children = [...bar(k).children].filter((c) => !c.hasAttribute('data-erd-pop'));
    const names = children.map((c) =>
      c.getAttribute('role') === 'separator'
        ? '|'
        : (c.getAttribute('data-erd-tool') ?? c.getAttribute('aria-label')),
    );
    expect(names).toEqual([
      'select',
      'hand',
      '|',
      'table',
      LABELS.newGroup,
      'relationship',
      '|',
      'note',
      'shape',
      'text',
      'line',
    ]);
    // 고르기 메뉴(도형·선·관계)는 단추 뒤에 붙는다
    const pops = [...bar(k).children].filter((c) => c.hasAttribute('data-erd-pop'));
    expect(pops).toHaveLength(3);
    expect(tool(k, 'shape').getAttribute('aria-haspopup')).toBe('menu');
  });

  it('(2) 툴팁은 "<이름> (<글자>)", 그룹 만들기는 이름뿐이다. aria-label이 이름이고 보이는 글이 없다', () => {
    const k = kit();
    expect(tool(k, 'note').title).toBe(`${LABELS.toolNote} (N)`);
    expect(tool(k, 'select').title).toBe(`${LABELS.toolSelect} (V)`);
    expect(tool(k, 'hand').title).toBe(`${LABELS.toolHand} (H)`);
    expect(tool(k, 'table').title).toBe(`${LABELS.addTable} (T)`);
    expect(tool(k, 'text').title).toBe(`${LABELS.toolText} (X)`);
    expect(button(k, LABELS.newGroup).title).toBe(LABELS.newGroup);
    // 이름 글자(data-erd-label)는 부품 안에서 CSS로 숨는다(넘침·메뉴 예외 목록에 막대가 없다): 보이는 글이 없다
    for (const name of ['select', 'hand', 'table', 'note', 'text']) {
      const b = tool(k, name);
      expect(b.getAttribute('aria-label'), name).toBe(b.title.replace(/ \([A-Z]\)$/, ''));
      const shown = [...b.childNodes].filter(
        (n) => !(n instanceof Element && n.hasAttribute('data-erd-label')),
      );
      expect(
        shown
          .map((n) => n.textContent ?? '')
          .join('')
          .trim(),
        name,
      ).toBe('');
    }
    expect(UI_STYLE_TEXT).toContain('[data-erd-part] [data-erd-label]{display:none}');
    const visibleRule = UI_STYLE_TEXT.split('}').find((r) =>
      r.includes('[data-erd-label]{display:inline'),
    );
    expect(visibleRule ?? '').not.toContain('editTools');
  });

  it('(2a) 고르기 항목의 툴팁에도 그 도구의 단축키가 붙고 읽는 이름은 그대로다', () => {
    const k = kit();
    const items = [...bar(k).querySelectorAll<HTMLElement>('[data-erd-line-menu] button')];
    expect(items.map((b) => b.title)).toEqual(
      items.map((b) => `${b.getAttribute('aria-label')} (L)`),
    );
  });

  it('(2b) 켜져 있는 도구의 키를 다시 누르면 다음 종류로 돌고 끝에서 처음으로, 고르기 줄을 잠깐 보이되 초점은 옮기지 않는다', () => {
    vi.useFakeTimers();
    try {
      const k = kit();
      const menu = bar(k).querySelector<HTMLElement>('[data-erd-line-menu]') as HTMLElement;
      const picked = () =>
        menu.querySelector<HTMLElement>('[aria-checked="true"]')?.dataset.line ?? null;
      const before = document.activeElement;
      expect(picked()).toBe('arrow');
      const seen = Array.from({ length: 6 }, () => {
        toolAgain?.('line');
        return picked();
      });
      expect(seen).toEqual(['both', 'dashed', 'elbow', 'curve', 'plain', 'arrow']);
      expect(menu.hidden).toBe(false);
      expect(document.activeElement).toBe(before);
      vi.advanceTimersByTime(1200);
      expect(menu.hidden).toBe(true);
      // 종류가 없는 도구는 아무 일도 없다
      toolAgain?.('note');
      expect(menu.hidden).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('(2c) 막대에 초점이 있어도 도구 글자 키가 듣는다(한글 자판은 code로)', () => {
    const k = kit();
    const at = tool(k, 'select');
    at.focus();
    at.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ㅣ', code: 'KeyL', bubbles: true, cancelable: true }),
    );
    expect(callsOf(k, 'setTool').at(-1)?.args).toEqual(['line']);
  });

  it('(3) 위 툴바에는 테이블 추가·그룹 만들기 이름표 컨트롤이 없다', () => {
    const k = kit();
    const top = k.part('toolbar');
    expect(top.querySelector(`[aria-label="${LABELS.addTable}"]`)).toBeNull();
    expect(top.querySelector(`[aria-label="${LABELS.newGroup}"]`)).toBeNull();
  });

  // getTool()이 "hand"로 바뀌는 것은 WebGL 엔진이 있는 e2e(edit-tools.spec.ts)가 본다(happy-dom 엔진은 도구를 바꾸지 않는다)
  it('(7) 도구 단추를 누르면 setTool 하나, toolchange 알림으로 그 단추만 aria-pressed다', () => {
    const k = kit();
    expect(tool(k, 'select').getAttribute('aria-pressed')).toBe('true');
    k.emit('toolchange', 'note');
    for (const b of bar(k).querySelectorAll('[data-erd-tool]'))
      expect(b.getAttribute('aria-pressed'), b.getAttribute('data-erd-tool') ?? '').toBe(
        String(b.getAttribute('data-erd-tool') === 'note'),
      );
    tool(k, 'hand').click();
    expect(callsOf(k, 'setTool')).toEqual([{ name: 'setTool', args: ['hand'] }]);
  });

  it('(8) 그룹 만들기: 선택 없음이면 꺼져 있고, 누르면 묶음 명령 하나로 그룹 하나를 만들고 선택을 비운다(U-20 규칙)', async () => {
    const k = kit();
    const newGroup = button(k, LABELS.newGroup);
    expect(newGroup.disabled).toBe(true);
    k.select(['member', 'orders']);
    await k.frame();
    expect(newGroup.disabled).toBe(false);
    newGroup.click();
    expect(callsOf(k, 'execute')).toHaveLength(1);
    const model = modelOf(k.editor);
    expect(model.groups).toEqual([{ id: 'group_1', name: `${LABELS.groupName} 1` }]);
    expect(model.tables.map((t) => t.groupId)).toEqual(['group_1', 'group_1']);
    expect(callsOf(k, 'clearSelection')).toHaveLength(1);
    expect(k.editor.getSelection()).toEqual([]);
    await k.frame();
    expect(newGroup.disabled).toBe(true);
    k.editor.undo();
    expect(modelOf(k.editor).groups).toEqual([]);
  });

  it('(9) editTools: false면 막대를 그리지 않는다', () => {
    const k = kit({ ui: { editTools: false } });
    expect(k.root.querySelector('[data-erd-part="editTools"]')).toBeNull();
    expect(k.ui.slot('editTools')).toBeNull();
  });

  it('(10) readOnly면 막대가 없고 도구는 "select" 그대로다', () => {
    const k = kit({ readOnly: true });
    expect(k.root.querySelector('[data-erd-part="editTools"]')).toBeNull();
    expect(k.editor.getTool()).toBe('select');
  });

  it('방향키는 막대 안에서 단추를 돌고 끝에서 멈춘다(꺼진 단추는 건너뛴다)', () => {
    const k = kit();
    tool(k, 'select').focus();
    key(tool(k, 'select'), 'ArrowLeft');
    expect(document.activeElement).toBe(tool(k, 'select'));
    key(tool(k, 'select'), 'ArrowRight');
    expect(document.activeElement).toBe(tool(k, 'hand'));
    key(tool(k, 'hand'), 'ArrowRight');
    expect(document.activeElement).toBe(tool(k, 'table'));
    // 선택 없음이라 그룹 만들기가 꺼져 있다: 테이블 추가 다음은 관계 잇기
    key(tool(k, 'table'), 'ArrowRight');
    expect(document.activeElement).toBe(tool(k, 'relationship'));
    tool(k, 'line').focus();
    key(tool(k, 'line'), 'ArrowRight');
    expect(document.activeElement).toBe(tool(k, 'line'));
    expect(tool(k, 'line').tabIndex).toBe(0);
    expect(tool(k, 'select').tabIndex).toBe(-1);
  });
});

describe('AC-CAN-013 만들기 단추 Enter (막대, U-01·U-101)', () => {
  // kit 화면: 배율 1, 왼쪽 위 (-200, -250), 캔버스 1000 × 700 → 화면 가운데 월드 점 (300, 100)
  it('(6) 테이블 추가 단추 Enter는 명령 하나로 화면 가운데 − (100, 40) 자리에 테이블을 만든다. 누름(click)은 테이블 도구를 켠다', () => {
    const k = kit();
    key(tool(k, 'table'), 'Enter');
    expect(callsOf(k, 'execute')).toHaveLength(1);
    const model = modelOf(k.editor);
    expect(model.tables.map((t) => t.id)).toEqual(['member', 'orders', 'table_1']);
    expect(model.tables.find((t) => t.id === 'table_1')?.position).toEqual({ x: 200, y: 60 });
    tool(k, 'table').click();
    expect(callsOf(k, 'setTool')).toEqual([{ name: 'setTool', args: ['table'] }]);
    expect(callsOf(k, 'execute')).toHaveLength(1);
  });

  it('(4) 메모 단추 Enter는 명령 하나로 중심이 화면 가운데인 기본 크기 메모를 만들고 그 메모를 고른다', () => {
    const k = kit();
    key(tool(k, 'note'), 'Enter');
    expect(callsOf(k, 'execute')).toHaveLength(1);
    const note = modelOf(k.editor).canvasObjects?.find((o) => o.kind === 'note');
    expect(note).toBeDefined();
    const box = note as { x: number; y: number; w: number; h: number; id: string };
    expect({ cx: box.x + box.w / 2, cy: box.y + box.h / 2 }).toEqual({ cx: 300, cy: 100 });
    expect({ w: box.w, h: box.h }).toEqual({ w: 200, h: 120 });
    expect(k.editor.getSelection()).toEqual([box.id]);
  });

  // design.md §7.2: 만든 물건을 고르면 "<종류>를 만들었습니다", 고른 물건을 명령 하나로 지우면 "<종류>를 지웠습니다"(문구 표)
  it('만들기·지우기 알림은 문구 표의 종류별 문장이다', async () => {
    const k = kit();
    const live = (): string | null | undefined =>
      k.part('inspector').parentElement?.querySelector('[aria-live="polite"]')?.textContent;
    key(tool(k, 'shape'), 'Enter');
    await k.frame();
    expect(live()).toBe(LABELS.objectCreatedShape);
    const id = k.editor.getSelection()[0] as string;
    k.editor.execute({ type: 'removeCanvasObject', objectId: id });
    await k.frame();
    expect(live()).toBe(LABELS.objectRemovedShape);
  });

  it('관계 잇기 단추 Enter는 관계 도구를 켜고 초점을 캔버스로 옮긴다(명령 없음)', () => {
    const k = kit();
    tool(k, 'relationship').focus();
    key(tool(k, 'relationship'), 'Enter');
    expect(callsOf(k, 'setTool')).toEqual([{ name: 'setTool', args: ['relationship'] }]);
    expect(callsOf(k, 'execute')).toHaveLength(0);
    expect(document.activeElement).toBe(k.host);
  });
});
