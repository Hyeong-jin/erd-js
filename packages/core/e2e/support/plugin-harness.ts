// SPEC-PLUGIN-002 M1 화면 자리 시험 페이지 조각(AC-PLG2-003·004, [F-67]·[F-68]). harness-entry.ts가 window.erdPlugins에 건다.
// 에디터 루트(1280×800, 고정 위치)에 createErd(ui: erdUi(...))로 내장 UI를 붙이고, web 단계 런타임(web: true)으로 시험 플러그인 하나를 붙인다.
// 플러그인은 코드 등록이다: 컬럼 섹션 하나(입력칸 하나)와 패널 하나(단추 하나). 시험은 포인터·키로만 움직이고 여기서는 불러오기·읽기만 한다.
import { createErd, type ErdEditor } from '../../src/editor/create-erd.js';
import {
  createBlobFolderHost,
  createPluginRuntime,
  type PluginRuntime,
  type WebPluginContext,
} from '../../src/plugins/index.js';
import type { Schema } from '../../src/model/types.js';
import { erdUi, type UiOptions } from '../../src/ui/index.js';
import * as cmdWeb from '../../test/plugins/fixtures/web-cmd/web.mjs';
import * as domainCore from '../../../plugin-domain/src/core.js';
import * as domainWeb from '../../../plugin-domain/src/web.js';
import { uiSchema } from './ui-harness.js';

let root: HTMLDivElement | null = null;
let host: HTMLDivElement | null = null;
let editor: ErdEditor | null = null;
let runtime: PluginRuntime | null = null;

const MANIFEST = {
  manifestVersion: 1,
  id: 'probe.web',
  version: '1.0.0',
  api: '^0.1.0',
  parts: { web: 'web.mjs' },
  contributes: [
    { slot: 'inspector', scope: ['editor'] },
    { slot: 'panel', scope: ['editor'] },
  ],
};

/** 시험 플러그인의 web 부분: 컬럼 섹션(입력칸)과 패널(단추) */
const WEB = {
  attach(context: WebPluginContext) {
    context.ui.section({
      id: 'note',
      title: '시험 섹션',
      targets: ['column'],
      render(el, target) {
        const input = el.ownerDocument.createElement('input');
        input.setAttribute('aria-label', `시험 메모 ${target.id}`);
        input.dataset.probeSection = target.id;
        el.appendChild(input);
      },
    });
    context.ui.panel({
      id: 'tools',
      title: '시험 패널',
      render(el) {
        const button = el.ownerDocument.createElement('button');
        button.type = 'button';
        button.textContent = '패널 단추';
        button.dataset.probePanel = 'button';
        el.appendChild(button);
      },
    });
  },
};

/** 시험 플러그인 test.cmd(SPEC-PLUGIN-002 M2, test/plugins/fixtures/web-cmd): 명령 셋(rename·ask·note). 대응표 하네스(U-114~U-116)도 쓴다 */
export const CMD_PLUGIN = {
  // 폴더의 erd-plugin.json과 같은 내용(시험 페이지는 파일을 읽지 않는다. 폴더 싣기는 test/plugins/shortcuts.test.ts가 본다)
  manifest: {
    manifestVersion: 1,
    id: 'test.cmd',
    version: '1.0.0',
    api: '^0.1.0',
    parts: { web: 'web.mjs' },
    contributes: [
      { slot: 'command', scope: ['editor'] },
      { slot: 'dialog', scope: ['editor'] },
    ],
  },
  module: {},
  web: cmdWeb,
};

/** test.cmd가 남긴 기록(부른 횟수, 대화상자 결과) */
interface CmdLog {
  rename: number;
  results: string[];
}
const cmdLog = (): CmdLog =>
  (globalThis as { __erdCmd?: CmdLog }).__erdCmd ?? { rename: 0, results: [] };

