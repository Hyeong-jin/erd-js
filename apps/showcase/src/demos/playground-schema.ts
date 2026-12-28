// 플레이그라운드와 홈 편집기가 함께 쓰는 예제. 한 벌로 체험 일곱 개를 모두 해 볼 수 있게
// 그룹·주제 영역·메모를 넣었고, 대표 체험(모델 일관성)을 위해 고객 → 주문 관계와 FK 컬럼은 일부러 뺐다.
// 편집 상태는 탭 세션 동안 sessionStorage에 두어 홈 → 플레이그라운드로 이어진다.
import type { ErdEditor } from '@erd-js/core';
import type { Lang } from '../i18n/i18n';

const NAMES = {
  ko: {
    customer: '고객',
    customerId: '고객 번호',
    email: '이메일',
    name: '이름',
    orders: '주문',
    orderId: '주문 번호',
    orderedAt: '주문 시각',
    orderItem: '주문 상품',
    lineNo: '행 번호',
    quantity: '수량',
    product: '상품',
    productId: '상품 번호',
    productName: '상품명',
    price: '가격',
    ordering: '주문 처리',
    sales: '판매',
    catalog: '상품 관리',
    note: '고객과 주문 사이에는 관계가 없습니다.\nC를 누르고 고객, 주문 순서로 클릭하세요.',
  },
  en: {
    customer: 'Customer',
    customerId: 'Customer number',
    email: 'Email',
    name: 'Name',
    orders: 'Order',
    orderId: 'Order number',
    orderedAt: 'Ordered at',
    orderItem: 'Order item',
    lineNo: 'Line number',
    quantity: 'Quantity',
    product: 'Product',
    productId: 'Product number',
    productName: 'Product name',
    price: 'Price',
    ordering: 'Ordering',
    sales: 'Sales',
    catalog: 'Catalog',
    note: 'Customer and Order are not related yet.\nPress C, click Customer, then Order.',
  },
} as const satisfies Record<Lang, Record<string, string>>;

export function playgroundErd(lang: Lang): string {
  const n = NAMES[lang];
  return `erd 1
table customer "${n.customer}" {
  id "${n.customerId}" BIGINT [pk]
  email "${n.email}" VARCHAR(255) [nn]
  name "${n.name}" VARCHAR(100) [nn]
}
table orders "${n.orders}" {
  id "${n.orderId}" BIGINT [pk]
  ordered_at "${n.orderedAt}" TIMESTAMP [nn]
}
table order_item "${n.orderItem}" {
  order_id "${n.orderId}" BIGINT [pk]
  line_no "${n.lineNo}" INT [pk]
  product_id "${n.productId}" BIGINT [nn]
  quantity "${n.quantity}" INT [nn, default: "1"]
}
table product "${n.product}" {
  id "${n.productId}" BIGINT [pk]
  name "${n.productName}" VARCHAR(100) [nn]
  price "${n.price}" DECIMAL(10,2) [nn]
}
rel orders(id) ||--|{ order_item(order_id)
rel product(id) ||..o{ order_item(product_id)
group ordering "${n.ordering}" { orders, order_item }
area sales "${n.sales}" { customer, orders, order_item }
area catalog "${n.catalog}" { product, order_item }
note memo "${n.note.replace('\n', '\\n')}"
---
@pos customer 0 0
@pos orders 360 0
@pos order_item 360 200
@pos product 0 200
@box memo 0 380 300 72
`;
}

const KEY = 'erd-js-showcase:playground';

/** 이어서 쓸 편집 상태(.erd 텍스트). 언어가 다르면 버린다(논리명이 언어를 따른다) */
export function loadShared(lang: Lang): string | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as { lang: Lang; text: string };
    return saved.lang === lang ? saved.text : null;
  } catch {
    return null;
  }
}

export function saveShared(editor: ErdEditor, lang: Lang): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ lang, text: editor.serialize('erd') }));
  } catch {
    // 저장할 수 없는 환경이면 이어 쓰기 없이 동작한다
  }
}

export function clearShared(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 무시
  }
}
