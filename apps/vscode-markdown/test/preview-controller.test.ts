// 미리보기 갱신 처리 제어기 시험 (SPEC-MDVIEW-001 AC-MDV-019 (2)~(4), AC-MDV-018 시작 시점, design.md §7.3·§7.4).
// 가짜 renderErdBlocks가 손잡이 생성·해제·activate 호출과 그 인자를 기록한다. "문서"는 시험이 바꾸는 원문 배열이다.
import { describe, expect, it, vi } from 'vitest';
import type { EngineTheme } from '@erd-js/vscode-common/theme';
import {
  createPreviewController,
  whenContentReady,
  type PreviewHandle,
} from '../src/logic/preview-controller.ts';

interface View {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}
interface FakeBlock {
  readonly index: number;
  readonly text: string;
  view: View;
}

const A = 'erd 1\ntable a {\n}\n';
const B = 'erd 1\ntable b {\n}\n';
const C = 'erd 1\ntable c {\n}\n';

/** 가짜 렌더 함수와 기록 */
function fakePreview(initial: readonly string[]) {
  const log: string[] = [];
  const handles: FakeHandle[] = [];
  let texts = [...initial];
  let theme: EngineTheme = 'light';
  /** 참이면 새 손잡이의 activate가 false를 돌려준다(미지원 블록 흉내) */
  let refuse = false;
  /**
   * 참이면 크게 보기를 열 때 패키지 keepViewport처럼 그 순간의 화면 위치를 적어 두고, settle()(크기 알림 전달)에서 그 값을 다시 넣는다.
   * 열고 난 뒤 같은 작업에서 setViewport를 불러도 크기 알림이 덮어쓴다(sync-audit F1)
   */
  let keepOnExpand = false;

  class FakeHandle implements PreviewHandle<FakeBlock, View> {
    readonly id = handles.length + 1;
    readonly blocks: FakeBlock[];
    released = false;
    active: FakeBlock | null = null;
    expanded = false;
    readonly activations: { block: number; options: unknown }[] = [];
    constructor(
      sources: readonly string[],
      readonly theme: EngineTheme,
    ) {
      this.blocks = sources.map((text, index) => ({ index, text, view: { x: 0, y: 0, zoom: 1 } }));
    }
    activeBlock = () => (this.released ? null : this.active);
    isExpanded = () => this.expanded;
    editorOf = (block: FakeBlock) =>
      block === this.active
        ? {
            getViewport: () => block.view,
            setViewport: (v: View) => {
              log.push(`h${this.id}:setViewport(${v.x},${v.y},${v.zoom})`);
              block.view = v;
            },
          }
        : null;
    activate = (block: FakeBlock, options: { expanded?: boolean; focus?: boolean } = {}) => {
      log.push(`h${this.id}:activate(${block.index})`);
      this.activations.push({ block: block.index, options });
      if (refuse) return false;
      if (keepOnExpand && options.expanded === true && !this.expanded) {
        this.pending = { block, saved: block.view };
      }
      this.active = block;
      this.expanded = options.expanded === true;
      return true;
    };
    /** 크게 보기를 열 때 적어 둔 화면 위치(keepOnExpand) */
    pending: { block: FakeBlock; saved: View } | null = null;
    /** 크기 알림 전달: 적어 둔 화면 위치를 다시 넣는다 */
    settle = () => {
      if (this.pending) this.pending.block.view = this.pending.saved;
      this.pending = null;
    };
    release = () => {
      log.push(`h${this.id}:release`);
      this.released = true;
    };
  }

  const render = vi.fn((t: EngineTheme) => {
    const handle = new FakeHandle(texts, t);
    handles.push(handle);
    log.push(`render h${handle.id} ${t}`);
    return handle;
  });
  const controller = createPreviewController<FakeBlock, View>({
    render,
    textOf: (block) => block.text,
    theme: () => theme,
  });
  return {
    controller,
    render,
    log,
    handles,
    live: () => handles.filter((h) => !h.released).length,
    setTexts: (next: readonly string[]) => {
      texts = [...next];
    },
    setTheme: (next: EngineTheme) => {
      theme = next;
    },
    setRefuse: (next: boolean) => {
      refuse = next;
    },
    setKeepOnExpand: (next: boolean) => {
      keepOnExpand = next;
    },
    last: () => handles[handles.length - 1] as FakeHandle,
  };
}

