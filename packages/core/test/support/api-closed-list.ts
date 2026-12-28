// 엔진 공개 API의 닫힌 목록(scripts/ui-tables/engine-api.json). 함수나 알림을 더하거나 빼면 이 목록도 함께 고친다.
import { readFileSync } from 'node:fs';

export interface ApiNames {
  readonly functions: string[];
  readonly events: string[];
}

export function readEngineApiNames(): ApiNames {
  const file = new URL('../../../../scripts/ui-tables/engine-api.json', import.meta.url);
  return JSON.parse(readFileSync(file, 'utf8')) as ApiNames;
}
