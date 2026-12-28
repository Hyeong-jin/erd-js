/* global document */
import { mountAi } from '@erd-js/ai/web';
import { createErd } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { mountUi } from '@erd-js/core/ui';

const TEXT = `erd 1
table customer "고객" {
  id "고객 번호" BIGINT [pk]
  email "이메일" VARCHAR(255) [nn]
}
table orders "주문" {
  id "주문 번호" BIGINT [pk]
  customer_id "고객 번호" BIGINT [nn]
  ordered_at "주문 시각" TIMESTAMP [nn]
}
rel customer(id) ||..o{ orders(customer_id)
---
@pos customer 0 0
@pos orders 320 0
`;

const host = document.getElementById('canvas');
const editor = createErd(host, { schema: loadSchema(TEXT, erdAdapter).schema });
mountUi(editor);

// 키는 여기에 없다. 페이지는 같은 사이트의 /api/ai만 부른다
const ai = mountAi(editor, { host, url: '/api/ai', diagram: 'example' });
document.getElementById('open').addEventListener('click', () => ai.panel.toggle());
