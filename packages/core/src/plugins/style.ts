// 플러그인 스타일 (SPEC-PLUGIN-002 design.md §5.7). `ui.style(cssText)`는 문서마다 플러그인 id별 `<style data-erd-plugin-style="<id>">` 하나에
// `@layer erd-plugin { … }`로 넣는다. 내장 UI 스타일은 층 밖이라 명시도가 같아도 내장이 이긴다. 편집기마다 참조를 세어 마지막이 떼면 뺀다.
// 모듈 최상위에는 WeakMap 하나만 있다(DOM 전역 접근 없음).

interface StyleEntry {
  readonly el: HTMLStyleElement;
  /** 넣은 글과 그 글을 쓰는 등록 수 */
  readonly texts: Map<string, number>;
}

const sheets = new WeakMap<Document, Map<string, StyleEntry>>();

const write = (entry: StyleEntry): void => {
  entry.el.textContent = `@layer erd-plugin {\n${[...entry.texts.keys()].join('\n')}\n}`;
};

/** 문서에 플러그인 스타일 글 하나를 더한다. 돌려준 함수가 그 몫을 뺀다(마지막 몫이면 요소를 지운다) */
export function addPluginStyle(doc: Document, pluginId: string, cssText: string): () => void {
  // 붙일 곳이 없는 문서(화면 없는 시험 호스트)면 아무것도 하지 않는다
  const parent = doc.head ?? doc.documentElement;
  if (!parent) return () => {};
  let byId = sheets.get(doc);
  if (!byId) sheets.set(doc, (byId = new Map()));
  let entry = byId.get(pluginId);
  if (!entry) {
    const el = doc.createElement('style');
    el.setAttribute('data-erd-plugin-style', pluginId);
    parent.appendChild(el);
    entry = { el, texts: new Map() };
    byId.set(pluginId, entry);
  }
  const owned = entry;
  owned.texts.set(cssText, (owned.texts.get(cssText) ?? 0) + 1);
  write(owned);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const left = (owned.texts.get(cssText) ?? 1) - 1;
    if (left > 0) owned.texts.set(cssText, left);
    else owned.texts.delete(cssText);
    if (owned.texts.size > 0) {
      write(owned);
      return;
    }
    owned.el.remove();
    byId.delete(pluginId);
  };
}
