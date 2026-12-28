// @vitest-environment happy-dom
// AC-PLG2-003 (SPEC-PLUGIN-002 REQ-PLG2-003, design.md §5.1): 플러그인 인스펙터 섹션. 단독 선택 대상의 종류에 맞는 섹션이 속성 패널 끝에
// 플러그인 id 차례로 생긴다. 보이는 요소가 바뀌면 옛 섹션 destroy·새 섹션 render, 같은 요소의 모델 변경이면 update만 부른다
// (섹션 DOM·입력칸 초점·값 그대로, plan.md R3). 그룹·캔버스 물건·여러 선택에는 섹션이 없다.
import { afterEach, describe, expect, it } from 'vitest';
import { createPluginRuntime } from '../../src/plugins/index.js';
import { manifestOf } from '../plugins/runtime-support.js';
import { mountKit, s0Schema, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});

type Counts = { render: number; update: number; destroy: number };
type SectionCtx = {
  ui: {
    section(def: {
      id: string;
      title: string;
      targets: readonly string[];
      render(el: HTMLElement, target: { kind: string; id: string }): unknown;
    }): void;
  };
};

/** 테이블·컬럼 섹션을 하나씩 등록하는 플러그인. 섹션마다 입력칸 하나와 호출 수를 센다 */
function sectionPlugin(id: string, counts: Record<string, Counts>) {
  return {
    manifest: manifestOf(id, ['inspector'], { parts: { web: 'web.mjs' } }),
    module: {},
    web: {
      attach(context: SectionCtx) {
        for (const kind of ['table', 'column']) {
          const c: Counts = (counts[`${id}/${kind}`] = { render: 0, update: 0, destroy: 0 });
          context.ui.section({
            id: kind,
            title: `${id} ${kind}`,
            targets: [kind],
            render(el) {
              c.render++;
              const input = el.ownerDocument.createElement('input');
              input.dataset.probe = `${id}/${kind}`;
              el.appendChild(input);
              return { update: () => void c.update++, destroy: () => void c.destroy++ };
            },
          });
        }
      },
    },
  };
}

async function setup() {
  const counts: Record<string, Counts> = {};
  const k = mountKit({ schema: { ...s0Schema(), groups: [{ id: 'g1', name: 'G' }] } });
  kits.push(k);
  // id 차례와 다르게 넘겨도 플러그인 id 차례(a → b)로 놓인다
  const runtime = await createPluginRuntime({
    web: true,
    plugins: [sectionPlugin('b.test', counts), sectionPlugin('a.test', counts)],
  });
  runtime.attach(k.editor);
  return { k, counts };
}

const sections = (k: Kit): HTMLElement[] => [
  ...k.part('inspector').querySelectorAll<HTMLElement>('[data-erd-plugin-section]'),
];

describe('플러그인 인스펙터 섹션 — AC-PLG2-003', () => {
  it('(1) 컬럼을 고르면 a·b 컬럼 섹션이 속성 패널 끝에 생기고 제목은 section() 머리다', async () => {
    const { k, counts } = await setup();
    k.select(['member.email']);
    await k.frame();
    const found = sections(k);
    expect(found.map((s) => s.dataset.erdPluginSection)).toEqual([
      'a.test/column',
      'b.test/column',
    ]);
    expect(found.map((s) => s.querySelector('h3')?.textContent)).toEqual([
      'a.test column',
      'b.test column',
    ]);
    const body = k.part('inspector').querySelector('[data-erd-body]') as HTMLElement;
    expect(body.lastElementChild).toBe(found[1]);
    expect(counts['a.test/column']?.render).toBe(1);
    expect(counts['a.test/table']?.render).toBe(0);
  });

  it('(2) 섹션 입력칸에 쓰는 중 다른 컬럼 이름을 바꾸면 update 1회·render +0, 초점과 글은 그대로다(R3)', async () => {
    const { k, counts } = await setup();
    k.select(['member.email']);
    await k.frame();
    const input = k
      .part('inspector')
      .querySelector<HTMLInputElement>('[data-probe="a.test/column"]') as HTMLInputElement;
    input.focus();
    input.value = '쓰는 중';
    const result = k.editor.execute({
      type: 'updateColumn',
      tableId: 'orders',
      columnId: 'orders.memo',
      set: { physicalName: 'note' },
    });
    expect(result.ok).toBe(true);
    await k.frame();
    expect(counts['a.test/column']).toEqual({ render: 1, update: 1, destroy: 0 });
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('쓰는 중');
    expect(input.isConnected).toBe(true);
  });

  it('(3) 테이블로 옮기면 컬럼 섹션 destroy 1회, 테이블 섹션 render 1회', async () => {
    const { k, counts } = await setup();
    k.select(['member.email']);
    await k.frame();
    k.select(['member']);
    await k.frame();
    expect(counts['a.test/column']?.destroy).toBe(1);
    expect(counts['b.test/column']?.destroy).toBe(1);
    expect(counts['a.test/table']?.render).toBe(1);
    expect(sections(k).map((s) => s.dataset.erdPluginSection)).toEqual([
      'a.test/table',
      'b.test/table',
    ]);
  });

  it('(4) 그룹·여러 선택에는 섹션이 0개다', async () => {
    const { k } = await setup();
    k.select(['g1']);
    await k.frame();
    expect(sections(k)).toEqual([]);
    k.select(['member', 'orders']);
    await k.frame();
    expect(sections(k)).toEqual([]);
  });

  it('속성 패널을 떼면 놓인 섹션의 destroy를 부른다', async () => {
    const { k, counts } = await setup();
    k.select(['member']);
    await k.frame();
    k.destroy();
    expect(counts['a.test/table']?.destroy).toBe(1);
  });
});
