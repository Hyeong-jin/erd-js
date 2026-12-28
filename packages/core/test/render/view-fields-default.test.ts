import { describe, expect, it } from 'vitest';
import { createStore, parseErd } from '../../src/model/index.js';
import type { Schema } from '../../src/model/types.js';
import { resolveView, viewCommand, viewOf } from '../../src/render/view-settings.js';

// 항목 목록 기본값 (SPEC-ENGINE-001 M6c, 막힘 E7-1). 사용자 결정(2026-11-09):
// - fields= 없음(visibleFields 키 없음) → 다섯 항목 모두 보임
// - 명시적인 빈 목록 → 모두 숨김
// - @view 줄이 아예 없음 → 다섯 항목 모두 보임(주석 포함)

const ALL = { type: true, pk: true, nn: true, default: true, comment: true };
const NONE = { type: false, pk: false, nn: false, default: false, comment: false };

const base: Schema = {
  version: 1,
  tables: [{ id: 't', physicalName: 't', columns: [] }],
  relationships: [],
  groups: [],
  subjectAreas: [],
};

describe('엔진의 항목 목록 해석', () => {
  it('보기 설정에 항목 목록이 없으면 다섯 항목 모두 보인다', () => {
    const schema: Schema = { ...base, view: { names: 'physical', notation: 'idef1x' } };
    expect(resolveView(schema).fields).toEqual(ALL);
    expect(viewOf(schema).visibleFields).toEqual(['type', 'pk', 'nn', 'default', 'comment']);
  });

  it('명시적인 빈 목록이면 모두 숨긴다', () => {
    const schema: Schema = {
      ...base,
      view: { names: 'physical', notation: 'ie', visibleFields: [] },
    };
    expect(resolveView(schema).fields).toEqual(NONE);
    expect(viewOf(schema).visibleFields).toEqual([]);
  });

  it('보기 설정이 아예 없으면 다섯 항목 모두 보인다(주석 포함)', () => {
    expect(resolveView(base).fields).toEqual(ALL);
    expect(viewOf(base).visibleFields).toEqual(['type', 'pk', 'nn', 'default', 'comment']);
  });

  it('.erd 파일: @view 줄이 없으면 다섯, fields= 없으면 다섯, fields=()이면 없음', () => {
    const noView = parseErd('erd 1\ntable t {\n  id INT [pk]\n}\n');
    expect(noView.errors).toEqual([]);
    expect(resolveView(noView.schema).fields).toEqual(ALL);
    const noFields = parseErd('erd 1\n---\n@view names=logical notation=ie\n');
    expect(resolveView(noFields.schema).fields).toEqual(ALL);
    const emptyFields = parseErd('erd 1\n---\n@view names=logical notation=ie fields=()\n');
    expect(resolveView(emptyFields.schema).fields).toEqual(NONE);
  });
});

describe('setView 패치로 세 가지 상태 표현', () => {
  it('visibleFields: null은 항목 목록 키를 지운다(없음 = 모두 보임)', () => {
    const schema: Schema = {
      ...base,
      view: { names: 'logical', notation: 'ie', visibleFields: ['type'] },
    };
    const r = viewCommand(schema, { visibleFields: null });
    if (!r.ok || !r.command || r.command.type !== 'setView') throw new Error('no command');
    expect(r.command.view).toEqual({ names: 'logical', notation: 'ie' });
    // SPEC-CORE-001 setView 명령으로 실행하면 모델에 키 없이 남고, 실행 취소로 목록이 돌아온다
    const store = createStore(schema);
    expect(store.execute(r.command).ok).toBe(true);
    expect(store.getSchema().view).toEqual({ names: 'logical', notation: 'ie' });
    expect(resolveView(store.getSchema()).fields).toEqual(ALL);
    expect(store.undo()).not.toBeNull();
    expect(store.getSchema().view?.visibleFields).toEqual(['type']);
  });

  it('visibleFields: []는 명시적인 빈 목록, 목록은 그대로 남긴다', () => {
    const toEmpty = viewCommand(base, { visibleFields: [] });
    if (!toEmpty.ok || !toEmpty.command || toEmpty.command.type !== 'setView') {
      throw new Error('no command');
    }
    expect(toEmpty.command.view).toEqual({ names: 'logical', notation: 'ie', visibleFields: [] });
    const toList = viewCommand(base, { visibleFields: ['nn'] });
    if (!toList.ok || !toList.command || toList.command.type !== 'setView') {
      throw new Error('no command');
    }
    expect(toList.command.view?.visibleFields).toEqual(['nn']);
  });

  it('항목 목록을 주지 않은 패치는 없음 상태를 그대로 둔다(기본 목록을 써 넣지 않는다)', () => {
    const r = viewCommand(base, { notation: 'idef1x' });
    if (!r.ok || !r.command || r.command.type !== 'setView') throw new Error('no command');
    expect(r.command.view).toEqual({ names: 'logical', notation: 'idef1x' });
  });

  it('이미 없음 상태에서 null을 주면 바뀌는 것이 없다(명령 없음)', () => {
    const schema: Schema = { ...base, view: { names: 'logical', notation: 'ie' } };
    expect(viewCommand(schema, { visibleFields: null })).toEqual({ ok: true, command: null });
    expect(viewCommand(base, { visibleFields: null })).toEqual({ ok: true, command: null });
  });

  it('null도 배열도 아닌 값은 거부한다', () => {
    expect(viewCommand(base, { visibleFields: 'type' as never }).ok).toBe(false);
  });
});
