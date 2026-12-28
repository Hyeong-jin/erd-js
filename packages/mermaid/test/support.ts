// 시험 도우미: 어댑터 read(선택 함수)와 값이 있음 확인. 린트가 non-null 단언(!)을 막으므로 실패를 시험 오류로 낸다.
import type { FormatReadResult } from '@erd-js/core/model';
import { mermaidAdapter } from '../src/index.js';

/** mermaidAdapter.read. 계약상 선택 함수라 있음을 확인한다 */
export function read(text: string): FormatReadResult {
  const fn = mermaidAdapter.read;
  if (fn === undefined) throw new Error('mermaidAdapter.read is missing');
  return fn(text);
}

/** mermaidAdapter.serialize */
export function write(schema: Parameters<typeof mermaidAdapter.serialize>[0]): string {
  return mermaidAdapter.serialize(schema);
}

/** 들여쓰기 4칸 문장 줄로 erDiagram 글을 만든다 */
export const mmd = (...lines: string[]): string =>
  ['erDiagram', ...lines.map((l) => '    ' + l)].join('\n') + '\n';

/** 값이 있음을 확인하고 돌려준다(없으면 시험 실패) */
export function must<T>(value: T | null | undefined): T {
  if (value === undefined || value === null) throw new Error('expected a value');
  return value;
}
