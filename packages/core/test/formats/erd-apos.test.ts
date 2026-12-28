// SPEC-AREA-001 M1 AC-AREA-002·003 — `.erd` `@apos` 줄 쓰기·읽기·오류(REQ-AREA-002·003, design.md §2.2).
// 바이트 기준 두 고정 파일(erd-bytes-baseline.json, A0_PRIME_ERD_BASE)은 이 SPEC 코드가 들어가기 전 빌드(1dc65a2)로 만들었다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd, serializeJsonSchema } from '../../src/model/index.js';
import { a0, A0_ERD, A0_PRIME_ERD_BASE, a0Prime } from '../support/area-schema.js';

interface Baseline {
  files: Record<string, { erd: string; json: string }>;
}

const baseline = JSON.parse(
  readFileSync(new URL('./fixtures/erd-bytes-baseline.json', import.meta.url), 'utf8'),
) as Baseline;
const repoRoot = new URL('../../../../', import.meta.url);
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

describe('AC-AREA-002 @apos 쓰기와 바이트 동일성', () => {
  it('(1) A0 → @apos 두 줄이 영역·tableIds 차례로 마지막 @pos 다음, 첫 @id 앞에 든다', () => {
    const text = serializeErd(a0());
    expect(text).toBe(A0_ERD);
    const lines = text.split('\n');
    const apos = lines.filter((l) => l.startsWith('@apos '));
    expect(apos).toEqual(['@apos a1 orders 40 40', '@apos a1 order_item 40 260']);
    const lastPos = lines.length - 1 - [...lines].reverse().findIndex((l) => l.startsWith('@pos '));
    const firstId = lines.findIndex((l) => l.startsWith('@id '));
    expect(lines.indexOf('@apos a1 orders 40 40')).toBe(lastPos + 1);
    expect(lines.indexOf('@apos a1 order_item 40 260')).toBe(firstId - 1);
  });

  it('(2) A0′ → 기준 빌드 출력과 바이트까지 같고 @apos가 없다', () => {
    const text = serializeErd(a0Prime());
    expect(text).toBe(A0_PRIME_ERD_BASE);
    expect(text).not.toContain('@apos');
  });

  it('(3) git ls-files *.erd 43개를 읽어 .erd·JSON으로 다시 쓴 출력의 SHA-256이 기준과 같다', () => {
    const files = Object.keys(baseline.files);
    expect(files).toHaveLength(43);
    for (const file of files) {
      const { schema } = parseErd(readFileSync(new URL(file, repoRoot), 'utf8'));
      expect(
        { erd: sha256(serializeErd(schema)), json: sha256(serializeJsonSchema(schema)) },
        file,
      ).toEqual(baseline.files[file]);
    }
  });

  it('(4) A0 출력을 읽고 다시 쓰면 같은 바이트이고 모델이 A0와 같다', () => {
    const result = parseErd(A0_ERD);
    expect(result.errors).toEqual([]);
    expect(result.schema).toEqual(a0());
    expect(serializeErd(result.schema)).toBe(A0_ERD);
  });

  it('(5) @apos 두 줄을 첫 @pos 앞으로 옮긴 글도 오류 없이 읽히고 (1)의 바이트로 다시 쓴다', () => {
    const lines = A0_ERD.split('\n');
    const apos = lines.filter((l) => l.startsWith('@apos '));
    const rest = lines.filter((l) => !l.startsWith('@apos '));
    const at = rest.findIndex((l) => l.startsWith('@pos '));
    const moved = [...rest.slice(0, at), ...apos, ...rest.slice(at)].join('\n');
    const result = parseErd(moved);
    expect(result.errors).toEqual([]);
    expect(serializeErd(result.schema)).toBe(A0_ERD);
  });
});

describe('AC-AREA-003 @apos 오류', () => {
  const appendedLine = A0_ERD.split('\n').length;

  it.each([
    ['(1) 없는 영역', '@apos zz orders 1 1', 63],
    ['(2) 없는 테이블', '@apos a1 nope 1 1', 40],
    ['(3) 영역 소속이 아닌 테이블', '@apos a1 member 1 1', 64],
    ['(4) 같은 영역·테이블의 둘째 줄', '@apos a1 orders 9 9', 65],
  ] as const)('%s: 그 줄의 코드 %s, 나머지 모델은 A0와 같다', (_name, line, code) => {
    const result = parseErd(`${A0_ERD}${line}\n`);
    expect(result.errors.map((e) => [e.line, e.code])).toEqual([[appendedLine, code]]);
    expect(result.schema).toEqual(a0());
    const a1 = result.schema.subjectAreas.find((a) => a.id === 'a1');
    expect(a1?.positions?.['orders']).toEqual({ x: 40, y: 40 });
  });
});
