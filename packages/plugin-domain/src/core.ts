// @erd-js/plugin-domain 부분 파일 core(SPEC-PLUGIN-001 REQ-PLG-023, design.md §9). 빌드하면 dist/core.mjs 하나가 되고
// 아무것도 import하지 않는다(REQ-PLG-003). 모듈 최상위에서는 전역을 읽지 않는다(REQ-CORE-024).
// 기여: data(이관·공개 연산), checks, ddl, clipboard. 공개 연산은 context에 묶여 runtime.exportsOf로 나간다
import type { PluginContext, PluginContributions } from '@erd-js/plugin-api';
import { createChecks } from './checks.js';
import { createClipboard } from './clipboard.js';
import { createDdl } from './ddl.js';
import { migrate } from './migrate.js';
import { createOps } from './ops.js';

// @MX:ANCHOR: [AUTO] 플러그인 계약 입구 — 엔진 런타임(createPluginRuntime)이 싣기 때 한 번 부른다
// @MX:REASON: 선언 파일 contributes(data·checks·ddl·clipboard)와 돌려주는 키가 맞아야 한다. 빠진 키는 그 슬롯을 안 쓰는 것이다
/** 기여를 돌려준다 */
export function contribute(context: PluginContext): PluginContributions {
  return {
    checks: createChecks(context),
    ddl: createDdl(context),
    clipboard: createClipboard(context),
    migrate,
    exports: createOps(context),
  };
}
