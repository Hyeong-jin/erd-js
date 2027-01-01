// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_STATE, type AiModelOption, type AiState, type AiTurn } from '../src/types.ts';
import { AI_LABELS, createAiPanel, tokensText } from '../src/ui/index.ts';

/** 시험에서 있어야 하는 값 */
const must = <T>(value: T | null | undefined): T => {
  if (value === null || value === undefined) throw new Error('missing value');
  return value;
};

const turn = (part: Partial<AiTurn>): AiTurn => ({
  id: 1,
  request: '도서관',
  targets: [],
  status: 'done',
  changes: [],
  ...part,
});
const state = (part: Partial<AiState> = {}): AiState => ({ ...EMPTY_STATE, ...part });

const option = (id: string, part: Partial<AiModelOption> = {}): AiModelOption => ({
  id,
  name: id,
  efforts: ['low', 'high', 'odd'],
  contexts: [200_000, 936_000],
  effort: null,
  context: null,
  ...part,
});

function setup() {
  document.body.replaceChildren();
  const onAction = vi.fn();
  const onReveal = vi.fn(() => true);
  const onClose = vi.fn();
  const clearSelection = vi.fn();
  const selection = ['t1'];
  const panel = createAiPanel(document.body, {
    onAction,
    onReveal,
    onClose,
    clearSelection,
    selection: () => selection,
  });
  const box = must(document.querySelector<HTMLElement>('[data-erd-ai]'));
  const picker = must(document.querySelector<HTMLDialogElement>('[data-erd-ai-picker]'));
  const input = must(box.querySelector('textarea'));
  const click = (text: string): void => {
    const found = [...document.querySelectorAll('button')].find(
      (b) => b.textContent === text || b.getAttribute('aria-label') === text,
    );
    if (!found) throw new Error(`no button ${text}`);
    found.click();
  };
  const key = (init: KeyboardEventInit): boolean =>
    input.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  return { panel, box, picker, input, click, key, onAction, onReveal, onClose, clearSelection };
}
let s: ReturnType<typeof setup>;
beforeEach(() => {
  s = setup();
});