describe('preview refresh (AC-MDV-019, design.md §7.4)', () => {
  it('(2) releases the old handle before rendering, then restores the same key expanded at the same viewport without moving focus', () => {
    const p = fakePreview([A, B, A]);
    p.controller.refresh();
    const first = p.last();
    first.activate(first.blocks[2] as FakeBlock, { expanded: true });
    (first.blocks[2] as FakeBlock).view = { x: 40, y: 30, zoom: 1.5 };
    p.log.length = 0;

    p.setTexts([B, A, A]);
    p.controller.refresh();
    const second = p.last();
    expect(p.log.indexOf('h1:release')).toBeGreaterThanOrEqual(0);
    expect(p.log.indexOf('h1:release')).toBeLessThan(p.log.indexOf('render h2 light'));
    // 줄 안 활성화 → 화면 위치 → 크게 보기 순서(sync-audit F1). 크게 보기를 여는 activate가 expanded: true, focus: false를 가진다
    expect(second.activations).toEqual([
      { block: 2, options: { expanded: false, focus: false } },
      { block: 2, options: { expanded: true, focus: false } },
    ]);
    expect(p.log.indexOf('h2:setViewport(40,30,1.5)')).toBeLessThan(
      p.log.lastIndexOf('h2:activate(2)'),
    );
    expect(second.active?.view).toEqual({ x: 40, y: 30, zoom: 1.5 });
    expect(p.log).toContain('h2:setViewport(40,30,1.5)');
  });

  it('(2) an expanded restore keeps the viewport after the expand resize settles (sync-audit F1)', () => {
    const p = fakePreview([A, B, A]);
    p.controller.refresh();
    const first = p.last();
    first.activate(first.blocks[2] as FakeBlock, { expanded: true });
    (first.blocks[2] as FakeBlock).view = { x: 40, y: 30, zoom: 1.5 };
    // 새 손잡이는 크게 보기를 열 때 그 순간의 화면 위치를 적어 두고 크기 알림에서 다시 넣는다(패키지 keepViewport)
    p.setKeepOnExpand(true);

    p.setTexts([B, A, A]);
    p.controller.refresh();
    const second = p.last();
    second.settle();
    expect(second.isExpanded()).toBe(true);
    expect(second.active).toBe(second.blocks[2]);
    expect(second.active?.view).toEqual({ x: 40, y: 30, zoom: 1.5 });
    // 어느 activate도 초점을 옮기지 않는다
    expect(
      second.activations.every((a) => (a.options as { focus?: boolean }).focus === false),
    ).toBe(true);
  });

  it('(3) does not activate anything when the active block source changed (its key is gone)', () => {
    const p = fakePreview([B, A, A]);
    p.controller.refresh();
    const first = p.last();
    first.activate(first.blocks[2] as FakeBlock);
    p.setTexts([B, A, C]);
    p.controller.refresh();
    expect(p.last().activations).toEqual([]);
  });

  it('(4) twenty refreshes in a row release twenty handles and never keep more than one unreleased handle', () => {
    const p = fakePreview([A, B]);
    p.controller.refresh();
    const first = p.last();
    first.activate(first.blocks[0] as FakeBlock);
    let maxLive = p.live();
    for (let i = 0; i < 20; i++) {
      p.controller.refresh();
      maxLive = Math.max(maxLive, p.live());
    }
    expect(p.log.filter((l) => l.endsWith(':release'))).toHaveLength(20);
    expect(maxLive).toBe(1);
    expect(p.last().activations).toEqual([
      { block: 0, options: { expanded: false, focus: false } },
    ]);
  });

  it('restores without a viewport when the old block had no editor, and skips the viewport when activate fails', () => {
    const p = fakePreview([A]);
    p.controller.refresh();
    const first = p.last();
    first.activate(first.blocks[0] as FakeBlock);
    first.editorOf = () => null;
    p.controller.refresh();
    expect(p.last().activations).toHaveLength(1);
    expect(p.log.some((l) => l.includes('setViewport'))).toBe(false);

    const second = p.last();
    (second.blocks[0] as FakeBlock).view = { x: 5, y: 6, zoom: 2 };
    p.setRefuse(true);
    p.controller.refresh();
    expect(p.last().activations).toHaveLength(1);
    expect(p.log.some((l) => l.includes('setViewport'))).toBe(false);
  });

  it('renders nothing extra before the first refresh and tolerates a first refresh without a previous handle', () => {
    const p = fakePreview([]);
    expect(p.render).not.toHaveBeenCalled();
    p.controller.refresh();
    expect(p.render).toHaveBeenCalledTimes(1);
    expect(p.log).toEqual(['render h1 light']);
  });

  it('re-renders on a theme change only when the engine theme differs, keeping the active block', () => {
    const p = fakePreview([A]);
    p.controller.refresh();
    p.controller.themeChanged();
    expect(p.render).toHaveBeenCalledTimes(1);
    const first = p.last();
    first.activate(first.blocks[0] as FakeBlock);
    p.setTheme('dark');
    p.controller.themeChanged();
    expect(p.render).toHaveBeenCalledTimes(2);
    expect(p.render).toHaveBeenLastCalledWith('dark');
    expect(first.released).toBe(true);
    expect(p.last().activations).toEqual([
      { block: 0, options: { expanded: false, focus: false } },
    ]);
  });
});

/** 가짜 문서(readyState와 DOMContentLoaded만) */
function fakeDocument(readyState: DocumentReadyState) {
  const listeners: (() => void)[] = [];
  return {
    readyState,
    addEventListener: vi.fn((type: string, listener: () => void) => {
      if (type === 'DOMContentLoaded') listeners.push(listener);
    }),
    fire: () => {
      for (const l of listeners.splice(0)) l();
    },
  };
}

describe('whenContentReady — preview start timing (AC-MDV-018, design.md §7.3)', () => {
  it('waits for DOMContentLoaded and then the next task when the document is still loading', () => {
    const doc = fakeDocument('loading');
    const start = vi.fn();
    const tasks: (() => void)[] = [];
    whenContentReady(doc, start, (task) => tasks.push(task));
    expect(start).not.toHaveBeenCalled();
    expect(doc.addEventListener).toHaveBeenCalledWith('DOMContentLoaded', expect.any(Function), {
      once: true,
    });
    doc.fire();
    expect(start).not.toHaveBeenCalled();
    expect(tasks).toHaveLength(1);
    tasks[0]?.();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('starts at once when the document has already loaded', () => {
    for (const state of ['complete', 'interactive'] as const) {
      const doc = fakeDocument(state);
      const start = vi.fn();
      whenContentReady(doc, start, () => {
        throw new Error('no deferral expected');
      });
      expect(start).toHaveBeenCalledTimes(1);
      expect(doc.addEventListener).not.toHaveBeenCalled();
    }
  });

  it('defers with setTimeout 0 by default', () => {
    vi.useFakeTimers();
    try {
      const doc = fakeDocument('loading');
      const start = vi.fn();
      whenContentReady(doc, start);
      doc.fire();
      expect(start).not.toHaveBeenCalled();
      vi.advanceTimersByTime(0);
      expect(start).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
