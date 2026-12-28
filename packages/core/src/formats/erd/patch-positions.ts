// `.erd` 자리 줄 고치기 (SPEC-LAYOUT-001 design.md §5.2, REQ-LAY-014·015).
// 바뀐 `@pos`·`@apos` 줄의 글만 바꾸고 새 자리 줄을 정해진 자리에 넣는다. 다른 바이트는 그대로 둔다.
// 직렬화기 전체를 가져오지 않고 참조 이름(tableReferenceNames)과 줄 문법 조각(text.ts: 최상위 줄 판정, 직렬화기와 같은 @pos·@apos 줄 쓰기)만 쓴다(번들 크기).
// 함수 안에서 고친 글을 다시 읽지 않는다. 다시 읽기 확인은 시험이 한다(AC-LAY-014).
import { getOwn } from '../../model/own-property.js';
import type { Schema } from '../../model/types.js';
import { tableReferenceNames } from './shared.js';
import { aposLine, isTopLevelStart, LineReader, posLine } from './text.js';

const BOM = '﻿';
/** `---` 뒤 끝 구역 줄 가운데 `@pos`보다 뒤에 오는 줄(직렬화기 차례) */
const TAIL = new Set(['apos', 'box', 'line', 'id', 'dbtype', 'view', 'meta', 'ext']);

/** 새 줄 하나: 넣을 자리(그 줄 번호 앞, 줄 수와 같으면 파일 끝)와 같은 자리 안 차례(rank) */
interface Insert {
  readonly slot: number;
  readonly rank: number;
  readonly text: string;
}

