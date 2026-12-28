// 엄격한 깊은 비교. 다른 곳의 경로 목록을 돌려준다(같으면 빈 배열).
// 자기 속성 이름 집합, 프로토타입, 원시값(Object.is), 배열 길이를 모두 비교한다.
// Vitest의 toStrictEqual은 타입 비교에 `a.constructor === b.constructor`를 쓰므로,
// 모르는 필드 이름이 `constructor`인 객체(프로토타입 오염 시험용)를 값이 같아도 다르다고 본다. 그래서 이 함수를 쓴다.
export function deepDiff(actual: unknown, expected: unknown, path = '$'): string[] {
  const out: string[] = [];
  walk(actual, expected, path, out);
  return out;
}

function walk(a: unknown, b: unknown, path: string, out: string[]): void {
  if (Object.is(a, b)) return;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
    out.push(`${path}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
    return;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push(`${path}: array vs non-array`);
    return;
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) {
    out.push(`${path}: prototype differs`);
  }
  const keysA = Reflect.ownKeys(a);
  const keysB = new Set(Reflect.ownKeys(b));
  for (const key of keysA) {
    if (!keysB.has(key)) out.push(`${path}[${String(key)}]: unexpected own property`);
  }
  for (const key of keysB) {
    const label = `${path}[${JSON.stringify(String(key))}]`;
    const da = Object.getOwnPropertyDescriptor(a, key);
    const db = Object.getOwnPropertyDescriptor(b, key);
    if (da === undefined) {
      out.push(`${label}: missing own property`);
      continue;
    }
    if (da.enumerable !== db?.enumerable) out.push(`${label}: enumerability differs`);
    walk(da.value, db?.value, label, out);
  }
}
