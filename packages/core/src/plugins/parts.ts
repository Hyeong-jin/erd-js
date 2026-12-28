// 부분 파일 이름 규칙(SPEC-PLUGIN-001 REQ-PLG-003, design.md §2.2).

/**
 * 부분 파일 이름 규칙: 폴더 안 상대 경로의 `.mjs`. `/`로 시작·`\`·`:`(드라이브·URL)·빈 마디·`..` 마디를 받지 않고,
 * 마지막 마디는 `.mjs` 앞에 이름이 있어야 한다. `.` 마디(`./core.mjs`)는 받는다
 */
export function isValidPartName(name: unknown): name is string {
  if (typeof name !== 'string' || !name.endsWith('.mjs')) return false;
  if (name.startsWith('/') || name.includes('\\') || name.includes(':')) return false;
  const segments = name.split('/');
  const last = segments[segments.length - 1] ?? '';
  return last !== '.mjs' && segments.every((s) => s !== '' && s !== '..');
}
