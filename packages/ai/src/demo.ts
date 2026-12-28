// 정해진 답만 하는 가짜 AI(@erd-js/ai/demo). 키와 요금 없이 화면과 서버 연결을 보이고 시험하는 데 쓴다.
// customer(id)와 orders(id) 테이블이 있는 쇼핑몰 다이어그램을 두고 만든 답이다.
import { ASK_TOOL, EDIT_TOOL } from './prompt.ts';
import type { AiBackend, AiMessage, AiPart } from './types.ts';

type Lang = 'ko' | 'en';

const TEXTS = {
  ko: {
    name: '데모 AI (정해진 답)',
    help: '여기는 정해진 답만 하는 데모예요. "쿠폰 기능 추가해줘", "고객에 전화번호 추가해줘", "배송 추가해줘"처럼 말해 보세요.',
    failed: '이 데모는 customer와 orders 테이블이 있어야 답할 수 있어요.',
    question: '주문 하나를 여러 번에 나눠 보낼 수 있나요?',
    choices: ['네, 나눠 보내요', '아니요, 한 번에 보내요'],
    phone: '고객에 전화번호 컬럼을 더했어요.',
    coupon: '쿠폰과 고객이 받은 쿠폰을 더했어요.',
    many: '배송을 더했어요. 주문 하나에 배송이 여러 건 달려요.',
    one: '배송을 더했어요. 주문 하나에 배송은 한 건이에요.',
  },
  en: {
    name: 'Demo AI (fixed answers)',
    help: 'This demo only knows fixed answers. Try "Add coupons", "Add a phone number to customers", or "Add shipping".',
    failed: 'This demo needs the customer and orders tables.',
    question: 'Can one order be sent in several shipments?',
    choices: ['Yes, several', 'No, only one'],
    phone: 'Added a phone number column to the customer.',
    coupon: 'Added coupons and the coupons each customer holds.',
    many: 'Added shipping. One order can have several shipments.',
    one: 'Added shipping. Each order has one shipment.',
  },
} as const;

const coupon = (l: Lang): string => {
  const n = (ko: string, en: string): string => (l === 'ko' ? ko : en);
  return `table coupon "${n('쿠폰', 'Coupon')}" {
  id "${n('쿠폰 번호', 'Coupon number')}" BIGINT [pk]
  name "${n('쿠폰 이름', 'Coupon name')}" VARCHAR(100) [nn]
  discount_amount "${n('할인 금액', 'Discount')}" DECIMAL(10,2) [nn]
  expires_at "${n('만료 시각', 'Expires at')}" TIMESTAMP
}
table customer_coupon "${n('고객 쿠폰', 'Customer coupon')}" {
  customer_id "${n('고객 번호', 'Customer number')}" BIGINT [pk]
  coupon_id "${n('쿠폰 번호', 'Coupon number')}" BIGINT [pk]
  used_at "${n('사용 시각', 'Used at')}" TIMESTAMP
}
rel customer(id) ||--o{ customer_coupon(customer_id)
rel coupon(id) ||--o{ customer_coupon(coupon_id)`;
};
const shipping = (l: Lang, many: boolean): string => {
  const n = (ko: string, en: string): string => (l === 'ko' ? ko : en);
  return `table shipment "${n('배송', 'Shipment')}" {
  id "${n('배송 번호', 'Shipment number')}" BIGINT [pk]
  order_id "${n('주문 번호', 'Order number')}" BIGINT [nn${many ? '' : ', unique'}]
  address "${n('받는 주소', 'Address')}" VARCHAR(255) [nn]
  shipped_at "${n('보낸 시각', 'Shipped at')}" TIMESTAMP
}
rel orders(id) ||..${many ? 'o{' : 'o|'} shipment(order_id)`;
};

const edit = (input: object): AiPart => ({
  type: 'toolCall',
  id: 'demo-edit',
  name: EDIT_TOOL,
  input,
});

/** 대화의 끝을 보고 다음 답을 정한다 */
function answer(messages: readonly AiMessage[]): AiPart[] {
  const asked = messages.filter((m) => m.role === 'user').at(-1)?.text ?? '';
  const request = asked.slice(asked.lastIndexOf('\nRequest: ') + 1).replace('Request: ', '');
  const lang: Lang = /[가-힣]/.test(request) ? 'ko' : 'en';
  const t = TEXTS[lang];
  const last = messages.at(-1);
  if (last?.role === 'tool') {
    // 맞는 편집은 다시 묻지 않고 끝나므로, 여기 온 것은 되물은 답이거나 맞지 않은 편집이다
    const result = last.results[0];
    if (result?.id !== 'demo-ask') return [{ type: 'text', text: t.failed }];
    const many = !result.text.includes(t.choices[1]);
    return [edit({ put: shipping(lang, many), summary: many ? t.many : t.one })];
  }
  if (/쿠폰|coupon/i.test(request)) return [edit({ put: coupon(lang), summary: t.coupon })];
  if (/전화|phone/i.test(request)) {
    const label = lang === 'ko' ? '전화번호' : 'Phone number';
    const columns = [{ table: 'customer', put: `phone "${label}" VARCHAR(20)` }];
    return [edit({ columns, summary: t.phone })];
  }
  if (/배송|ship/i.test(request)) {
    const input = { question: t.question, choices: t.choices };
    return [{ type: 'toolCall', id: 'demo-ask', name: ASK_TOOL, input }];
  }
  return [{ type: 'text', text: t.help }];
}

export interface DemoOptions {
  /** 모델 이름에 쓸 언어. 답은 요청한 언어를 따른다 */
  readonly lang?: Lang;
  /** 답하기 전에 기다리는 때(밀리초). 진행 표시를 보이려는 것이다 */
  readonly delay?: number;
}

export function demoBackend({ lang = 'ko', delay = 900 }: DemoOptions = {}): AiBackend {
  const models = [{ id: 'demo', name: TEXTS[lang].name, efforts: [], contexts: [] }];
  return {
    models: () => Promise.resolve(models),
    connect: () => ({
      async *send({ messages, signal }) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, delay);
          signal.addEventListener('abort', () => {
            clearTimeout(timer);
            resolve(undefined);
          });
        });
        if (!signal.aborted) yield* answer(messages);
      },
    }),
  };
}