describe('AI command window', () => {
  it('opens with the focus in the input, toggles closed and gives the focus back', () => {
    expect(s.box.hidden).toBe(true);
    s.panel.selectionChanged();
    expect(s.onAction).not.toHaveBeenCalled();
    s.panel.toggle();
    expect(s.panel.isOpen).toBe(true);
    expect(document.activeElement).toBe(s.input);
    expect(s.onAction).toHaveBeenCalledWith({ action: 'select', selection: ['t1'] });
    s.input.blur();
    s.panel.toggle();
    expect(s.panel.isOpen).toBe(true);
    s.panel.toggle();
    expect(s.panel.isOpen).toBe(false);
    expect(s.onClose).toHaveBeenCalledTimes(1);
    s.panel.close();
    expect(s.onClose).toHaveBeenCalledTimes(1);
  });

  it('sends on Enter with the selection, but not on Shift+Enter, while composing or empty', () => {
    s.panel.open();
    s.onAction.mockClear();
    s.key({ key: 'Enter' });
    s.input.value = ' 도서관 ';
    s.key({ key: 'Enter', shiftKey: true });
    s.key({ key: 'Enter', isComposing: true });
    expect(s.onAction).not.toHaveBeenCalled();
    s.key({ key: 'Enter' });
    expect(s.onAction).toHaveBeenCalledWith({
      action: 'ask',
      request: '도서관',
      selection: ['t1'],
    });
    expect(s.input.value).toBe('');
  });

  it('keeps typing keys inside and lets other shortcuts through', () => {
    s.panel.open();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    s.key({ key: 'r' });
    s.key({ key: 'z', metaKey: true });
    s.key({ key: 'Escape' });
    expect(outside).not.toHaveBeenCalled();
    expect(s.panel.isOpen).toBe(false);
    s.key({ key: 's', metaKey: true });
    expect(outside).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outside);
  });

  it('shows progress, blocks a second request and offers to stop', () => {
    s.panel.setState(
      state({ turns: [turn({ status: 'thinking', targets: ['회원 (member)'] })], model: 'M' }),
    );
    expect(s.box.textContent).toContain(AI_LABELS.thinking);
    expect(s.box.textContent).toContain('대상: 회원 (member)');
    s.input.value = 'x';
    s.key({ key: 'Enter' });
    expect(s.onAction).not.toHaveBeenCalled();
    s.click(AI_LABELS.stop);
    expect(s.onAction).toHaveBeenCalledWith({ action: 'stop' });
    s.panel.setState(state({ turns: [turn({ status: 'drawing' })] }));
    expect(s.box.textContent).toContain(AI_LABELS.drawing);
    s.panel.setState(state({ turns: [turn({ status: 'stopped' })] }));
    expect(s.box.textContent).toContain(AI_LABELS.stopped);
  });

  it('lists deletions first, reveals an element and undoes only the last result', () => {
    const changes = [
      ...Array.from({ length: 10 }, (_, i) => ({
        kind: 'added' as const,
        label: `표${i}`,
        id: `t${i}`,
      })),
      { kind: 'removed' as const, label: '옛 표' },
    ];
    s.panel.setState(
      state({
        turns: [turn({ answer: '첫째' }), turn({ id: 2, answer: '그렸어요.', changes })],
        canUndo: true,
      }),
    );
    const rows = [...s.box.querySelectorAll<HTMLElement>('[data-erd-ai-change]')];
    expect(rows.map((r) => r.dataset.erdAiChange)).toEqual(['removed', 'added']);
    expect(rows[1]?.textContent).toContain('외 2개');
    s.click('표3');
    expect(s.box.textContent).not.toContain('토큰');
    const tokens = { sent: 3_240, received: 812 };
    s.panel.setState(state({ turns: [turn({ tokens })] }));
    expect(s.box.textContent).toContain('토큰 약 3.2K 보냄 · 812 받음');
    s.panel.setState(state({ turns: [turn({ changes })], canUndo: true }));
    expect(s.onReveal).toHaveBeenCalledWith('t3');
    expect(
      [...s.box.querySelectorAll('button')].filter((b) => b.textContent === AI_LABELS.undo),
    ).toHaveLength(1);
    s.click(AI_LABELS.undo);
    expect(s.onAction).toHaveBeenCalledWith({ action: 'undo' });
  });

  it('asks with buttons and moves the focus back to the input after an answer', () => {
    s.panel.open();
    s.panel.setState(
      state({
        turns: [turn({ status: 'asking', question: { text: '어느 쪽?', choices: ['가', '나'] } })],
      }),
    );
    const choice = must([...s.box.querySelectorAll('button')].find((b) => b.textContent === '나'));
    choice.focus();
    choice.click();
    expect(s.onAction).toHaveBeenCalledWith({ action: 'answer', text: '나' });
    s.panel.setState(state({ turns: [turn({ status: 'thinking' })] }));
    expect(document.activeElement).toBe(s.input);
  });

  it('picks a model, its effort and its context size', () => {
    s.panel.open();
    const models = [option('A', { effort: 'high', context: 936_000 }), option('B')];
    s.panel.setState(state({ model: 'A', models }));
    s.onAction.mockClear();
    s.click('A · 높음 · 1M');
    const { picker } = s;
    const checked = (): string[] =>
      [...picker.querySelectorAll('[aria-checked="true"]')].map((b) => must(b.textContent));
    expect(checked()).toEqual(['A높음 · 1M', '높음', '1M']);
    expect(document.activeElement?.textContent).toBe('A높음 · 1M');
    expect(picker.textContent).toContain('odd');
    s.click('낮음');
    expect(s.onAction).toHaveBeenLastCalledWith({
      action: 'setModel',
      id: 'A',
      effort: 'low',
      context: 936_000,
    });
    s.click('200K');
    expect(s.onAction).toHaveBeenLastCalledWith({
      action: 'setModel',
      id: 'A',
      effort: 'high',
      context: 200_000,
    });
    const other = must([...picker.querySelectorAll('button')].find((b) => b.textContent === 'B'));
    other.focus();
    other.click();
    expect(s.onAction).toHaveBeenLastCalledWith({
      action: 'setModel',
      id: 'B',
      effort: null,
      context: null,
    });
    // 대화는 뒤에 그대로 보인다
    expect(must(s.box.querySelector<HTMLElement>('[data-erd-ai-log]')).hidden).toBe(false);
    // 다시 그려도 초점은 고른 줄에 남는다
    s.panel.setState(state({ model: 'B', models }));
    expect(document.activeElement?.textContent).toBe('B');
    expect(checked()).toEqual(['B', AI_LABELS.defaultValue, AI_LABELS.defaultValue]);
    // Esc는 대화상자만 닫는다
    const escape = { key: 'Escape', bubbles: true };
    must(document.activeElement).dispatchEvent(new KeyboardEvent('keydown', escape));
    expect([picker.open, s.panel.isOpen]).toEqual([false, true]);
    expect(document.activeElement).toBe(s.input);
    s.key(escape);
    expect(s.panel.isOpen).toBe(false);
  });

  it('lets only the conversation shrink when the window is full, never the input', () => {
    s.panel.open();
    const rigid = [...s.box.children].filter((x) => getComputedStyle(x).flexShrink === '0');
    expect(rigid.some((x) => x.contains(s.input))).toBe(true);
    const rest = [...s.box.children].filter((x) => !rigid.includes(x));
    expect(rest.map((x) => x.getAttribute('role'))).toEqual(['group', 'log']);
  });

  it('keeps the same buttons while nothing changed, so that a press is not lost', () => {
    const models = (): AiState => state({ models: [option('A')] });
    s.panel.setState(models());
    s.panel.open();
    s.click(AI_LABELS.noModel);
    const pressed = must(s.picker.querySelector('[data-erd-ai-models] button'));
    s.panel.setState(models());
    expect(pressed.isConnected).toBe(true);
    s.panel.setState({ ...models(), model: 'A' });
    expect(pressed.isConnected).toBe(false);
  });

  it('asks for a model before the first request and keeps what was written', () => {
    s.panel.open();
    const auto = option('자동', { efforts: [], contexts: [131_000] });
    s.panel.setState(state({ models: [auto] }));
    s.input.value = '도서관';
    s.key({ key: 'Enter' });
    const { picker } = s;
    expect(picker.textContent).toContain(AI_LABELS.pickFirst);
    expect(s.input.value).toBe('도서관');
    s.panel.setState(state({ model: '자동', models: [auto] }));
    expect(picker.textContent).toContain(`${AI_LABELS.context}: 131K`);
    expect(picker.textContent).not.toContain(AI_LABELS.effort);
    s.click(AI_LABELS.done);
    expect([picker.open, document.activeElement === s.input]).toEqual([false, true]);
    s.key({ key: 'Enter' });
    expect(s.onAction).toHaveBeenLastCalledWith(expect.objectContaining({ action: 'ask' }));
  });

  it('closes the model settings with the shortcut, the backdrop or a browser cancel', () => {
    s.panel.open();
    const outside = vi.fn();
    window.addEventListener('keydown', outside);
    const at = (clientX: number): boolean =>
      s.picker.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX }));
    const closers = [
      () => s.panel.toggle(),
      () => at(900),
      () => s.picker.dispatchEvent(new Event('cancel', { cancelable: true })),
      () => s.panel.setState(state({ turns: [turn({ status: 'thinking' })] })),
    ];
    for (const close of closers) {
      s.click(AI_LABELS.noModel);
      expect(s.picker.open).toBe(true);
      at(0);
      s.picker.dispatchEvent(new KeyboardEvent('keydown', { key: 'r', bubbles: true }));
      expect(s.picker.open).toBe(true);
      close();
      expect([s.picker.open, s.panel.isOpen]).toEqual([false, true]);
      expect(document.activeElement).toBe(s.input);
    }
    expect(outside).not.toHaveBeenCalled();
    window.removeEventListener('keydown', outside);
  });

  it('says so when there is no model and closes the choice while working', () => {
    s.panel.open();
    s.click(AI_LABELS.noModel);
    const { picker } = s;
    expect(picker.textContent).toContain(AI_LABELS.noModels);
    s.panel.setState(state({ turns: [turn({ status: 'thinking' })] }));
    expect(picker.open).toBe(false);
    expect([200_000, 131_000, 936_000, 1_050_000, 2_000_000].map(tokensText)).toEqual([
      '200K',
      '131K',
      '1M',
      '1M',
      '2M',
    ]);
  });

  it('shows the failure reason, the target chips, the model and a new conversation', () => {
    s.panel.setState(
      state({
        model: 'GPT',
        models: [option('GPT')],
        selected: Array.from({ length: 9 }, (_, i) => `표${i}`),
        turns: [turn({ status: 'failed', answer: '한도 초과' })],
      }),
    );
    const failed = must(s.box.querySelector('[data-erd-ai-failed]')).textContent;
    expect(failed).toBe(
      [AI_LABELS.failed, '한도 초과', AI_LABELS.retry, AI_LABELS.changeModel].join(''),
    );
    expect(s.box.querySelectorAll('[data-erd-ai-chip]')).toHaveLength(3);
    s.click(AI_LABELS.retry);
    expect(s.onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ action: 'ask', request: '도서관' }),
    );
    s.onAction.mockClear();
    s.box.querySelector<HTMLElement>(`[aria-label="${AI_LABELS.clearTarget}"]`)?.click();
    expect(s.clearSelection).toHaveBeenCalled();
    s.click('GPT');
    s.click(AI_LABELS.reset);
    expect(s.onAction.mock.calls.map((call) => (call[0] as { action: string }).action)).toEqual([
      'models',
      'reset',
    ]);
    s.panel.setTheme('dark');
    expect([s.box, s.picker].map((x) => x.dataset.erdTheme)).toEqual(['dark', 'dark']);
    s.panel.destroy();
    expect(document.querySelector('[data-erd-ai],[data-erd-ai-picker]')).toBeNull();
  });
});

