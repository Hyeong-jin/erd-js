// Markdown 페이지의 데모 (SPEC-SITE-001 REQ-SITE-010, AC-SITE-010): markdown-it + erd 어댑터로 HTML을 만들고,
// renderErdBlocks가 erd 블록을 바로 움직이는 다이어그램으로 바꾼다. run과 snippet은 같은 공개 API를 부른다(test/snippets.test.ts).
import { createErd } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import {
  renderErdBlocks,
  type BlockChangeHandler,
  type ErdBlocks,
  type ErdBlocksLabels,
  type ErdImageStore,
} from '@erd-js/markdown';
import { markdownItErd } from '@erd-js/markdown/markdown-it';
import MarkdownIt, { type MarkdownIt as Markdown } from 'markdown-it';
import type { Translate } from '../i18n/i18n';
import type { Demo } from './demo';
import type { ThemeName } from './engine-demos';
import { startViewport } from './sample-schema';

/**
 * 예제 마크다운: 사이트 언어로 쓴 글 + erd 블록 두 개 + 다른 언어 코드 블록 하나.
 * erd 블록은 물리명만 써서 언어와 상관없이 같다. 위치(@pos)를 줘 자동 배치를 기다리지 않고 100%로 바로 보이게 한다.
 * 제목은 h2부터 쓴다(페이지 제목 h1이 하나만 있게).
 */
export function sampleMarkdown(t: Translate): string {
  return `## ${t('markdown.sample.title')}

${t('markdown.sample.intro')}

\`\`\`erd
erd 1
table customer {
  id BIGINT [pk]
  email VARCHAR(255) [nn]
}
table orders {
  id BIGINT [pk]
  customer_id BIGINT [nn]
  ordered_at TIMESTAMP [nn]
}
rel customer(id) ||..o{ orders(customer_id)
---
@pos customer 0 0
@pos orders 280 0
\`\`\`

### ${t('markdown.sample.itemsTitle')}

${t('markdown.sample.items')}

\`\`\`erd
erd 1
table order_item {
  order_id BIGINT [pk]
  line_no INT [pk]
  product_id BIGINT [nn]
}
table product {
  id BIGINT [pk]
  name VARCHAR(100) [nn]
}
rel product(id) ||..o{ order_item(product_id)
---
@pos order_item 0 0
@pos product 280 0
\`\`\`

${t('markdown.sample.otherCode')}

\`\`\`sql
SELECT count(*) FROM orders;
\`\`\`
`;
}

const parser = {
  // `new MarkdownIt()`은 맞출 수 없다: 시험 변환기가 기본 import를 `new default()`로 바꾼다
  keyCalls: ['md.use(markdownItErd)'],
  snippet: `import MarkdownIt from 'markdown-it';
import { markdownItErd } from '@erd-js/markdown/markdown-it';

// The adapter only rewrites erd fences into
// placeholder elements; it imports nothing,
// so it also runs on a server
const md = new MarkdownIt();
md.use(markdownItErd);`,
  run(): Markdown {
    // 기본 설정(html: false)은 원문의 HTML 태그를 이스케이프한다. 미리 보기가 innerHTML로 넣어도 안전한 까닭이다
    const md = new MarkdownIt();
    md.use(markdownItErd);
    return md;
  },
} satisfies Demo;

const render = {
  keyCalls: [
    'handle?.release()',
    'md.render(text)',
    'renderErdBlocks(preview, {',
    'maxEngines: 2',
    'editor: { fonts: { webFonts: [] }, theme }',
    'createErd(host, options)',
    'editor.getContentBounds()',
    'editor.getViewInsets()',
    'editor.setViewport(',
  ],
  snippet: `import { createErd } from '@erd-js/core';
import { renderErdBlocks } from '@erd-js/markdown';

// Release the previous diagrams first: each
// attached block holds a WebGL context
handle?.release();
preview.innerHTML = md.render(text);
handle = renderErdBlocks(preview, {
  // Engines attach only to blocks near the
  // screen, at most this many at a time
  maxEngines: 2,
  height: 300,
  // theme: 'light' or 'dark', the page's color scheme
  // (matchMedia('(prefers-color-scheme: dark)')); when
  // it changes, render again with the new theme
  editor: { fonts: { webFonts: [] }, theme },
  // Wrap engine creation to open each block
  // at 100%, where column names are readable,
  // from the content's top-left (group boxes
  // included) 24 px inside the canvas
  createEditor(host, options) {
    const editor = createErd(host, options);
    const bounds = editor.getContentBounds();
    if (bounds) {
      editor.setViewport({
        x: bounds.x - editor.getViewInsets().left - 24,
        y: bounds.y - editor.getViewInsets().top - 24,
        zoom: 1,
      });
    }
    return editor;
  },
  onChange(block, text, { line }) {
    // Write text back to the source at line
  },
});`,
  run(
    md: Markdown,
    preview: HTMLElement,
    text: string,
    handle: ErdBlocks | null,
    onChange: BlockChangeHandler,
    theme: ThemeName = 'light',
  ): ErdBlocks {
    handle?.release();
    preview.innerHTML = md.render(text);
    return renderErdBlocks(preview, {
      maxEngines: 2,
      height: 300,
      // 블록 엔진의 테마는 페이지 색 계획(SPEC-SITE-003 F-06). 바뀌면 페이지가 다시 그린다
      editor: { fonts: { webFonts: [] }, theme },
      createEditor(host, options) {
        const editor = createErd(host, options);
        // 처음 화면은 내용 범위(그룹 상자 포함)로 계산한다(SPEC-UI-005 REQ-FIT-011)
        const start = startViewport(
          editor.getContentBounds(),
          editor.getViewInsets(),
          host.clientWidth,
        );
        if (start) editor.setViewport(start);
        return editor;
      },
      onChange,
    });
  },
} satisfies Demo;

