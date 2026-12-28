'use client';
// @erd-js/react 진입점(SPEC-UI-001 M5, design.md §5·§7). 첫 줄 지시어는 빌드 결과물에도 남아야 한다(research.md U2, REQ-UI-025).
// @MX:NOTE: [AUTO] 번들 예산 3 KB(gzip, peer 제외 — SPEC-CORE-001 plan.md §D.1, REQ-UI-019). react·react-dom·@erd-js/core는 peer이고
// 런타임 dependencies는 0개다(NC-12). 엔진·UI 코드는 이 패키지 번들에 들어가지 않는다(scripts/bundle-size.mjs react 행이 peer를 외부로 두고 잰다)
export { ErdEditor, type ErdEditorProps } from './erd-editor.js';
