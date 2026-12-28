// VS Code 확장 페이지의 조각 원문 (SPEC-SITE-003 design.md §6 "글을 두는 자리", 근거 SPEC-VSCODE-001·SPEC-MDVIEW-001).
// 확장은 브라우저에서 돌지 않으므로 데모 없이 글만 보인다. 설치 명령은 content/install-commands.ts에 있다.
import type { Lang } from '../i18n/i18n';

const NAMES = {
  ko: { member: '회원', memberId: '회원번호', email: '이메일', order: '주문', orderId: '주문번호' },
  en: {
    member: 'Member',
    memberId: 'Member no.',
    email: 'Email',
    order: 'Order',
    orderId: 'Order no.',
  },
} as const satisfies Record<Lang, Record<string, string>>;

/** 마크다운 미리 보기가 다이어그램으로 그리는 erd 코드 블록(test/docs-pages.test.ts가 오류 없이 읽힘을 잰다) */
export function vscodePreviewSample(lang: Lang): string {
  const n = NAMES[lang];
  return `\`\`\`erd
erd 1
table member "${n.member}" {
  member_id "${n.memberId}" BIGINT [pk, auto]
  email "${n.email}" VARCHAR(255) [nn, unique]
}
table orders "${n.order}" {
  order_id "${n.orderId}" BIGINT [pk, auto]
  member_id "${n.memberId}" BIGINT [nn]
}
rel member(member_id) ||..o{ orders(member_id)
\`\`\`
`;
}
