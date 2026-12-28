import { describe, expect, it } from 'vitest';
import { createStore, type Schema } from '@erd-js/core/model';
// 편집기 시험(복사·붙여넣기)은 core 시험과 같은 방식으로 가짜 DOM 호스트에 편집기를 띄운다(선택은 내부 손잡이로 고른다)
import {
  createErd,
  type EditorInternals,
  type InternalCreateErdOptions,
} from '../../core/src/editor/create-erd.js';
import { createFakeDomHost } from '../../core/test/support/fake-dom-host.js';
import {
  findColumn,
  loadDomain,
  PLUGIN_ID,
  run,
  sampleSchema,
  STATUS,
  storedDomains,
} from './support.js';

// AC-PLG-024 (5) 복사 훅 (SPEC-PLUGIN-001 REQ-PLG-024, design.md §5.3·§9.4)

const EMPTY: Schema = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };

function mount(schema: Schema) {
  const host = createFakeDomHost();
  let internals: EditorInternals | undefined;
  const editor = createErd(host.container, {
    schema,
    fonts: { webFonts: [] },
    onInternals: (value) => {
      internals = value;
    },
  } as InternalCreateErdOptions);
  host.flush();
  const inner = internals as EditorInternals;
  const select = (...ids: string[]): void => {
    inner.interaction.selection.replace(ids.map((id) => ({ kind: 'table' as const, id })));
  };
  return { editor, store: inner.store, select };
}

async function linkedSource() {
  const { ops, runtime } = await loadDomain();
  const store = createStore(sampleSchema());
  const made = ops.createDomain(store.getSchema(), STATUS);
  run(store, made);
  if (!made.ok) throw new Error('unreachable');
  run(
    store,
    ops.createDomain(store.getSchema(), {
      ...STATUS,
      name: '안 쓰는 도메인',
      physicalName: 'unused',
    }),
  );
  run(store, ops.applyDomain(store.getSchema(), made.id, ['T1.status']));
  return { ops, runtime, schema: store.getSchema(), id: made.id };
}

describe('AC-PLG-024 (5) 복사 훅', () => {
  it('테이블을 복사해 도메인이 없는 문서에 붙이면 도메인이 원래 ID로 생기고, 되돌리기 한 번에 테이블과 함께 사라진다', async () => {
    const { runtime, schema, id } = await linkedSource();
    const source = mount(schema);
    const detachSource = runtime.attach(source.editor);
    source.select('T1');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    // 조각에는 쓰인 도메인만 실린다
    const carried = JSON.parse(copied.json) as { schema: Schema };
    expect(storedDomains(carried.schema).map((d) => d['id'])).toEqual([id]);

    const target = mount(EMPTY);
    runtime.attach(target.editor);
    const pasted = target.editor.paste(copied.text, { x: 0, y: 0 });
    expect(pasted.ok).toBe(true);
    const after = target.store.getSchema();
    expect(storedDomains(after)).toEqual([
      expect.objectContaining({ id, physicalName: 'status_code' }),
    ]);
    const linked = after.tables[0]?.columns.find((c) => c.physicalName === 'status');
    expect(linked?.extra?.['plugins']).toEqual({
      [PLUGIN_ID]: { version: 1, value: { domainId: id } },
    });
    expect(runtime.runChecks(after).findings).toEqual([]);

    expect(target.editor.undo()).toBe(true);
    const undone = target.store.getSchema();
    expect(undone.tables).toEqual([]);
    expect(storedDomains(undone)).toEqual([]);
    detachSource();
    source.editor.release();
    target.editor.release();
  });

  it('같은 ID 도메인이 이미 있으면 붙여넣기는 그것을 건너뛴다(고친 값을 덮지 않는다)', async () => {
    const { ops, runtime, schema, id } = await linkedSource();
    const source = mount(schema);
    runtime.attach(source.editor);
    source.select('T1');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');

    const store = createStore(schema);
    run(store, ops.updateDomain(store.getSchema(), id, { length: 99 }));
    const target = mount(store.getSchema());
    runtime.attach(target.editor);
    expect(target.editor.paste(copied.text, { x: 900, y: 0 }).ok).toBe(true);
    const domains = storedDomains(target.store.getSchema());
    expect(domains).toHaveLength(2);
    expect(domains.find((d) => d['id'] === id)?.['length']).toBe(99);
    source.editor.release();
    target.editor.release();
  });

  it('도메인을 쓰지 않는 테이블을 복사하면 실을 것이 없다', async () => {
    const { runtime, schema } = await linkedSource();
    const source = mount(schema);
    runtime.attach(source.editor);
    source.select('T2');
    const copied = source.editor.copySelection();
    const carried = JSON.parse(copied?.json ?? '{}') as { schema?: Schema };
    expect(carried.schema?.meta?.['plugins']).toBeUndefined();
    source.editor.release();
  });

  it('연결은 있는데 도메인이 없는 문서를 붙이면 missing-domain이 남는다', async () => {
    const { ops, runtime, schema, id } = await linkedSource();
    const store = createStore(schema);
    run(store, ops.deleteDomain(store.getSchema(), id));
    const source = mount(store.getSchema());
    runtime.attach(source.editor);
    source.select('T1');
    const copied = source.editor.copySelection();
    if (!copied) throw new Error('no copy');
    const target = mount(EMPTY);
    runtime.attach(target.editor);
    expect(target.editor.paste(copied.text, { x: 0, y: 0 }).ok).toBe(true);
    const after = target.store.getSchema();
    expect(storedDomains(after)).toEqual([]);
    const statusId = after.tables[0]?.columns.find((c) => c.physicalName === 'status')?.id ?? '';
    expect(findColumn(after, statusId).extra?.['plugins']).toBeDefined();
    expect(runtime.runChecks(after).findings.map((f) => f.code)).toEqual([
      `${PLUGIN_ID}:missing-domain`,
    ]);
    source.editor.release();
    target.editor.release();
  });
});
