import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import {
  createGLRecorder,
  type FrameRecord,
  type GLRecorder,
} from '../../src/render/instrumentation.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// 공개 API setView({ tableShadow })·getView().tableShadow (SPEC-ENGINE-001 T-081, design.md §8.2, AC-ENG-017 (7)·AC-ENG-021).
// 그림자 키가 없으면 끔. 켜고 끄기는 보기 설정 명령 하나(실행 취소 한 번)이고 렌더링 데이터를 다시 쓰지 않는다.

interface Mounted {
  host: ReturnType<typeof createFakeDomHost>;
  editor: ReturnType<typeof createErd>;
  internals: EditorInternals;
  recorder: GLRecorder;
}

function mount(theme: 'light' | 'dark' = 'light'): Mounted {
  const host = createFakeDomHost();
  const recorder = createGLRecorder();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: recorder,
    theme,
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  const m = { host, editor, internals: internals as EditorInternals, recorder };
  editor.setViewport({ x: -40, y: -40, zoom: 1 });
  settle(m);
  return m;
}

function settle(m: Mounted): void {
  for (let k = 0; k < 20 && m.host.pendingFrames() > 0; k++) m.host.flush();
}

const last = (m: Mounted): FrameRecord => m.recorder.frames.at(-1) as FrameRecord;

/** 그림자 단계 불투명도 유니폼(u_shadow)에 준 값 */
const shadowUniforms = (m: Mounted): number[] =>
  m.host.gl.log
    .filter(
      (c) =>
        c.name.startsWith('uniform') &&
        (c.args[0] as { name?: string } | null)?.name === 'u_shadow',
    )
    .map((c) => c.args[1] as number);

describe('보기 설정 API의 테이블 그림자', () => {
  it('키가 없으면 getView().tableShadow = true(기본)이고 상자 호출 2회. 끄면 다음 프레임 1회·업로드 0, 실행 취소 한 번으로 돌아간다', () => {
    const m = mount();
    expect(m.editor.getView().tableShadow).toBe(true);
    expect(last(m).drawCallsByPipeline['table-box']).toBe(2);
    const frames = m.recorder.frames.length;
    expect(m.editor.setView({ tableShadow: false })).toEqual({ ok: true });
    settle(m);
    expect(m.recorder.frames.length).toBeGreaterThan(frames);
    const on = last(m);
    expect(on.drawCallsByPipeline['table-box']).toBe(1);
    expect(on.uploadBytes).toBe(0);
    expect(m.editor.getView().tableShadow).toBe(false);
    expect(m.editor.serialize('erd')).toMatch(/^@view .* shadow=off$/m);
    expect(m.editor.undo()).toBe(true);
    settle(m);
    expect(m.editor.getView().tableShadow).toBe(true);
    expect(last(m).drawCallsByPipeline['table-box']).toBe(2);
    expect(m.editor.serialize('erd')).not.toContain('shadow=');
  });

  it('false는 shadow=off로 남고, null은 키를 지운다. 잘못된 값은 INVALID_VALUE이고 모델은 그대로다', () => {
    const m = mount();
    expect(m.editor.setView({ tableShadow: false })).toEqual({ ok: true });
    expect(m.editor.serialize('erd')).toMatch(/^@view .* shadow=off$/m);
    expect(m.editor.setView({ tableShadow: null })).toEqual({ ok: true });
    expect(m.editor.serialize('erd')).not.toContain('shadow=');
    const before = m.editor.serialize('erd');
    const bad = m.editor.setView({ tableShadow: 'on' as never });
    expect(bad.ok ? 'ok' : bad.reason.code).toBe('INVALID_VALUE');
    expect(m.editor.serialize('erd')).toBe(before);
  });

  it('어두운 테마는 불투명도 0.26, 밝은 테마는 0.10으로 그림자 단계를 그린다', () => {
    const dark = mount('dark');
    dark.editor.setView({ tableShadow: true });
    settle(dark);
    expect(shadowUniforms(dark).find((v) => v > 0)).toBeCloseTo(0.26, 6);
    const light = mount('light');
    light.editor.setView({ tableShadow: true });
    settle(light);
    expect(shadowUniforms(light).find((v) => v > 0)).toBeCloseTo(0.1, 6);
    light.editor.setTheme('dark');
    settle(light);
    // M9: 그림자 단계는 표 층 맨 끝(상자 뒤)이라 마지막 프레임의 마지막 u_shadow 값이다
    expect(shadowUniforms(light).at(-1)).toBeCloseTo(0.26, 6);
  });

  it('컨텍스트를 잃었다가 되찾으면 그림자 단계도 다시 그린다(호출 2회)', () => {
    const m = mount();
    m.editor.setView({ tableShadow: true });
    settle(m);
    expect(m.host.loseContext()).not.toBeNull();
    settle(m);
    expect(m.host.restoreContext()).toBe(true);
    settle(m);
    expect(last(m).drawCallsByPipeline['table-box']).toBe(2);
  });
});
