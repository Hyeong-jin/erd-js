import { describe, expect, it } from 'vitest';
import { deepDiff } from './deep-diff.js';

// 왕복 시험이 헛되이 통과하지 않도록 비교 함수 자체가 차이를 잡는지 확인한다.
describe('시험 도구 deepDiff', () => {
  it('같은 구조는 차이가 없다', () => {
    expect(deepDiff({ a: [1, { b: 'x' }], c: null }, { a: [1, { b: 'x' }], c: null })).toEqual([]);
  });

  it('값, 빠진 키, 남는 키, 배열 길이, -0을 차이로 잡는다', () => {
    expect(deepDiff({ a: 1 }, { a: 2 })).toHaveLength(1);
    expect(deepDiff({}, { a: 1 })).toEqual(['$["a"]: missing own property']);
    expect(deepDiff({ a: undefined }, {})).toEqual(['$[a]: unexpected own property']);
    expect(deepDiff([1], [1, 2]).length).toBeGreaterThan(0);
    expect(deepDiff({ a: -0 }, { a: 0 })).toHaveLength(1);
    expect(deepDiff([], {})).toEqual(['$: array vs non-array']);
  });

  it('프로토타입 차이와 자기 속성 __proto__의 값 차이를 잡는다', () => {
    expect(deepDiff(Object.create(null), {})).toEqual(['$: prototype differs']);
    const a = JSON.parse('{"__proto__":{"x":1}}') as object;
    const b = JSON.parse('{"__proto__":{"x":2}}') as object;
    expect(deepDiff(a, b)).toHaveLength(1);
    expect(deepDiff(a, JSON.parse('{"__proto__":{"x":1}}'))).toEqual([]);
  });

  it('모르는 필드 이름이 constructor여도 값이 같으면 같다고 본다', () => {
    const a = JSON.parse('{"constructor":{"k":1}}') as object;
    const b = JSON.parse('{"constructor":{"k":1}}') as object;
    expect(deepDiff(a, b)).toEqual([]);
  });
});
