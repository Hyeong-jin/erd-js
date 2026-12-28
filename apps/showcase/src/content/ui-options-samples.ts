// 내장 UI 옵션 페이지의 조각 원문 가운데 데모가 없는 것 (SPEC-SITE-003 design.md §6 "글을 두는 자리").
// 엄격한 CSP의 nonce는 사이트에서 재현할 수 없어(사이트에 CSP 없음, research.md §3) 코드만 보인다.

export const STYLE_NONCE_SAMPLE = `import { createErd } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';

// The response header allows styles only with this nonce:
// Content-Security-Policy: style-src 'nonce-r4nd0m'
const nonce = 'r4nd0m'; // the value your server put in the header

// The built-in UI puts its styles into one shared
// <style data-erd-js-ui> element with that nonce
const editor = createErd(host, { ui: erdUi({ styleNonce: nonce }) });`;
