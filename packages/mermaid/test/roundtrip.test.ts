// AC-MMD-010 표준 모양과 고정점 (REQ-MMD-010, design.md §6.6, §9.1).
// 표준 출력 파일을 다시 만들려면 MERMAID_GOLDEN_UPDATE=1로 이 시험을 돌린다(만든 뒤 사람이 읽어 확인한다).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateSchema } from '@erd-js/core/model';
import type { Schema, Table } from '@erd-js/core/model';
import { randomSchema } from '../../core/test/support/random-schema.js';
import { read, write, must } from './support.js';

const fixtures = new URL('./fixtures/', import.meta.url);
const golden = new URL('./golden/', import.meta.url);
const FIXTURES = readdirSync(fixtures)
  .filter((f) => f.endsWith('.mmd'))
  .sort();
const UPDATE = process.env.MERMAID_GOLDEN_UPDATE === '1';

/** 표준 모양 검사: erDiagram\n으로 시작, \n 하나로 끝, 빈 줄·\r 없음, 문장 4칸·속성 8칸 */
function canonical(text: string): void {
  expect(text.startsWith('erDiagram\n')).toBe(true);
  expect(text.endsWith('\n')).toBe(true);
  expect(text.endsWith('\n\n')).toBe(false);
  expect(text).not.toContain('\r');
  const lines = text.slice(0, -1).split('\n').slice(1);
  let inBlock = false;
  for (const line of lines) {
    expect(line.trim()).not.toBe('');
    if (inBlock && line === '    }') inBlock = false;
    else if (inBlock) expect(line).toMatch(/^ {8}\S/);
    else {
      expect(line).toMatch(/^ {4}\S/);
      if (line.endsWith(' {')) inBlock = true;
    }
  }
}

const markerFree = (s: Schema): boolean => !JSON.stringify(s).includes('"erd-js:mermaid"');
const table = (s: Schema, id: string): Table => must(s.tables.find((t) => t.id === id));

describe('AC-MMD-010 고정 데이터 → 표준 출력 파일', () => {
  it.each(FIXTURES)('%s', (name) => {
    const r0 = read(readFileSync(new URL(name, fixtures), 'utf8')).schema;
    const first = write(r0);
    const file = new URL(name, golden);
    if (UPDATE || !existsSync(file)) writeFileSync(file, first);
    expect(first).toBe(readFileSync(file, 'utf8'));
    canonical(first);
    // R0도 고정점 대상 (나): serialize(read(serialize(R0))) === serialize(R0)
    expect(write(read(first).schema)).toBe(first);
  });
});

describe('AC-MMD-010 무작위 스키마 200개(씨앗 1~200) 고정점', () => {
  // randomSchema는 씨앗 넷에서 관계 ID가 겹친 스키마(REL_ID_DUPLICATE, invalid)를 만든다. AC-MMD-010 문장은 200개 모두 유효하다고 보지만
  // 실제로는 아니어서 M2 보고에 막힘으로 올렸다(D-NEW-1). 이 넷은 고정점 대상 (가) 밖이지만 아래 고정점 확인은 200개 모두에 한다
  const OUTSIDE: Record<number, string> = {
    32: 'REL_ID_DUPLICATE',
    78: 'REL_ID_DUPLICATE',
    119: 'REL_ID_DUPLICATE',
    167: 'REL_ID_DUPLICATE',
  };
  it('두 번 쓰면 같고, 다시 읽어 쓰면 같으며, 다시 읽을 때 이슈 0건', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = randomSchema(seed);
      // 고정점 대상 (가): invalid 결과 없음, 어댑터 표시 없음
      const invalid = validateSchema(s).filter((f) => f.severity === 'invalid');
      expect(
        invalid.map((f) => f.code),
        `seed ${seed}`,
      ).toEqual(OUTSIDE[seed] === undefined ? [] : [OUTSIDE[seed]]);
      expect(markerFree(s), `seed ${seed}`).toBe(true);
      const first = write(s);
      expect(write(s), `seed ${seed}`).toBe(first);
      canonical(first);
      const back = read(first);
      expect(back.errors, `seed ${seed}`).toEqual([]);
      expect(write(back.schema), `seed ${seed}`).toBe(first);
    }
  });
});

describe('AC-MMD-010 plan-audit 반례', () => {
  it('N1: 관계 둘 모두 rel 줄, y의 FK가 빠지고 CUSTOMER 관계는 지은 컬럼에 붙는다', () => {
    const r0 = read(readFileSync(new URL('counter-n1.mmd', fixtures), 'utf8')).schema;
    const first = write(r0);
    expect(first).toContain('    %% erd-js:rel 1 "CUSTOMER"("id") "ORDER"(+"CUSTOMER_id")\n');
    expect(first).toContain('    %% erd-js:rel 2 "P2"("id") "ORDER"("P2_id")\n');
    expect(first).toContain('        int y\n');
    // 식별 관계(--)라 core 규칙이 고른 컬럼을 PK로 바꾼다(design.md §6.5, plan.md R14)
    expect(first).toContain('        int P2_id PK, FK\n');
    const back = read(first).schema;
    const order = table(back, 'ORDER');
    const rel = must(back.relationships.find((r) => r.parentTableId === 'CUSTOMER'));
    const child = must(order.columns.find((c) => c.id === rel.childColumnIds[0]));
    expect(child.physicalName).toBe('CUSTOMER_id');
    expect(child.extra).toEqual({ 'erd-js:mermaid': { synthetic: true } });
    expect(write(back)).toBe(first);
  });

  it('바: 키 타입 string이 사슬을 따라 이어지고 다시 읽을 때 이슈 0건, A_id_2 없음', () => {
    const r0 = read(readFileSync(new URL('counter-chain.mmd', fixtures), 'utf8')).schema;
    const type = (s: Schema, t: string): string =>
      must(table(s, t).columns.find((c) => c.physicalName === 'A_id')).dataType;
    expect([type(r0, 'B'), type(r0, 'C')]).toEqual(['string', 'string']);
    const first = write(r0);
    expect(first).toContain('    %% erd-js:rel 1 "B"(+"A_id") "C"(+"A_id")\n');
    expect(first).toContain('    %% erd-js:rel 2 "A"("id") "B"(+"A_id")\n');
    const back = read(first);
    expect(back.errors).toEqual([]);
    expect([type(back.schema, 'B'), type(back.schema, 'C')]).toEqual(['string', 'string']);
    for (const id of ['B', 'C']) {
      expect(table(back.schema, id).columns).toHaveLength(table(r0, id).columns.length);
      expect(table(back.schema, id).columns.some((c) => c.physicalName === 'A_id_2')).toBe(false);
    }
    expect(write(back.schema)).toBe(first);
  });
});
