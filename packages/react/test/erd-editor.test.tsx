// @vitest-environment happy-dom
// SPEC-UI-001 M5 — ErdEditor 클라이언트 동작(REQ-UI-013, AC-UI-013, design.md §5).
// happy-dom에는 WebGL2가 없어 createErd가 미지원 안내 경로로 실제 에디터 객체를 만든다(core test/ui/mount-ui.test.ts와 같음).
// 모델·변경 알림·외부 교체·실행 취소는 그 객체로 그대로 본다. 실제 WebGL 컨텍스트 수와 내장 UI 동작은 e2e/react.spec.ts가 본다.
// 같은 파일을 React 19(vitest.config.ts)와 React 18(vitest.react18.config.ts)로 두 번 돌린다.
import {
  StrictMode,
  act,
  createElement,
  createRef,
  version as reactVersion,
  type ReactElement,
  type Ref,
} from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangeEvent, CreateErdOptions, ErdEditor as Editor } from '@erd-js/core';
import { ErdEditor, type ErdEditorProps } from '../src/index.js';
import { makeSchema, memberNameType } from './fixtures.js';

// createErd를 감싸 만든 에디터와 해제를 센다(살아 있는 엔진 = 만들고 아직 해제하지 않은 에디터)
const track = vi.hoisted(() => ({
  live: new Set<unknown>(),
  calls: [] as { container: HTMLElement; options: unknown; editor: unknown }[],
}));

vi.mock('@erd-js/core', async (importOriginal) => {
  const core = await importOriginal<typeof import('@erd-js/core')>();
  return {
    ...core,
    createErd: (container: HTMLElement, options?: CreateErdOptions) => {
      const editor = core.createErd(container, options);
      track.calls.push({ container, options, editor });
      track.live.add(editor);
      const release = editor.release;
      editor.release = () => {
        track.live.delete(editor);
        release();
      };
      return editor;
    },
  };
});

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let host: HTMLDivElement;
let root: Root | null = null;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  track.live.clear();
  track.calls.length = 0;
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  host.remove();
  vi.restoreAllMocks();
});

function render(element: ReactElement): void {
  act(() => {
    root ??= createRoot(host);
    root.render(element);
  });
}

const editorEl = (props: ErdEditorProps & { ref?: Ref<Editor> }) => createElement(ErdEditor, props);
/** 배열의 k번째 값. 없으면 시험 실패 */
function nth<T>(list: readonly T[], k: number): T {
  const value = list[k];
  if (value === undefined) throw new Error(`no item at ${k} (length ${list.length})`);
  return value;
}
const lastEditor = (): Editor => track.calls.at(-1)?.editor as Editor;
/** 시험이 보는 엔진은 하나여야 한다 */
const onlyLive = (): Editor => {
  expect(track.live.size).toBe(1);
  return [...track.live][0] as Editor;
};

