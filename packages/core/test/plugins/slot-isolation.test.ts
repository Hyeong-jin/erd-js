// @vitest-environment happy-dom
// AC-PLG2-005 (SPEC-PLUGIN-002 REQ-PLG2-005, design.md §2.3·§5.1): 화면 자리 함수가 동기로 던지면 slot-threw. 그 플러그인을 그 편집기에서
// 떼고(등록 0개, 다시 골라도 render 0회) 다음 런타임에서 건너뛴다. 정상 플러그인과 내장 칸은 그대로이고 잡히지 않은 오류는 0개다.
import { afterEach, describe, expect, it } from 'vitest';
import { pluginUi } from '../../src/editor/plugin-ui-host.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { mountKit, type Kit } from '../ui/kit.js';
import { manifestOf } from './runtime-support.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

type Ui = {
  ui: {
    section(def: unknown): void;
    panel(def: unknown): unknown;
  };
};

const web = (id: string, slots: ('inspector' | 'panel')[], attach: (c: Ui) => void) => ({
  manifest: manifestOf(id, slots, { parts: { web: 'web.mjs' } }),
  module: {},
  web: { attach },
});

describe('자리 예외 가두기 — AC-PLG2-005', () => {
  it('섹션 render·패널 update가 던진 두 플러그인만 slot-threw로 떼고, 정상 플러그인과 내장 칸은 남는다', async () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent): void => void errors.push(event.error);
    window.addEventListener('error', onError);
    const renders = { bad: 0, good: 0, panel: 0 };
    const plugins = [
      web('bad-section', ['inspector'], (c) =>
        c.ui.section({
          id: 's',
          title: 'bad',
          targets: ['table'],
          render() {
            renders.bad++;
            throw new Error('section render');
          },
        }),
      ),
      web('bad-panel', ['panel'], (c) =>
        c.ui.panel({
          id: 'p',
          title: 'bad panel',
          render() {
            renders.panel++;
            return {
              update() {
                throw new Error('panel update');
              },
            };
          },
        }),
      ),
      web('good', ['inspector'], (c) =>
        c.ui.section({
          id: 's',
          title: 'good',
          targets: ['table'],
          render(el: HTMLElement) {
            renders.good++;
            el.append('good');
          },
        }),
      ),
    ];
    const k = mountKit();
    kits.push(k);
    const runtime = await createPluginRuntime({ web: true, plugins });
    runtime.attach(k.editor);
    await k.frame();
    k.select(['member']);
    await k.frame();
    const result = k.editor.execute({
      type: 'updateTable',
      tableId: 'member',
      set: { comment: 'x' },
    });
    expect(result.ok).toBe(true);
    await k.frame();
    await k.frame();
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['bad-section', 'slot-threw'],
      ['bad-panel', 'slot-threw'],
    ]);
    const registry = pluginUi(k.editor);
    expect(registry.sections.map((s) => s.pluginId)).toEqual(['good']);
    expect(registry.panels).toEqual([]);
    // 다시 골라도 떼어 낸 섹션은 그려지지 않는다
    k.select(['orders']);
    await k.frame();
    k.select(['member']);
    await k.frame();
    expect(renders.bad).toBe(1);
    expect(renders.good).toBe(3);
    const inspector = k.part('inspector');
    expect(
      [...inspector.querySelectorAll<HTMLElement>('[data-erd-plugin-section]')].map(
        (s) => s.dataset.erdPluginSection,
      ),
    ).toEqual(['good/s']);
    // 내장 칸은 그대로다
    expect(inspector.querySelector('[data-field="physicalName"]')).not.toBeNull();
    window.removeEventListener('error', onError);
    expect(errors).toEqual([]);

    const next = await createPluginRuntime({ web: true, plugins, skip: runtime.failures() });
    expect(next.rejected.map((r) => [r.pluginId, r.reason.code])).toEqual([
      ['bad-section', 'skipped-failed'],
      ['bad-panel', 'skipped-failed'],
    ]);
    expect(next.loaded().map((p) => p.id)).toEqual(['good']);
  });
});
