// AC-PLG2-011 (SPEC-PLUGIN-002 REQ-PLG2-011, design.md §6.1): ui.decorate는 항목을 검사해 잘못된 것을 버리고(개수 한 줄 경고, 이유 코드 없음),
// 플러그인별 목록을 곁길(editor/plugin-host.ts)에 둔다. 지도는 프레임 밖에서 다시 만들고, 프레임 안에서는 플러그인 함수를 부르지 않는다.
// 빈 목록이면 그 플러그인 장식이 없어지고, 떼면 지운다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createErd, type InternalCreateErdOptions } from '../../src/editor/create-erd.js';
import { pluginHost } from '../../src/editor/plugin-host.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';
import { manifestOf } from './runtime-support.js';

type Ctx = { ui: { decorate(list: readonly unknown[]): void } };

afterEach(() => {
  vi.restoreAllMocks();
});

/** 모든 값을 읽기 함수(getter)로 내는 항목 — 읽을 때마다 calls를 센다 */
function spied(entry: Record<string, unknown>, calls: { n: number }): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entry)) {
    const v =
      typeof value === 'object' && value !== null
        ? spied(value as Record<string, unknown>, calls)
        : value;
    Object.defineProperty(out, key, {
      enumerable: true,
      get: () => {
        calls.n++;
        return v;
      },
    });
  }
  return out;
}

async function setup() {
  const host = createFakeDomHost();
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
  } as InternalCreateErdOptions);
  host.flush();
  const calls = { n: 0 };
  let context: Ctx | undefined;
  const runtime = await createPluginRuntime({
    web: true,
    plugins: [
      {
        manifest: manifestOf('deco.test', ['decoration'], { parts: { web: 'web.mjs' } }),
        module: {},
        web: {
          attach(c: Ctx) {
            calls.n++;
            context = c;
          },
        },
      },
    ],
  });
  const detach = runtime.attach(editor);
  return { host, editor, runtime, detach, calls, ctx: () => context as Ctx };
}

const FIVE = [
  // 맞는 컬럼 강조
  { target: { kind: 'column', id: 'c2' }, kind: 'highlight', token: 'warning', text: '검토' },
  // 맞는 테이블 배지
  { target: { kind: 'table', id: 'T1' }, kind: 'badge', token: 'info', text: '정보' },
  // 테이블 강조(잘못)
  { target: { kind: 'table', id: 'T2' }, kind: 'highlight', token: 'info', text: '안 됨' },
  // 빈 글(잘못)
  { target: { kind: 'column', id: 'c3' }, kind: 'badge', token: 'error', text: '' },
  // 모르는 토큰(잘못)
  { target: { kind: 'column', id: 'c3' }, kind: 'badge', token: 'loud', text: '모름' },
];

describe('장식 자료 — AC-PLG2-011', () => {
  it('다섯 항목 중 맞는 둘만 지도에 남고, 경고 한 줄(버린 3개), 실패 목록은 그대로다', async () => {
    const t = await setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    t.ctx().ui.decorate(FIVE.map((e) => spied(e, t.calls)));
    const map = pluginHost(t.editor)?.decorations();
    expect([...(map?.keys() ?? [])].sort()).toEqual(['T1', 'c2']);
    expect(map?.get('c2')?.notes).toEqual(['검토']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('3');
    expect(t.runtime.failures()).toEqual([]);
    expect(t.runtime.warnings()).toEqual([]);
  });

  it('여러 프레임 동안 플러그인 함수(읽기 함수 포함)를 한 번도 부르지 않는다', async () => {
    const t = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    t.ctx().ui.decorate(FIVE.map((e) => spied(e, t.calls)));
    const before = t.calls.n;
    for (let k = 0; k < 4; k++) {
      t.editor.setViewport({ x: k * 10, y: 0, zoom: 1 });
      t.host.flush();
    }
    expect(t.calls.n).toBe(before);
  });

  it('빈 목록이면 지도가 비고, 다시 넣은 뒤 떼면 다시 빈다', async () => {
    const t = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    t.ctx().ui.decorate(FIVE);
    t.ctx().ui.decorate([]);
    expect(pluginHost(t.editor)?.decorations().size).toBe(0);
    t.ctx().ui.decorate(FIVE);
    expect(pluginHost(t.editor)?.decorations().size).toBe(2);
    t.detach();
    expect(pluginHost(t.editor)?.decorations().size).toBe(0);
  });

  it('목록 읽기가 던지면 slot-threw로 뗀다', async () => {
    const t = await setup();
    const bad = {
      [Symbol.iterator]() {
        throw new Error('boom');
      },
    } as unknown as readonly unknown[];
    t.ctx().ui.decorate(bad);
    expect(t.runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['deco.test', 'slot-threw'],
    ]);
  });
});
