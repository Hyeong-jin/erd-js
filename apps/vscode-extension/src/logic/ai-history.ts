// AI 대화 기록 파일의 모양. vscode를 import하지 않는다(REQ-VSC-024).
// 다이어그램마다 JSON 파일 하나를 확장의 저장 폴더에 둔다. 어느 문서의 기록인지는 파일 안의 uri가 말한다.
import { createHash } from 'node:crypto';
import { readConversations, type AiConversation } from '@erd-js/ai';

const VERSION = 1;

export interface HistoryFile {
  readonly uri: string;
  readonly conversations: readonly AiConversation[];
}

/** 문서 주소에서 정해지는 파일 이름 */
export const historyFileName = (uri: string): string =>
  `${createHash('sha256').update(uri).digest('hex').slice(0, 32)}.json`;

export const writeHistory = (file: HistoryFile): string =>
  JSON.stringify({ version: VERSION, ...file });

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/** 읽는다. 망가졌거나 모르는 버전이면 null, 모양이 맞지 않는 대화는 뺀다 */
export function readHistory(text: string): HistoryFile | null {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isFields(file) || file.version !== VERSION || typeof file.uri !== 'string') return null;
  const conversations = readConversations(file.conversations);
  if (!conversations) return null;
  return { uri: file.uri, conversations };
}

/** 파일이나 폴더의 이름이 바뀐 뒤의 문서 주소. 상관없는 문서면 null */
export function movedUri(uri: string, from: string, to: string): string | null {
  if (uri === from) return to;
  return uri.startsWith(`${from}/`) ? to + uri.slice(from.length) : null;
}
