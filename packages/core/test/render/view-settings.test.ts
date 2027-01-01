import { describe, expect, it } from 'vitest';
import { createStore } from '../../src/model/store.js';
import type { Schema } from '../../src/model/types.js';
import {
  DEFAULT_VISIBLE_FIELDS,
  VISIBLE_FIELD_NAMES,
  displayNames,
  resolveView,
  viewCommand,
  viewOf,
} from '../../src/render/view-settings.js';

// 보기 설정 (SPEC-ENGINE-001 T-049, design.md §3.3·§8.1, REQ-ENG-017·021).
// 보기 설정은 모델의 Schema.view(SPEC-CORE-001)에 있고, 엔진은 SPEC-CORE-001 setView 명령으로만 바꾼다.

const base: Schema = {
  version: 1,
  tables: [{ id: 't', physicalName: 't', columns: [] }],
  relationships: [],
  groups: [],
  subjectAreas: [{ id: 'sa', name: '영역', tableIds: ['t'] }],
};

describe('보기 설정 읽기', () => {
  it('보기 설정이 없으면 논리명, IE, 다섯 항목 모두(주석 포함, M6c 사용자 결정), 영역 없음', () => {
    expect(VISIBLE_FIELD_NAMES).toEqual(['type', 'pk', 'nn', 'default', 'comment']);
    expect(DEFAULT_VISIBLE_FIELDS).toEqual(['type', 'pk', 'nn', 'default', 'comment']);
    const v = resolveView(base);
    expect(v.names).toBe('logical');
    expect(v.notation).toBe('ie');
    expect(v.fields).toEqual({ type: true, pk: true, nn: true, default: true, comment: true });
    expect(v.subjectAreaId).toBeNull();
    expect(v.areaTables).toBeNull();
    expect(viewOf(base)).toEqual({
      names: 'logical',
      notation: 'ie',
      visibleFields: ['type', 'pk', 'nn', 'default', 'comment'],
      subjectAreaId: null,
      tableShadow: true,
      // SPEC-REL-001 M4 개정 A9: 관계 라벨(키 없음 = 켬, 2026-12-31 사용자 결정)
      relationshipLabels: true,
      relationshipSides: true,
    });
    expect(v.tableShadow).toBe(true);
    expect(v.relationshipLabels).toBe(true);
  });

  it('보기 설정의 항목 목록은 적힌 그대로다(빈 목록 = 모두 숨김). 모르는 이름은 그리기에 쓰지 않는다', () => {
    const v = resolveView({
      ...base,
      view: { names: 'physical', notation: 'idef1x', visibleFields: ['comment', 'x'] },
    });
    expect(v.names).toBe('physical');
    expect(v.notation).toBe('idef1x');
    expect(v.fields).toEqual({ type: false, pk: false, nn: false, default: false, comment: true });
    expect(
      resolveView({ ...base, view: { names: 'both', notation: 'ie', visibleFields: [] } }).fields,
    ).toEqual({ type: false, pk: false, nn: false, default: false, comment: false });
  });

  it('주제 영역을 고르면 영역 테이블 집합을 준다. 없는 영역이면 필터 없음', () => {
    const v = resolveView({
      ...base,
      view: { names: 'both', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    expect(v.subjectAreaId).toBe('sa');
    expect([...(v.areaTables ?? [])]).toEqual(['t']);
    const gone = resolveView({
      ...base,
      subjectAreas: [],
      view: { names: 'both', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    });
    expect(gone.areaTables).toBeNull();
  });
});

describe('표시 이름', () => {
  it('논리·물리·둘 다(논리명 앞, 물리명 뒤. 논리명이 없으면 물리명 하나)', () => {
    const a = { logicalName: '고객', physicalName: 'customer' };
    expect(displayNames(a, 'logical')).toEqual({ primary: '고객', secondary: null });
    expect(displayNames(a, 'physical')).toEqual({ primary: 'customer', secondary: null });
    expect(displayNames(a, 'both')).toEqual({ primary: '고객', secondary: 'customer' });
    const b = { physicalName: 'customer' };
    expect(displayNames(b, 'logical')).toEqual({ primary: 'customer', secondary: null });
    expect(displayNames(b, 'both')).toEqual({ primary: 'customer', secondary: null });
  });
});

describe('보기 설정 바꾸기 명령', () => {
  it('준 키만 바꾸고 나머지(화면 위치·모르는 필드)는 지킨다. SPEC-CORE-001 setView 명령 하나', () => {
    const schema: Schema = {
      ...base,
      view: {
        names: 'logical',
        notation: 'ie',
        visibleFields: ['type'],
        viewport: { x: 1, y: 2, zoom: 3 },
        extra: { k: 1 },
      },
    };
    const r = viewCommand(schema, { notation: 'idef1x', subjectAreaId: 'sa' });
    expect(r).toEqual({
      ok: true,
      command: {
        type: 'setView',
        view: {
          names: 'logical',
          notation: 'idef1x',
          visibleFields: ['type'],
          viewport: { x: 1, y: 2, zoom: 3 },
          extra: { k: 1 },
          subjectAreaId: 'sa',
        },
      },
    });
    const store = createStore(schema);
    if (!r.ok || !r.command) throw new Error('no command');
    expect(store.execute(r.command).ok).toBe(true);
    expect(viewOf(store.getSchema()).notation).toBe('idef1x');
  });

  it('subjectAreaId: null이면 필터를 지운다. 바뀌는 것이 없으면 명령이 없다', () => {
    const schema: Schema = {
      ...base,
      view: { names: 'both', notation: 'ie', visibleFields: [], subjectAreaId: 'sa' },
    };
    const r = viewCommand(schema, { subjectAreaId: null });
    if (!r.ok || !r.command || r.command.type !== 'setView') throw new Error('no command');
    expect(r.command.view && 'subjectAreaId' in r.command.view).toBe(false);
    expect(viewCommand(schema, { names: 'both' })).toEqual({ ok: true, command: null });
    // 보기 설정이 없을 때 기본값과 같은 값을 주면 명령이 없다
    expect(viewCommand(base, { notation: 'ie', names: 'logical' })).toEqual({
      ok: true,
      command: null,
    });
  });

  it('잘못된 값은 거부 이유로 돌려준다(명령 없음)', () => {
    const bad = viewCommand(base, { names: 'all' as never });
    expect(bad.ok).toBe(false);
    if (bad.ok) throw new Error('unexpected');
    expect(bad.reason.code).toBe('INVALID_VALUE');
    expect(viewCommand(base, { notation: 'uml' as never }).ok).toBe(false);
    expect(viewCommand(base, { visibleFields: [1] as never }).ok).toBe(false);
    expect(viewCommand(base, { subjectAreaId: 3 as never }).ok).toBe(false);
  });

  it('항목 목록은 사본으로 담는다(호출자 배열을 고쳐도 명령이 바뀌지 않음)', () => {
    const fields = ['type'];
    const r = viewCommand(base, { visibleFields: fields });
    fields.push('nn');
    if (!r.ok || !r.command || r.command.type !== 'setView') throw new Error('no command');
    expect(r.command.view?.visibleFields).toEqual(['type']);
  });
});

// 테이블 그림자 보기 설정(T-081, design.md §3.3.3·§8.2, D-19). 키가 없으면 끔(사용자 확인 대기, T-074).
describe('보기 설정 tableShadow', () => {
  const shadowView = (tableShadow?: boolean): Schema => ({
    ...base,
    view: {
      names: 'logical',
      notation: 'ie',
      viewport: { x: 1, y: 2, zoom: 3 },
      extra: { k: 1 },
      ...(tableShadow === undefined ? {} : { tableShadow }),
    },
  });

  it('getView·그리기용 보기 설정: 키 없음 = true(기본으로 켬), 참이면 true, 거짓이면 false', () => {
    expect(viewOf(shadowView()).tableShadow).toBe(true);
    expect(resolveView(shadowView()).tableShadow).toBe(true);
    expect(viewOf(shadowView(true)).tableShadow).toBe(true);
    expect(resolveView(shadowView(true)).tableShadow).toBe(true);
    expect(viewOf(shadowView(false)).tableShadow).toBe(false);
  });

  it('true·false는 그 값으로, null은 모델 키를 지운다. 나머지 키(화면 위치·모르는 필드)는 지킨다', () => {
    const on = viewCommand(shadowView(), { tableShadow: true });
    if (!on.ok || !on.command || on.command.type !== 'setView') throw new Error('no command');
    expect(on.command.view).toEqual({
      names: 'logical',
      notation: 'ie',
      viewport: { x: 1, y: 2, zoom: 3 },
      extra: { k: 1 },
      tableShadow: true,
    });
    const off = viewCommand(shadowView(true), { tableShadow: false });
    if (!off.ok || !off.command || off.command.type !== 'setView') throw new Error('no command');
    expect(off.command.view?.tableShadow).toBe(false);
    const cleared = viewCommand(shadowView(false), { tableShadow: null });
    if (!cleared.ok || !cleared.command || cleared.command.type !== 'setView')
      throw new Error('no command');
    expect(cleared.command.view && 'tableShadow' in cleared.command.view).toBe(false);
  });

  it('모델 상태가 그대로면 명령이 없다(false와 키 없음은 다른 상태)', () => {
    expect(viewCommand(shadowView(true), { tableShadow: true })).toEqual({
      ok: true,
      command: null,
    });
    expect(viewCommand(shadowView(), { tableShadow: null })).toEqual({ ok: true, command: null });
    const explicit = viewCommand(shadowView(), { tableShadow: false });
    if (!explicit.ok || !explicit.command || explicit.command.type !== 'setView')
      throw new Error('no command');
    expect(explicit.command.view?.tableShadow).toBe(false);
  });

  it('다른 키를 바꿔도 tableShadow는 그대로 남는다', () => {
    const r = viewCommand(shadowView(true), { notation: 'idef1x' });
    if (!r.ok || !r.command || r.command.type !== 'setView') throw new Error('no command');
    expect(r.command.view?.tableShadow).toBe(true);
  });

  it('참·거짓·null이 아니면 INVALID_VALUE(명령 없음)', () => {
    for (const value of ['on', 1, {}]) {
      const r = viewCommand(shadowView(), { tableShadow: value as never });
      expect(r.ok ? 'ok' : r.reason.code).toBe('INVALID_VALUE');
    }
  });

  it('SPEC-CORE-001 setView 명령 하나라 실행 취소 한 번으로 돌아간다', () => {
    const store = createStore(shadowView());
    const r = viewCommand(store.getSchema(), { tableShadow: false });
    if (!r.ok || !r.command) throw new Error('no command');
    expect(store.execute(r.command).ok).toBe(true);
    expect(viewOf(store.getSchema()).tableShadow).toBe(false);
    expect(store.undo()).not.toBeNull();
    expect(viewOf(store.getSchema()).tableShadow).toBe(true);
    const after = store.getSchema().view;
    expect(after !== undefined && 'tableShadow' in after).toBe(false);
  });
});
