// 방향 그래프의 강연결 요소 (Tarjan). 불러오기 검사의 식별 고리(validate.ts)와 PK 추가 연쇄의 고리 위 관계 판정(cascade.ts,
// SPEC-REL-001 design.md §2.4)이 같은 그래프·같은 탐색을 쓴다.

// @MX:NOTE: [AUTO] 명시적 스택의 Tarjan — 재귀가 없어 불러온 데이터의 깊은 사슬에서도 호출 스택 한도에 걸리지 않는다.
// 시작 순서는 `nodes` 순서이고, 요소는 찾은 순서(스택에서 꺼낸 순서)로 돌려준다. `edges`에만 있는 꼭짓점도 도달하면 요소에 든다.
/** 강연결 요소 목록. 꼭짓점 하나짜리 요소도 들어간다 */
export function stronglyConnectedComponents(
  nodes: Iterable<string>,
  edges: ReadonlyMap<string, readonly string[]>,
): string[][] {
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let counter = 0;

  const enter = (node: string): void => {
    index.set(node, counter);
    low.set(node, counter++);
    stack.push(node);
    onStack.add(node);
  };

  for (const start of nodes) {
    if (index.has(start)) continue;
    const frames: { node: string; next: number }[] = [{ node: start, next: 0 }];
    enter(start);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1] as { node: string; next: number };
      const targets = edges.get(frame.node) ?? [];
      if (frame.next < targets.length) {
        const target = targets[frame.next++] as string;
        if (!index.has(target)) {
          enter(target);
          frames.push({ node: target, next: 0 });
        } else if (onStack.has(target)) {
          low.set(frame.node, Math.min(low.get(frame.node) as number, index.get(target) as number));
        }
        continue;
      }
      frames.pop();
      const parent = frames[frames.length - 1];
      if (parent !== undefined)
        low.set(
          parent.node,
          Math.min(low.get(parent.node) as number, low.get(frame.node) as number),
        );
      if (low.get(frame.node) !== index.get(frame.node)) continue;
      const component: string[] = [];
      for (;;) {
        const node = stack.pop() as string;
        onStack.delete(node);
        component.push(node);
        if (node === frame.node) break;
      }
      components.push(component);
    }
  }
  return components;
}
