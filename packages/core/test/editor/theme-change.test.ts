import { describe, expect, it } from 'vitest';
import { createErd } from '../../src/editor/create-erd.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// SPEC-UI-003 M5 개정 E10(REQ-ENG-021, SPEC-ENGINE-001 design.md §8.2): 알림 themechange는 setTheme으로 테마가 실제로 바뀔 때 한 번,
// 값은 새 테마 이름이다. 같은 값·모르는 값이면 내지 않고, 해제 뒤에는 어떤 알림도 없다. WebGL2를 만들 수 없는 에디터는 change만 낸다.

const mount = (webgl2 = true) => {
  const host = createFakeDomHost({ webgl2 });
  const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
  const seen: string[] = [];
  editor.on('themechange', (name) => seen.push(name));
  return { editor, seen };
};

describe('AC-TED-021 (5) 엔진 알림 themechange (개정 E10)', () => {
  it('setTheme으로 테마가 바뀔 때마다 새 이름으로 한 번, 같은 값·모르는 값이면 없다', () => {
    const { editor, seen } = mount();
    editor.setTheme('dark');
    editor.setTheme('dark');
    editor.setTheme('nope' as 'dark');
    editor.setTheme('light');
    expect(seen).toEqual(['dark', 'light']);
    expect(editor.getTheme()).toBe('light');
    editor.release();
  });

  it('해제 뒤에는 알림이 없다', () => {
    const { editor, seen } = mount();
    editor.release();
    editor.setTheme('dark');
    expect(seen).toEqual([]);
  });

  it('WebGL2를 만들 수 없는 에디터는 themechange를 내지 않는다(change만)', () => {
    const { editor, seen } = mount(false);
    editor.setTheme('dark');
    expect(editor.getTheme()).toBe('dark');
    expect(seen).toEqual([]);
    editor.release();
  });
});
