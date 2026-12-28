// 마크다운 미리보기 블록 키 (SPEC-MDVIEW-001 REQ-MDV-020, design.md §7.4).
// 미리보기 갱신은 블록 요소를 되돌리므로 요소로는 앞뒤 블록을 잇지 못한다. 그래서 블록 원문의 FNV-1a 해시와
// 같은 원문 블록 사이의 출현 순번으로 키를 만든다(`<해시>#<순번>`). 같은 원문 블록을 지우거나 끼우면 순번이 바뀐다(받아들인 한계).
// vscode를 import하지 않는다(REQ-VSC-024).

/** 원문의 FNV-1a 32비트 해시(16진 8자) */
export function blockHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** 문서 순서의 블록 원문들에 키를 붙인다 */
export function blockKeys(texts: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return texts.map((text) => {
    const hash = blockHash(text);
    const n = seen.get(hash) ?? 0;
    seen.set(hash, n + 1);
    return `${hash}#${n}`;
  });
}
