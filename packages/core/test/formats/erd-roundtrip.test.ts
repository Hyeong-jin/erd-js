import { describe, expect, it } from 'vitest';
import {
  createFormatRegistry,
  erdAdapter,
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { groupSchema } from '../support/group-schema.js';
import { randomSchema } from '../support/random-schema.js';

const SCHEMA_COUNT = 1000;
const SEEDS = Array.from({ length: SCHEMA_COUNT }, (_, i) => 0x0e7d0000 + i);

/** 테이블 물리명 중복(design.md §4.4)도 섞은 무작위 스키마. "유효한 스키마"(spec.md §2)에 들어간다. */
function schemaFor(seed: number): Schema {
  return randomSchema(seed, { duplicateTableNames: true });
}

/** 실패한 시드와 이유를 모은다(acceptance.md 공통 조건: 실패 시 시드 출력). */
function failingSeeds(check: (seed: number) => void): string[] {
  const failures: string[] = [];
  for (const seed of SEEDS) {
    try {
      check(seed);
    } catch (error) {
      failures.push(`seed=0x${seed.toString(16)}: ${(error as Error).message.split('\n')[0]}`);
    }
  }
  return failures;
}

describe('AC-CORE-001 무손실 왕복 (M3 부분: JSON → erd → JSON 경로)', () => {
  it('생성기가 테이블 물리명 중복과 erd 참조 이름과 겹치는 이름을 만든다', () => {
    let duplicates = 0;
    let hashNames = 0;
    for (const seed of SEEDS) {
      const names = schemaFor(seed).tables.map((t) => t.physicalName);
      if (new Set(names).size < names.length) duplicates++;
      if (names.some((n) => /#\d+$/.test(n))) hashNames++;
    }
    expect(duplicates).toBeGreaterThan(50);
    expect(hashNames).toBeGreaterThan(5);
  });

  it('생성기가 보기 설정의 visibleFields(키 없음·값)와 tableShadow(키 없음·참·거짓)를 모두 만든다 (T-080)', () => {
    const fields = new Set<string>();
    const shadow = new Set<string>();
    for (const seed of SEEDS) {
      const view = schemaFor(seed).view;
      if (!view) continue;
      fields.add('visibleFields' in view ? 'value' : 'absent');
      shadow.add('tableShadow' in view ? String(view.tableShadow) : 'absent');
    }
    expect([...fields].sort()).toEqual(['absent', 'value']);
    expect([...shadow].sort()).toEqual(['absent', 'false', 'true']);
  });

  it(`무작위 스키마 ${SCHEMA_COUNT}개를 JSON → erd → JSON으로 바꾸면 원본과 깊은 비교로 같다 (실패 0)`, () => {
    const failures = failingSeeds((seed) => {
      const original = schemaFor(seed);
      const fromJson = parseJsonSchema(serializeJsonSchema(original));
      const result = parseErd(serializeErd(fromJson));
      if (result.errors.length > 0) {
        throw new Error(`parse errors: ${JSON.stringify(result.errors.slice(0, 3))}`);
      }
      const back = parseJsonSchema(serializeJsonSchema(result.schema));
      const diff = deepDiff(back, original);
      if (diff.length > 0) throw new Error(diff.slice(0, 3).join(' | '));
    });
    expect(failures).toEqual([]);
  });

  it('컬럼 꾸밈을 넣은 무작위 스키마도 JSON → erd → JSON 왕복이 같고 erd 글은 고정점이다 (SPEC-STYLE-001 AC-STY-004 (5))', () => {
    let styled = 0;
    const failures = failingSeeds((seed) => {
      const original = randomSchema(seed, { duplicateTableNames: true, columnStyles: true });
      if (original.tables.some((t) => t.columns.some((c) => c.style !== undefined))) styled++;
      const text = serializeErd(parseJsonSchema(serializeJsonSchema(original)));
      const result = parseErd(text);
      if (result.errors.length > 0) {
        throw new Error(`parse errors: ${JSON.stringify(result.errors.slice(0, 3))}`);
      }
      const diff = deepDiff(parseJsonSchema(serializeJsonSchema(result.schema)), original);
      if (diff.length > 0) throw new Error(diff.slice(0, 3).join(' | '));
      if (serializeErd(result.schema) !== text) throw new Error('not a fixed point');
      checkCanonicalShape(text);
    });
    expect(failures).toEqual([]);
    expect(styled).toBeGreaterThan(500);
  });

  // SPEC-EDIT-001 M3(REQ-EDIT-001, 형식 그대로): 접힌 그룹 G0(g1 collapsed)이 erd·JSON 왕복에서 같고, 펼친 그룹에는 키가 없다
  it('접힌 그룹([collapsed])이 erd → JSON 왕복에서 같고 펼친 그룹은 collapsed 키가 없다 (SPEC-EDIT-001 M3)', () => {
    const original = groupSchema();
    const folded: Schema = {
      ...original,
      groups: original.groups.map((g) => (g.id === 'g1' ? { ...g, collapsed: true } : g)),
    };
    const text = serializeErd(folded);
    expect(text).toContain('group g1 "주문 처리" [collapsed] { orders, order_item }');
    expect(text).toContain('group g2 "상품" { product }');
    const result = parseErd(text);
    expect(result.errors).toEqual([]);
    const back = result.schema;
    expect(deepDiff(back, folded)).toEqual([]);
    expect(back.groups.find((g) => g.id === 'g1')?.collapsed).toBe(true);
    expect('collapsed' in (back.groups.find((g) => g.id === 'g2') ?? {})).toBe(false);
    expect(deepDiff(parseJsonSchema(serializeJsonSchema(folded)), folded)).toEqual([]);
    expect(serializeErd(back)).toBe(text);
  });

  it('등록부의 erd 어댑터로도 같은 왕복이 된다', () => {
    const registry = createFormatRegistry();
    const adapter = registry.get('erd');
    expect(adapter).toBe(erdAdapter);
    const failures = failingSeeds((seed) => {
      const original = schemaFor(seed);
      const diff = deepDiff(adapter.parse(adapter.serialize(original)), original);
      if (diff.length > 0) throw new Error(diff.slice(0, 3).join(' | '));
    });
    expect(failures).toEqual([]);
  });

  it('erd 어댑터는 문법 오류가 있으면 줄 번호를 담은 INVALID_ERD 오류를 던진다', () => {
    let thrown: unknown;
    try {
      erdAdapter.parse('erd 1\ntable a {\n  x INT [nn\n}\n');
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toMatchObject({ code: 'INVALID_ERD' });
    expect((thrown as Error).message).toContain('line 3');
  });
});

/** 큰따옴표 문자열과 백틱 이름 밖의 글자만 남긴다(따옴표 안 이스케이프 포함). */
function outsideQuotes(line: string): string {
  let out = '';
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] as string;
    if (quote !== null) {
      if (ch === '\\') i++;
      else if (ch === quote) {
        quote = null;
        out += '\u0000';
      }
      continue;
    }
    if (ch === '"' || ch === '`') {
      quote = ch;
      out += '\u0000';
      continue;
    }
    out += ch;
  }
  return out;
}

/** 줄의 종류. 표준 모양의 요소 순서 검사에 쓴다. */
function lineKind(line: string, inTable: boolean): string {
  if (inTable) return 'table';
  const head = line.split(' ', 1)[0] ?? '';
  if (head === '---') return '---';
  if (head.startsWith('@')) return head;
  if (head === '}') return 'table';
  return head;
}

const ELEMENT_ORDER = [
  'erd',
  'table',
  'rel',
  'group',
  'area',
  '---',
  '@pos',
  '@id',
  '@view',
  '@meta',
  '@ext',
];

// plan.md §C.1 표의 고정 순서. 같은 표에 없는 키(name, scale, indexes)는 M3 해석 메모(progress.md §E.2 M3)로 끼워 넣은 자리다.
const ATTR_ORDER: Record<string, readonly string[]> = {
  column: ['pk', 'nn', 'unique', 'auto', 'default', 'precision', 'scale', 'note'],
  table: ['name', 'color', 'collapsed', 'note', 'indexes'],
  rel: ['linked', 'on_delete', 'on_update'],
  index: ['unique'],
  group: ['color', 'fill', 'collapsed'],
};

/**
 * 줄 끝 속성 목록 `[…]`의 키 목록. 문자열·백틱 안의 `[`·`,`는 무시한다.
 * `withValueOnly`이면 `키: 값` 모양만 키로 센다(관계의 `linked: a, b`처럼 값 목록이 쉼표로 이어지는 경우).
 */
function attrKeys(line: string, withValueOnly: boolean): string[] | null {
  const masked = outsideQuotes(line);
  const open = masked.lastIndexOf('[');
  if (open < 0 || !masked.trimEnd().endsWith(']')) return null;
  const inner = masked.slice(open + 1, masked.lastIndexOf(']'));
  return inner
    .split(', ')
    .filter((part) => !withValueOnly || part.includes(':'))
    .map((part) => part.split(':')[0]?.trim() ?? '')
    .filter((key) => /^[a-z_]+$/.test(key));
}

function checkCanonicalShape(text: string): void {
  if (text.includes('\r')) throw new Error('CR found');
  if (!text.endsWith('\n') || text.endsWith('\n\n')) throw new Error('bad block end');
  const lines = text.slice(0, -1).split('\n');
  let inTable = false;
  let lastRank = -1;
  for (const [i, line] of lines.entries()) {
    const indent = /^ */.exec(line)?.[0].length ?? 0;
    if (indent % 2 !== 0) throw new Error(`line ${i + 1}: odd indent`);
    if (/ {2,}/.test(outsideQuotes(line.slice(indent)))) {
      throw new Error(`line ${i + 1}: repeated spaces: ${line}`);
    }
    if (line === '' || line.endsWith(' '))
      throw new Error(`line ${i + 1}: blank or trailing space`);

    const kind = lineKind(line, inTable);
    const rank = ELEMENT_ORDER.indexOf(kind);
    if (rank < 0) throw new Error(`line ${i + 1}: unknown line kind ${kind}`);
    if (rank < lastRank) throw new Error(`line ${i + 1}: ${kind} out of order`);
    lastRank = rank;

    let attrKind: string | null = null;
    if (line.startsWith('table ')) attrKind = 'table';
    else if (line.startsWith('rel ')) attrKind = 'rel';
    else if (line.startsWith('group ')) attrKind = 'group';
    else if (line.startsWith('  index ')) attrKind = 'index';
    else if (inTable && line.startsWith('  ')) attrKind = 'column';
    if (attrKind !== null && !line.startsWith('area ')) {
      // group 줄은 끝이 `{ … }`이므로 속성 목록이 줄 끝에 오지 않는다. 속성만 잘라 확인한다.
      const target = attrKind === 'group' ? line.slice(0, line.lastIndexOf(' {')) : line;
      const keys =
        attrKeys(attrKind === 'table' ? target.slice(0, -2) : target, attrKind === 'rel') ?? [];
      const order = ATTR_ORDER[attrKind] ?? [];
      const ranks = keys.map((k) => order.indexOf(k));
      if (ranks.some((r) => r < 0) || ranks.some((r, j) => j > 0 && r <= (ranks[j - 1] ?? -1))) {
        throw new Error(`line ${i + 1}: attribute order ${keys.join(',')}`);
      }
    }

    if (line.startsWith('table ')) inTable = true;
    else if (line === '}') inTable = false;
  }
}

describe('AC-CORE-002 결정적 표준 모양 (erd 형식)', () => {
  it('같은 스키마를 erd로 두 번 쓰면 바이트 단위로 같다 (JSON도 함께)', () => {
    const failures = failingSeeds((seed) => {
      const schema = schemaFor(seed);
      if (serializeErd(schema) !== serializeErd(schemaFor(seed))) throw new Error('erd differs');
      if (serializeJsonSchema(schema) !== serializeJsonSchema(schemaFor(seed))) {
        throw new Error('json differs');
      }
    });
    expect(failures).toEqual([]);
  });

  it('erd 출력은 들여쓰기·공백·줄바꿈·요소 순서·속성 키 순서 규칙을 지킨다', () => {
    const failures = failingSeeds((seed) => checkCanonicalShape(serializeErd(schemaFor(seed))));
    expect(failures).toEqual([]);
  });

  it('erd로 읽은 뒤 다시 쓰면 처음 쓴 텍스트와 같다(표준 모양은 고정점)', () => {
    const failures = failingSeeds((seed) => {
      const text = serializeErd(schemaFor(seed));
      if (serializeErd(parseErd(text).schema) !== text) throw new Error('not a fixed point');
    });
    expect(failures).toEqual([]);
  });

  it('검사기 자체가 규칙 위반을 잡는다', () => {
    expect(() => checkCanonicalShape('erd 1\ntable a {\n  x  INT\n}\n---\n')).toThrow(/repeated/);
    expect(() => checkCanonicalShape('erd 1\nrel a(x) ||..o{ b(y)\ntable a {\n}\n---\n')).toThrow(
      /out of order/,
    );
    expect(() => checkCanonicalShape('erd 1\ntable a {\n  x INT [nn, pk]\n}\n---\n')).toThrow(
      /attribute order/,
    );
    expect(() => checkCanonicalShape('erd 1\r\n---\n')).toThrow(/CR/);
    expect(() => checkCanonicalShape('erd 1\ntable a {\n   x INT\n}\n---\n')).toThrow(/odd indent/);
  });
});
