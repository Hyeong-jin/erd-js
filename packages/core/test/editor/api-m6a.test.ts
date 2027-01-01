import { describe, expect, it } from 'vitest';
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { Schema } from '../../src/model/types.js';
import { EDGE_STYLE_ACTIVE, EDGE_STYLE_DIM } from '../../src/render/render-data/edges.js';
import { estimateTextWidth, layoutTable } from '../../src/render/table-size.js';
import { DARK_THEME, LIGHT_THEME } from '../../src/render/theme.js';
import { resolveView } from '../../src/render/view-settings.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { lineageSchema } from '../support/lineage-schema.js';

// M6a 공개 API (design.md §8.1): 보기 설정 setView·getView(T-049), 테마 setTheme·getTheme(T-052),
// 컨테이너 크기 변화(T-052), 계보 조명 연결(T-053), 내용 맞춤 크기의 글자 폭(T-050).

function mount(schema: Schema = lineageSchema(), extra: Partial<InternalCreateErdOptions> = {}) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    glyphBudgetMs: Number.POSITIVE_INFINITY,
    onInternals: (value) => {
      internals = value;
    },
    ...extra,
  } as InternalCreateErdOptions);
  host.flush();
  return { host, editor, internals: internals as EditorInternals };
}

describe('보기 설정 API', () => {
  it('getView는 지금 보기 설정의 사본, setView는 준 키만 바꾸는 SPEC-CORE-001 setView 명령 하나(실행 취소 한 번)', () => {
    const { editor, internals } = mount();
    const before = editor.getView();
    expect(before).toEqual({
      names: 'logical',
      notation: 'ie',
      visibleFields: ['type', 'pk', 'nn'],
      subjectAreaId: null,
      // T-081(design.md §8.2): 그리기에 쓰는 그림자 값. 모델에 키가 없으면 false
      tableShadow: true,
      // SPEC-REL-001 M4 개정 A9: 관계 라벨(키 없음 = 켬, 2026-12-31 사용자 결정)
      relationshipLabels: true,
      relationshipSides: true,
    });
    (before.visibleFields as string[]).push('x');
    expect(editor.getView().visibleFields).toEqual(['type', 'pk', 'nn']);
    expect(editor.setView({ notation: 'idef1x', names: 'both' })).toEqual({ ok: true });
    expect(editor.getView()).toMatchObject({ notation: 'idef1x', names: 'both' });
    expect(internals.renderData.view.notation).toBe('idef1x');
    expect(editor.undo()).toBe(true);
    expect(editor.getView().notation).toBe('ie');
  });

  it('잘못된 값·없는 영역은 거부 이유를 돌려주고 모델을 바꾸지 않는다', () => {
    const { editor, internals } = mount();
    const json = JSON.stringify(internals.store.getSchema());
    const bad = editor.setView({ names: 'all' as never });
    expect(bad.ok).toBe(false);
    const missing = editor.setView({ subjectAreaId: 'nope' });
    expect(missing.ok).toBe(false);
    expect(JSON.stringify(internals.store.getSchema())).toBe(json);
  });

  it('보기 설정은 모델의 테이블·컬럼·관계를 바꾸지 않는다(접기는 updateTable collapsed만)', () => {
    const { editor, internals } = mount();
    const pick = () => {
      const s = internals.store.getSchema();
      return JSON.stringify([s.tables, s.relationships]);
    };
    const before = pick();
    editor.setView({ names: 'physical', visibleFields: [], notation: 'idef1x' });
    expect(pick()).toBe(before);
    editor.execute({ type: 'updateTable', tableId: 'P', set: { collapsed: true } });
    const after = internals.store.getSchema().tables.find((t) => t.id === 'P');
    const original = lineageSchema().tables.find((t) => t.id === 'P');
    expect({ ...after, collapsed: undefined }).toEqual({ ...original, collapsed: undefined });
  });
});

describe('테마 API', () => {
  it('기본은 밝은 테마, setTheme으로 바꾸고 getTheme이 돌려준다. 모르는 값은 무시한다', () => {
    const { editor, internals } = mount();
    expect(editor.getTheme()).toBe('light');
    expect(internals.renderData.theme).toEqual(LIGHT_THEME);
    editor.setTheme('dark');
    expect(editor.getTheme()).toBe('dark');
    expect(internals.renderData.theme).toEqual(DARK_THEME);
    editor.setTheme('neon' as never);
    expect(editor.getTheme()).toBe('dark');
  });

  it('호스트 옵션: 처음 테마와 테마별 토큰 덮어쓰기', () => {
    const { editor, internals } = mount(lineageSchema(), {
      theme: 'dark',
      themeTokens: { dark: { tableHeader: '#112233' }, light: { canvasBg: '#000000' } },
    });
    expect(editor.getTheme()).toBe('dark');
    expect(internals.renderData.theme.tableHeader).toEqual([0x11 / 255, 0x22 / 255, 0x33 / 255]);
    editor.setTheme('light');
    expect(internals.renderData.theme.canvasBg).toEqual([0, 0, 0]);
  });
});

describe('내용 맞춤 크기의 글자 폭', () => {
  it('브라우저에서는 Canvas2D 진행 폭(래스터 글꼴)으로 잰다', () => {
    const { internals } = mount();
    const data = internals.renderData;
    const p = lineageSchema().tables[0];
    if (!p) throw new Error('no table');
    // 가짜 캔버스 measureText = 글자당 18(래스터 32px)
    const canvasWidth = layoutTable(
      p,
      resolveView(lineageSchema()),
      (text, size) => [...text].length * 18 * (size / 32),
    ).width;
    const estimated = layoutTable(p, resolveView(lineageSchema()), estimateTextWidth).width;
    expect(canvasWidth).not.toBe(estimated);
    expect(data.tables.rect(data.tables.indexOf('P')).w).toBe(canvasWidth);
  });
});

