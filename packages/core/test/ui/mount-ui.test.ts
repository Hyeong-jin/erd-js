// @vitest-environment happy-dom
// SPEC-UI-001 M1: 내장 UI 부품 끄기·교체 계약 (REQ-UI-001, design.md §1·§2, AC-UI-001·002의 DOM 조건).
// happy-dom에는 WebGL2가 없어 createErd가 미지원 안내 경로로 에디터를 만든다. 그래도 공개 API 객체·변경 알림·캔버스 호스트는
// 같으므로 부품 자리, 탭 순서(DOM 순서), 생성 함수 인자, 해제를 여기서 본다. 포인터·선택 알림은 e2e/ui-contract.spec.ts가 본다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import {
  UI_PART_NAMES,
  erdUi,
  mountUi,
  type UiOptions,
  type UiPartFactory,
  type UiPartName,
} from '../../src/ui/index.js';

const schema: Schema = {
  version: 1,
  tables: [
    {
      id: 't1',
      physicalName: 'member',
      logicalName: '회원',
      position: { x: 0, y: 0 },
      columns: [
        { id: 't1.id', physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

const ALL_OFF: UiOptions = {
  toolbar: false,
  inspector: false,
  minimap: false,
  zoomButtons: false,
  inlineEditor: false,
  tooltip: false,
  importExportMenu: false,
  contextMenu: false,
  editTools: false,
};

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const c of cleanups.reverse()) c();
  cleanups = [];
  document.body.replaceChildren();
});

/** 에디터 루트(캔버스 호스트의 부모)와 캔버스 호스트를 만들고 엔진을 붙인다 */
function setup(options: { readOnly?: boolean } = {}): {
  root: HTMLElement;
  host: HTMLElement;
  editor: ErdEditor;
} {
  const root = document.createElement('div');
  const host = document.createElement('div');
  root.appendChild(host);
  document.body.appendChild(root);
  const editor = createErd(host, { schema, readOnly: options.readOnly === true });
  cleanups.push(() => editor.release());
  return { root, host, editor };
}

const slotNames = (root: HTMLElement): string[] =>
  [...root.querySelectorAll<HTMLElement>('[data-erd-slot]')].map((e) => e.dataset.erdSlot ?? '');

describe('부품 이름 (spec.md 용어 "UI 부품", design.md §2)', () => {
  // SPEC-CANVAS-001 design.md §13.1: 아래 편집 도구 막대 editTools를 minimap 다음, tooltip 앞에 더해 아홉이다
  it('아홉 가지이고 DOM 순서(= 탭 순서)로 적혀 있다(SPEC-REL-001 M4에서 contextMenu, SPEC-CANVAS-001 M4에서 editTools를 더함)', () => {
    expect([...UI_PART_NAMES]).toEqual([
      'toolbar',
      'importExportMenu',
      'inspector',
      'zoomButtons',
      'minimap',
      'editTools',
      'tooltip',
      'inlineEditor',
      'contextMenu',
    ]);
  });
});

describe('mountUi 기본값: 부품 모두 붙인다', () => {
  it('부품마다 자리 요소가 하나씩 생기고 그 안에 내장 부품 요소가 있다', () => {
    const { root, editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(slotNames(root)).toEqual([...UI_PART_NAMES]);
    for (const part of UI_PART_NAMES) {
      const slot = ui.slot(part);
      expect(slot, part).not.toBeNull();
      expect(slot?.querySelector(`[data-erd-part="${part}"]`), part).not.toBeNull();
    }
    expect(ui.root).toBe(root);
  });

  it('DOM 순서: 툴바·메뉴 → 캔버스 호스트 → 속성 패널 → 확대 버튼 → 미니맵 → 툴팁·인라인 편집기 층 (design.md §1)', () => {
    const { root, host, editor } = setup();
    const ui = mountUi(editor, { arrangement: 'floating' });
    cleanups.push(() => ui.destroy());
    const children = [...root.children];
    const at = (el: Element | null) => children.indexOf(el as Element);
    const hostAt = at(host);
    expect(at(ui.slot('toolbar'))).toBeLessThan(hostAt);
    expect(at(ui.slot('importExportMenu'))).toBeLessThan(hostAt);
    expect(at(ui.slot('toolbar'))).toBeLessThan(at(ui.slot('importExportMenu')));
    expect(at(ui.slot('inspector'))).toBe(hostAt + 1);
    // 확대 버튼·미니맵은 보기 카드 안(SPEC-VIEW-001 design.md §3.2·§3.10): 손잡이 막대 → 확대 버튼 → 미니맵
    const card = ui.slot('zoomButtons')?.parentElement ?? null;
    expect(card?.hasAttribute('data-erd-view-card')).toBe(true);
    expect(at(card)).toBe(hostAt + 2);
    expect([...(card?.children ?? [])]).toEqual([
      card?.querySelector('[data-erd-view-grip]'),
      ui.slot('zoomButtons'),
      ui.slot('minimap'),
    ]);
    expect(ui.slot('minimap')?.parentElement).toBe(card);
    // 툴팁·인라인 편집기는 캔버스 위에 겹치는 한 층 안에 있다
    const layer = ui.slot('tooltip')?.parentElement;
    expect(layer?.dataset.erdLayer).toBe('overlay');
    expect(ui.slot('inlineEditor')?.parentElement).toBe(layer);
    expect(ui.slot('contextMenu')?.parentElement).toBe(layer);
    // SPEC-AREA-001 design.md §4.1·§12.1: 아래 탭 띠가 카드 뒤·겹침 층 앞에 하나 더 든다(층은 hostAt + 3 → + 4)
    // SPEC-CANVAS-001 design.md §13.1: 아래 편집 도구 막대 자리가 카드 다음에 든다(띠 + 4, 층 + 5)
    expect(at(ui.slot('editTools'))).toBe(hostAt + 3);
    expect(at(root.querySelector(':scope > [data-erd-area-strip]'))).toBe(hostAt + 4);
    expect(at(layer ?? null)).toBe(hostAt + 5);
  });

  it('부품 자리는 캔버스 호스트의 자식이 아니다(캔버스 키 입력이 부품 입력칸으로 새지 않는다)', () => {
    const { host, editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(host.querySelector('[data-erd-slot]')).toBeNull();
  });

  it('오버레이 자리는 절대 위치이고 자리 자체는 포인터를 받지 않는다(캔버스 입력을 막지 않는다)', () => {
    const { root, editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    for (const part of UI_PART_NAMES) {
      const slot = ui.slot(part) as HTMLElement;
      expect(slot.style.pointerEvents, part).toBe('none');
    }
    expect(root.style.position).toBe('relative');
    // 부품 요소만 포인터를 받는 규칙은 문서에 한 번만 넣는다
    expect(document.querySelectorAll('style[data-erd-js-ui]').length).toBe(1);
    const again = setup();
    const ui2 = mountUi(again.editor);
    cleanups.push(() => ui2.destroy());
    expect(document.querySelectorAll('style[data-erd-js-ui]').length).toBe(1);
  });

  it('미니맵 자리는 aria-hidden이고 속성 패널 틀은 tabindex -1이다 (design.md §4.2·§4.4)', () => {
    const { editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(ui.slot('minimap')?.getAttribute('aria-hidden')).toBe('true');
    const inspector = ui.slot('inspector')?.querySelector<HTMLElement>('[data-erd-part]');
    expect(inspector?.tabIndex).toBe(-1);
    expect(ui.slot('toolbar')?.querySelector('[role="toolbar"]')).not.toBeNull();
  });
});

describe('끄기 (ui.<부품> = false)', () => {
  it.each(UI_PART_NAMES.map((p) => [p]))('%s만 끄면 그 자리와 내장 부품 요소가 없다', (part) => {
    const { root, editor } = setup();
    const ui = mountUi(editor, { [part]: false });
    cleanups.push(() => ui.destroy());
    expect(ui.slot(part)).toBeNull();
    expect(root.querySelector(`[data-erd-part="${part}"]`)).toBeNull();
    // 툴바를 끄면 메뉴도 함께 빠진다(아래 시험)
    const gone = part === 'toolbar' ? ['toolbar', 'importExportMenu'] : [part];
    expect(slotNames(root)).toEqual(UI_PART_NAMES.filter((p) => !gone.includes(p)));
  });

  it('툴바를 끄면 그 안의 가져오기·내보내기 메뉴도 사라진다 (design.md §2)', () => {
    const { root, editor } = setup();
    const ui = mountUi(editor, { toolbar: false });
    cleanups.push(() => ui.destroy());
    expect(ui.slot('importExportMenu')).toBeNull();
    expect(root.querySelector('[data-erd-part="importExportMenu"]')).toBeNull();
  });

  it('부품을 모두 끄면 루트에는 캔버스 호스트만 남는다 (AC-UI-001 DOM 조건)', () => {
    const { root, host, editor } = setup();
    const ui = mountUi(editor, ALL_OFF);
    cleanups.push(() => ui.destroy());
    expect([...root.children]).toEqual([host]);
    expect(root.querySelector('[data-erd-part], [data-erd-slot], [data-erd-layer]')).toBeNull();
    expect(root.querySelector('input, textarea, [role="tooltip"]')).toBeNull();
  });

  it('툴팁·인라인 편집기·캔버스 메뉴를 모두 끄면 겹침 층도 만들지 않는다', () => {
    const { root, editor } = setup();
    const ui = mountUi(editor, { tooltip: false, inlineEditor: false, contextMenu: false });
    cleanups.push(() => ui.destroy());
    expect(root.querySelector('[data-erd-layer]')).toBeNull();
  });
});

describe('교체 (ui.<부품> = 호스트 부품 생성 함수)', () => {
  it('생성 함수는 (자리 요소, 엔진 공개 API, 상태 구독 함수, 맥락)을 받고 내장 부품은 붙지 않는다 (AC-UI-002 DOM 조건)', () => {
    const { root, editor } = setup();
    const seen: Parameters<UiPartFactory>[] = [];
    const factory: UiPartFactory = (...args) => {
      seen.push(args);
      const el = document.createElement('div');
      el.className = 'host-part';
      args[0].appendChild(el);
      return () => el.remove();
    };
    const ui = mountUi(editor, { toolbar: factory, inspector: factory });
    cleanups.push(() => ui.destroy());
    expect(seen.map(([, , , ctx]) => ctx.part)).toEqual(['toolbar', 'inspector']);
    for (const [slot, api, subscribe, ctx] of seen) {
      expect(slot).toBe(ui.slot(ctx.part));
      expect(api).toBe(editor);
      expect(typeof subscribe).toBe('function');
      expect(ctx.readOnly).toBe(false);
    }
    expect(root.querySelector('[data-erd-part="toolbar"]')).toBeNull();
    expect(root.querySelector('[data-erd-part="inspector"]')).toBeNull();
    expect(root.querySelectorAll('.host-part').length).toBe(2);
    // 교체해도 같은 자리(같은 DOM 순서)에 붙는다
    expect(slotNames(root)).toEqual([...UI_PART_NAMES]);
  });

  it('호스트 부품은 내장 부품과 같은 알림을 상태 구독 함수로 받고, 해제 뒤에는 받지 않는다', () => {
    const { editor } = setup();
    const changes: string[] = [];
    let unsubscribeEarly: (() => void) | null = null;
    const early: string[] = [];
    const ui = mountUi(editor, {
      inspector: (_slot, _api, subscribe) => {
        subscribe('change', (event) => changes.push(event.cause));
        unsubscribeEarly = subscribe('change', () => early.push('x'));
        return () => {};
      },
    });
    const add = (id: string) =>
      editor.execute({
        type: 'addTable',
        table: { id, physicalName: id, columns: [], position: { x: 0, y: 0 } },
      });
    expect(add('t2').ok).toBe(true);
    expect(changes).toEqual(['command']);
    expect(early).toEqual(['x']);
    (unsubscribeEarly as unknown as () => void)();
    add('t3');
    expect(early).toEqual(['x']);
    ui.destroy();
    add('t4');
    expect(changes).toEqual(['command', 'command']);
  });

  it('읽기 전용 플래그는 createErd 옵션에서 부품 맥락으로 그대로 온다 (D2)', () => {
    const { editor } = setup({ readOnly: true });
    const flags: boolean[] = [];
    const record: UiPartFactory = (_s, _a, _sub, ctx) => {
      flags.push(ctx.readOnly);
      return () => {};
    };
    const ui = mountUi(editor, { toolbar: record, tooltip: record });
    cleanups.push(() => ui.destroy());
    expect(flags).toEqual([true, true]);
  });
});

describe('해제 (UiHandle.destroy)', () => {
  it('부품 해제 함수를 한 번씩 부르고 자리·층을 지우며 루트 위치 스타일을 되돌린다. 여러 번 불러도 된다', () => {
    const { root, host, editor } = setup();
    root.style.position = '';
    const disposed: UiPartName[] = [];
    const factory: UiPartFactory = (_s, _a, _sub, ctx) => () => disposed.push(ctx.part);
    const ui = mountUi(editor, { toolbar: factory, minimap: factory });
    ui.destroy();
    ui.destroy();
    expect(disposed.sort()).toEqual(['minimap', 'toolbar']);
    expect([...root.children]).toEqual([host]);
    expect(root.style.position).toBe('');
  });

  it('호스트가 이미 위치를 정한 루트는 건드리지 않는다', () => {
    const { root, editor } = setup();
    root.style.position = 'absolute';
    const ui = mountUi(editor);
    expect(root.style.position).toBe('absolute');
    ui.destroy();
    expect(root.style.position).toBe('absolute');
  });

  it('해제 뒤 같은 에디터에 다시 붙일 수 있다', () => {
    const { root, editor } = setup();
    mountUi(editor).destroy();
    const ui = mountUi(editor, { minimap: false });
    cleanups.push(() => ui.destroy());
    expect(slotNames(root)).toEqual(UI_PART_NAMES.filter((p) => p !== 'minimap'));
  });
});

describe('잘못된 사용', () => {
  it('이미 UI가 붙은 에디터에 또 붙이면 오류다(부품이 두 벌 생기지 않는다)', () => {
    const { editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    expect(() => mountUi(editor)).toThrow(/already/);
  });

  it('createErd로 만들지 않은 객체는 캔버스 호스트를 알 수 없어 오류다', () => {
    expect(() => mountUi({} as ErdEditor)).toThrow(/createErd/);
  });

  it('캔버스 호스트에 부모(에디터 루트)가 없으면 오류다', () => {
    const host = document.createElement('div');
    const editor = createErd(host, { schema });
    cleanups.push(() => editor.release());
    expect(() => mountUi(editor)).toThrow(/parent/);
  });

  it('생성 함수가 예외를 던지면 먼저 붙인 부품을 모두 떼고 예외를 그대로 낸다', () => {
    const { root, host, editor } = setup();
    const disposed = vi.fn();
    expect(() =>
      mountUi(editor, {
        toolbar: () => disposed,
        inspector: () => {
          throw new Error('boom');
        },
      }),
    ).toThrow('boom');
    expect(disposed).toHaveBeenCalledTimes(1);
    expect([...root.children]).toEqual([host]);
    // 실패한 붙이기는 "이미 붙음"으로 남지 않는다
    const ui = mountUi(editor, ALL_OFF);
    ui.destroy();
  });

  it('해제 중 한 부품이 예외를 던져도 나머지를 모두 정리한 뒤 첫 예외를 낸다', () => {
    const { root, host, editor } = setup();
    const later = vi.fn();
    const ui = mountUi(editor, {
      ...ALL_OFF,
      toolbar: () => () => {
        throw new Error('dispose failed');
      },
      minimap: () => later,
    });
    expect(() => ui.destroy()).toThrow('dispose failed');
    expect(later).toHaveBeenCalledTimes(1);
    expect([...root.children]).toEqual([host]);
  });
});

describe('createErd 옵션 ui (D6): @erd-js/core/ui의 erdUi(...)를 넘긴다', () => {
  it('에디터를 만든 직후 부품을 붙이고, release() 때 엔진보다 먼저 뗀다', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    const order: string[] = [];
    const editor = createErd(host, {
      schema,
      ui: erdUi({
        ...ALL_OFF,
        toolbar: (slot) => {
          order.push(`mount:${slot.isConnected}`);
          // 해제 시점에 엔진이 아직 살아 있다: 변경 알림을 받을 수 있는 공개 API가 그대로다
          return () => order.push(`dispose:${host.childElementCount > 0}`);
        },
      }),
    });
    expect(order).toEqual(['mount:true']);
    expect(slotNames(root)).toEqual(['toolbar']);
    editor.release();
    editor.release();
    expect(order).toEqual(['mount:true', 'dispose:true']);
    expect([...root.children]).toEqual([host]);
    expect(host.childElementCount).toBe(0);
  });

  it('UI 해제 함수가 예외를 던져도 release()는 예외 없이 엔진을 해제한다 (REQ-ENG-025)', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    const editor = createErd(host, {
      schema,
      ui: () => () => {
        throw new Error('detach failed');
      },
    });
    expect(host.childElementCount).toBeGreaterThan(0);
    expect(() => editor.release()).not.toThrow();
    expect(host.childElementCount).toBe(0);
  });

  it('ui 옵션을 쓴 에디터에 mountUi를 또 부르면 오류다', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    const editor = createErd(host, { schema, ui: erdUi(ALL_OFF) });
    cleanups.push(() => editor.release());
    expect(() => mountUi(editor)).toThrow(/already/);
  });

  it('ui 부착이 실패하면 엔진을 해제하고 예외를 낸다(반쯤 만든 에디터가 남지 않는다)', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    expect(() =>
      createErd(host, {
        schema,
        ui: () => {
          throw new Error('attach failed');
        },
      }),
    ).toThrow('attach failed');
    expect(host.childElementCount).toBe(0);
  });

  it('ui 옵션이 있어도 에디터 객체의 공개 메서드 이름은 그대로다(닫힌 목록 불변, AC-ENG-021)', () => {
    const { editor } = setup();
    const root = document.createElement('div');
    const host = document.createElement('div');
    root.appendChild(host);
    document.body.appendChild(root);
    const withUi = createErd(host, { schema, ui: erdUi() });
    cleanups.push(() => withUi.release());
    expect(Object.keys(withUi).sort()).toEqual(Object.keys(editor).sort());
  });
});

// SPEC-UI-002 M1(REQ-UIH-001·002·005, design.md §3.2·§5.1): 자리 인라인 꼴은 CSS 변수 + 지금 값 대체값이다
describe('자리 변수 꼴 (SPEC-UI-002 design.md §3.2)', () => {
  /** 인라인 값의 공백을 뺀 꼴(브라우저마다 var() 공백 정규화가 다르다) */
  const compact = (value: string): string => value.replace(/\s+/g, '');
  /** 띄운 배치에서는 붙박이 변수(--erd-dock-*)가 없어 그 대체값이 쓰인다 */
  const floating = (value: string): string =>
    compact(value).replace(/var\(--erd-dock-[a-z]+,([^()]+)\)/g, '$1');

  it('루트 안 자리의 위치 값은 var(--erd-ui-<부품>-<속성>, 지금 값)이고 z-index는 var(--erd-ui-z, auto)다', () => {
    const { editor } = setup();
    const ui = mountUi(editor, { arrangement: 'floating' });
    cleanups.push(() => ui.destroy());
    const expected: Readonly<Record<string, Readonly<Record<string, string>>>> = {
      toolbar: {
        top: 'var(--erd-ui-toolbar-top,8px)',
        left: 'var(--erd-ui-toolbar-left,8px)',
        right: 'var(--erd-ui-toolbar-right,324px)',
      },
      importExportMenu: {
        top: 'var(--erd-ui-menu-top,48px)',
        left: 'var(--erd-ui-menu-left,8px)',
      },
      inspector: {
        top: 'var(--erd-ui-inspector-top,8px)',
        right: 'var(--erd-ui-inspector-right,8px)',
        bottom: 'var(--erd-ui-inspector-bottom,256px)',
      },
    };
    for (const [part, props] of Object.entries(expected)) {
      const slot = ui.slot(part as UiPartName);
      expect(slot, part).not.toBeNull();
      for (const [prop, value] of Object.entries(props)) {
        expect(floating(slot?.style.getPropertyValue(prop) ?? ''), `${part} ${prop}`).toBe(value);
      }
      expect(compact(slot?.style.getPropertyValue('z-index') ?? ''), `${part} z-index`).toBe(
        'var(--erd-ui-z,auto)',
      );
      expect(slot?.style.position, part).toBe('absolute');
      expect(slot?.style.pointerEvents, part).toBe('none');
    }
    // 확대 버튼·미니맵 자리는 보기 카드 안 흐름 배치: 위치·쌓임 인라인 없이 pointer-events만(SPEC-VIEW-001 design.md §3.2·§3.10)
    for (const part of ['zoomButtons', 'minimap'] as const) {
      const slot = ui.slot(part);
      for (const prop of ['position', 'right', 'bottom', 'z-index']) {
        expect(slot?.style.getPropertyValue(prop), `${part} ${prop}`).toBe('');
      }
      expect(slot?.style.pointerEvents, part).toBe('none');
    }
    const card = ui.slot('zoomButtons')?.parentElement;
    expect(compact(card?.style.getPropertyValue('right') ?? '')).toBe(
      'var(--erd-ui-minimap-right,calc(var(--erd-dock-side,0px)+var(--erd-tools-card,0px)+8px))',
    );
    expect(compact(card?.style.getPropertyValue('bottom') ?? '')).toBe(
      'var(--erd-ui-minimap-bottom,8px)',
    );
    expect(compact(card?.style.getPropertyValue('z-index') ?? '')).toBe('var(--erd-ui-z,auto)');
    expect(card?.style.left).toBe('');
    expect(card?.style.top).toBe('');
    expect(card?.style.position).toBe('absolute');
  });

  it('미니맵을 끄면 보기 카드 자리는 확대 버튼 변수다(SPEC-VIEW-001 design.md §3.2)', () => {
    const { editor } = setup();
    const ui = mountUi(editor, { arrangement: 'floating', minimap: false });
    cleanups.push(() => ui.destroy());
    const card = ui.slot('zoomButtons')?.parentElement;
    expect(card?.hasAttribute('data-erd-view-card')).toBe(true);
    expect(compact(card?.style.getPropertyValue('right') ?? '')).toBe(
      'var(--erd-ui-zoom-right,8px)',
    );
    expect(compact(card?.style.getPropertyValue('bottom') ?? '')).toBe(
      'var(--erd-ui-zoom-bottom,var(--erd-ui-minimap-bottom,8px))',
    );
  });

  it('겹침 층은 z-index가 var(--erd-ui-z, auto)이고, 층 안 자리(툴팁·인라인 편집기·캔버스 메뉴)는 변수를 쓰지 않는다', () => {
    const { root, editor } = setup();
    const ui = mountUi(editor);
    cleanups.push(() => ui.destroy());
    const layer = root.querySelector<HTMLElement>('[data-erd-layer="overlay"]');
    expect(compact(layer?.style.getPropertyValue('z-index') ?? '')).toBe('var(--erd-ui-z,auto)');
    for (const part of ['tooltip', 'inlineEditor', 'contextMenu'] as const) {
      const slot = ui.slot(part);
      expect(slot?.style.cssText ?? '', part).not.toContain('var(');
      expect(slot?.style.left, part).toMatch(/^0(px)?$/);
      expect(slot?.style.top, part).toMatch(/^0(px)?$/);
    }
  });

  it('해제하면 layout으로 적은 루트 변수를 mount 전 값으로 되돌린다(루트 position 되돌리기와 같은 자리)', () => {
    const { root, editor } = setup();
    root.style.position = '';
    root.style.setProperty('--erd-ui-inspector-width', '300px');
    const ui = mountUi(editor, { layout: { inspectorWidth: 200, minimapWidth: 150 } });
    expect(root.style.getPropertyValue('--erd-ui-inspector-width').trim()).toBe('200px');
    expect(root.style.getPropertyValue('--erd-ui-minimap-width').trim()).toBe('150px');
    ui.destroy();
    expect(root.style.getPropertyValue('--erd-ui-inspector-width').trim()).toBe('300px');
    expect(root.style.getPropertyValue('--erd-ui-minimap-width')).toBe('');
    expect(root.style.position).toBe('');
  });
});
