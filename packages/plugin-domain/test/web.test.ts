// @vitest-environment happy-dom
// AC-PLG2-020·021 (SPEC-PLUGIN-002 REQ-PLG2-020·021, design.md §9): 도메인 web 부분.
// core 시험과 같은 happy-dom 도구(core/test/ui/kit.ts)에 내장 UI를 붙이고, web 단계 런타임으로 도메인 플러그인(core + web)을 코드 등록한다.
// 패널(목록·만들기·고치기·지우기)과 컬럼 섹션 "도메인"은 동작마다 execute 1회이고 되돌리기 한 번에 돌아간다.
// 타입 불일치 배지는 모델 변경 뒤 300 ms 쉬고 다시 계산하며, 그 대상은 core 점검 type-mismatch 대상과 같다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Schema } from '@erd-js/core/model';
import { createPluginRuntime, type PluginEntry } from '@erd-js/core/plugins';
import { pluginHost } from '../../core/src/editor/plugin-host.js';
import { pluginUi } from '../../core/src/editor/plugin-ui-host.js';
import { mountKit, type Kit } from '../../core/test/ui/kit.js';
import * as core from '../src/core.js';
import type { Domain } from '../src/model.js';
import * as web from '../src/web.js';
import { column, findColumn, manifest, PLUGIN_ID, storedDomains, table } from './support.js';

let kits: Kit[] = [];
afterEach(() => {
  vi.useRealTimers();
  for (const k of kits) k.destroy();
  kits = [];
});

const ENTRY: PluginEntry = { manifest, module: core, web } as PluginEntry;
const AMOUNT = {
  id: 'd1',
  name: 'amount',
  physicalName: 'amount',
  logicalType: 'DECIMAL',
  precision: 10,
  scale: 2,
  nullable: true,
  base: null,
};
const link = (domainId: string) => ({
  plugins: { [PLUGIN_ID]: { version: 1, value: { domainId } } },
});

/** 테이블 t1(컬럼 c1·c2). applied면 도메인 amount를 두 컬럼에 적용한 문서 */
function schemaOf(applied: boolean): Schema {
  const typed = applied
    ? { dataType: 'DECIMAL', precision: 10, scale: 2, extra: link('d1') }
    : { dataType: 'INTEGER' };
  return {
    version: 1,
    tables: [table('t1', 't1', [column('c1', 'c1', typed), column('c2', 'c2', typed)])],
    relationships: [],
    groups: [],
    subjectAreas: [],
    ...(applied
      ? { meta: { plugins: { [PLUGIN_ID]: { version: 1, value: { domains: [AMOUNT] } } } } }
      : {}),
  };
}

async function setup(options: { applied?: boolean; readOnly?: boolean; locale?: string } = {}) {
  const k = mountKit({
    schema: schemaOf(options.applied === true),
    readOnly: options.readOnly === true,
  });
  kits.push(k);
  const runtime = await createPluginRuntime({
    web: true,
    plugins: [ENTRY],
    locale: options.locale,
  });
  const detach = runtime.attach(k.editor);
  await k.frame();
  expect(runtime.failures()).toEqual([]);
  return { k, runtime, detach };
}

const panelOf = (k: Kit): HTMLElement =>
  k.root.querySelector(`[data-erd-plugin-panel="${PLUGIN_ID}/domains"]`) as HTMLElement;
const sectionSelect = (k: Kit): HTMLSelectElement =>
  k.root.querySelector(
    `[data-erd-plugin-section="${PLUGIN_ID}/domain"] select`,
  ) as HTMLSelectElement;
const rows = (k: Kit): HTMLElement[] => [
  ...panelOf(k).querySelectorAll<HTMLElement>('.erd-p-domain-row'),
];
const executes = (k: Kit): number => k.calls.filter((c) => c.name === 'execute').length;
/** 저장소의 지금 스키마(플러그인 곁길의 getSchema 읽기) */
const schema = (k: Kit): Schema => pluginHost(k.editor)?.getSchema() as Schema;
const linked = (k: Kit, id: string): unknown =>
  (findColumn(schema(k), id).extra as ReturnType<typeof link> | undefined)?.plugins?.[PLUGIN_ID]
    ?.value?.domainId;

