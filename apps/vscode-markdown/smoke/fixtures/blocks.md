# ERD 블록 둘

미리보기 스모크 시험(SPEC-MDVIEW-001 AC-MDV-021)이 여는 문서다. 미리보기를 열어도 이 문서는 바뀌지 않아야 한다.

```erd
erd 1
table member "회원" {
  member_id "회원번호" BIGINT [pk, auto]
  email "이메일" VARCHAR(255) [nn, unique]
}
table order "주문" {
  order_id "주문번호" INTEGER [pk, auto]
  member_id "회원번호" BIGINT [nn]
}
rel member(member_id) ||..o{ order(member_id)
---
@pos member 40 40
@pos order 400 40
```

두 블록 사이의 단락.

```erd
erd 1
table pa {
  id INTEGER [pk]
}
table pb {
  id INTEGER [pk]
  pa_id INTEGER
}
rel pa(id) ||..o{ pb(pa_id)
```
