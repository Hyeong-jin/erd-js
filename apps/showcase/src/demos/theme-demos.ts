// 다이어그램 편집기가 페이지의 밝음·어두움 색 계획을 따르게 하는 공용 데모(SPEC-SITE-003 M4 F-06, REQ-DOC-014).
// 사이트 색은 CSS(prefers-color-scheme)가 따르지만 WebGL로 그리는 편집기는 엔진 테마라서, 페이지가 편집기를 만든 뒤
// 이 데모로 지금 색 계획을 걸고 바뀌면 다시 건다. 편집기를 만드는 데모 run(PRESERVE)은 고치지 않는다.
// 조각은 엔진 API 쪽 테마 블록에 보인다. run과 snippet은 같은 호출을 한다(test/snippets.test.ts).
import type { ErdEditor } from '@erd-js/core';
import type { Demo } from './demo';
import type { ThemeName } from './engine-demos';

const follow = {
  keyCalls: [
    "window.matchMedia('(prefers-color-scheme: dark)')",
    "scheme.matches ? 'dark' : 'light'",
    'editor.setTheme(',
    "scheme.addEventListener('change', apply)",
    "scheme.removeEventListener('change', apply)",
  ],
  snippet: `// Follow the page's light or dark color scheme
const scheme = window.matchMedia('(prefers-color-scheme: dark)');
const apply = () => editor.setTheme(scheme.matches ? 'dark' : 'light');
apply();
scheme.addEventListener('change', apply);

// When you are done
scheme.removeEventListener('change', apply);`,
  /**
   * 지금 색 계획을 걸고 바뀔 때마다 다시 건다. 돌려준 함수가 듣기를 멈춘다(페이지 정리).
   * editor는 setTheme만 쓰므로, 편집기를 새로 만드는 페이지는 지금 편집기로 넘겨 주는 대역을 줄 수 있다
   */
  run(editor: Pick<ErdEditor, 'setTheme'>, onApply?: (theme: ThemeName) => void): () => void {
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = (): void => {
      const theme = scheme.matches ? 'dark' : 'light';
      editor.setTheme(theme);
      onApply?.(theme);
    };
    apply();
    scheme.addEventListener('change', apply);
    return () => scheme.removeEventListener('change', apply);
  },
} satisfies Demo;

export const THEME_DEMOS = { follow };
