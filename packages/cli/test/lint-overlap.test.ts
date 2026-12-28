// AC-AG2-008~012 (SPEC-AGENT-002 REQ-AG2-008~012, design.md §5) — 겹침 경고 셋.
// 사례 문서 S0(fixtures/overlap/s0-*.erd): member(컬럼 3), orders(컬럼 4), item(컬럼 2), 그룹 g1 { orders }, 영역 sales { member, orders }.
// 겹침 AC의 개수는 그 AC가 이름 붙인 코드 하나만 센다(acceptance.md §0 "개수 세기").
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { estimateTableSize, headlessTextMeasure, sizeViewOf } from '@erd-js/core/layout';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { corpus, coverageCases } from '../../core/test/formats/erd-diagnostics.cases.js';
import { objectRect } from '../src/tabs.js';
import { FIXTURES, runJson } from './helpers.js';
import type { JsonDiagnostic } from './helpers.js';

const OVERLAP_CODES = ['TABLE_OVERLAP', 'CANVAS_OBJECT_OVER_TABLE', 'GROUP_OVER_TABLE'];

const fixture = (name: string): string => readFileSync(`${FIXTURES}overlap/${name}`, 'utf8');

/** 표본 하나를 `erd check --json`으로 돌린 진단과 종료 코드 */
function check(name: string, text?: string): { code: number; diagnostics: JsonDiagnostic[] } {
  const extra: Record<string, string> = text === undefined ? {} : { [name]: text };
  const { code, doc } = runJson([text === undefined ? `overlap/${name}` : name], extra);
  return { code, diagnostics: doc.files[0]?.diagnostics ?? [] };
}

const only = (diagnostics: readonly JsonDiagnostic[], code: string): JsonDiagnostic[] =>
  diagnostics.filter((d) => d.code === code);

/** 표본 안 한 줄의 번호(1부터) */
function lineOf(text: string, row: string): number {
  const index = text.split('\n').indexOf(row);
  if (index < 0) throw new Error(`no line ${row}`);
  return index + 1;
}

/** 모든 진단의 공통 틀(D2): warning, finding, 기존 네 키, elementKind는 table */
function expectFrame(d: JsonDiagnostic): void {
  expect(d.severity).toBe('warning');
  expect(d.source).toBe('finding');
  expect(Object.keys(d.details)).toEqual(['elementKind', 'elementId', 'tableId', 'relatedIds']);
  expect(d.details['elementKind']).toBe('table');
  expect(d.element?.kind).toBe('table');
  // SPEC-LAYOUT-001 0.2.4 L23(D.2): 크기 문장이 공유 크기 모듈 규칙으로 바뀜(옛 "Sizes are estimated: …")
  expect(d.hint).toContain('Sizes follow the editor:');
}

/** 표본 안 테이블의 크기(erd check 겹침 사각형과 같은 공유 크기 모듈, Pretendard 폭 표, 스키마 보기 설정) */
function sizeIn(text: string, id: string): { width: number; height: number } {
  const schema = loadSchema(text, erdAdapter).schema;
  const table = schema.tables.find((t) => t.id === id);
  if (table === undefined) throw new Error(`no table ${id}`);
  return estimateTableSize(table, { measure: headlessTextMeasure, view: sizeViewOf(schema) });
}

describe('AC-AG2-008 TABLE_OVERLAP', () => {
  it('(a) 겹친 두 테이블: 전체 탭과 sales 탭(@apos 없음)에 하나씩, @pos orders 줄', () => {
    const text = fixture('s0-overlap.erd');
    const { code, diagnostics } = check('s0-overlap.erd');
    expect(code).toBe(1);
    const found = only(diagnostics, 'TABLE_OVERLAP');
    expect(found.map((d) => d.message)).toEqual([
      'table "orders" overlaps table "member" on the main canvas',
      'table "orders" overlaps table "member" in subject area "sales"',
    ]);
    for (const d of found) {
      expectFrame(d);
      expect(d.details['elementId']).toBe('orders');
      expect(d.details['tableId']).toBe('orders');
      expect(d.details['relatedIds']).toEqual(['member']);
      expect(d.line).toBe(lineOf(text, '@pos orders 100 40'));
      expect(d.sourceLine).toBe('@pos orders 100 40');
    }
  });

  // SPEC-LAYOUT-001 0.2.4 L23(D.2): 자리 줄을 새 member 높이(30 + 24 × 3 = 102, 옛 94)로 옮김
  it('(b) 변만 맞닿음(orders y = member 높이): 0개', () => {
    const text = fixture('s0-edge.erd');
    expect(lineOf(text, `@pos orders 0 ${sizeIn(text, 'member').height}`)).toBeGreaterThan(0);
    expect(only(check('s0-edge.erd').diagnostics, 'TABLE_OVERLAP')).toEqual([]);
  });

  it('(c) probe-overlap.erd: 1개 이상, 종료 코드 1', () => {
    const probe = readFileSync(new URL('./trials/probe-overlap.erd', import.meta.url), 'utf8');
    const { code, diagnostics } = check('probe-overlap.erd', probe);
    expect(only(diagnostics, 'TABLE_OVERLAP').length).toBeGreaterThanOrEqual(1);
    expect(code).toBe(1);
  });

  it('한 탭 안 쌍마다 하나만: 세 테이블이 모두 겹치면 쌍 셋', () => {
    const text = [
      'erd 1',
      'table a {',
      '  id INT [pk]',
      '}',
      'table b {',
      '  id INT [pk]',
      '}',
      'table c {',
      '  id INT [pk]',
      '}',
      '---',
      '@pos a 0 0',
      '@pos b 10 10',
      '@pos c 20 20',
      '',
    ].join('\n');
    const found = only(check('three.erd', text).diagnostics, 'TABLE_OVERLAP');
    expect(found.map((d) => [d.details['elementId'], d.details['relatedIds']])).toEqual([
      ['b', ['a']],
      ['c', ['a']],
      ['c', ['b']],
    ]);
  });
});