describe(`ErdEditor 마운트 (React ${reactVersion})`, () => {
  it('크기를 준 루트 div 안의 캔버스 호스트 하나에 엔진 하나를 붙이고, defaultSchema로 시작한다', () => {
    render(editorEl({ width: 640, height: 480, defaultSchema: makeSchema() }));
    const outer = host.firstElementChild as HTMLElement;
    expect(outer.style.width).toBe('640px');
    expect(outer.style.height).toBe('480px');
    expect(track.calls).toHaveLength(1);
    const { container } = nth(track.calls, 0);
    // 내장 UI 자리는 캔버스 호스트의 형제라 에디터 루트(= 캔버스 호스트의 부모)가 따로 있어야 한다(progress.md M1)
    expect(container.parentElement).toBe(outer);
    expect(outer.children).toHaveLength(1);
    expect(memberNameType(onlyLive().serialize('json'))).toBe('VARCHAR');
  });

  it('엔진 옵션과 ui를 그대로 넘긴다(D6): schema는 defaultSchema, ui는 같은 함수', () => {
    const detach = vi.fn();
    const ui = vi.fn((editor: Editor) => {
      expect(editor).toBeDefined();
      return detach;
    });
    const formats: CreateErdOptions['formats'] = [];
    render(
      editorEl({
        defaultSchema: makeSchema(),
        readOnly: true,
        theme: 'dark',
        emptyAreaDrag: 'pan',
        lowEnd: { maxPixelRatio: 1 },
        fonts: { webFonts: [] },
        formats,
        ui,
      }),
    );
    const options = nth(track.calls, 0).options as CreateErdOptions;
    expect(options.ui).toBe(ui);
    expect(options.readOnly).toBe(true);
    expect(options.theme).toBe('dark');
    expect(options.emptyAreaDrag).toBe('pan');
    expect(options.lowEnd).toEqual({ maxPixelRatio: 1 });
    expect(options.fonts).toEqual({ webFonts: [] });
    expect(options.formats).toBe(formats);
    expect(options.schema).toEqual(makeSchema());
    expect(ui).toHaveBeenCalledTimes(1);
    expect(onlyLive().getTheme()).toBe('dark');
  });

  it('ref로 엔진 공개 API를 주고, 언마운트하면 해제하고 캔버스 호스트를 떼며 ref를 비운다', () => {
    const ref = createRef<Editor>();
    render(editorEl({ ref, defaultSchema: makeSchema() }));
    const editor = onlyLive();
    expect(ref.current).toBe(editor);
    const outer = host.firstElementChild as HTMLElement;
    act(() => root?.unmount());
    root = null;
    expect(track.live.size).toBe(0);
    expect(ref.current).toBeNull();
    expect(outer.children).toHaveLength(0);
  });

  it('함수 ref도 엔진을 받고 정리 때 null을 받는다', () => {
    const seen: (Editor | null)[] = [];
    render(editorEl({ ref: (value: Editor | null) => void seen.push(value) }));
    act(() => root?.unmount());
    root = null;
    expect(seen.filter((v) => v !== null)).toHaveLength(1);
    expect(seen.at(-1)).toBeNull();
  });

  it('StrictMode의 두 번 마운트 뒤에도 살아 있는 엔진·캔버스 호스트·UI 부착은 하나다', () => {
    const attached = new Set<Editor>();
    const ui = (editor: Editor) => {
      attached.add(editor);
      return () => attached.delete(editor);
    };
    render(createElement(StrictMode, null, editorEl({ defaultSchema: makeSchema(), ui })));
    const editor = onlyLive();
    expect([...attached]).toEqual([editor]);
    const outer = host.firstElementChild as HTMLElement;
    expect(outer.children).toHaveLength(1);
    expect(track.calls.at(-1)?.container).toBe(outer.firstElementChild);
    // 마운트·언마운트를 되풀이해도 남는 엔진이 없다
    for (let k = 0; k < 3; k++) {
      act(() => root?.unmount());
      expect(track.live.size).toBe(0);
      expect(attached.size).toBe(0);
      root = null;
      render(createElement(StrictMode, null, editorEl({ defaultSchema: makeSchema(), ui })));
      expect(track.live.size).toBe(1);
      expect(attached.size).toBe(1);
    }
  });
});

