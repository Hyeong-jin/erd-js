// SPEC-REL-001 M1b 작업 7 — 참조 동작 표 단일 위치 (REQ-REL-004, design.md §6, AC-REL-004 DDL 생성기 부분과 정의 위치 검색).
// DDL 생성기는 core `dialects`의 표만 읽는다. 표 정의는 core에 정확히 하나, ddl에는 없다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REFERENTIAL_ACTIONS, STANDARD_ACTIONS, normalizeAction } from '@erd-js/core/dialects';
import type { DatabaseId } from '@erd-js/core/model';
import { describe, expect, it } from 'vitest';
import { generateDdl } from '../src/generate.js';
import { pk, rel, schema, table } from './support/build.js';

const DBS: readonly DatabaseId[] = ['oracle', 'mssql', 'postgresql', 'mysql', 'sqlite'];
const OUTSIDE = 'CASCADE; DROP TABLE x';
const packages = fileURLToPath(new URL('../..', import.meta.url));

/** 폴더 아래 .ts 파일의 줄 가운데 표 정의 모양과 맞는 줄(grep -rnE "(export )?const REFERENTIAL_ACTIONS"와 같은 판정) */
function definitionLines(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!entry.endsWith('.ts')) continue;
    readFileSync(join(dir, entry), 'utf8')
      .split('\n')
      .forEach((line, i) => {
        if (/(export )?const REFERENTIAL_ACTIONS/.test(line)) out.push(`${entry}:${i + 1}`);
      });
  }
  return out;
}

describe('AC-REL-004 참조 동작 표 단일 위치', () => {
  it('표 정의는 core dialects에 한 줄, ddl에는 0줄이다', () => {
    expect(definitionLines(join(packages, 'ddl/src'))).toEqual([]);
    const core = definitionLines(join(packages, 'core/src'));
    expect(core).toHaveLength(1);
    expect(core[0]).toMatch(/^dialects[/\\]index\.ts:\d+$/);
  });

  it('DDL 생성기: DB × 동작마다 ON DELETE를 쓰는지가 core 표 안 여부와 같고, 표 밖 값은 W14로 빠진다', () => {
    const rows: string[] = [];
    for (const db of DBS) {
      for (const action of [...STANDARD_ACTIONS, OUTSIDE]) {
        const s = schema(
          [table('p', [pk('id', 'INT')]), table('c', [pk('id', 'INT'), pk('pid', 'INT')])],
          [rel('p', ['id'], 'c', ['pid'], { onDelete: action })],
        );
        const out = generateDdl(s, db);
        // 경고 줄(-- erd-js: …)에도 동작 글자가 들어가므로 문 줄만 본다
        const statements = out.split('\n').filter((line) => !line.startsWith('--'));
        const written = statements.some((line) => line.includes(`ON DELETE ${action}`));
        const inTable = REFERENTIAL_ACTIONS[db].includes(normalizeAction(action));
        if (written !== inTable) rows.push(`${db} ${action}`);
        if (action === OUTSIDE && !out.includes(`is not a supported referential action for ${db}`))
          rows.push(`${db} W14`);
      }
    }
    expect(rows).toEqual([]);
  });
});
