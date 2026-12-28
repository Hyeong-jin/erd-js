// 확장 아이콘 시험. 세 패키지(편집기, 마크다운, 팩)가 같은 128×128 PNG(scripts/render-icon.mjs가 assets/icon.svg에서 찍은 것)를
// 쓰고, package.json icon이 그 파일을 가리키는지 본다. vsce는 SVG 아이콘을 받지 않는다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repo = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
const PACKAGES = ['apps/vscode-extension', 'apps/vscode-markdown', 'apps/vscode-extension-pack'];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

describe('extension icon', () => {
  const first = readFileSync(repo(`${PACKAGES[0]}/images/icon.png`));

  it('is a 128×128 PNG with an alpha channel', () => {
    expect([...first.subarray(0, 8)]).toEqual(PNG_SIGNATURE);
    expect(first.toString('latin1', 12, 16)).toBe('IHDR');
    expect(first.readUInt32BE(16)).toBe(128);
    expect(first.readUInt32BE(20)).toBe(128);
    // 색 형식 6 = RGBA(둥근 모서리 밖은 투명)
    expect(first[25]).toBe(6);
  });

  it.each(PACKAGES)('%s ships the same PNG and points package.json icon at it', (dir) => {
    expect(readFileSync(repo(`${dir}/images/icon.png`)).equals(first)).toBe(true);
    const manifest = JSON.parse(readFileSync(repo(`${dir}/package.json`), 'utf8')) as {
      icon?: string;
    };
    expect(manifest.icon).toBe('images/icon.png');
  });

  it('keeps the SVG source next to the render script', () => {
    expect(readFileSync(repo('apps/vscode-common/assets/icon.svg'), 'utf8')).toMatch(
      /^<svg[^>]+width="128" height="128"/,
    );
  });
});
