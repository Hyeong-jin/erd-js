import { describe, expect, it } from 'vitest';
import {
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema, ViewSettings } from '../../src/model/index.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { createStore } from '../../src/model/store.js';

// 보기 설정의 항목 목록(visibleFields) 세 가지 상태 (SPEC-ENGINE-001 M6c, 막힘 E7-1).
// 사용자 결정(2026-11-09): CORE가 "fields= 없음"과 "명시적인 빈 목록"을 구분한다.
// - 없음(absent)   → 모델에 visibleFields 키가 없다. 엔진은 다섯 항목을 모두 보인다.
// - 빈 목록(empty) → visibleFields: []. .erd에는 `fields=()`로 쓴다. 엔진은 모두 숨긴다.
// - 목록(list)     → visibleFields: [...]. .erd에는 `fields=(...)`로 쓴다.

const base: Schema = {
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

const absent: ViewSettings = { names: 'both', notation: 'ie' };
const empty: ViewSettings = { names: 'both', notation: 'ie', visibleFields: [] };
const list: ViewSettings = { names: 'both', notation: 'ie', visibleFields: ['type', 'comment'] };

const STATES = [
  ['없음', absent],
  ['빈 목록', empty],
  ['목록', list],
] as const;

function erdRoundTrip(schema: Schema): Schema {
  const first = parseErd(serializeErd(schema));
  expect(first.errors).toEqual([]);
  return first.schema;
}

describe('.erd 보기 설정 항목 목록 세 가지 상태', () => {
  it('fields= 없는 @view는 visibleFields 키가 없는 보기 설정으로 읽는다', () => {
    const { schema, errors } = parseErd('erd 1\n---\n@view names=both notation=ie\n');
    expect(errors).toEqual([]);
    expect(schema.view).toEqual({ names: 'both', notation: 'ie' });
    expect(schema.view && 'visibleFields' in schema.view).toBe(false);
  });

  it('fields=()는 명시적인 빈 목록으로 읽는다', () => {
    const { schema, errors } = parseErd('erd 1\n---\n@view names=both notation=ie fields=()\n');
    expect(errors).toEqual([]);
    expect(schema.view).toEqual({ names: 'both', notation: 'ie', visibleFields: [] });
  });

  it('빈 목록은 fields=()로 쓰고, 없음은 fields=를 쓰지 않는다', () => {
    expect(serializeErd({ ...base, view: empty })).toContain(
      '@view names=both notation=ie fields=()',
    );
    const text = serializeErd({ ...base, view: absent });
    expect(text).toContain('@view names=both notation=ie');
    expect(text).not.toContain('fields=');
    expect(serializeErd({ ...base, view: list })).toContain('fields=(type, comment)');
  });

  for (const [label, view] of STATES) {
    it(`${label}: 쓰기 → 읽기 → 쓰기가 같은 상태·같은 텍스트로 돌아온다`, () => {
      const once = erdRoundTrip({ ...base, view });
      expect(once.view).toEqual(view);
      const twice = erdRoundTrip(once);
      expect(twice.view).toEqual(view);
      expect(serializeErd(twice)).toBe(serializeErd({ ...base, view }));
    });
  }
});

describe('JSON·YAML 보기 설정 항목 목록 세 가지 상태', () => {
  for (const [label, view] of STATES) {
    it(`${label}: JSON 쓰기 → 읽기가 같은 상태로 돌아온다`, () => {
      const text = serializeJsonSchema({ ...base, view });
      const back = parseJsonSchema(text);
      expect(back.view).toEqual(view);
      expect(serializeJsonSchema(back)).toBe(text);
    });

    it(`${label}: YAML 쓰기 → 읽기가 같은 상태로 돌아온다`, () => {
      const text = serializeYamlSchema({ ...base, view });
      const back = parseYamlSchema(text);
      expect(back.view).toEqual(view);
      expect(serializeYamlSchema(back)).toBe(text);
    });
  }

  it('visibleFields 키가 없는 JSON 보기 설정을 받아들인다(없음 = 키 없음)', () => {
    const text = JSON.stringify({ ...base, view: { names: 'logical', notation: 'idef1x' } });
    const back = parseJsonSchema(text);
    expect(back.view).toEqual({ names: 'logical', notation: 'idef1x' });
    expect(back.view && 'visibleFields' in back.view).toBe(false);
  });
});

// 보기 설정 테이블 그림자(tableShadow) 세 가지 상태 (SPEC-ENGINE-001 T-080, SPEC-CORE-001 design.md §3·§4.1, AC-CORE-001).
// 사용자 결정(2026-11-10): .erd 파일(@view)에 저장. 없음 = 키 없음(shadow= 안 씀), 참 = shadow=on, 거짓 = shadow=off.
// 왕복에서 false와 키 없음을 구분한다.
const shadowOn: ViewSettings = { names: 'logical', notation: 'ie', tableShadow: true };
const shadowOff: ViewSettings = { names: 'logical', notation: 'ie', tableShadow: false };
const shadowAbsent: ViewSettings = { names: 'logical', notation: 'ie' };

const SHADOW_STATES = [
  ['없음', shadowAbsent, null],
  ['켬', shadowOn, 'shadow=on'],
  ['끔', shadowOff, 'shadow=off'],
] as const;

describe('.erd 보기 설정 테이블 그림자(tableShadow) 세 가지 상태', () => {
  it('shadow=on은 true, shadow=off는 false, shadow=가 없으면 키가 없다', () => {
    const on = parseErd('erd 1\n---\n@view names=logical notation=ie shadow=on\n');
    expect(on.errors).toEqual([]);
    expect(on.schema.view).toEqual(shadowOn);
    const off = parseErd('erd 1\n---\n@view names=logical notation=ie shadow=off\n');
    expect(off.errors).toEqual([]);
    expect(off.schema.view).toEqual(shadowOff);
    const absent = parseErd('erd 1\n---\n@view names=logical notation=ie\n');
    expect(absent.errors).toEqual([]);
    expect(absent.schema.view && 'tableShadow' in absent.schema.view).toBe(false);
  });

  it('@view 키 순서는 names → notation → fields → viewport → area → shadow(shadow가 마지막)', () => {
    const view: ViewSettings = {
      names: 'both',
      notation: 'idef1x',
      visibleFields: ['type'],
      viewport: { x: 1, y: 2, zoom: 1.5 },
      subjectAreaId: 'a1',
      tableShadow: true,
    };
    const text = serializeErd({
      ...base,
      subjectAreas: [{ id: 'a1', name: 'A', tableIds: [] }],
      view,
    });
    expect(text).toContain(
      '@view names=both notation=idef1x fields=(type) viewport=(1, 2, 1.5) area=a1 shadow=on',
    );
  });

  for (const [label, view, token] of SHADOW_STATES) {
    it(`${label}: 직렬화 결과의 @view 줄이 ${token ?? 'shadow='} ${token ? '를 담는다' : '를 담지 않는다'}`, () => {
      const line = serializeErd({ ...base, view })
        .split('\n')
        .find((l) => l.startsWith('@view')) as string;
      if (token === null) expect(line).not.toContain('shadow=');
      else expect(line.endsWith(` ${token}`)).toBe(true);
    });

    it(`${label}: .erd 쓰기 → 읽기 → 쓰기가 같은 상태·같은 텍스트로 돌아온다`, () => {
      const once = erdRoundTrip({ ...base, view });
      expect(once.view).toEqual(view);
      const twice = erdRoundTrip(once);
      expect(twice.view).toEqual(view);
      expect(serializeErd(twice)).toBe(serializeErd({ ...base, view }));
    });

    it(`${label}: JSON·YAML 쓰기 → 읽기가 같은 상태로 돌아온다`, () => {
      const json = serializeJsonSchema({ ...base, view });
      const fromJson = parseJsonSchema(json);
      expect(fromJson.view).toEqual(view);
      expect(serializeJsonSchema(fromJson)).toBe(json);
      const yaml = serializeYamlSchema({ ...base, view });
      const fromYaml = parseYamlSchema(yaml);
      expect(fromYaml.view).toEqual(view);
      expect(serializeYamlSchema(fromYaml)).toBe(yaml);
    });
  }

  it.each([
    ['on·off 밖의 값', '@view names=logical notation=ie shadow=yes', /expected one of on, off/],
    [
      '같은 키 두 번',
      '@view names=logical notation=ie shadow=on shadow=off',
      /duplicate view setting "shadow"/,
    ],
  ])('%s는 그 @view 줄의 문법 오류다', (_label, line, message) => {
    const { schema, errors } = parseErd(`erd 1\n---\n${line}\n`);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.line).toBe(3);
    expect(errors[0]?.message).toMatch(message);
    expect(schema.view).toBeUndefined();
  });

  it('JSON·YAML의 tableShadow가 참·거짓이 아니면(문자열 "on") 위치를 담은 INVALID_SCHEMA 오류다', () => {
    const bad = { ...base, view: { names: 'logical', notation: 'ie', tableShadow: 'on' } };
    expect(() => parseJsonSchema(JSON.stringify(bad))).toThrow(/\$\.view\.tableShadow/);
    try {
      parseJsonSchema(JSON.stringify(bad));
    } catch (error) {
      expect((error as { code?: string }).code).toBe('INVALID_SCHEMA');
    }
    expect(() =>
      parseYamlSchema(
        'version: 1\ntables: []\nrelationships: []\ngroups: []\nsubjectAreas: []\nview:\n  names: logical\n  notation: ie\n  tableShadow: "on"\n',
      ),
    ).toThrow(/\$\.view\.tableShadow/);
  });
});

describe('setView 명령의 tableShadow 값 검사', () => {
  it('참·거짓은 받아 모델에 남기고, 그 밖의 값은 모델을 바꾸지 않고 INVALID_VALUE로 거부한다', () => {
    const store = createStore(base);
    const on = store.execute({ type: 'setView', view: shadowOn });
    expect(on.ok).toBe(true);
    expect(store.getSchema().view).toEqual(shadowOn);
    const before = store.getSchema();
    for (const value of ['on', 1, null]) {
      const r = store.execute({
        type: 'setView',
        view: { names: 'logical', notation: 'ie', tableShadow: value as unknown as boolean },
      });
      expect(r.ok ? 'ok' : r.reason.code).toBe('INVALID_VALUE');
      expect(store.getSchema()).toBe(before);
    }
    expect(store.undo()).not.toBeNull();
    expect(store.getSchema().view).toBeUndefined();
  });
});
