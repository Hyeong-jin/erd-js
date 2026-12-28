// 데모 하나 = 실제로 도는 함수 + 화면에 보일 코드 조각 (SPEC-SITE-001 REQ-SITE-016, AC-SITE-014).
// 둘을 한 객체에 나란히 두고, test/snippets.test.ts가 keyCalls가 함수 소스와 조각 양쪽에 있는지,
// 함수가 조각에 없는 메서드를 부르지 않는지 확인한다. 조각에는 공개 API만 쓴다.
import type { Lang } from '../i18n/i18n';

export interface Demo {
  /** 데모가 실제로 부르는 공개 API 호출(함수 소스와 조각에 모두 있어야 하는 글) */
  readonly keyCalls: readonly string[];
  /** 화면에 보일 코드. 사이트 언어에 따라 달라지면 함수 */
  readonly snippet: string | ((lang: Lang) => string);
  /** 데모를 실제로 실행하는 함수(페이지가 부른다) */
  readonly run: (...args: never[]) => unknown;
}
