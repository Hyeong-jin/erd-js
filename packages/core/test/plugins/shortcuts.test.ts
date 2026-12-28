// @vitest-environment happy-dom
// AC-PLG2-010 (SPEC-PLUGIN-002 REQ-PLG2-010, design.md §5.6): 단축키 층(실험). 편집기 루트의 거품 단계 keydown 하나가 플러그인 명령 키를 받는다.
// 엔진이 이미 쓴 키(defaultPrevented)·입력기 조합 중·입력칸 안·대화상자 열림은 넘긴다. 묶기 거절(command-key 경고, 실패 아님): 수식 키 없음,
// 엔진 기본 키 지도와 같음, F6·Tab·Esc, 다른 플러그인이 먼저 가진 키(id 작은 쪽이 가짐). happy-dom은 macOS가 아니므로 Mod = Ctrl.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { pluginUi } from '../../src/editor/plugin-ui-host.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { key, mountKit, type Kit } from '../ui/kit.js';
import { manifestOf } from './runtime-support.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

type CommandCtx = {
  ui: {
    command(def: {
      name: string;
      label: string;
      placements: string[];
      key?: string;
      run(): void;
    }): void;
  };
};
const runs = new Map<string, number>();
const keyed = (id: string, keys: readonly string[]) => ({
  manifest: manifestOf(id, ['command'], { parts: { web: 'web.mjs' } }),
  module: {},
  web: {
    attach(context: CommandCtx) {
      keys.forEach((k, i) => {
        const name = `${id.split('.')[0] as string}${i + 1}`;
        context.ui.command({
          name,
          label: name,
          placements: [],
          key: k,
          run: () => void runs.set(name, (runs.get(name) ?? 0) + 1),
        });
      });
    },
  },
});
// b.test를 먼저 넘겨도 키는 id가 작은 a.test가 가진다
const plugins = [keyed('b.test', ['Mod+Shift+D']), keyed('a.test', ['Mod+Shift+D', 'D', 'Mod+Z'])];
const modShiftD = { ctrlKey: true, shiftKey: true };

async function setup() {
  runs.clear();
  const k = mountKit();
  kits.push(k);
  const runtime = await createPluginRuntime({ web: true, plugins });
  const before = runtime.failures();
  runtime.attach(k.editor);
  await k.frame();
  return { k, runtime, before };
}

describe('단축키 층 — AC-PLG2-010', () => {
  it('캔버스에서 Mod+Shift+D: a.test 명령 1회, b.test 0회. 경고 셋(command-key), 실패 목록 그대로', async () => {
    const { k, runtime, before } = await setup();
    k.host.focus();
    const event = key(k.host, 'D', modShiftD);
    expect(event.defaultPrevented).toBe(true);
    expect(Object.fromEntries(runs)).toEqual({ a1: 1 });
    expect(runtime.warnings()).toEqual([
      { pluginId: 'a.test', reason: 'command-key', detail: 'D' },
      { pluginId: 'a.test', reason: 'command-key', detail: 'Mod+Z' },
      { pluginId: 'b.test', reason: 'command-key', detail: 'Mod+Shift+D' },
    ]);
    expect(runtime.failures()).toEqual(before);
  });

  it('입력칸 안, 입력기 조합 중(isComposing·keyCode 229)에는 0회', async () => {
    const { k } = await setup();
    const input = document.createElement('input');
    k.part('inspector').appendChild(input);
    key(input, 'D', modShiftD);
    key(k.host, 'D', { ...modShiftD, isComposing: true });
    key(k.host, 'Process', { ...modShiftD, keyCode: 229 });
    expect(runs.size).toBe(0);
  });

  it('엔진이 먼저 쓴 키(defaultPrevented)와 엔진 글자 키 V는 플러그인이 받지 않는다', async () => {
    const { k } = await setup();
    const used = new KeyboardEvent('keydown', {
      key: 'D',
      ...modShiftD,
      bubbles: true,
      cancelable: true,
    });
    used.preventDefault();
    k.host.dispatchEvent(used);
    const v = key(k.host, 'v');
    expect(v.defaultPrevented).toBe(false);
    expect(runs.size).toBe(0);
  });

  it('떼면 키를 받지 않는다. failures()를 skip으로 넘긴 다음 런타임에서도 둘 다 붙는다', async () => {
    const { k, runtime } = await setup();
    const next = await createPluginRuntime({ web: true, plugins, skip: runtime.failures() });
    expect(next.plugins.map((p) => p.id)).toEqual(['a.test', 'b.test']);
    const detach = runtime.attach(k.editor);
    detach();
    key(k.host, 'D', modShiftD);
    expect(runs.size).toBe(0);
  });

  it('폴더 시험 플러그인 test.cmd(e2e가 쓰는 것): 파일로 불러 붙이면 명령 셋, 경고·실패 없음, Mod+Shift+D가 고른 테이블 이름을 바꾼다', async () => {
    const k = mountKit();
    kits.push(k);
    // happy-dom 환경에서는 import.meta.url이 file: 주소가 아니다. 시험은 packages/core에서 돈다
    const folder = resolve('test/plugins/fixtures/web-cmd');
    const host = {
      readText: (path: string) => readFile(path, 'utf8'),
      importModule: (path: string): Promise<unknown> => import(pathToFileURL(path).href),
    };
    const runtime = await createPluginRuntime({ web: true, host, plugins: [{ folder }] });
    runtime.attach(k.editor);
    expect(pluginUi(k.editor).commands.map((c) => c.id)).toEqual([
      'test.cmd:rename',
      'test.cmd:ask',
      'test.cmd:note',
    ]);
    k.select(['member']);
    key(k.host, 'D', modShiftD);
    const doc = JSON.parse(k.editor.serialize('json')) as {
      tables: { id: string; physicalName: string }[];
    };
    expect(doc.tables.find((t) => t.id === 'member')?.physicalName).toBe('member_x');
    expect([runtime.failures(), runtime.warnings()]).toEqual([[], []]);
  });
});
