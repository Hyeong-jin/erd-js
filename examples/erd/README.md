# 예제 ERD

그룹 상자의 제목과 바탕색을 여러 경우로 보여 주는 예제입니다. VS Code에서 `.erd` 파일을 열면 ERD 편집기로 열립니다.

| 파일              | 내용                      | 볼 점                                                             |
| ----------------- | ------------------------- | ----------------------------------------------------------------- |
| `01-shop.erd`     | 쇼핑몰(회원·상품·주문)    | 밝은 파스텔 바탕 세 개                                            |
| `02-blog.erd`     | 블로그(사용자·글·댓글)    | 테두리색만 정한 그룹, 색을 하나도 정하지 않은 그룹                |
| `03-hospital.erd` | 병원(환자·진료·처방)      | 어두운 바탕 위의 밝은 제목 글자                                   |
| `04-school.erd`   | 학사(학생·강의·성적)      | 영어 제목, 상자보다 긴 제목, 테이블 하나짜리 그룹, 그룹 밖 테이블 |
| `05-hr.erd`       | 인사(조직·직원·급여·근태) | 그룹 네 개와 그룹 사이 관계선                                     |

그룹 제목은 그룹 상자 안의 빈 곳을 눌러 그룹을 고른 뒤 제목을 두 번 누르면 바로 고칠 수 있습니다. 속성 패널에서는 제목, 테두리색, 바탕색을 바꿉니다.

`.erd` 파일에서 그룹 줄은 다음 모양입니다. `color`는 테두리와 제목 띠, `fill`은 바탕색이며 둘 다 생략할 수 있습니다.

```text
group ordering "주문·결제" [color: "#C2410C", fill: "#FFF1E6"] { orders, order_item, payment }
```

## 마크다운 안의 ERD

마크다운 확장을 켜고 이 문서의 미리보기를 열면 아래 블록이 그림으로 보입니다.

```erd
erd 1
table member "회원" {
  member_id "회원번호" BIGINT [pk, auto]
  email "이메일" VARCHAR(255) [nn, unique]
}
table orders "주문" {
  order_id "주문번호" BIGINT [pk, auto]
  member_id "회원번호" BIGINT [nn]
}
table product "상품" {
  product_id "상품번호" BIGINT [pk, auto]
  name "상품명" VARCHAR(100) [nn]
}
rel member(member_id) ||..o{ orders(member_id)
group people "회원" [color: "#2F6FB0", fill: "#E8F1FB"] { member }
group sales "주문" [color: "#C2410C", fill: "#FFF1E6"] { orders }
group goods "상품" [color: "#2E8B57", fill: "#E9F7EF"] { product }
---
@pos member 40 80
@pos orders 440 80
@pos product 840 80
```
