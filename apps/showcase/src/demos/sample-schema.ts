// 데모들이 함께 쓰는 예제 스키마 (SPEC-SITE-001 REQ-SITE-004). 작은 쇼핑몰: 테이블 4개, 관계 3개, 그룹 1개.
// erd 텍스트로 적고 공개 모델 API(loadSchema + erdAdapter)로 읽는다. 물리 구조는 한 벌이고 논리명만 사이트 언어를 따른다.
// 모든 테이블에 위치(@pos)를 줘 첫 화면이 자동 배치 워커를 기다리지 않게 한다. 두 칸 두 줄로 좁게 놓아 634px 틀에서도 100%로 다 보인다.
import type { ViewInsets, WorldRect } from '@erd-js/core';
import { erdAdapter, loadSchema, type Schema, type Viewport } from '@erd-js/core/model';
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
    customerNote: '가입한 고객',
    deliverySlot: '배송 시간대',
    memo: '메모',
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
    customerNote: 'Registered customers',
    deliverySlot: 'Delivery slot',
    memo: 'Memo',
  },
} as const satisfies Record<Lang, Record<string, string>>;

/** 예제 스키마의 erd 텍스트(코드 조각에 그대로 보일 수 있는 표준 모양) */
export function sampleErd(lang: Lang): string {
  return shopErd(lang, false);
}

/**
 * DB 타입과 DDL 페이지의 예제: 같은 쇼핑몰에 대상 DB(`@target postgresql`)와, DB에 따라 DDL 경고가 나는 항목을 더했다.
 * 자동 증가 키, 길이 없는 VARCHAR(Oracle·SQL Server·MySQL 경고), TIME(Oracle 경고), 테이블 설명(SQLite 경고)
 */
export function ddlSampleErd(lang: Lang): string {
  return shopErd(lang, true);
}

function shopErd(lang: Lang, ddl: boolean): string {
  const n = NAMES[lang];
  const target = ddl ? '@target postgresql\n' : '';
  const customerNote = ddl ? ` [note: "${n.customerNote}"]` : '';
  const auto = ddl ? ', auto' : '';
  const ordersExtra = ddl
    ? `  delivery_slot "${n.deliverySlot}" TIME\n  memo "${n.memo}" VARCHAR\n`
    : '';
  // 주문 테이블이 두 줄 길어지면 아래 줄을 그만큼 내린다
  const lowerRow = ddl ? 240 : 200;
  return `erd 1
${target}table customer "${n.customer}"${customerNote} {
  id "${n.customerId}" BIGINT [pk${auto}]
  email "${n.email}" VARCHAR(255) [nn]
  name "${n.name}" VARCHAR(100) [nn]
}
table orders "${n.orders}" {
  id "${n.orderId}" BIGINT [pk${auto}]
  customer_id "${n.customerId}" BIGINT [nn]
  ordered_at "${n.orderedAt}" TIMESTAMP [nn]
${ordersExtra}}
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
rel customer(id) ||..o{ orders(customer_id)
rel orders(id) ||--|{ order_item(order_id)
rel product(id) ||..o{ order_item(product_id)
group ordering "${n.ordering}" { orders, order_item }
---
@pos customer 0 0
@pos orders 320 0
@pos order_item 320 ${lowerRow}
@pos product 0 ${lowerRow}
`;
}

/** 처음 화면에서 내용의 왼쪽 위를 캔버스 왼쪽·위쪽 여백 아래로 띄우는 틈(CSS px). 엔진의 화면 맞춤 여백과 같은 값이다 */
const START_GAP = 24;

/**
 * 데모가 처음 보일 화면(SPEC-UI-005 REQ-FIT-011): 배율 1로, 그룹 제목 띠를 넣은 내용의 왼쪽 위를 왼쪽 보기 여백(내장 편집 도구
 * 막대가 덮는 폭)과 위쪽 보기 여백(내장 툴바가 덮는 높이)에서 24 px 안쪽에 둔다. 값은 에디터의 getContentBounds()·getViewInsets()로 계산하고
 * 박아 둔 숫자를 쓰지 않는다. 내용 범위가 없으면 null — 부르는 쪽은 엔진 화면을 그대로 둔다.
 * 배율 1을 지키는 까닭: 엔진은 전체 맞춤으로 열리는데, 좁은 틀에서는 배율이 0.5 아래로 내려가 컬럼 행이 이름 대신 막대로 그려진다
 * (core LOD: 컬럼 글자 12px × 배율이 6px 이상이어야 "가까이" 단계)
 * 좁은 틀(루트 폭 0 초과 600 미만, SPEC-EDIT-001 REQ-EDIT-023)은 글자를 읽기 편한 배율 0.75로 열어 더 많이 보인다. 틈은 화면에서
 * 24 CSS px 그대로라 월드 값은 24 / 0.75다. 폭 0(아직 배치되지 않은 루트)은 넓은 틀로 본다
 */
export function startViewport(
  bounds: WorldRect | null,
  insets: ViewInsets,
  rootWidth = 0,
): Viewport | null {
  const zoom = rootWidth > 0 && rootWidth < 600 ? 0.75 : 1;
  return (
    bounds && {
      x: bounds.x - (insets.left + START_GAP) / zoom,
      y: bounds.y - (insets.top + START_GAP) / zoom,
      zoom,
    }
  );
}

/** 예제 스키마를 공개 모델 API로 읽은 결과 */
export function loadSampleSchema(lang: Lang): Schema {
  return loadSchema(sampleErd(lang), erdAdapter).schema;
}

/** 예제 스키마의 테이블 ID(컬럼 추가 데모의 대상 후보) */
export const SAMPLE_TABLE_IDS: readonly string[] = ['customer', 'orders', 'order_item', 'product'];
