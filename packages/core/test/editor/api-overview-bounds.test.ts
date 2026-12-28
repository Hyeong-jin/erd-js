import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import { createGLRecorder } from '../../src/render/instrumentation.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// SPEC-VIEW-001 M3 AC-VIEW-007: drawOverview(rect, bounds?) 둘째 인자(design.md §2.7).
// bounds가 있으면 내용 범위 대신 그 범위를 그리기와 돌려줄 값 모두에 쓴다. 없으면 바꾸기 전과 같다.

function mount() {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    instrumentation: createGLRecorder(),
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  if (!internals) throw new Error('no internals');
  return { host, editor, internals };
}

/** 마지막 프레임에서 마지막으로 넣은 u_view(미니맵 패스가 맨 끝에 그린다) */
function lastView(host: ReturnType<typeof createFakeDomHost>): number[] {
  const call = host.gl
    .calls('uniform4f')
    .filter((c) => (c.args[0] as { name?: string } | null)?.name === 'u_view')
    .at(-1);
  return (call?.args.slice(1, 4) ?? []) as number[];
}

describe('AC-VIEW-007 drawOverview 둘째 인자', () => {
  const rect = { x: 0, y: 0, width: 200, height: 140 };

  it('(1) 둘째 인자가 없으면 내용 범위를 맞춘 영역 전체의 월드 사각형(바꾸기 전과 같음)', () => {
    const { editor, internals } = mount();
    const b = internals.renderData.bounds();
    if (!b) throw new Error('no bounds');
    const zoom = Math.min(192 / b.w, 132 / b.h);
    const fit = editor.drawOverview(rect);
    expect(fit?.x).toBeCloseTo(b.x + b.w / 2 - 100 / zoom, 6);
    expect(fit?.y).toBeCloseTo(b.y + b.h / 2 - 70 / zoom, 6);
    expect(fit?.width).toBeCloseTo(200 / zoom, 6);
    expect(fit?.height).toBeCloseTo(140 / zoom, 6);
  });

  it('(2) 범위를 주면 그 범위를 맞춘 영역 전체의 사각형을 돌려주고, 미니맵을 그 맞춤으로 그린다', () => {
    const { host, editor } = mount();
    editor.drawOverview(rect);
    host.flush();
    const before = lastView(host);
    const fit = editor.drawOverview(rect, { x: -5000, y: -5000, width: 10000, height: 10000 });
    expect(fit?.x).toBeCloseTo(-7575.758, 3);
    expect(fit?.y).toBeCloseTo(-5303.03, 3);
    expect(fit?.width).toBeCloseTo(15151.515, 3);
    expect(fit?.height).toBeCloseTo(10606.061, 3);
    host.flush();
    const after = lastView(host);
    expect(after[0]).toBeCloseTo(-7575.758, 3);
    expect(after[1]).toBeCloseTo(-5303.03, 3);
    expect(after[2]).toBeCloseTo(0.0132, 9);
    expect(after).not.toEqual(before);
  });

  it('잘못된 범위(유한하지 않음·넓이 없음)는 내용 범위로 돌아간다. 테이블이 없어도 범위가 있으면 맞춘다', () => {
    const { host, editor } = mount();
    const base = editor.drawOverview(rect);
    expect(editor.drawOverview(rect, { x: 0, y: 0, width: 0, height: 10 })).toEqual(base);
    expect(editor.drawOverview(rect, { x: Number.NaN, y: 0, width: 10, height: 10 })).toEqual(base);
    expect(editor.drawOverview(null, { x: 0, y: 0, width: 10, height: 10 })).toBeNull();
    const empty = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
    expect(editor.load({ format: 'json', text: JSON.stringify(empty) }).ok).toBe(true);
    host.flush();
    expect(editor.drawOverview(rect)).toBeNull();
    const square = { x: -5000, y: -5000, width: 10000, height: 10000 };
    expect(editor.drawOverview(rect, square)?.width).toBeCloseTo(15151.515, 3);
  });
});