/** 시험 플러그인 test.deco(SPEC-PLUGIN-002 M3, AC-PLG2-012·013): 컬럼 email 강조·배지, 테이블 member 배지 */
const DECO_PLUGIN = {
  manifest: {
    manifestVersion: 1,
    id: 'test.deco',
    version: '1.0.0',
    api: '^0.1.0',
    parts: { web: 'web.mjs' },
    contributes: [{ slot: 'decoration', scope: ['editor'] }],
  },
  module: {},
  web: {
    attach(context: WebPluginContext) {
      context.ui.decorate([
        {
          target: { kind: 'column', id: 'member.email' },
          kind: 'highlight',
          token: 'warning',
          text: '개인정보 확인',
        },
        {
          target: { kind: 'column', id: 'member.email' },
          kind: 'badge',
          token: 'error',
          text: '암호화 필요',
        },
        { target: { kind: 'table', id: 'member' }, kind: 'badge', token: 'info', text: '회원 표' },
      ]);
    },
  },
};

/**
 * 시험 플러그인 test.checks(SPEC-PLUGIN-002 M4, AC-PLG2-016 [F-75]): 결과 넷 — 있는 컬럼 member.email(오류), 없는 컬럼 member.gone(경고),
 * 접힌 그룹 g1 안의 컬럼 orders.id(정보), 대상 없음(정보)
 */
const CHECKS_PLUGIN = {
  manifest: {
    manifestVersion: 1,
    id: 'test.checks',
    version: '1.0.0',
    api: '^0.1.0',
    parts: { core: 'core.mjs' },
    contributes: [{ slot: 'checks', scope: ['editor', 'headless'] }],
  },
  module: {
    contribute: () => ({
      checks: () => [
        {
          code: 'test.checks:email',
          severity: 'error',
          message: '이메일 형식 확인',
          target: { kind: 'column', id: 'member.email' },
        },
        {
          code: 'test.checks:gone',
          severity: 'warning',
          message: '지운 컬럼',
          target: { kind: 'column', id: 'member.gone' },
        },
        {
          code: 'test.checks:folded',
          severity: 'info',
          message: '접힌 그룹 안',
          target: { kind: 'column', id: 'orders.id' },
        },
        { code: 'test.checks:none', severity: 'info', message: '대상 없음' },
      ],
    }),
  },
};

/**
 * 도메인 플러그인 @erd-js/plugin-domain(SPEC-PLUGIN-002 M5, AC-PLG2-020·021): core·web 부분을 소스로 코드 등록한다.
 * 선언 파일은 packages/plugin-domain/erd-plugin.json과 같은 내용이다(시험 페이지는 파일을 읽지 않는다. plugin-domain.spec.ts가 두 내용이 같은지 본다)
 */
export const DOMAIN_PLUGIN = {
  manifest: {
    manifestVersion: 1,
    id: '@erd-js/plugin-domain',
    version: '0.1.0',
    name: 'Domains',
    api: '^0.1.0',
    parts: { core: 'core.mjs', web: 'web.mjs' },
    contributes: [
      { slot: 'data', scope: ['editor', 'headless'] },
      { slot: 'checks', scope: ['editor', 'headless'] },
      { slot: 'ddl', scope: ['headless'] },
      { slot: 'clipboard', scope: ['editor'] },
      { slot: 'inspector', scope: ['editor'] },
      { slot: 'panel', scope: ['editor'] },
      { slot: 'dialog', scope: ['editor'] },
      { slot: 'command', scope: ['editor'] },
      { slot: 'decoration', scope: ['editor'] },
      { slot: 'theme', scope: ['editor'] },
    ],
    permissions: {},
    data: { version: 1 },
    requires: [],
  },
  module: domainCore,
  web: domainWeb,
};

/**
 * 문서 D0(SPEC-PLUGIN-002 design.md §11.3): 테이블 t1(컬럼 c1·c2), 도메인 d1(DECIMAL(10,2)), c1이 d1에 연결된 스키마.
 * c2는 INTEGER이고 연결이 없다
 */