describe('history, typed answers and services', () => {
  const past = (id: string, title: string) => ({ id, title, updated: 0, requests: 2 });
  const list = (): HTMLElement => must(s.box.querySelector<HTMLElement>('[data-erd-ai-history]'));
  const open = (): HTMLElement[] => [...list().querySelectorAll<HTMLElement>('[data-erd-ai-open]')];
  const shown = (part: Partial<AiState> = {}): AiState =>
    state({
      turns: [turn({})],
      conversation: 'a',
      history: [past('a', '도서관'), past('b', '쇼핑몰')],
      ...part,
    });

  it('lists the conversations, opens one and gives the focus back', () => {
    s.panel.open();
    s.panel.setState(shown());
    s.click(AI_LABELS.history);
    expect(open().map((b) => b.getAttribute('aria-current'))).toEqual(['true', null]);
    expect(open()[1]?.textContent).toContain('쇼핑몰');
    expect(open()[1]?.textContent).toContain('요청 2개');
    expect(document.activeElement).toBe(open()[0]);
    open()[1]?.click();
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'open', id: 'b' });
    expect(list().hidden).toBe(true);
    expect(document.activeElement).toBe(s.input);
  });

  it('deletes one and keeps the focus in the list, and Esc closes the list first', () => {
    s.panel.open();
    s.panel.setState(shown());
    s.click(AI_LABELS.history);
    const forget = must(list().querySelector<HTMLElement>(`[title="${AI_LABELS.forget}"]`));
    forget.focus();
    forget.click();
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'forget', id: 'a' });
    s.panel.setState(shown({ turns: [], conversation: 'new', history: [past('b', '쇼핑몰')] }));
    expect(list().contains(document.activeElement)).toBe(true);
    s.panel.setState(shown({ turns: [], conversation: 'new', history: [] }));
    expect(list().textContent).toBe(AI_LABELS.noHistory);
    s.key({ key: 'Escape' });
    expect(list().hidden).toBe(true);
    expect(s.panel.isOpen).toBe(true);
  });

  it('does not leave the conversation while a request runs', () => {
    s.panel.open();
    s.panel.setState(shown());
    s.click(AI_LABELS.history);
    s.panel.setState(shown({ turns: [turn({ status: 'thinking' })] }));
    expect(list().hidden).toBe(true);
    const named = (text: string) =>
      must([...s.box.querySelectorAll('button')].find((b) => b.textContent === text));
    expect(named(AI_LABELS.history).disabled).toBe(true);
    expect(named(AI_LABELS.reset).disabled).toBe(true);
  });

  it('takes a typed answer to a question and can still stop', () => {
    s.panel.open();
    s.panel.setState(
      shown({
        turns: [turn({ status: 'asking', question: { text: '예약도?', choices: ['네'] } })],
      }),
    );
    expect(s.input.placeholder).toBe(AI_LABELS.answerHint);
    s.input.value = '전화로만';
    s.key({ key: 'Enter' });
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'answer', text: '전화로만' });
    expect(s.input.value).toBe('');
    s.click(AI_LABELS.stop);
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'stop' });
    s.panel.setState(
      shown({ turns: [turn({ asked: [{ question: '예약도?', answer: '전화로만' }] })] }),
    );
    expect(s.box.textContent).toContain('예약도? → 전화로만');
  });

  it('says so when a named element is gone', () => {
    s.onReveal.mockReturnValue(false);
    s.panel.open();
    s.panel.setState(
      shown({ turns: [turn({ changes: [{ kind: 'added', label: '회원', id: 'm' }] })] }),
    );
    s.click('회원');
    const name = must(s.box.querySelector<HTMLButtonElement>('[data-erd-ai-name]'));
    expect([name.disabled, name.title]).toEqual([true, AI_LABELS.missing]);
    expect(document.activeElement).toBe(s.input);
  });

  it('connects and disconnects a service, also when there is no model yet', () => {
    const openai = (connected: boolean) => [
      { id: 'openai', name: 'OpenAI', connected, kind: 'key' as const },
    ];
    s.panel.open();
    s.panel.setState(state({ connections: openai(false) }));
    s.click(AI_LABELS.noModel);
    s.click('OpenAI API 키 연결');
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'connect', id: 'openai' });
    s.panel.setState(
      state({
        model: 'm',
        models: [option('m', { effortsExact: true })],
        connections: openai(true),
      }),
    );
    expect(s.picker.textContent).not.toContain(AI_LABELS.settingsHint);
    s.click('OpenAI API 키 지우기');
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'disconnect', id: 'openai' });
    // 로그인하는 서비스는 단추 문구가 다르다
    const chat = { id: 'chat', name: 'Chat', kind: 'login' as const };
    s.panel.setState(state({ connections: [{ ...chat, connected: false }] }));
    s.click('Chat 로그인');
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'connect', id: 'chat' });
    s.panel.setState(state({ connections: [{ ...chat, connected: true }] }));
    s.click('Chat 로그아웃');
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'disconnect', id: 'chat' });
  });

  it('uses the button text and the notice a service gives, and opens only web links', () => {
    s.panel.open();
    const chat = { id: 'chat', name: 'Chat', connected: false, kind: 'login' as const };
    s.panel.setState(state({ connections: [{ ...chat, label: 'Chat으로 계속하기' }] }));
    s.click(AI_LABELS.noModel);
    s.click('Chat으로 계속하기');
    expect(s.onAction).toHaveBeenLastCalledWith({ action: 'connect', id: 'chat' });
    const box = must(s.box.querySelector<HTMLElement>('[data-erd-ai-notice]'));
    expect(box.hidden).toBe(true);
    const show = (url: string): void =>
      s.panel.setState(
        state({
          model: 'm',
          models: [option('m', { notice: { text: '요금제로 쓰는 중', link: '사용량', url } })],
        }),
      );
    show('https://example.com/usage');
    expect([box.hidden, box.textContent]).toEqual([false, '요금제로 쓰는 중사용량']);
    const link = must(box.querySelector('a'));
    expect(link.href).toBe('https://example.com/usage');
    show('https://example.com/usage');
    expect(box.querySelector('a')).toBe(link);
    show('javascript:alert(1)');
    expect(box.hidden).toBe(true);
  });
});

