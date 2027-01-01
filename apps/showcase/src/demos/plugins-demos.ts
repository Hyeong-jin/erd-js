// 플러그인 페이지의 데모 (SPEC-PLUGIN-002 REQ-PLG2-022·019, design.md §7.4·§8). 도메인 플러그인(@erd-js/plugin-domain)을
// 코드로 등록한 런타임을 내장 UI 편집기에 붙이고, 안전 모드와 개발자 모드 폴더 싣기를 보인다. run과 snippet은 같은 호출을 한다
// (test/snippets.test.ts). 도메인 플러그인은 exports 없이 dist/를 배포하므로 배포 파일 경로로 가져온다(사이트는 vite.config.ts가 소스로 돌린다).
import { createErd, type ErdEditor } from '@erd-js/core';
import { erdAdapter, loadSchema, type Schema } from '@erd-js/core/model';
import {
  createBlobFolderHost,
  createPluginRuntime,
  type PluginEntry,
  type PluginRuntime,
} from '@erd-js/core/plugins';
import { erdUi } from '@erd-js/core/ui';
import * as domainCore from '@erd-js/plugin-domain/dist/core.mjs';
import * as domainWeb from '@erd-js/plugin-domain/dist/web.mjs';
import domainManifest from '@erd-js/plugin-domain/dist/erd-plugin.json';
import type { Lang } from '../i18n/i18n';
import type { Demo } from './demo';
import { sampleErd, startViewport } from './sample-schema';
import { uiLabelsFor } from './ui-labels-en';

/** 도메인 플러그인 id(선언 파일의 id) */
export const DOMAIN_PLUGIN_ID = domainManifest.id;

/** 예제 도메인 둘과 연결할 컬럼: 금액은 상품 가격, 이메일은 고객 이메일(타입·NULL 허용이 같아 불일치가 없다) */
const SAMPLE_DOMAINS = [
  {
    id: 'amount',
    name: 'amount',
    physicalName: 'amount',
    logicalType: 'DECIMAL',
    precision: 10,
    scale: 2,
    nullable: false,
    base: null,
    column: 'product.price',
  },
  {
    id: 'email',
    name: 'email',
    physicalName: 'email',
    logicalType: 'VARCHAR',
    length: 255,
    nullable: false,
    base: null,
    column: 'customer.email',
  },
] as const;

/** 예제 스키마에 도메인 둘을 적고 컬럼을 잇는다(도메인 플러그인의 문서 자리 meta.plugins·컬럼 extra.plugins) */
export function withSampleDomains(schema: Schema): Schema {
  // 도메인 값에는 연결 컬럼(column)을 넣지 않는다
  const domains = SAMPLE_DOMAINS.map((domain) =>
    Object.fromEntries(Object.entries(domain).filter(([key]) => key !== 'column')),
  );
  const linkOf = new Map<string, string>(SAMPLE_DOMAINS.map((d) => [d.column, d.id]));
  return {
    ...schema,
    tables: schema.tables.map((table) => ({
      ...table,
      columns: table.columns.map((column) => {
        const domainId = linkOf.get(column.id);
        if (!domainId) return column;
        return {
          ...column,
          extra: {
            ...column.extra,
            plugins: { [DOMAIN_PLUGIN_ID]: { version: 1, value: { domainId } } },
          },
        };
      }),
    })),
    meta: {
      ...schema.meta,
      plugins: { [DOMAIN_PLUGIN_ID]: { version: 1, value: { domains } } },
    },
  };
}

/** 내장 UI 편집기(홈과 같은 꼴)에 도메인 둘을 적은 예제 스키마를 띄운다 */
const editorDemo = {
  keyCalls: ['loadSchema(', 'createErd(host, {', 'erdUi(', 'editor.setViewport('],
  snippet: `import { createErd } from '@erd-js/core';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { erdUi } from '@erd-js/core/ui';

// The domains live in the document: meta.plugins and each column's
// extra.plugins, under the plugin id. Editors without the plugin keep them
const { schema } = loadSchema(erdText, erdAdapter);
const editor = createErd(host, {
  schema,
  fonts: { webFonts: [] },
  ui: erdUi(),
});

// Start at 100% below the built-in toolbar
const bounds = editor.getContentBounds();
if (bounds) {
  editor.setViewport({
    x: bounds.x - editor.getViewInsets().left - 24,
    y: bounds.y - editor.getViewInsets().top - 24,
    zoom: 1,
  });
}`,
  run(host: HTMLElement, lang: Lang): ErdEditor {
    const { schema } = loadSchema(sampleErd(lang), erdAdapter);
    const labels = uiLabelsFor(lang);
    const editor = createErd(host, {
      schema: withSampleDomains(schema),
      fonts: { webFonts: [] },
      ui: erdUi(labels ? { labels } : {}),
    });
    const start = startViewport(
      editor.getContentBounds(),
      editor.getViewInsets(),
      host.clientWidth,
    );
    if (start) editor.setViewport(start);
    return editor;
  },
} satisfies Demo;