// @MX:ANCHOR: [AUTO] 자리 줄 고치기 — erd layout(CLI, SPEC-LAYOUT-001 M5)이 `.erd` 파일을 바이트 보존으로 고칠 때 부른다.
// @MX:REASON: 자리 줄이 아닌 바이트는 바꾸지도 옮기지도 지우지도 않는다(REQ-LAY-014). 바뀐 것이 없으면 입력을 그대로 돌려준다(REQ-LAY-015).
// @MX:WARN: [AUTO] 줄 읽기(머리, 표 본문, 주석, `---`, 같은 테이블 @pos 첫 줄 우선)가 parse.ts readLines·link와 어긋나면 줄이 사라지거나 둘이 된다
// @MX:REASON: 파서는 같은 테이블의 첫 @pos 값을 쓰고 뒤 줄은 오류 51로 버린다. 고치기도 첫 줄만 바꿔야 다시 읽은 자리가 준 자리와 같다(plan.md R7)
// @MX:SPEC: SPEC-LAYOUT-001
/** `.erd` 글의 자리 줄을 스키마 자리에 맞춰 고친다. 바뀐 자리가 없으면 입력 글을 그대로 돌려준다. */
export function patchErdPositions(text: string, schema: Schema): string {
  const bom = text.startsWith(BOM) ? BOM : '';
  const pieces = text.slice(bom.length).split('\n');
  // 줄 내용과 줄 끝('\n', '\r\n', 마지막 줄이면 '')
  const lines: string[] = [];
  const ends: string[] = [];
  pieces.forEach((piece, i) => {
    if (i === pieces.length - 1) {
      if (piece !== '') {
        lines.push(piece);
        ends.push('');
      }
    } else if (piece.endsWith('\r')) {
      lines.push(piece.slice(0, -1));
      ends.push('\r\n');
    } else {
      lines.push(piece);
      ends.push('\n');
    }
  });
  const eol = ends.find((e) => e !== '') ?? '\n';

  const tables = schema.tables;
  const refs = tableReferenceNames(tables);
  const indexOfRef = new Map<string, number>();
  const refOfId = new Map<string, string>();
  refs.forEach((ref, i) => {
    if (!indexOfRef.has(ref)) indexOfRef.set(ref, i);
    const id = (tables[i] as Schema['tables'][number]).id;
    if (!refOfId.has(id)) refOfId.set(id, ref);
  });

  // 1. 줄 읽기: 있는 자리 줄을 찾아 바뀐 값이면 고친다
  const replaced = new Map<number, string>();
  const seenTables = new Set<number>();
  const seenApos = new Set<string>();
  const lastAposOf = new Map<string, number>();
  let headerSeen = false;
  let inBlock = false;
  let dash = -1;
  let firstTail = -1;
  let lastPos = -1;
  let lastApos = -1;
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('//')) return;
    if (inBlock) {
      if (trimmed === '}') {
        inBlock = false;
        return;
      }
      const indented = line.startsWith(' ') || line.startsWith('\t');
      if (indented || !isTopLevelStart(trimmed)) return;
      inBlock = false;
    }
    if (!headerSeen) {
      headerSeen = true;
      if (/^erd(?:[ \t]|$)/.test(trimmed)) return;
    }
    if (trimmed === '---') {
      if (dash < 0) dash = i;
      return;
    }
    if (!trimmed.startsWith('@')) {
      if (/^table(?:[ \t]|$)/.test(trimmed) && trimmed.endsWith('{')) inBlock = true;
      return;
    }
    const r = new LineReader(line);
    r.expectChar('@');
    const word = r.tryWord();
    const indent = /^[ \t]*/.exec(line)?.[0] ?? '';
    if (word === 'pos') {
      lastPos = i;
      try {
        const ref = r.readName();
        const x = r.readNumber();
        const y = r.readNumber();
        r.expectEnd();
        const index = indexOfRef.get(ref);
        // 파서처럼 같은 테이블은 처음 읽힌 줄만 자리가 된다
        if (index === undefined || seenTables.has(index)) return;
        seenTables.add(index);
        const at = (tables[index] as Schema['tables'][number]).position;
        if (at !== undefined && (at.x !== x || at.y !== y))
          replaced.set(i, `${indent}${posLine(ref, at)}`);
      } catch {
        // 읽히지 않는 줄은 파서도 버린다. 그대로 둔다
      }
      return;
    }
    if (word === 'apos') {
      lastApos = i;
      try {
        const areaId = r.readName();
        const ref = r.readName();
        const x = r.readNumber();
        const y = r.readNumber();
        r.expectEnd();
        lastAposOf.set(areaId, i);
        const index = indexOfRef.get(ref);
        const area = schema.subjectAreas.find((a) => a.id === areaId);
        if (index === undefined || area === undefined) return;
        const id = (tables[index] as Schema['tables'][number]).id;
        const key = `${areaId}\0${id}`;
        if (!area.tableIds.includes(id) || seenApos.has(key)) return;
        seenApos.add(key);
        const at = getOwn(area.positions, id);
        if (at !== undefined && (at.x !== x || at.y !== y))
          replaced.set(i, `${indent}${aposLine(areaId, ref, at)}`);
      } catch {
        // 읽히지 않는 줄은 그대로 둔다
      }
      return;
    }
    if (dash >= 0 && firstTail < 0 && word !== null && TAIL.has(word)) firstTail = i;
  });

  // 2. 새 줄: 직렬화기 차례(테이블 차례, 영역 차례 → tableIds 차례)
  const end = lines.length;
  const posSlot =
    lastPos >= 0 ? lastPos + 1 : firstTail >= 0 ? firstTail : dash >= 0 ? dash + 1 : end;
  const inserts: Insert[] = [];
  tables.forEach((table, i) => {
    if (table.position !== undefined && !seenTables.has(i))
      inserts.push({ slot: posSlot, rank: 0, text: posLine(refs[i] as string, table.position) });
  });
  for (const area of schema.subjectAreas) {
    const own = lastAposOf.get(area.id);
    for (const id of area.tableIds) {
      const at = getOwn(area.positions, id);
      if (at === undefined || seenApos.has(`${area.id}\0${id}`)) continue;
      seenApos.add(`${area.id}\0${id}`);
      const text = aposLine(area.id, refOfId.get(id) ?? id, at);
      if (own !== undefined) inserts.push({ slot: own + 1, rank: 1, text });
      else inserts.push({ slot: lastApos >= 0 ? lastApos + 1 : posSlot, rank: 2, text });
    }
  }
  if (replaced.size === 0 && inserts.length === 0) return text;

  // 3. 다시 잇기. 같은 자리 안에서는 rank, 그다음 만든 차례(sort는 안정 정렬)
  inserts.sort((a, b) => a.slot - b.slot || a.rank - b.rank);
  let out = bom;
  let k = 0;
  for (let i = 0; i < end; i++) {
    while (k < inserts.length && (inserts[k] as Insert).slot === i)
      out += (inserts[k++] as Insert).text + eol;
    out += (replaced.get(i) ?? (lines[i] as string)) + (ends[i] as string);
  }
  const tail = inserts.slice(k).map((ins) => ins.text);
  if (tail.length > 0) {
    // `---`도 자리 줄도 없는 파일만 `---`를 더한다(design.md §5.2 새 줄 자리 표)
    if (dash < 0 && lastPos < 0 && lastApos < 0) tail.unshift('---');
    // 끝 줄바꿈이 없는 파일이면 줄바꿈을 하나 더하고, 끝 줄바꿈 없는 모양은 그대로 둔다
    const open = end > 0 && ends[end - 1] === '';
    out += open ? eol + tail.join(eol) : tail.map((t) => t + eol).join('');
  }
  return out;
}
