import type { AiConversation } from '@erd-js/ai';
import { describe, expect, it } from 'vitest';
import { historyFileName, movedUri, readHistory, writeHistory } from '../src/logic/ai-history.ts';

const conversation: AiConversation = {
  id: 'c',
  updated: 1,
  turns: [{ id: 1, request: '도서관', targets: [], status: 'done', changes: [] }],
};

describe('AI history files', () => {
  it('reads what it wrote and names the file after the document', () => {
    const file = { uri: 'file:///a.erd', conversations: [conversation] };
    expect(readHistory(writeHistory(file))).toEqual(file);
    expect(historyFileName(file.uri)).toMatch(/^[0-9a-f]{32}\.json$/);
    expect(historyFileName(file.uri)).not.toBe(historyFileName('file:///b.erd'));
  });

  it('ignores a broken file and drops conversations it cannot show', () => {
    for (const text of [
      '{',
      'null',
      '{"version":2,"uri":"x","conversations":[]}',
      '{"version":1}',
    ]) {
      expect(readHistory(text)).toBeNull();
    }
    expect(readHistory('{"version":1,"uri":"x","conversations":{}}')).toBeNull();
    const text = JSON.stringify({
      version: 1,
      uri: 'x',
      conversations: [
        null,
        { id: 'a', updated: 1, turns: [{}] },
        { ...conversation, turns: [] },
        conversation,
      ],
    });
    expect(readHistory(text)?.conversations).toEqual([conversation]);
  });

  it('follows a renamed file or folder only', () => {
    expect(movedUri('file:///a/x.erd', 'file:///a/x.erd', 'file:///a/y.erd')).toBe(
      'file:///a/y.erd',
    );
    expect(movedUri('file:///a/x.erd', 'file:///a', 'file:///b')).toBe('file:///b/x.erd');
    expect(movedUri('file:///ab/x.erd', 'file:///a', 'file:///b')).toBeNull();
  });
});
