// @vitest-environment happy-dom
// SPEC-REL-001 M2 작업 5 — 만든 뒤 알림(REQ-REL-013, design.md §9.4, AC-REL-013 (4)~(6) aria-live 부분).
// 엔진이 연결 드래그로 관계를 만들면 명령 하나(change, cause = command, 관계 하나 추가) 뒤 그 관계를 선택한다(selectionchange).
// 속성 패널의 알림 영역은 그때 "관계를 만들었습니다: 부모(컬럼) → 자식(컬럼)"을 쓴다. 공개 API(on·getSelection)만 쓴다.
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS } from '../../src/ui/labels.js';
import { s0Schema } from '../support/rel-m2.js';
import { mountKit, type Kit } from './kit.js';

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (): Kit => {
  const k = mountKit({ schema: s0Schema() });
  kits.push(k);
  return k;
};
// 알림 영역은 기본(비었을 때 숨김)에서 속성 패널 밖·자리 안이다(REQ-UIH-014)
const live = (k: Kit) =>
  k.part('inspector').parentElement?.querySelector('[aria-live="polite"]')?.textContent;
const addP1C = (k: Kit): string => {
  const result = k.editor.execute({
    type: 'addRelationship',
    relationship: {
      parentTableId: 'p1',
      childTableId: 'c',
      childColumnIds: ['c.id'],
      identifying: false,
      parentCardinality: 'one',
      childCardinality: 'zeroOrMany',
    },
  });
  if (!result.ok || !result.event) throw new Error('not created');
  return result.event.relationships.added[0] as string;
};

describe('AC-REL-013 만든 뒤 aria-live 알림', () => {
  it('명령으로 만든 관계가 같은 묶음에서 선택되면 "관계를 만들었습니다: p1(id) → c(id)"를 쓴다', async () => {
    const k = kit();
    await k.frame();
    const id = addP1C(k);
    k.select([id]);
    await k.frame();
    expect(LABELS.relationshipCreated).toBe('관계를 만들었습니다');
    expect(live(k)).toBe('관계를 만들었습니다: p1(id) → c(id)');
  });

  it('만든 뒤 다른 묶음에서 선택하거나 다른 요소를 고르면 보통 선택 설명이다', async () => {
    const k = kit();
    await k.frame();
    const id = addP1C(k);
    await k.frame();
    k.select([id]);
    await k.frame();
    expect(live(k)).toBe(k.editor.describeSelection());
    expect(live(k)).not.toContain(LABELS.relationshipCreated);
    addP1C(k);
    k.select(['p1']);
    await k.frame();
    expect(live(k)).toBe(k.editor.describeSelection());
  });
});
