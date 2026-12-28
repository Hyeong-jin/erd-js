// "그 밖의 변화" 페이지의 .erd 조각 원문 (SPEC-SITE-003 spec.md §3.4 /changes, design.md §6 "글을 두는 자리").
// 데모가 없는 조각이라 페이지 파일이 아니라 여기에 둔다. 글은 그대로 읽히는 .erd다(test/docs-pages.test.ts가 오류 없이 읽힘을 잰다).
import type { Lang } from '../i18n/i18n';

const NAMES = {
  ko: { orders: '주문', ordering: '주문 처리' },
  en: { orders: 'Order', ordering: 'Ordering' },
} as const satisfies Record<Lang, Record<string, string>>;

/** 테이블 색, 그룹 제목 띠 색과 바탕색, 그림자를 끈 보기 설정 */
export function changesSample(lang: Lang): string {
  const n = NAMES[lang];
  return `erd 1
table orders "${n.orders}" [color: "#336699"] {
  id BIGINT [pk]
  ordered_at TIMESTAMP [nn]
}
group ordering "${n.ordering}" [color: "#336699", fill: "#FFF3B0"] { orders }
---
@pos orders 0 0
@view names=both notation=ie shadow=off
`;
}