describe('글꼴이 바뀐 뒤 다시 재기', () => {
  it('웹 글꼴이 도착하면(글꼴 이름은 그대로라도) 그 글꼴의 진행 폭으로 다시 재어 테이블 크기를 다시 맞춘다', async () => {
    let arrived = false;
    let resolveLoad: (v: unknown[]) => void = () => undefined;
    const host = createFakeDomHost({
      // 웹 글꼴이 오기 전 캔버스는 대체 글꼴 폭(18), 온 뒤에는 웹 글꼴 폭(24)으로 잰다
      measureText: (text) => [...text].length * (arrived ? 24 : 18),
      fontLoad: () =>
        new Promise((resolve) => {
          resolveLoad = resolve;
        }),
    });
    let internals: EditorInternals | undefined;
    createErd(host.container, {
      schema: lineageSchema(),
      fonts: { webFonts: ['Web'] },
      glyphBudgetMs: Number.POSITIVE_INFINITY,
      onInternals: (value) => {
        internals = value;
      },
    } as InternalCreateErdOptions);
    host.flush();
    const data = (internals as EditorInternals).renderData;
    const before = data.tables.rect(data.tables.indexOf('P')).w;
    arrived = true;
    resolveLoad([{}]);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    host.flush();
    expect((internals as EditorInternals).fontState()).toBe('web');
    expect(data.tables.rect(data.tables.indexOf('P')).w).toBeGreaterThan(before);
  });
});

describe('계보 조명 연결', () => {
  it('테이블을 고르면 다음 프레임에 계보 관계선이 강조, 나머지는 흐림. 선택을 풀면 원래대로', () => {
    const { host, internals } = mount();
    const data = internals.renderData;
    const bits = (id: string) =>
      (data.edges.farStyle.array[data.edges.slotOf(id)] as number) &
      (EDGE_STYLE_ACTIVE | EDGE_STYLE_DIM);
    internals.interaction.selection.replace([{ kind: 'table', id: 'P' }]);
    internals.scheduler.invalidate('dataDirty');
    host.flush();
    expect(['PC', 'CG', 'PD', 'XY'].map(bits)).toEqual([
      EDGE_STYLE_ACTIVE,
      EDGE_STYLE_ACTIVE,
      EDGE_STYLE_ACTIVE,
      EDGE_STYLE_DIM,
    ]);
    internals.interaction.selection.replace([]);
    internals.scheduler.invalidate('dataDirty');
    host.flush();
    expect(['PC', 'CG', 'PD', 'XY'].map(bits)).toEqual([0, 0, 0, 0]);
  });
});

describe('WebGL2를 만들 수 없을 때(안내 문구만, headless 기능은 그대로)', () => {
  it('보기 설정·테마 API도 동작한다: setView는 모델 명령, setTheme은 이름만 바뀐다(그릴 것이 없음)', () => {
    const host = createFakeDomHost({ webgl2: false });
    const editor = createErd(host.container, { schema: lineageSchema() });
    expect(editor.getView().notation).toBe('ie');
    expect(editor.setView({ notation: 'idef1x' })).toEqual({ ok: true });
    expect(editor.getView().notation).toBe('idef1x');
    expect(editor.setView({ notation: 'uml' as never }).ok).toBe(false);
    expect(editor.getTheme()).toBe('light');
    editor.setTheme('dark');
    expect(editor.getTheme()).toBe('dark');
    editor.setTheme('neon' as never);
    expect(editor.getTheme()).toBe('dark');
    editor.release();
  });
});

describe('테마·크기 변화의 경계', () => {
  it('같은 테마로 바꾸거나 해제 뒤 바꾸면 아무것도 하지 않는다. 크기가 같으면 다시 맞추지 않는다', () => {
    const { host, editor, internals } = mount();
    const before = internals.renderData.version;
    editor.setTheme('light');
    expect(internals.renderData.version).toBe(before);
    const canvas = host.canvas() as unknown as { width: number };
    host.resize(640, 400);
    expect(canvas.width).toBe(640);
    editor.release();
    editor.setTheme('dark');
    expect(editor.getTheme()).toBe('light');
    host.resize(100, 100);
    expect(canvas.width).toBe(640);
  });
});

describe('컨테이너 크기 변화', () => {
  it('드로잉 버퍼가 새 크기에 맞고 화면 중심(월드)과 배율이 유지된다. release 뒤에는 관찰을 끊는다', () => {
    const { host, editor } = mount();
    const canvas = host.canvas() as unknown as { width: number; height: number };
    const v = editor.getViewport();
    const center = { x: v.x + 640 / 2 / v.zoom, y: v.y + 400 / 2 / v.zoom };
    host.resize(320, 240);
    host.flush();
    expect([canvas.width, canvas.height]).toEqual([320, 240]);
    const w = editor.getViewport();
    expect(w.zoom).toBe(v.zoom);
    expect(w.x + 320 / 2 / w.zoom).toBeCloseTo(center.x, 9);
    expect(w.y + 240 / 2 / w.zoom).toBeCloseTo(center.y, 9);
    expect(host.observers()).toBe(1);
    editor.release();
    expect(host.observers()).toBe(0);
  });
});
