// 예제 다이어그램의 erd 원문(표준 모양). 서버 컴포넌트가 @erd-js/core/model로 JSON으로 바꾼다
export const ERD_SOURCE = `erd 1
table member "회원" {
  id "회원 번호" BIGINT [pk]
  email "이메일" VARCHAR(255) [nn]
}
table orders "주문" {
  id BIGINT [pk]
  member_id BIGINT [nn]
  ordered_at "주문 시각" TIMESTAMP [nn]
}
rel member(id) ||..o{ orders(member_id)
---
@pos member 0 0
@pos orders 360 0
@id rel member(id)-orders(member_id) fk_orders_member
`;