describe('AC-AG2-009 CANVAS_OBJECT_OVER_TABLE', () => {
  const text = fixture('s0-objects.erd');
  const found = only(check('s0-objects.erd').diagnostics, 'CANVAS_OBJECT_OVER_TABLE');

  it('(a) 앞 층 메모·(c) 반만 걸친 뒤 층 도형·(d) 글자: 하나씩, 그 물건의 @box 줄', () => {
    const byObject = new Map(found.map((d) => [(d.details['relatedIds'] as string[])[0], d]));
    expect([...byObject.keys()].sort()).toEqual(['n1', 't1', 'z2']);
    expect(byObject.get('n1')?.message).toBe('note "n1" covers table "member" on the main canvas');
    expect(byObject.get('z2')?.message).toBe('shape "z2" covers table "member" on the main canvas');
    expect(byObject.get('t1')?.message).toBe('text "t1" covers table "member" on the main canvas');
    for (const [id, d] of byObject) {
      expectFrame(d);
      expect(d.details['elementId']).toBe('member');
      expect(d.details['tableId']).toBe('member');
      expect(d.sourceLine?.startsWith(`@box ${id} `)).toBe(true);
      expect(d.line).toBe(lineOf(text, d.sourceLine as string));
    }
  });

  it('(b) 통째로 감싼 뒤 층 도형과 (e) 선은 0개, sales 탭 진단도 없다', () => {
    const related = found.map((d) => (d.details['relatedIds'] as string[])[0]);
    expect(related).not.toContain('z1');
    expect(related).not.toContain('l1');
    expect(found.filter((d) => d.message.includes('subject area'))).toEqual([]);
  });

  it('앞 층 물건은 통째로 감싸도 경고한다(D8은 뒤 층만)', () => {
    const front = text.replace('shape z1 rect "zone"', 'shape z1 rect "zone" [front]');
    const ids = only(check('front.erd', front).diagnostics, 'CANVAS_OBJECT_OVER_TABLE').map(
      (d) => (d.details['relatedIds'] as string[])[0],
    );
    expect(ids).toContain('z1');
  });

  it('영역에 둔 물건은 그 영역 탭에서만 본다', () => {
    const inArea = text
      .replace('note n1 "front note"', 'note n1 "front note" [area: "sales"]')
      .replace('shape z2 rect "half"', 'shape z2 rect "half" [area: "sales"]')
      .replace('text t1 "label"', 'text t1 "label" [area: "sales"]');
    const messages = only(check('area.erd', inArea).diagnostics, 'CANVAS_OBJECT_OVER_TABLE').map(
      (d) => d.message,
    );
    expect(messages.sort()).toEqual([
      'note "n1" covers table "member" in subject area "sales"',
      'shape "z2" covers table "member" in subject area "sales"',
      'text "t1" covers table "member" in subject area "sales"',
    ]);
  });
});

describe('AC-AG2-010 GROUP_OVER_TABLE', () => {
  it('펼친 g1: item 하나(위 여백 48에만 걸침), TABLE_OVERLAP 0개, item 자리 줄', () => {
    const text = fixture('s0-group.erd');
    const { diagnostics } = check('s0-group.erd');
    const found = only(diagnostics, 'GROUP_OVER_TABLE');
    expect(found).toHaveLength(1);
    const d = found[0] as JsonDiagnostic;
    expectFrame(d);
    expect(d.message).toBe(
      'group "g1" box covers table "item" that is not in the group on the main canvas',
    );
    expect(d.details['elementId']).toBe('item');
    expect(d.details['relatedIds']).toEqual(['g1']);
    expect(d.line).toBe(lineOf(text, '@pos item 10 20'));
    expect(only(diagnostics, 'TABLE_OVERLAP')).toEqual([]);
  });

  it('접은 g1: 0개', () => {
    expect(only(check('s0-group-collapsed.erd').diagnostics, 'GROUP_OVER_TABLE')).toEqual([]);
  });
});

