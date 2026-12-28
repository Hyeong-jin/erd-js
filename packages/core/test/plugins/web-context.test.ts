// AC-PLG2-002 (SPEC-PLUGIN-002 REQ-PLG2-002, design.md §3): web context = 붙이기 context + ui·theme()·locale·tokens·exports 다섯.
// exports는 같은 플러그인 core 공개 기능의 얼린 얕은 사본이고, 편집기 객체·DOM 요소·문서는 어디에도 없다.
// 선언하지 않은 자리의 ui 함수를 부르면 undeclared-slot으로 붙이기가 되돌아간다.
import { describe, expect, it } from 'vitest';
import { pluginUi } from '../../src/editor/plugin-ui-host.js';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { UI_TOKENS } from '../../src/ui/style.js';
import { manifestOf, mountEditor } from './runtime-support.js';

type Ctx = Record<string, unknown> & {
  ui: Record<string, unknown> & { section(def: unknown): void; panel(def: unknown): unknown };
  theme(): string;
  on(type: 'change', handler: () => void): () => void;
  exports: Readonly<Record<string, unknown>>;
};

const BASE_KEYS = [
  'pluginId',
  'apiVersion',
  'logicalTypes',
  'state',
  'schema',
  'find',
  'on',
  'execute',
  'data',
];

/** 값 안에 편집기 객체·DOM 요소·문서가 있는가(재귀, 순환 방지) */
function holdsForbidden(value: unknown, editor: object, seen = new Set<unknown>()): boolean {
  if (typeof value !== 'object' || value === null) return false;
  if (seen.has(value)) return false;
  seen.add(value);
  if (value === editor) return true;
  const ctor = (value as { constructor?: { name?: string } }).constructor?.name ?? '';
  if (/Element$|^Document$|^HTMLDocument$|^Window$/.test(ctor)) return true;
  if ('nodeType' in value) return true;
  return Object.values(value).some((v) => holdsForbidden(v, editor, seen));
}

async function webContextOf(withCore: boolean) {
  let seen: Ctx | undefined;
  const exportsValue = { ping: () => 'pong', count: 2 };
  const runtime = await createPluginRuntime({
    web: true,
    locale: 'en',
    plugins: [
      {
        manifest: manifestOf('ctx.test', withCore ? ['data', 'inspector'] : ['inspector'], {
          parts: withCore ? { core: 'core.mjs', web: 'web.mjs' } : { web: 'web.mjs' },
        }),
        module: withCore ? { contribute: () => ({ exports: exportsValue }) } : {},
        web: {
          attach(context: Ctx) {
            seen = context;
          },
        },
      },
    ],
  });
  const { editor } = mountEditor();
  runtime.attach(editor);
  return { context: seen as Ctx, runtime, editor, exportsValue };
}

describe('web context — AC-PLG2-002', () => {
  it('키는 붙이기 context 키 뒤에 ui·theme·locale·tokens·exports 다섯이고, ui 함수는 일곱이다', async () => {
    const { context } = await webContextOf(true);
    expect(Object.keys(context)).toEqual([
      ...BASE_KEYS,
      'ui',
      'theme',
      'locale',
      'tokens',
      'exports',
    ]);
    expect(Object.keys(context.ui)).toEqual([
      'section',
      'panel',
      'dialog',
      'toast',
      'command',
      'decorate',
      'style',
    ]);
    expect(context['locale']).toBe('en');
    expect(context.theme()).toBe('light');
    expect(context['tokens']).toEqual(Object.keys(UI_TOKENS.light).map((k) => `--erd-${k}`));
  });

  it('exports는 core 공개 기능의 얼린 얕은 사본이다(키와 값은 같고 객체는 다르다). 런타임이 돌려준 객체는 얼리지 않는다', async () => {
    const { context, runtime } = await webContextOf(true);
    const original = runtime.exportsOf('ctx.test') as Record<string, unknown>;
    expect(context.exports).not.toBe(original);
    expect(Object.keys(context.exports)).toEqual(Object.keys(original));
    for (const key of Object.keys(original)) expect(context.exports[key]).toBe(original[key]);
    expect(typeof context.exports['ping']).toBe('function');
    expect(Object.isFrozen(context.exports)).toBe(true);
    expect(Object.isFrozen(original)).toBe(false);
  });

  it('web만 있는 플러그인의 exports는 얼린 빈 객체다', async () => {
    const { context } = await webContextOf(false);
    expect(context.exports).toEqual({});
    expect(Object.isFrozen(context.exports)).toBe(true);
  });

  it('context 어디에도 편집기 객체·DOM 요소·문서가 없다', async () => {
    const { context, editor } = await webContextOf(true);
    expect(holdsForbidden(context, editor)).toBe(false);
  });

  it('선언하지 않은 panel 자리를 부르면 undeclared-slot으로 붙이기가 되돌아가 등록이 0개다', async () => {
    const runtime = await createPluginRuntime({
      web: true,
      plugins: [
        {
          manifest: manifestOf('undeclared.test', ['inspector'], {
            parts: { web: 'web.mjs' },
          }),
          module: {},
          web: {
            attach(context: Ctx) {
              context.on('change', () => {});
              context.ui.section({ id: 's', title: 's', targets: ['table'], render() {} });
              context.ui.panel({ id: 'p', title: 'p', render() {} });
            },
          },
        },
      ],
    });
    const { editor } = mountEditor();
    runtime.attach(editor);
    expect(runtime.failures().map((f) => [f.pluginId, f.reason.code])).toEqual([
      ['undeclared.test', 'undeclared-slot'],
    ]);
    expect(pluginUi(editor).sections).toEqual([]);
    // 플러그인이 등록한 패널은 0개다. 남은 것은 그 싣기 실패를 알리는 내장 점검 패널 하나다(SPEC-PLUGIN-002 M4, design.md §7.1)
    expect(pluginUi(editor).panels.map((p) => `${p.pluginId}/${p.id}`)).toEqual(['/erd:checks']);
  });
});