describe(`ErdEditor schema·defaultSchema·onChange (React ${reactVersion})`, () => {
  it('defaultSchema는 처음 한 번만 쓴다: 뒤에 바꿔도 모델이 그대로다', () => {
    render(editorEl({ defaultSchema: makeSchema('VARCHAR') }));
    const editor = onlyLive();
    const load = vi.spyOn(editor, 'load');
    render(editorEl({ defaultSchema: makeSchema('TEXT') }));
    expect(onlyLive()).toBe(editor);
    expect(load).not.toHaveBeenCalled();
    expect(memberNameType(editor.serialize('json'))).toBe('VARCHAR');
  });

  it('schema를 컬럼 하나만 다른 값으로 바꾸면 외부 교체로 반영한다: 변경 원인 replace, 실행 취소 기록 비어 있음', () => {
    const events: ChangeEvent[] = [];
    const onChange = (event: ChangeEvent) => void events.push(event);
    render(editorEl({ schema: makeSchema('VARCHAR'), onChange }));
    const editor = onlyLive();
    // 사용자 편집 하나로 실행 취소 기록을 채워 둔다(교체가 기록을 비우는지 보려고)
    expect(
      editor.execute({
        type: 'updateColumn',
        tableId: 'order',
        columnId: 'order.id',
        set: { dataType: 'BIGINT' },
      }).ok,
    ).toBe(true);
    events.length = 0;

    render(editorEl({ schema: makeSchema('TEXT'), onChange }));
    expect(onlyLive()).toBe(editor);
    expect(events).toHaveLength(1);
    const event = nth(events, 0);
    expect(event.cause).toBe('replace');
    // 바뀐 컬럼(member.name)과, 제어 값이 이기므로 앞의 사용자 편집을 되돌린 컬럼(order.id)
    expect(event.columns.updated).toEqual(
      expect.arrayContaining([
        { tableId: 'member', id: 'member.name' },
        { tableId: 'order', id: 'order.id' },
      ]),
    );
    expect(event.columns.updated).toHaveLength(2);
    expect(editor.undo()).toBe(false);
    expect(memberNameType(editor.serialize('json'))).toBe('TEXT');
  });

  it('같은 schema 참조로 다시 그리면 교체하지 않고, 내용이 같은 새 객체면 변경 알림이 없다', () => {
    const schema = makeSchema();
    const onChange = vi.fn();
    render(editorEl({ schema, onChange }));
    const editor = onlyLive();
    const load = vi.spyOn(editor, 'load');
    render(editorEl({ schema, onChange, width: 300 }));
    expect(load).not.toHaveBeenCalled();
    render(editorEl({ schema: makeSchema(), onChange }));
    expect(load).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('onChange는 변경 이벤트를 그대로 넘기고, 바뀐 콜백은 다시 붙이지 않고 최신 것을 부른다', () => {
    const first = vi.fn();
    const second = vi.fn();
    render(editorEl({ defaultSchema: makeSchema(), onChange: first }));
    const editor = onlyLive();
    render(editorEl({ defaultSchema: makeSchema(), onChange: second }));
    expect(onlyLive()).toBe(editor);
    editor.execute({
      type: 'updateTable',
      tableId: 'member',
      set: { logicalName: 'Members' },
    });
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    expect((nth(second.mock.calls, 0)[0] as ChangeEvent).cause).toBe('command');
  });

  it('schema와 defaultSchema를 함께 주면 schema로 시작한다', () => {
    render(editorEl({ schema: makeSchema('TEXT'), defaultSchema: makeSchema('VARCHAR') }));
    expect(memberNameType(onlyLive().serialize('json'))).toBe('TEXT');
  });
});

describe(`ErdEditor 하이드레이션 (React ${reactVersion})`, () => {
  it('서버 HTML을 하이드레이션하면 불일치 경고·오류 없이 엔진 하나가 붙는다', () => {
    const element = editorEl({ width: 400, height: 300, defaultSchema: makeSchema() });
    host.innerHTML = renderToString(element);
    const errors = vi.spyOn(console, 'error');
    const warnings = vi.spyOn(console, 'warn');
    const recoverable = vi.fn();
    act(() => {
      root = hydrateRoot(host, element, { onRecoverableError: recoverable });
    });
    expect(errors).not.toHaveBeenCalled();
    expect(warnings).not.toHaveBeenCalled();
    expect(recoverable).not.toHaveBeenCalled();
    expect(track.live.size).toBe(1);
    expect(lastEditor().serialize('json')).toContain('"member"');
  });
});
