// 코드 뷰어가 아는 언어 이름 (SPEC-SITE-003 REQ-DOC-004, design.md §2.1·§3.2).
// 이 파일은 CM6을 형으로만 가져오고 언어 지원은 동적 import로만 부른다: 정적 import 한 줄이면 CM6이 첫 청크로 샌다(REQ-DOC-007).
import type { Extension } from '@codemirror/state';

export const LANGUAGE_NAMES = [
  'ts',
  'tsx',
  'shell',
  'json',
  'yaml',
  'sql',
  'markdown',
  'erd',
  'plain',
] as const;

export type LanguageName = (typeof LANGUAGE_NAMES)[number];

const KNOWN: ReadonlySet<string> = new Set(LANGUAGE_NAMES);

/** 모르는 이름은 plain으로 읽는다(REQ-DOC-004) */
export function normalizeLanguage(name: string): LanguageName {
  return KNOWN.has(name) ? (name as LanguageName) : 'plain';
}

/** 언어 이름 → 그 언어 지원을 불러오는 함수. plain은 언어 확장이 없다. ts와 tsx는 같은 lang-javascript 청크다 */
export const LANGUAGE_LOADERS: Readonly<
  Record<Exclude<LanguageName, 'plain'>, () => Promise<Extension>>
> = {
  ts: () => import('@codemirror/lang-javascript').then((m) => m.javascript({ typescript: true })),
  tsx: () =>
    import('@codemirror/lang-javascript').then((m) =>
      m.javascript({ typescript: true, jsx: true }),
    ),
  shell: () =>
    Promise.all([
      import('@codemirror/language'),
      import('@codemirror/legacy-modes/mode/shell'),
    ]).then(([language, mode]) => language.StreamLanguage.define(mode.shell)),
  json: () => import('@codemirror/lang-json').then((m) => m.json()),
  yaml: () => import('@codemirror/lang-yaml').then((m) => m.yaml()),
  sql: () => import('@codemirror/lang-sql').then((m) => m.sql()),
  markdown: () => import('@codemirror/lang-markdown').then((m) => m.markdown()),
  erd: () => import('./erd-language').then((m) => m.erdLanguage),
};
