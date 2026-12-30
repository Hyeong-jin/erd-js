// 문서 형식 판정과 줄바꿈 맞춤 비교 (SPEC-VSCODE-001 REQ-VSC-003, design.md §1.4 format.ts, §2.11).
// 확장 호스트(init 메시지의 format)와 변환 모듈(M4 convert.ts)이 같은 함수로 형식을 정한다.
// vscode를 import하지 않는다(REQ-VSC-024).

import type { MermaidWarningIssueKind } from '@erd-js/mermaid';

/** 문서 형식: 파일 이름의 마지막 확장자로 정한다 */
export type DocumentFormat = 'erd' | 'json' | 'yaml' | 'mermaid';

const FORMAT_BY_EXTENSION: Readonly<Record<string, DocumentFormat>> = {
  erd: 'erd',
  json: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  mmd: 'mermaid',
  mermaid: 'mermaid',
};

// @MX:ANCHOR: [AUTO] 문서 형식 판정의 단일 함수(REQ-VSC-003). 명령·변환·host-sync가 모두 이 결과를 따른다
// @MX:REASON: 호출 3파일 6곳(commands.ts, convert.ts, host-sync.ts). 규칙을 바꾸면 읽기·직렬화·기본 이름이 함께 바뀐다
/**
 * 파일 이름(경로여도 된다)의 마지막 확장자를 대소문자 구분 없이 보고 형식을 정한다.
 * `a.erd.json`은 `json`이다. 확장자가 없거나(`erd`, `.erd`처럼 점으로 시작하는 이름만 있는 경우 포함) 모르는 확장자면 null.
 */
export function documentFormat(fileName: string): DocumentFormat | null {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  // 점이 없거나 이름 맨 앞에만 있으면(점 파일) 확장자가 없다(Node path.extname과 같은 규칙)
  if (dot <= 0) return null;
  return FORMAT_BY_EXTENSION[base.slice(dot + 1).toLowerCase()] ?? null;
}

/** Mermaid 글은 그대로 두고 그림에만 나타내지 못한 것. 편집·내보내기를 막지 않는다 */
const MERMAID_WARNINGS: Readonly<Record<MermaidWarningIssueKind, true>> = {
  'mermaid.duplicate-attribute': true,
  'mermaid.subgraph-relationship': true,
};

/** 편집을 막는 읽기 오류만 고른다 */
export const blockingIssues = <T extends { readonly detail?: readonly string[] }>(
  errors: readonly T[],
): readonly T[] => errors.filter((e) => !Object.hasOwn(MERMAID_WARNINGS, e.detail?.[0] ?? ''));

