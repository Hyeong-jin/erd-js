// SPEC-REL-001 M4 기록: 관계 라벨을 켠 장면의 글리프 생성 시간·수(REQ-REL-021, AC-REL-021, SPEC-ENGINE-001 AC-ENG-006 (a) 개정 A13).
// 판정하지 않는다. AC-ENG-006 (a)의 판정 장면에는 관계 이름이 없고, 이 시험은 라벨 켬 장면의 숫자를 남기기만 한다(progress.md §E.2 M4).
// 장면: 테이블 60개(10 × 6 격자)와 관계 54개. 관계마다 처음 보는 한글 동사구(세 글자)를 둔다. 컬럼 수준 확대에서 라벨을 끄고 기다린 뒤 켜고 다시 기다린다.
import type { Schema } from '../src/model/types.js';
import { expect, test } from './support/fixtures.js';
import type { GlyphFrameRecord } from './support/harness-types.js';

/** 장면: 테이블 t0~t59, 관계 r0~r53(같은 줄 오른쪽 이웃으로), 동사구는 한글 음절 세 개(관계마다 다른 글자) */
function labelBench(): Schema {
  const tables = Array.from({ length: 60 }, (_, i) => ({
    id: `t${i}`,
    physicalName: `t${i}`,
    position: { x: (i % 10) * 320, y: Math.floor(i / 10) * 260 },
    columns: [
      { id: `t${i}.id`, physicalName: 'id', dataType: 'INT', nullable: false, primaryKey: true },
      { id: `t${i}.ref`, physicalName: 'ref', dataType: 'INT', nullable: true, primaryKey: false },
    ],
  }));
  const relationships = tables
    .filter((_, i) => i % 10 !== 9)
    .map((t, k) => {
      const i = Number(t.id.slice(1));
      const syllables = [0, 1, 2].map((j) => String.fromCodePoint(0xac00 + (k * 3 + j) * 37));
      return {
        id: `r${k}`,
        parentTableId: t.id,
        parentColumnIds: [`${t.id}.id`],
        childTableId: `t${i + 1}`,
        childColumnIds: [`t${i + 1}.ref`],
        ownedChildColumnIds: [],
        identifying: false,
        parentCardinality: 'one' as const,
        childCardinality: 'zeroOrMany' as const,
        phrase: { parent: syllables.join('') },
      };
    });
  // 라벨은 기본으로 켜져 있다(2026-12-31): 끈 채로 시작해 켤 때를 잰다
  const view = { names: 'logical', notation: 'ie', relationshipLabels: false } as const;
  return { version: 1, tables, relationships, groups: [], subjectAreas: [], view };
}

test('AC-REL-021 기록: 라벨 켬 장면의 글리프 생성 시간·수(판정 없음, AC-ENG-006 (a) 개정 A13)', async ({
  harness,
}) => {
  test.setTimeout(120_000);
  const result = await harness.evaluate(async (json) => {
    const h = window.erdHarness;
    await h.mount({ tables: 0, schema: JSON.parse(json) as Schema });
    await h.waitForWebFont();
    h.setViewport({ x: -40, y: -40, zoom: 1 });
    await h.settle();
    const from0 = h.frameCount() > 0 ? h.lastFrame().index + 1 : 1;
    await h.settle();
    const off = h.glyphTimeline(from0);
    const before = h.glyphChars().length;
    const from = h.frameCount() > 0 ? h.lastFrame().index + 1 : 1;
    h.setView({ relationshipLabels: true });
    await h.settle();
    return { off, on: h.glyphTimeline(from), before, after: h.glyphChars().length };
  }, JSON.stringify(labelBench()));
  const sum = (t: GlyphFrameRecord[]) => t.reduce((n, f) => n + f.generated, 0);
  const worst = (t: GlyphFrameRecord[]) => Math.max(0, ...t.map((f) => f.genMs));
  console.log(
    `[AC-REL-021] labels on: frames=${result.on.length} generated=${sum(result.on)} maxGenMs=${worst(result.on).toFixed(2)} ` +
      `genFrames=${result.on.filter((f) => f.generated > 0).length} drawnCharsBefore=${result.before} drawnCharsAfter=${result.after}`,
  );
  // 기록만 한다. 라벨을 켜면 새 글자를 만든다는 것만 확인한다(시간은 판정하지 않음)
  expect(sum(result.on)).toBeGreaterThan(0);
  expect(result.after).toBeGreaterThan(result.before);
});