describe('AC-AG2-011 탭과 크기 규칙', () => {
  it('(a) 전체 탭은 안 겹치고 sales 탭(@apos)에서 겹침: 1개, @apos sales orders 줄', () => {
    const text = fixture('s0-apos.erd');
    const found = only(check('s0-apos.erd').diagnostics, 'TABLE_OVERLAP');
    expect(found.map((d) => d.message)).toEqual([
      'table "orders" overlaps table "member" in subject area "sales"',
    ]);
    expect(found[0]?.line).toBe(lineOf(text, '@apos sales orders 10 10'));
    expect(found[0]?.sourceLine).toBe('@apos sales orders 10 10');
  });

  it('(b) 자리 없는 orders는 건너뛴다: 0개', () => {
    expect(only(check('s0-unplaced.erd').diagnostics, 'TABLE_OVERLAP')).toEqual([]);
  });

  // SPEC-LAYOUT-001 L11(D.2, SPEC-AGENT-002 0.1.6): 접힌 높이 = 머리 + 행 × 기본 키 수(지금 54, 옛 50). 자리 줄을 그 높이로 옮김
  it('(c) 접힌 member(기본 키 1 → 머리 + 행 하나) 바로 아래 orders: 두 탭 모두 0개', () => {
    const text = fixture('s0-collapsed-table.erd');
    const { height } = sizeIn(text, 'member');
    const header = sizeIn('erd 1\ntable t {\n}\n', 't').height;
    const row = sizeIn('erd 1\ntable t {\n  id INT [pk]\n}\n', 't').height - header;
    expect(height).toBe(header + row);
    expect(lineOf(text, `@pos orders 0 ${height}`)).toBeGreaterThan(0);
    expect(only(check('s0-collapsed-table.erd').diagnostics, 'TABLE_OVERLAP')).toEqual([]);
  });

  // SPEC-LAYOUT-001 L11(D.2): 폭은 erd check와 같은 측정(Pretendard 폭 표, 스키마 보기 설정)으로 잰 estimateTableSize
  it('폭은 estimateTableSize와 같다: 변에 붙이면 0개, 1 px 안으로 들이면 1개', () => {
    const base = fixture('s0-unplaced.erd');
    const { width } = sizeIn(base, 'member');
    const at = (x: number): number =>
      only(
        check('w.erd', `${base}@pos orders ${x} 0\n`).diagnostics.filter((d) =>
          d.message.endsWith('on the main canvas'),
        ),
        'TABLE_OVERLAP',
      ).length;
    expect(at(width)).toBe(0);
    expect(at(width - 1)).toBe(1);
  });
});

describe('AC-AG2-012 저장소 자료(골든 대조 부분)', () => {
  const overlaps = (name: string, text: string): string[] =>
    check(name, text)
      .diagnostics.filter((d) => OVERLAP_CODES.includes(d.code))
      .map((d) => `${d.code} ${d.message}`);

  it('진단 묶음 146 사례에 겹침 경고가 없다', () => {
    const cases = [...corpus, ...coverageCases];
    expect(cases).toHaveLength(146);
    for (const c of cases) expect(overlaps('schema.erd', c.input), c.id).toEqual([]);
  });

  it('예제와 평가 사례 .erd 파일에 겹침 경고가 없다', () => {
    const root = new URL('../../../', import.meta.url);
    const files = [
      ...readdirSync(new URL('examples/erd/', root))
        .filter((f) => f.endsWith('.erd'))
        .map((f) => `examples/erd/${f}`),
      ...readdirSync(new URL('packages/cli/eval/cases/', root)).flatMap((id) =>
        ['input.erd', 'fixed.erd'].map((f) => `packages/cli/eval/cases/${id}/${f}`),
      ),
    ];
    expect(files.length).toBeGreaterThan(20);
    for (const f of files) {
      expect(overlaps('schema.erd', readFileSync(new URL(f, root), 'utf8')), f).toEqual([]);
    }
  });
});

describe('높이 없는 메모·도형(JSON) 사각형', () => {
  it('편집기와 같이 최소 높이 24(canvasBoxHeight)로 잰다', () => {
    expect(objectRect({ id: 'n', kind: 'note', x: 10, y: 20, w: 100 }).h).toBe(24);
    expect(objectRect({ id: 's', kind: 'shape', x: 0, y: 0, w: 50, h: 60 }).h).toBe(60);
  });
});
