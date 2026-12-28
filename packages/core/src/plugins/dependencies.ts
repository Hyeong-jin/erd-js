// 빠진 플러그인 목록과 경고 글(SPEC-PLUGIN-001 REQ-PLG-007, plan.md §I).
// 문서 표시 `meta.plugins`에 적힌 id 가운데 실리지 않은 것을 id 차례(UTF-16 코드 단위)로 돌려준다. CLI 연결은 PLUGIN-002 몫이다.
import type { Schema } from '../model/types.js';
import { PLUGINS_KEY } from './data.js';
import { isPlainObject } from './manifest.js';

/** 빠진 플러그인 하나와 고정 영어 경고 글 */
export interface MissingPlugin {
  readonly id: string;
  readonly message: string;
}

/** 문서가 쓰지만 `loadedIds`에 없는 플러그인. `meta.plugins`가 객체가 아니면 빈 목록 */
export function missingPlugins(schema: Schema, loadedIds: Iterable<string>): MissingPlugin[] {
  const space = schema.meta?.[PLUGINS_KEY];
  if (!isPlainObject(space)) return [];
  const loaded = new Set(loadedIds);
  // 인자 없는 sort는 UTF-16 코드 단위 차례다(로캘과 무관, design.md S-24)
  return Object.keys(space)
    .filter((id) => !loaded.has(id))
    .sort()
    .map((id) => ({
      id,
      message: `This document uses plugin ${id}, which is not loaded; output does not include its content.`,
    }));
}
