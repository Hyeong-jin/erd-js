// 사용자가 정한 이름(테이블 ID 등)을 키로 쓰는 평범한 객체의 읽기·쓰기 도우미.
// 탭 자리 맵(SubjectArea.positions, SPEC-AREA-001 design.md §2.1)처럼 키가 테이블 ID인 객체는 이 두 함수로만 읽고 쓴다.

// @MX:NOTE: [AUTO] 프로토타입 키 — 평범한 객체에서 `obj[id]`는 테이블 이름이 constructor·toString·hasOwnProperty면
// Object.prototype의 함수를 읽고, `obj['__proto__'] = v`는 키를 만들지 않고 프로토타입을 바꾼다.
// 그래서 읽기는 자기 속성만(getOwn), 쓰기는 defineProperty(setOwn)로 한다(SPEC-AREA-001 감사 F1)

/** 자기 속성일 때만 값을 돌려준다. 상속 속성(constructor 등)은 undefined */
export function getOwn<T>(
  record: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}

/** `__proto__` 같은 키도 프로토타입을 건드리지 않는 보통의 자기 속성으로 만든다. */
export function setOwn(target: object, key: string, value: unknown): void {
  // 상속 이름과 겹치지 않는 키는 그냥 넣는다(결과가 같고 훨씬 빠르다. 큰 문서는 값마다 이 함수를 부른다)
  if (!(key in target)) {
    (target as Record<string, unknown>)[key] = value;
    return;
  }
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}