/** 런타임을 만들 때 페이지가 고른 것 */
export interface RuntimeChoice {
  readonly lang: Lang;
  /** 안전 모드: 모듈을 하나도 평가하지 않는다 */
  readonly safeMode: boolean;
  /** 개발자 모드에서 고른 폴더의 파일들. 없으면 null */
  readonly files: readonly File[] | null;
}

/** 도메인 플러그인을 코드로 등록하고, 고른 폴더가 있으면 함께 싣는다 */
const runtime = {
  keyCalls: [
    'createBlobFolderHost(',
    'host.folders.map(',
    'createPluginRuntime({',
    // 가져온 이름(domainManifest·domainCore·domainWeb)은 변환기가 바꿔 써서 맞출 수 없다: 열쇠 이름만 맞춘다
    'manifest: ',
    'module: ',
    'safeMode',
    'web: true',
  ],
  snippet: `import { createBlobFolderHost, createPluginRuntime } from '@erd-js/core/plugins';
import * as domainCore from '@erd-js/plugin-domain/dist/core.mjs';
import * as domainWeb from '@erd-js/plugin-domain/dist/web.mjs';
import domainManifest from '@erd-js/plugin-domain/dist/erd-plugin.json';

// Optional: folders picked with <input type="file" webkitdirectory>.
// Each folder holds erd-plugin.json and self-contained parts
const host = files ? createBlobFolderHost(files) : undefined;
const folders = host ? host.folders.map((folder) => ({ folder })) : [];

const runtime = await createPluginRuntime({
  plugins: [
    // Registered in code: the manifest and the part modules
    { manifest: domainManifest, module: domainCore, web: domainWeb },
    ...folders,
  ],
  host,
  // true: load no plugin at all (the site turns it on with ?safe=1)
  safeMode,
  web: true,
  locale: 'en',
});`,
  run({ lang, safeMode, files }: RuntimeChoice): Promise<PluginRuntime> {
    const host = files ? createBlobFolderHost(files) : undefined;
    const folders: PluginEntry[] = host ? host.folders.map((folder) => ({ folder })) : [];
    return createPluginRuntime({
      plugins: [{ manifest: domainManifest, module: domainCore, web: domainWeb }, ...folders],
      host,
      safeMode,
      web: true,
      locale: lang,
    });
  },
} satisfies Demo;

/** 페이지가 런타임에서 읽어 보이는 것 */
export interface RuntimeReport {
  /** 폴더에서 실은(검토 안 된) 플러그인 id */
  readonly unreviewed: readonly string[];
  /** 싣지 못한 폴더 플러그인: id(모르면 빈 글)와 이유 코드 */
  readonly failed: readonly { readonly id: string; readonly code: string }[];
}

/** 편집기에 붙이고, 폴더에서 실은 것과 싣지 못한 것을 읽는다. 돌려준 함수가 뗀다 */
const attach = {
  keyCalls: ['runtime.attach(editor)', 'runtime.plugins', 'runtime.rejected', 'detach()'],
  snippet: `// Adds the plugin UI (domain panel, column section, checks panel)
const detach = runtime.attach(editor);

// Plugins loaded from folders are never reviewed
const unreviewed = runtime.plugins
  .filter((p) => p.source === 'local')
  .map((p) => p.id);
// Folders that did not load, with a reason code such as import-failed
const failed = runtime.rejected
  .filter((r) => r.source === 'local')
  .map((r) => \`\${r.pluginId} (\${r.reason.code})\`);

// When you are done
detach();`,
  run(
    runtime: PluginRuntime,
    editor: ErdEditor,
    report: (result: RuntimeReport) => void,
  ): () => void {
    const detach = runtime.attach(editor);
    report({
      unreviewed: runtime.plugins.filter((p) => p.source === 'local').map((p) => p.id),
      failed: runtime.rejected
        .filter((r) => r.source === 'local')
        .map((r) => ({ id: r.pluginId ?? '', code: r.reason.code })),
    });
    return () => detach();
  },
} satisfies Demo;

/** 페이지를 떠날 때: 편집기를 내린다(내장 UI를 지우고 WebGL 문맥을 돌려준다) */
const release = {
  keyCalls: ['editor.release()'],
  snippet: `// Detach the plugins first, then release the editor
detach();
editor.release();`,
  run(editor: Pick<ErdEditor, 'release'>, detach: () => void): void {
    detach();
    editor.release();
  },
} satisfies Demo;

export const PLUGINS_DEMOS = { editor: editorDemo, runtime, attach, release };
