// SPEC-REL-001 M4 작업 4 — 보기 설정 relationshipLabels의 모델·코덱·.erd @ext view 승격·setView (REQ-REL-021·023 보기 설정 부분,
// design.md §1.1·§7, AC-REL-023 (나)~(라)의 보기 설정 몫, 공개 API setView·getView 개정 A9).
import { describe, expect, it } from 'vitest';
import {
  createStore,
  parseErd,
  parseJsonSchema,
  serializeErd,
  serializeJsonSchema,
} from '../../src/model/index.js';
import type { Schema } from '../../src/model/index.js';
import { viewCommand, viewOf } from '../../src/render/view-settings.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import { deepDiff } from '../support/deep-diff.js';
import { m4Rel, m4Schema, m4Table } from '../support/rel-m4.js';

const withView = (view: Schema['view']): Schema => ({
  ...m4Schema([m4Table('P', 0, 0), m4Table('C', 400, 100)], [m4Rel('r', 'P', 'C')]),
  ...(view ? { view } : {}),
});

describe('AC-REL-023 (나) 보기 설정 relationshipLabels 운반 (결정 D1)', () => {
  it('.erd에서는 @view 줄이 아닌 @ext view 줄에 쓰고, 세 형식 모두 무손실이다', () => {
    const s = withView({
      names: 'logical',
      notation: 'ie',
      relationshipLabels: true,
      extra: { z: 1 },
    });
    const text = serializeErd(s);
    const lines = text.split('\n');
    expect(lines[0]).toBe('erd 1');
    expect(lines.find((l) => l.startsWith('@view '))).not.toMatch(/label/i);
    expect(lines.filter((l) => l.startsWith('@ext view '))).toEqual([
      '@ext view {"relationshipLabels":true,"z":1}',
    ]);
    const erd = parseErd(text);
    expect(erd.errors).toEqual([]);
    expect(deepDiff(erd.schema, s)).toEqual([]);
    expect(deepDiff(parseJsonSchema(serializeJsonSchema(s)), s)).toEqual([]);
    expect(deepDiff(parseYamlSchema(serializeYamlSchema(s)), s)).toEqual([]);
    // false와 키 없음은 다른 상태로 오간다
    const off = withView({ names: 'logical', notation: 'ie', relationshipLabels: false });
    expect(deepDiff(parseErd(serializeErd(off)).schema, off)).toEqual([]);
  });

  it('보기 설정에 새 키가 없으면 @ext view 줄을 쓰지 않는다(바이트 그대로)', () => {
    expect(serializeErd(withView({ names: 'logical', notation: 'ie' }))).not.toContain('@ext view');
  });
});

describe('AC-REL-023 (다)·(라) 보기 설정 승격', () => {
  const base = [
    'erd 1',
    '',
    'table p {',
    '  id INT [pk]',
    '}',
    '',
    '@view names=logical notation=ie',
  ];

  it('(다) 옛 빌드가 extra로 쓴 relationshipLabels는 필드로 올라오고 다른 키는 extra에 남으며 JSON 쓰기가 성공한다', () => {
    const read = parseErd([...base, '@ext view {"relationshipLabels":true,"x":1}', ''].join('\n'));
    expect(read.errors).toEqual([]);
    expect(read.schema.view?.relationshipLabels).toBe(true);
    expect(read.schema.view?.extra).toEqual({ x: 1 });
    expect(() => serializeJsonSchema(read.schema)).not.toThrow();
  });

  it('(라) 모양이 틀린 값은 그 줄 번호와 키를 담은 오류 하나를 남기고 그 키만 버린다', () => {
    const read = parseErd([...base, '@ext view {"relationshipLabels":"yes","y":2}', ''].join('\n'));
    expect(read.errors).toHaveLength(1);
    expect(read.errors[0]?.line).toBe(8);
    expect(read.errors[0]?.message).toContain('relationshipLabels');
    expect(read.schema.view && 'relationshipLabels' in read.schema.view).toBe(false);
    expect(read.schema.view?.extra).toEqual({ y: 2 });
  });

  it('호스트 객체: view.extra의 relationshipLabels는 승격하고, 틀린 값은 그 경로를 담은 INVALID_SCHEMA로 거부한다', () => {
    const ok = createStore(
      withView({ names: 'logical', notation: 'ie', extra: { relationshipLabels: true } }),
    );
    expect(ok.getSchema().view?.relationshipLabels).toBe(true);
    expect(ok.getSchema().view?.extra).toBeUndefined();
    expect(() =>
      createStore(withView({ names: 'logical', notation: 'ie', extra: { relationshipLabels: 3 } })),
    ).toThrow(/\$\.view\.extra\.relationshipLabels/);
  });
});

describe('공개 API setView·getView의 relationshipLabels (개정 A9)', () => {
  it('getView는 키가 없으면 true, setView true·false는 그 값, null은 키를 지운다. 같으면 명령이 없다', () => {
    const s = withView({ names: 'logical', notation: 'ie' });
    expect(viewOf(s).relationshipLabels).toBe(true);
    const on = viewCommand(s, { relationshipLabels: false });
    expect(on).toEqual({
      ok: true,
      command: {
        type: 'setView',
        view: { names: 'logical', notation: 'ie', relationshipLabels: false },
      },
    });
    const store = createStore(s);
    if (on.ok && on.command) store.execute(on.command);
    expect(viewOf(store.getSchema()).relationshipLabels).toBe(false);
    expect(viewCommand(store.getSchema(), { relationshipLabels: false })).toEqual({
      ok: true,
      command: null,
    });
    const clear = viewCommand(store.getSchema(), { relationshipLabels: null });
    expect(clear.ok && clear.command).toEqual({
      type: 'setView',
      view: { names: 'logical', notation: 'ie' },
    });
    const bad = viewCommand(s, { relationshipLabels: 'yes' as unknown as boolean });
    expect(bad.ok).toBe(false);
  });
});
