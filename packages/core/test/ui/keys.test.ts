// 단축키 표기(2026-12-22 사용자 요청): macOS는 기호, 그 밖은 "Ctrl+Z" 꼴
import { describe, expect, it } from 'vitest';
import { formatKey } from '../../src/ui/keys.js';

describe('formatKey', () => {
  it.each([
    ['Mod+Z', '⌘Z', 'Ctrl+Z'],
    ['Shift+Mod+Z', '⇧⌘Z', 'Ctrl+Shift+Z'],
    ['Shift+Alt+L', '⌥⇧L', 'Alt+Shift+L'],
    ['N', 'N', 'N'],
    ['ArrowUp', '↑', '↑'],
    ['Backspace', '⌫', 'Backspace'],
    ['Delete', '⌦', 'Delete'],
  ])('%s → macOS %s, 그 밖 %s', (text, mac, other) => {
    expect(formatKey(text, true)).toBe(mac);
    expect(formatKey(text, false)).toBe(other);
  });
});
