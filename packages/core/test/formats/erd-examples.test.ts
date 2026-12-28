// 저장소의 예제 .erd 파일(examples/erd)이 오류·경고 없이 읽히고, 그룹 상자끼리·그룹 밖 테이블과 겹치지 않는지 본다.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseErd } from '../../src/formats/erd/parse.js';
import { validateSchema } from '../../src/model/validate.js';
import { createRenderData } from '../../src/render/render-data/index.js';
import type { Rect } from '../../src/render/render-data/tables.js';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../../examples/erd');
const files = readdirSync(dir).filter((f) => f.endsWith('.erd'));

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('예제 .erd 파일', () => {
  it('예제가 있다', () => {
    expect(files.length).toBeGreaterThanOrEqual(5);
  });

  it('README.md의 erd 블록도 오류·경고 없이 읽힌다', () => {
    const text = readFileSync(join(dir, 'README.md'), 'utf8');
    const blocks = [...text.matchAll(/```erd\n([\s\S]*?)```/g)].map((m) => m[1] as string);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      const { schema, errors } = parseErd(block);
      expect(errors).toEqual([]);
      expect(validateSchema(schema)).toEqual([]);
    }
  });

  for (const file of files) {
    it(`${file}: 오류·경고 없이 읽히고 그룹 상자가 겹치지 않는다`, () => {
      const { schema, errors } = parseErd(readFileSync(join(dir, file), 'utf8'));
      expect(errors).toEqual([]);
      expect(validateSchema(schema)).toEqual([]);
      expect(schema.groups.length).toBeGreaterThan(0);
      const data = createRenderData(schema);
      const boxes = schema.groups.map((g) => data.groups.rect(data.groups.indexOf(g.id)));
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => expect(overlaps(a, b), `${file} 그룹 ${i}`).toBe(false)),
      );
      for (const t of schema.tables.filter((x) => x.groupId === undefined)) {
        const r = data.tables.rect(data.tables.indexOf(t.id));
        for (const b of boxes) expect(overlaps(r, b), `${file} ${t.id}`).toBe(false);
      }
      // 테이블끼리: 추정 글자 폭과 실제 글꼴 폭 차이를 생각해 사방 24px 넓혀도 겹치지 않아야 한다
      const grown = schema.tables.map((t) => {
        const r = data.tables.rect(data.tables.indexOf(t.id));
        return { id: t.id, r: { x: r.x - 24, y: r.y - 24, w: r.w + 48, h: r.h + 48 } };
      });
      grown.forEach((a, i) =>
        grown
          .slice(i + 1)
          .forEach((b) => expect(overlaps(a.r, b.r), `${file} ${a.id}·${b.id}`).toBe(false)),
      );
    });
  }
});
