// 미리보기 블록 키 시험 (SPEC-MDVIEW-001 AC-MDV-019 (1), design.md §7.4).
// 키는 블록 원문 FNV-1a 해시와, 같은 원문 블록 사이의 출현 순번이다.
import { describe, expect, it } from 'vitest';
import { blockHash, blockKeys } from '../src/logic/preview-keys.ts';

const A = 'erd 1\ntable a {\n}\n';
const B = 'erd 1\ntable b {\n}\n';

describe('blockKeys (AC-MDV-019 (1))', () => {
  it('gives [A, B, A] the keys A#0, B#0, A#1 — the source hash plus the occurrence among equal sources', () => {
    const keys = blockKeys([A, B, A]);
    expect(keys).toEqual([`${blockHash(A)}#0`, `${blockHash(B)}#0`, `${blockHash(A)}#1`]);
    expect(new Set(keys).size).toBe(3);
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{8}#\d+$/);
  });

  it('hashes deterministically and separates different sources', () => {
    expect(blockHash(A)).toBe(blockHash(`${A}`));
    expect(blockHash(A)).not.toBe(blockHash(B));
    expect(blockHash('')).toBe('811c9dc5');
  });

  it('keeps the same key for a block when only other blocks move', () => {
    expect(blockKeys([B, A, A])[2]).toBe(blockKeys([A, B, A])[2]);
    expect(blockKeys([])).toEqual([]);
  });
});