/** CRLF를 LF로 맞춘다. 비교에만 쓰고 문서에 쓰는 텍스트는 바꾸지 않는다 */
export function normalizeEol(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

// @MX:ANCHOR: [AUTO] 메아리 막기와 표준 모양 알림 비교의 기준
// @MX:REASON: 호출 2파일 5곳(panel-controller.ts, host-sync.ts). 판정이 느슨해지면 자기 편집이 웹뷰로 되돌아가고, 엄격해지면 줄바꿈만 다른 문서가 수정으로 잡힌다
/** 줄바꿈을 맞춘 뒤 같은 텍스트인가(메아리 막기·표준 모양 알림 비교, design.md §2.11) */
export function sameText(a: string, b: string): boolean {
  return a === b || normalizeEol(a) === normalizeEol(b);
}

/** before에서 [start, end) 자리를 text로 바꾸면 after가 된다 */
export interface TextChange {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

// @MX:NOTE: [AUTO] 문서 전체를 갈아 끼우면 VS Code가 편집마다 글 전체를 다시 나누고 실행 취소 기록에도 통째로 담는다(큰 문서에서 느리다).
// 줄 단위로 넓혀 CRLF 한 쌍이나 이모지의 가운데를 자르지 않는다
/** 앞뒤의 같은 줄을 뺀 가장 좁은 줄 범위의 변경. 같은 글이면 빈 변경 */
export function lineChange(before: string, after: string): TextChange {
  const shorter = Math.min(before.length, after.length);
  let start = 0;
  while (start < shorter && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start === before.length && start === after.length) return { start, end: start, text: '' };
  start = start === 0 ? 0 : before.lastIndexOf('\n', start - 1) + 1;
  let tail = 0;
  while (
    tail < shorter - start &&
    before.charCodeAt(before.length - 1 - tail) === after.charCodeAt(after.length - 1 - tail)
  )
    tail++;
  // 같은 꼬리를 줄 처음에서 시작하게 줄인다(꼬리 앞 글자가 줄바꿈이 될 때까지)
  const from = before.length - tail;
  if (tail > 0 && !(startsLine(before, from) && startsLine(after, after.length - tail))) {
    const next = before.indexOf('\n', from);
    tail = next === -1 ? 0 : before.length - next - 1;
  }
  return { start, end: before.length - tail, text: after.slice(start, after.length - tail) };
}

const startsLine = (text: string, at: number): boolean => at === 0 || text[at - 1] === '\n';

// ── 탭 값만 다른 글 (SPEC-AREA-001 A9, design.md §3.1 비교 방법) ──────────────
// 제어기가 탭을 지키면(load의 subjectAreaId) 엔진 직렬화의 탭과 글의 탭이 다를 수 있다. 두 글 모두에서 탭 값을 같은 방법으로 지운 뒤
// 견준다. 엔진은 탭만 정한 보기도 기본값(names=logical, notation=ie)을 채워 쓰므로, 지우고 기본값만 남은 보기는 없는 것으로 본다.
// 표준 모양이 아닌 글은 지운 뒤에도 다르므로 알림이 그대로 뜬다(지우기가 실패해도 알림 쪽으로 틀린다).

/** `.erd` `@view` 줄의 `area=` 낱말(이름은 식별자 또는 백틱 이름, `writeName`) */
const ERD_AREA = /[ \t]+area=(?:`(?:[^`\\]|\\.)*`|\S+)/;
const ERD_DEFAULT_VIEW = '@view names=logical notation=ie';
/** JSON `view` 객체(안에 객체 한 겹까지, viewport). 앞 쉼표와 공백을 함께 잡는다 */
const JSON_VIEW = /,(\s*)"view"(\s*:\s*)\{((?:[^{}"]|"(?:[^"\\]|\\.)*"|\{[^{}]*\})*)\}/g;
const JSON_AREA = /,\s*"subjectAreaId"\s*:\s*"(?:[^"\\]|\\.)*"/;
const JSON_DEFAULT_VIEW = /^\s*"names"\s*:\s*"logical"\s*,\s*"notation"\s*:\s*"ie"\s*$/;

function erdWithoutTab(text: string): string {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    if (!/^@view(?:[ \t]|$)/.test(line)) {
      out.push(line);
      continue;
    }
    const rest = line.replace(ERD_AREA, '');
    if (rest.trim() !== ERD_DEFAULT_VIEW) out.push(rest);
  }
  return out.join('\n');
}

function jsonWithoutTab(text: string): string {
  return text.replace(JSON_VIEW, (_all, space: string, colon: string, body: string) => {
    const rest = body.replace(JSON_AREA, '');
    return JSON_DEFAULT_VIEW.test(rest) ? '' : `,${space}"view"${colon}{${rest}}`;
  });
}

function yamlWithoutTab(text: string): string {
  const lines = text.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    if (line !== 'view:') {
      out.push(line);
      continue;
    }
    // 맨 위 `view:` 블록: 들여 쓴 줄들. subjectAreaId 줄만 뺀다
    const block: string[] = [];
    while (i + 1 < lines.length && /^[ \t]/.test(lines[i + 1] as string)) {
      const next = lines[++i] as string;
      if (!/^[ \t]+subjectAreaId:/.test(next)) block.push(next);
    }
    const keys = block.map((b) => b.trim());
    if (keys.length === 2 && keys[0] === 'names: logical' && keys[1] === 'notation: ie') continue;
    out.push(line, ...block);
  }
  return out.join('\n');
}

/** 탭 값(`.erd` `@view area=`, JSON·YAML `view.subjectAreaId`)을 지운 글. 기본값만 남은 보기도 지운다 */
export function withoutTab(text: string, format: DocumentFormat): string {
  const lf = normalizeEol(text);
  // Mermaid 글에는 탭 값이 없다
  if (format === 'mermaid') return lf;
  if (format === 'erd') return erdWithoutTab(lf);
  return format === 'json' ? jsonWithoutTab(lf) : yamlWithoutTab(lf);
}

/** 탭 값 차이를 무시하고 같은 글인가(표준 모양 알림 비교, SPEC-AREA-001 design.md §3.1) */
export function sameIgnoringTab(a: string, b: string, format: DocumentFormat): boolean {
  return sameText(a, b) || withoutTab(a, format) === withoutTab(b, format);
}
