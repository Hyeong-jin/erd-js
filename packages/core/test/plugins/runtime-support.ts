// M4 런타임 시험의 공용 도우미(SPEC-PLUGIN-001 AC-PLG-016~020): 편집기 만들기, 코드 등록용 선언 객체.
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../src/editor/create-erd.js';
import type { PluginSlot } from '../../src/plugins/manifest.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

/** 시험 편집기 하나(가짜 DOM). 저장소는 internals로 본다 */
export function mountEditor() {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema: keyboardSchema(),
    fonts: { webFonts: [] },
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  return { editor, internals: internals as EditorInternals };
}

/** 코드 등록용 선언 객체. 자리는 editor·headless 둘 다, `data`·`clipboard`가 있으면 data 판 1 */
export function manifestOf(
  id: string,
  slots: readonly PluginSlot[] = [],
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const needsData = slots.includes('data') || slots.includes('clipboard');
  return {
    manifestVersion: 1,
    id,
    version: '1.0.0',
    api: '^0.1.0',
    parts: { core: 'core.mjs' },
    contributes: slots.map((slot) => ({ slot, scope: ['editor', 'headless'] })),
    ...(needsData ? { data: { version: 1 } } : {}),
    ...extra,
  };
}
