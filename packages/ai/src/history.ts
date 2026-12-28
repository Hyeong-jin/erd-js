// 저장한 대화 기록 읽기. 파일이나 브라우저 저장소의 내용은 믿지 않고 모양을 확인한다.
import type { AiConversation } from './types.ts';

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** 보일 수 있는 대화만 고른다. 목록이 아니면 null */
export function readConversations(value: unknown): AiConversation[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (c: unknown) =>
      isFields(c) &&
      typeof c.id === 'string' &&
      typeof c.updated === 'number' &&
      Array.isArray(c.turns) &&
      c.turns.length > 0 &&
      c.turns.every(
        (t: unknown) =>
          isFields(t) &&
          typeof t.id === 'number' &&
          typeof t.request === 'string' &&
          Array.isArray(t.targets) &&
          Array.isArray(t.changes),
      ),
  ) as AiConversation[];
}
