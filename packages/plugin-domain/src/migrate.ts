// 데이터 이관(SPEC-PLUGIN-001 design.md §4.3, §9.1). 데이터 판은 1이 첫 판이라 옮길 것이 없다.
// 판이 오르면 여기서 이전 판 값을 새 판 모양으로 바꾼다(엔진이 저장된 판 < 선언 판일 때 읽기 전에 부른다)
import type { PluginMigrate } from '@erd-js/plugin-api';

/** 이관 v1: 값을 그대로 돌려준다(두 번째 인자 = 저장된 판) */
export const migrate: PluginMigrate = (value) => value;
