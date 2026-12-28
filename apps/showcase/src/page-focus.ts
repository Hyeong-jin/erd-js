// 페이지를 옮긴 뒤 초점 자리: 새 페이지의 제목(h1). 화면 낭독기가 새 페이지 이름부터 읽는다. 제목이 없으면 본문(main).

export function focusPageStart(main: HTMLElement): HTMLElement {
  const heading = main.querySelector('h1');
  // 제목은 탭 순서에 넣지 않고 코드로만 초점을 받게 한다
  if (heading && !heading.hasAttribute('tabindex')) heading.tabIndex = -1;
  const target = heading ?? main;
  target.focus({ preventScroll: true });
  return target;
}

/**
 * 주소 해시가 가리키는 절로 화면과 초점을 옮긴다(`/docs/editing#groups`). 페이지를 늦게 붙이므로 브라우저가 대신 해 주지 않는다.
 * 그런 요소가 없으면(플레이그라운드의 체험 이름 등) null
 */
export function focusHashTarget(main: HTMLElement, hash: string): HTMLElement | null {
  const id = hash.slice(1);
  if (!id) return null;
  const target = [...main.querySelectorAll<HTMLElement>('[id]')].find((e) => e.id === id);
  if (!target) return null;
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  target.scrollIntoView();
  return target;
}