describe('answers in Markdown', () => {
  /** 요소만 남긴 모양 */
  const html = (answer: string): string => {
    s.panel.setState(state({ turns: [turn({ answer })] }));
    return must(s.box.querySelector('[data-erd-ai-answer]')).innerHTML.replace(
      / data-erd-ai-table=""/g,
      '',
    );
  };

  it('draws paragraphs, bold next to Korean particles, names, lists and headings', () => {
    expect(html('**일부는 과했습니다.** 지금\n**18~19개(권장)**로 충분해요.')).toBe(
      '<p><strong>일부는 과했습니다.</strong> 지금\n<strong>18~19개(권장)</strong>로 충분해요.</p>',
    );
    expect(
      html('### 정리\n`order_item`과 order_status_history, 3*4*5\n- 하나\n  - 안쪽\n- 둘'),
    ).toBe(
      '<h4>정리</h4><p><code>order_<wbr>item</code>과 order_status_history, 3*4*5</p>' +
        '<ul><li><p>하나</p><ul><li><p>안쪽</p></li></ul></li><li><p>둘</p></li></ul>',
    );
    expect(html('1. 가\n\n2. 나\n   이어서\n\n끝')).toBe(
      '<ol><li><p>가</p></li><li><p>나\n이어서</p></li></ol><p>끝</p>',
    );
  });

  it('draws tables, also right after a line of text and with | inside code', () => {
    expect(
      html('판단이에요.\n| 테이블 | 판단 |\n|---|:---:|\n| `a|b` | **유지** |\n| refund |\n\n끝'),
    ).toBe(
      '<p>판단이에요.</p><div><table><thead><tr><th>테이블</th><th>판단</th></tr></thead><tbody>' +
        '<tr><td><code>a|b</code></td><td><strong>유지</strong></td></tr>' +
        '<tr><td>refund</td><td></td></tr></tbody></table></div><p>끝</p>',
    );
  });

  it('never makes live HTML, links or images from the answer, and survives broken marks', () => {
    expect(html('<img src=x onerror=alert(1)> [여기](https://a.test/?q=1) ![그림](b.png)')).toBe(
      '<p>&lt;img src=x onerror=alert(1)&gt; 여기 (https://a.test/?q=1) 그림</p>',
    );
    expect(html('```sql\nselect * from a\n\n**x**')).toBe(
      '<pre><code>select * from a\n\n**x**</code></pre>',
    );
    expect(html('**닫지 않음 | 그리고 `코드')).toBe('<p>**닫지 않음 | 그리고 `코드</p>');
    expect(html(`${'- '.repeat(5000)}끝`)).toContain('끝');
  });
});
