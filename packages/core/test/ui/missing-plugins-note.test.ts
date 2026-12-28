// @vitest-environment happy-dom
// AC-PLG2-018 (SPEC-PLUGIN-002 REQ-PLG2-018, design.md §7.3): 빠진 플러그인 안내. 문서 meta.plugins에 있지만 붙은 런타임이 싣지 않은 플러그인마다
// 가져오기·내보내기 메뉴의 형식 목록 앞에 p[role="note"] 한 줄(missingPlugins 경고 글). 런타임이 없으면 안내가 없다.
import { afterEach, describe, expect, it } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { LABELS } from '../../src/ui/labels.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  document.body.replaceChildren();
});

const schema = () => ({
  ...s0Schema(),
  meta: { plugins: { '@erd-js/plugin-domain': { version: 1 }, 'x.missing': { version: 1 } } },
});

const openFileMenu = (k: Kit): HTMLElement => {
  k.part('toolbar').querySelector<HTMLElement>(`[title="${LABELS.filePanel}"]`)?.click();
  return k.part('importExportMenu');
};

describe('빠진 플러그인 안내 — AC-PLG2-018', () => {
  it('domain만 실린 런타임: x.missing 안내 한 줄이 형식 목록 앞에 있다', async () => {
    const k = mountKit({ schema: schema() });
    kits.push(k);
    const runtime = await createPluginRuntime({
      web: true,
      plugins: [
        {
          manifest: manifestOf('@erd-js/plugin-domain', ['data']),
          module: { contribute: () => ({}) },
        },
      ],
    });
    runtime.attach(k.editor);
    const menu = openFileMenu(k);
    const notes = [...menu.querySelectorAll('[role="note"]')];
    expect(notes.map((n) => n.textContent)).toEqual([
      'This document uses plugin x.missing, which is not loaded; output does not include its content.',
    ]);
    const list = menu.querySelector('ul') as HTMLElement;
    expect(notes[0]?.compareDocumentPosition(list)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('런타임이 없으면 안내가 없다', () => {
    const k = mountKit({ schema: schema() });
    kits.push(k);
    expect(openFileMenu(k).querySelectorAll('[role="note"]')).toHaveLength(0);
  });

  it('떼면 안내가 사라진다', async () => {
    const k = mountKit({ schema: schema() });
    kits.push(k);
    const runtime = await createPluginRuntime({ web: true, plugins: [] });
    const detach = runtime.attach(k.editor);
    detach();
    expect(openFileMenu(k).querySelectorAll('[role="note"]')).toHaveLength(0);
  });
});