// 클릭 데모의 이미지 저장소(SPEC-MDVIEW-001 M2, design.md §8): 모듈 수준 Map 하나라 입력할 때마다 다시 렌더해도 바뀌지 않은 블록은 엔진 없이
// 바로 이미지로 보인다. 버전 문자열은 고정이다(쇼케이스 빌드마다 새 페이지라 앞 빌드의 이미지가 남지 않는다)
const images = new Map<string, Blob>();
const imageStore: ErdImageStore = {
  get: async (key) => images.get(key) ?? null,
  set: async (key, image) => {
    images.set(key, image);
  },
};
const IMAGE_VERSION = 'showcase-1';

// 클릭 활성화(SPEC-MDVIEW-001 REQ-MDV-024, design.md §8): 비활성 블록은 이미지, 누른 블록 하나에만 읽기 전용 엔진과 내장 UI가 붙는다.
// 줄 안에서는 확대 단추·툴팁·선택만, 속성 패널과 미니맵은 크게 보기에서 보인다(결정 DD2 = A). 기존 render 데모는 그대로 둔다(AC-SITE-010)
const clickView = {
  keyCalls: [
    'handle?.release()',
    'md.render(text)',
    'renderErdBlocks(preview, {',
    "activation: 'click'",
    'editor: { fonts: { webFonts: [] }, theme }',
    'readOnly: true',
    'erdUi({ toolbar: false })',
    "hideInline: ['inspector', 'minimap']",
    'cache: { store: imageStore, version: IMAGE_VERSION }',
  ],
  snippet: `import { erdUi } from '@erd-js/core/ui';
import { renderErdBlocks } from '@erd-js/markdown';

// One store for every render: unchanged blocks
// come back as images without an engine
const images = new Map();
const imageStore = {
  get: async (key) => images.get(key) ?? null,
  set: async (key, image) => {
    images.set(key, image);
  },
};
// Change it when the engine or its options change
const IMAGE_VERSION = 'showcase-1';

handle?.release();
preview.innerHTML = md.render(text);
handle = renderErdBlocks(preview, {
  // Inactive blocks are still images; a click
  // attaches one live engine to that block
  activation: 'click',
  height: 300,
  // The page's color scheme; the image cache key
  // includes it, so light and dark images differ
  editor: { fonts: { webFonts: [] }, theme },
  active: {
    editor: { readOnly: true, ui: erdUi({ toolbar: false }) },
    // Shown only in the expanded view
    hideInline: ['inspector', 'minimap'],
  },
  cache: { store: imageStore, version: IMAGE_VERSION },
  labels,
});`,
  run(
    md: Markdown,
    preview: HTMLElement,
    text: string,
    handle: ErdBlocks | null,
    labels: Partial<ErdBlocksLabels>,
    theme: ThemeName = 'light',
  ): ErdBlocks {
    handle?.release();
    preview.innerHTML = md.render(text);
    return renderErdBlocks(preview, {
      activation: 'click',
      height: 300,
      editor: { fonts: { webFonts: [] }, theme },
      active: {
        editor: { readOnly: true, ui: erdUi({ toolbar: false }) },
        hideInline: ['inspector', 'minimap'],
      },
      cache: { store: imageStore, version: IMAGE_VERSION },
      labels,
    });
  },
} satisfies Demo;

export const MARKDOWN_DEMOS = { parser, render, clickView };