/** 패널 폼 칸에 글을 넣는다(이름으로) */
function fill(k: Kit, values: Record<string, string>): void {
  const form = panelOf(k).querySelector('form') as HTMLFormElement;
  for (const [name, value] of Object.entries(values)) {
    const input = form.querySelector(`[name="${name}"]`) as HTMLInputElement | HTMLSelectElement;
    input.value = value;
  }
}
const submit = (k: Kit): void => {
  (panelOf(k).querySelector('form button[type="submit"]') as HTMLButtonElement).click();
};
const pick = (k: Kit, value: string): void => {
  const select = sectionSelect(k);
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
};
const rowButton = (k: Kit, index: number, label: string): HTMLButtonElement =>
  [...(rows(k)[index]?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent === label,
  ) as HTMLButtonElement;

describe('AC-PLG2-020 도메인 패널과 컬럼 섹션', () => {
  it('만들기 → 적용 → 되돌리기 → 다시 적용 → 고치기, 동작마다 execute 1회', async () => {
    const { k } = await setup();
    const panel = panelOf(k);
    expect(panel.querySelector('h2')?.textContent).toBe('도메인');
    expect(rows(k)).toHaveLength(0);

    // 만들기: DECIMAL(10,2) amount
    let before = executes(k);
    fill(k, {
      name: 'amount',
      physicalName: 'amount',
      logicalType: 'DECIMAL',
      precision: '10',
      scale: '2',
    });
    submit(k);
    await k.frame();
    expect(executes(k) - before).toBe(1);
    expect(rows(k)).toHaveLength(1);
    expect(rows(k)[0]?.textContent).toContain('amount · amount · DECIMAL(10,2) · 컬럼 0개');
    const id = storedDomains(schema(k))[0]?.['id'] as string;

    // 컬럼 c1을 고르고 섹션 "도메인"에서 amount
    k.select(['c1']);
    await k.frame();
    expect([...sectionSelect(k).options].map((o) => [o.value, o.textContent])).toEqual([
      ['', '없음'],
      [id, 'amount'],
    ]);
    before = executes(k);
    pick(k, id);
    await k.frame();
    expect(executes(k) - before).toBe(1);
    let c1 = findColumn(schema(k), 'c1');
    expect([c1.dataType, c1.precision, c1.scale, linked(k, 'c1')]).toEqual(['DECIMAL', 10, 2, id]);

    // 되돌리기 1회에 연결과 타입이 함께 돌아간다
    k.editor.undo();
    await k.frame();
    c1 = findColumn(schema(k), 'c1');
    expect([c1.dataType, c1.precision, c1.scale, linked(k, 'c1')]).toEqual([
      'INTEGER',
      undefined,
      undefined,
      undefined,
    ]);
    expect(sectionSelect(k).value).toBe('');

    // 다시 적용
    pick(k, id);
    await k.frame();
    expect(linked(k, 'c1')).toBe(id);

    // 고치기: 정밀도 12 → 연결 컬럼 정밀도 12
    rowButton(k, 0, '고치기').click();
    expect((panel.querySelector('[name="precision"]') as HTMLInputElement).value).toBe('10');
    expect(panel.querySelector('form button[type="submit"]')?.textContent).toBe('저장');
    before = executes(k);
    fill(k, { precision: '12' });
    submit(k);
    await k.frame();
    expect(executes(k) - before).toBe(1);
    expect(findColumn(schema(k), 'c1').precision).toBe(12);
    expect(storedDomains(schema(k))[0]?.['precision']).toBe(12);
    expect(rows(k)[0]?.textContent).toContain('DECIMAL(12,2) · 컬럼 1개');
    expect(panel.querySelector('form button[type="submit"]')?.textContent).toBe('만들기');
  });

  it('틀린 입력은 execute 없이 폼에 이유를 보인다', async () => {
    const { k } = await setup();
    const before = executes(k);
    fill(k, { name: '', physicalName: 'x' });
    submit(k);
    expect(executes(k)).toBe(before);
    const error = panelOf(k).querySelector('[role="alert"]') as HTMLElement;
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe('name must be a non-empty string');
  });

  it('"없음"을 고르면 연결만 지운다(execute 1회, 타입 칸 그대로)', async () => {
    const { k } = await setup({ applied: true });
    k.select(['c1']);
    await k.frame();
    expect(sectionSelect(k).value).toBe('d1');
    const before = executes(k);
    pick(k, '');
    await k.frame();
    expect(executes(k) - before).toBe(1);
    expect(linked(k, 'c1')).toBeUndefined();
    expect(findColumn(schema(k), 'c1').dataType).toBe('DECIMAL');
  });

  it('읽기 전용 편집기에서 섹션 고르기 칸은 비활성', async () => {
    const { k } = await setup({ applied: true, readOnly: true });
    k.select(['c1']);
    await k.frame();
    expect(sectionSelect(k).disabled).toBe(true);
  });

  it('영어 locale이면 영어 문구', async () => {
    const { k } = await setup({ locale: 'en' });
    expect(panelOf(k).querySelector('h2')?.textContent).toBe('Domains');
    expect(panelOf(k).querySelector('.erd-p-domain-empty')?.textContent).toBe('No domains');
    k.select(['c1']);
    await k.frame();
    expect(sectionSelect(k).options[0]?.textContent).toBe('None');
  });
});

describe('AC-PLG2-021 불일치 장식·지우기 확인·명령·토스트', () => {
  it('(1) 한 컬럼 타입을 바꾸면 300 ms 뒤 그 컬럼에만 warning 배지, 글에 도메인 이름', async () => {
    const { k } = await setup({ applied: true });
    expect(pluginHost(k.editor)?.decorations().size).toBe(0);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    k.editor.execute({
      type: 'updateColumn',
      tableId: 't1',
      columnId: 'c1',
      set: { dataType: 'INTEGER' },
    });
    vi.advanceTimersByTime(299);
    expect(pluginHost(k.editor)?.decorations().size).toBe(0);
    vi.advanceTimersByTime(1);
    const map = pluginHost(k.editor)?.decorations();
    expect([...(map?.keys() ?? [])]).toEqual(['c1']);
    // 토큰 warning = 꾸밈 팔레트 번호 2(yellow), 강조 없음
    expect(map?.get('c1')).toEqual({
      highlight: 0,
      badge: 2,
      notes: ['도메인 amount과 타입이 다름'],
    });
  });

  it('불일치 함수의 대상은 core 점검 type-mismatch 대상과 같다', async () => {
    const { k, runtime } = await setup({ applied: true });
    k.editor.execute({ type: 'updateColumn', tableId: 't1', columnId: 'c2', set: { scale: 3 } });
    const snapshot = schema(k);
    const domains = storedDomains(snapshot) as unknown as Domain[];
    const fromWeb = web.mismatchedColumns(snapshot, domains, PLUGIN_ID).map((m) => m.columnId);
    const fromChecks = runtime
      .runChecks(snapshot)
      .findings.filter((f) => f.code === `${PLUGIN_ID}:type-mismatch`)
      .map((f) => f.target?.id);
    expect(fromWeb).toEqual(['c2']);
    expect(fromWeb).toEqual(fromChecks);
  });

  it('(2) 지우기 → 모달 → 취소면 남고, 다시 지우기 → 지우기면 지워지고 연결 ID는 남는다', async () => {
    const { k, runtime } = await setup({ applied: true });
    const layer = k.root.querySelector('[data-erd-dialog-layer]') as HTMLElement;
    rowButton(k, 0, '지우기').click();
    await k.frame();
    let dialog = layer.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.textContent).toContain('도메인 amount을 지우면 컬럼 2개의 연결이 끊깁니다');
    const before = executes(k);
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === '취소')?.click();
    await k.frame();
    expect(executes(k)).toBe(before);
    expect(storedDomains(schema(k))).toHaveLength(1);

    rowButton(k, 0, '지우기').click();
    await k.frame();
    dialog = layer.querySelector('[role="dialog"]') as HTMLElement;
    [...dialog.querySelectorAll('button')].find((b) => b.textContent === '지우기')?.click();
    await k.frame();
    expect(executes(k) - before).toBe(1);
    expect(storedDomains(schema(k))).toHaveLength(0);
    expect([linked(k, 'c1'), linked(k, 'c2')]).toEqual(['d1', 'd1']);
    expect(rows(k)).toHaveLength(0);
    expect(
      runtime
        .runChecks(schema(k))
        .findings.filter((f) => f.code === `${PLUGIN_ID}:missing-domain`)
        .map((f) => f.target?.id),
    ).toEqual(['c1', 'c2']);
  });

  it('연결 컬럼이 없는 도메인은 묻지 않고 지운다', async () => {
    const { k } = await setup();
    fill(k, { name: 'free', physicalName: 'free', logicalType: 'TEXT' });
    submit(k);
    await k.frame();
    rowButton(k, 0, '지우기').click();
    await k.frame();
    expect(k.root.querySelector('[data-erd-dialog-layer] [role="dialog"]')).toBeNull();
    expect(storedDomains(schema(k))).toHaveLength(0);
  });

  it('(3) 명령 edit-domains는 툴바에만 있고, 부르면 도메인 패널 첫 컨트롤에 초점', async () => {
    const { k } = await setup({ applied: true });
    const command = pluginUi(k.editor).commands.find((c) => c.id === `${PLUGIN_ID}:edit-domains`);
    expect(command?.placements).toEqual(['toolbar']);
    expect(command?.label).toBe('도메인 편집');
    command?.run(undefined);
    const first = panelOf(k).querySelector('button, input, select') as HTMLElement;
    expect(k.root.ownerDocument.activeElement).toBe(first);
  });

  it('(4) 적용 뒤 알림 영역에 적용 글 1회', async () => {
    const { k } = await setup({ applied: true });
    fill(k, { name: 'code', physicalName: 'code', logicalType: 'VARCHAR', length: '20' });
    submit(k);
    await k.frame();
    const id = (storedDomains(schema(k))[1] as { id: string }).id;
    k.select(['c2']);
    await k.frame();
    const announcer = k.root.querySelector('[data-erd-announcer]') as HTMLElement;
    const written: string[] = [];
    new MutationObserver(() => {
      if (announcer.textContent) written.push(announcer.textContent);
    }).observe(announcer, { childList: true, characterData: true, subtree: true });
    pick(k, id);
    await k.frame();
    await k.frame();
    expect(written).toEqual(['도메인 code을 컬럼 1개에 적용']);
  });

  it('떼면 패널·섹션·명령·장식이 모두 거둬지고 다시 점검하지 않는다', async () => {
    const { k, detach } = await setup({ applied: true });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    k.editor.execute({
      type: 'updateColumn',
      tableId: 't1',
      columnId: 'c1',
      set: { dataType: 'INTEGER' },
    });
    detach();
    vi.advanceTimersByTime(1000);
    expect(pluginHost(k.editor)?.decorations().size).toBe(0);
    expect(pluginUi(k.editor).panels).toHaveLength(0);
    expect(pluginUi(k.editor).sections).toHaveLength(0);
    expect(pluginUi(k.editor).commands).toHaveLength(0);
  });

  it('선언 파일: contributes에 화면 자리 여섯, parts.web = web.mjs', () => {
    const m = manifest as { parts: Record<string, string>; contributes: { slot: string }[] };
    expect(m.parts).toEqual({ core: 'core.mjs', web: 'web.mjs' });
    const slots = m.contributes.map((c) => c.slot);
    for (const slot of ['inspector', 'panel', 'dialog', 'command', 'decoration', 'theme'])
      expect(slots).toContain(slot);
  });
});