export function domainSchema(): Schema {
  const id = DOMAIN_PLUGIN.manifest.id;
  return {
    version: 1,
    tables: [
      {
        id: 't1',
        physicalName: 'payment',
        logicalName: '결제',
        position: { x: 0, y: 0 },
        columns: [
          {
            id: 'c1',
            physicalName: 'amount',
            dataType: 'DECIMAL',
            precision: 10,
            scale: 2,
            nullable: true,
            primaryKey: false,
            extra: { plugins: { [id]: { version: 1, value: { domainId: 'd1' } } } },
          },
          {
            id: 'c2',
            physicalName: 'fee',
            dataType: 'INTEGER',
            nullable: true,
            primaryKey: false,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
    meta: {
      plugins: {
        [id]: {
          version: 1,
          value: {
            domains: [
              {
                id: 'd1',
                name: 'amount',
                physicalName: 'amount',
                logicalType: 'DECIMAL',
                precision: 10,
                scale: 2,
                nullable: true,
                base: null,
              },
            ],
          },
        },
      },
    },
  } as Schema;
}

export interface PluginMountConfig {
  readonly ui?: UiOptions;
  /**
   * 붙일 시험 플러그인. 기본 probe(섹션·패널), cmd는 명령·대화상자·토스트(M2), deco는 장식(M3), checks는 점검 결과(M4),
   * domain은 도메인 플러그인(M5, 문서 D0)
   */
  readonly plugin?: 'probe' | 'cmd' | 'deco' | 'checks' | 'domain';
  /** 참이면 문서 meta.plugins에 test.cmd와 싣지 않은 x.missing을 적는다(빠진 플러그인 안내, M4 [F-73]) */
  readonly missing?: boolean;
}

/** 시험 문서. checks는 orders를 접힌 그룹 g1에 넣는다 */
function mountSchema(config: PluginMountConfig): Schema {
  if (config.plugin === 'domain') return domainSchema();
  const schema = uiSchema();
  if (config.plugin === 'checks') {
    schema.groups = [{ id: 'g1', name: '접힘', collapsed: true }];
    schema.tables = schema.tables.map((t) => (t.id === 'orders' ? { ...t, groupId: 'g1' } : t));
  }
  if (config.missing) {
    schema.meta = { plugins: { 'test.cmd': { version: 1 }, 'x.missing': { version: 1 } } };
  }
  return schema;
}

const PLUGINS = {
  probe: { manifest: MANIFEST, module: {}, web: WEB },
  cmd: CMD_PLUGIN,
  deco: DECO_PLUGIN,
  checks: CHECKS_PLUGIN,
  domain: DOMAIN_PLUGIN,
};

export const pluginHarness = {
  /** 에디터·내장 UI·시험 플러그인을 붙인다(처음 화면 위치 포함) */
  async mount(config: PluginMountConfig = {}): Promise<void> {
    pluginHarness.release();
    root = document.createElement('div');
    root.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:800px;overflow:hidden';
    host = document.createElement('div');
    host.style.cssText = 'width:100%;height:100%';
    root.appendChild(host);
    document.body.appendChild(root);
    editor = createErd(host, {
      schema: mountSchema(config),
      fonts: { webFonts: [] },
      ui: erdUi({ arrangement: 'floating', ...config.ui }),
    });
    // 두 테이블이 툴바·속성 패널 자리와 겹치지 않게 가운데 쪽으로 옮긴다
    editor.setViewport({ x: -250, y: -250, zoom: 1 });
    delete (globalThis as { __erdCmd?: CmdLog }).__erdCmd;
    runtime = await createPluginRuntime({
      web: true,
      plugins: [PLUGINS[config.plugin ?? 'probe']],
    });
    runtime.attach(editor);
  },
  /**
   * 폴더 싣기 도우미 확인(SPEC-PLUGIN-002 M4, AC-PLG2-022 Blob URL 쪽): 고른 폴더 흉내(File + webkitRelativePath) 둘을 createBlobFolderHost로 싣는다.
   * blob.ok는 자기 완결 core.mjs, blob.bad의 core.mjs는 다른 파일을 import해 Blob URL에서 풀리지 않는다. 실린 id와 거부 (id, 코드)를 돌려준다
   */
  async folderLoad(): Promise<{
    folders: string[];
    loaded: string[];
    rejected: [string | null, string][];
    marker: unknown;
  }> {
    const file = (path: string, text: string): File => {
      const f = new File([text], path.slice(path.lastIndexOf('/') + 1));
      Object.defineProperty(f, 'webkitRelativePath', { value: path });
      return f;
    };
    const manifest = (id: string) =>
      JSON.stringify({
        manifestVersion: 1,
        id,
        version: '1.0.0',
        api: '^0.1.0',
        parts: { core: 'core.mjs' },
        contributes: [{ slot: 'checks', scope: ['editor', 'headless'] }],
      });
    delete (globalThis as { __erdBlobOk?: unknown }).__erdBlobOk;
    const host = createBlobFolderHost([
      file('picked/blob.ok/erd-plugin.json', manifest('blob.ok')),
      file(
        'picked/blob.ok/core.mjs',
        'globalThis.__erdBlobOk = "evaluated"; export function contribute() { return { checks: () => [] }; }',
      ),
      file('picked/blob.bad/erd-plugin.json', manifest('blob.bad')),
      file(
        'picked/blob.bad/core.mjs',
        "import './helper.mjs'; export function contribute() { return {}; }",
      ),
      file('picked/blob.bad/helper.mjs', 'export const x = 1;'),
    ]);
    const result = await createPluginRuntime({
      host,
      plugins: host.folders.map((folder) => ({ folder })),
    });
    return {
      folders: [...host.folders],
      loaded: result.loaded().map((p) => p.id),
      rejected: result.rejected.map((r) => [r.pluginId ?? null, r.reason.code]),
      marker: (globalThis as { __erdBlobOk?: unknown }).__erdBlobOk,
    };
  },
  /** 런타임 실패 목록(읽기) */
  failures: () => runtime?.failures() ?? [],
  /** 런타임 경고 목록(읽기) */
  warnings: () => runtime?.warnings() ?? [],
  /** 도메인 플러그인의 코드 등록 선언 내용(읽기, M5: erd-plugin.json과 같은지 본다) */
  domainManifest: () => structuredClone(DOMAIN_PLUGIN.manifest),
  /** test.cmd 기록(읽기): rename을 부른 횟수와 대화상자 결과 */
  cmd: (): CmdLog => structuredClone(cmdLog()),
  /** 테이블 물리 이름(serialize 읽기) */
  tableName(tableId: string): string | null {
    const doc = JSON.parse(pluginHarness.editor().serialize('json')) as {
      tables: { id: string; physicalName: string }[];
    };
    return doc.tables.find((t) => t.id === tableId)?.physicalName ?? null;
  },
  /** 이름 칸 가운데의 페이지 좌표(getNameRect 읽기) */
  namePoint(elementId: string): { x: number; y: number } | null {
    const r = editor?.getNameRect(elementId);
    const box = host?.querySelector('canvas')?.getBoundingClientRect();
    if (!r || !box) return null;
    return { x: box.left + r.x + r.width / 2, y: box.top + r.y + r.height / 2 };
  },
  /** 캔버스 호스트(읽기) */
  host(): HTMLElement {
    if (!host) throw new Error('erdPlugins.mount first');
    return host;
  },
  /** 엔진 객체(읽기. 그 위의 변경 함수 호출은 ENGINE_MUTATORS 규칙이 잡는다) */
  editor(): ErdEditor {
    if (!editor) throw new Error('erdPlugins.mount first');
    return editor;
  },
  release(): void {
    editor?.release();
    root?.remove();
    root = null;
    host = null;
    editor = null;
    runtime = null;
  },
};
