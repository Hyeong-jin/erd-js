// Mermaid 공식 erDiagram 예제: 모두 이슈 없이 읽고, 고치지 않으면 한 글자도 바꾸지 않는다.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd, validateSchema } from '@erd-js/core/model';
import { mermaidAdapter } from '../src/index.js';
import { read, write } from './support.js';

const dir = new URL('./conformance/', import.meta.url);
const cases = readdirSync(dir).filter((f) => f.endsWith('.mmd'));

describe('Mermaid 공식 예제', () => {
  it('예제가 모두 있다', () => expect(cases.length).toBeGreaterThanOrEqual(60));

  it.each(cases)('%s', (name) => {
    const text = readFileSync(new URL(name, dir), 'utf8');
    const { schema, errors } = read(text);
    expect(errors).toEqual([]);
    expect(schema.tables.length).toBeGreaterThan(0);
    expect(validateSchema(schema).filter((f) => f.severity === 'invalid')).toEqual([]);
    expect(mermaidAdapter.serialize(schema, text)).toBe(text);
    // 이전 글 없이 새로 쓴 글도 같은 그림이고, 다시 써도 같다
    const fresh = write(schema);
    expect(read(fresh).errors).toEqual([]);
    expect(write(read(fresh).schema)).toBe(fresh);
    // .erd로 옮겨도 관계가 빠지지 않는다
    const erd = parseErd(serializeErd(schema));
    expect(erd.errors).toEqual([]);
    expect(erd.schema.relationships).toHaveLength(schema.relationships.length);
  });
});
