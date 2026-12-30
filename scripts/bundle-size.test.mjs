// 번들 크기 검사 시험 (AC-CORE-025). 실행: pnpm test:scripts (node --test)
// 실제 core 빌드 결과물 대신 임시 디렉터리에 만든 작은 진입점으로 판정 규칙과 CLI 종료 코드를 확인한다.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ENTRIES,
  LAZY_ONLY_SOURCES,
  UI_MARKER,
  checkLazySources,
  checkPluginsSeparation,
  checkUiSeparation,
  checkZeroGrowth,
  consumerSource,
  evaluate,
  growthLimit,
  measureAll,
  sourceModules,
} from './bundle-size.mjs';

const SCRIPT = fileURLToPath(new URL('./bundle-size.mjs', import.meta.url));
const KB = 1024;

describe('growthLimit — 기준선 대비 증가 상한 max(1 KB, 3%)', () => {
  it('작은 기준선은 1 KB', () => {
    assert.equal(growthLimit(4810), KB);
  });
  it('큰 기준선은 3%', () => {
    assert.equal(growthLimit(100_000), 3000);
  });
  it('경계: 1 KB와 3%가 같아지는 기준선', () => {
    assert.equal(growthLimit((KB * 100) / 3), KB);
  });
});

describe('evaluate — 예산·증가 상한 판정', () => {
  const entry = (name, gzip, budget = 25 * KB, gated = true) => ({
    name,
    gzip,
    budget,
    gated,
    sha256: 'x',
  });

  it('예산 안이고 증가가 상한 이하면 통과한다', () => {
    const { failures } = evaluate([entry('model', 22_660 + KB)], { model: 22_660 });
    assert.deepEqual(failures, []);
  });

  it('증가가 상한을 1바이트라도 넘으면 실패한다', () => {
    const { failures } = evaluate([entry('model', 22_660 + KB + 1)], { model: 22_660 });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /model: grew 1025 B over baseline 22660 B \(limit 1024 B\)/);
  });

  it('예산을 넘으면 기준선과 관계없이 실패한다', () => {
    const { failures } = evaluate([entry('yaml', 22 * KB + 1, 22 * KB)], { yaml: 22 * KB + 1 });
    assert.equal(failures.length, 1);
    assert.match(failures[0], /yaml: 22529 B exceeds budget 22528 B/);
  });

  it('작아지면 통과하고 증가량은 음수로 기록한다', () => {
    const { rows, failures } = evaluate([entry('layout', 4000, 20 * KB)], { layout: 4810 });
    assert.deepEqual(failures, []);
    assert.equal(rows[0].growth, -810);
  });

  it('기준선이 없는 검사 대상은 실패한다 (기준선을 먼저 기록해야 한다)', () => {
    const { failures } = evaluate([entry('model', 100)], {});
    assert.match(failures[0], /model: no recorded baseline/);
  });

  it('검사 대상이 아닌 진입점(루트)은 크기와 관계없이 보고만 한다', () => {
    const { rows, failures } = evaluate([entry('index', 999_999, null, false)], {});
    assert.deepEqual(failures, []);
    assert.equal(rows[0].status, 'report');
  });
});

describe('CLI — 임시 진입점으로 세 번 실행 (AC-CORE-025 판정 순서)', () => {
  const root = mkdtempSync(join(tmpdir(), 'erd-bundle-size-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, 'dist');
  const reactDist = join(root, 'react-dist');
  const markdownDist = join(root, 'markdown-dist');
  const ddlDist = join(root, 'ddl-dist');
  const adapter = join(root, 'adapter');
  const baseline = join(root, 'baseline.json');
  mkdirSync(dist);
  mkdirSync(reactDist);
  mkdirSync(markdownDist);
  mkdirSync(ddlDist);
  // SPEC-MERMAID-001 M4: Mermaid 어댑터 패키지 진입점. peer(@erd-js/core 공개 서브패스)는 묶지 않는다
  const mermaidDist = join(root, 'mermaid-dist');
  mkdirSync(mermaidDist);
  writeFileSync(
    join(mermaidDist, 'index.js'),
    'import { createFormatRegistry } from "@erd-js/core/model";\nexport const mermaidAdapter = { name: "x.mmd", parse() { throw new Error("no"); }, serialize: (s) => String(s) + typeof createFormatRegistry };\n',
  );
  // SPEC-PLUGIN-001 M6: 도메인 플러그인 부분 파일. 자기 완결(import 0)
  const pluginDomainDist = join(root, 'plugin-domain-dist');
  mkdirSync(pluginDomainDist);
  writeFileSync(
    join(pluginDomainDist, 'core.mjs'),
    'export function contribute(context) { return { exports: { id: context.pluginId } }; }\n',
  );
  // SPEC-PLUGIN-002 M5: 도메인 플러그인 web 부분 파일. 자기 완결(import 0)
  writeFileSync(
    join(pluginDomainDist, 'web.mjs'),
    'export function attach(context) { context.ui.style(".erd-p-domain-x{color:var(--erd-text)}"); return () => {}; }\n',
  );
  // SPEC-DB-001 M4: DDL 어댑터 패키지 진입점. peer(@erd-js/core 공개 서브패스)는 묶지 않는다
  writeFileSync(
    join(ddlDist, 'index.js'),
    'import { createFormatRegistry } from "@erd-js/core/model";\nexport const sqlDdl = { name: "x.sql", parse() { throw new Error("no"); }, serialize: (s) => String(s) + typeof createFormatRegistry };\n',
  );
  // SPEC-PLUGIN-001 M5: DDL 확장 하위 경로 진입점(ddl-extend 행)
  writeFileSync(
    join(ddlDist, 'extend.js'),
    'import { createFormatRegistry } from "@erd-js/core/model";\nexport function createDdlAdapter(db) { return { name: `${db}.sql`, serialize: (s) => String(s) + typeof createFormatRegistry }; }\n',
  );
  // SPEC-UI-001 M2: 마크다운 진입점과 어댑터 둘. peer(@erd-js/core, 마크다운 도구)는 묶지 않는다
  writeFileSync(
    join(markdownDist, 'index.js'),
    'import { createErd } from "@erd-js/core";\nexport function renderErdBlocks(root) { return createErd(root); }\n',
  );
  writeFileSync(
    join(markdownDist, 'markdown-it.js'),
    'export function markdownItErd(md) { md.renderer.rules.fence = () => "<div data-erd-js></div>"; }\n',
  );
  writeFileSync(
    join(markdownDist, 'remark.js'),
    'export function remarkErd() { return (tree) => { tree.type = "root"; }; }\n',
  );
  // SPEC-UI-001 M5: React 래퍼 진입점. peer(react, @erd-js/core)는 묶지 않고 외부로 둔다(설치되어 있지 않아도 잴 수 있다)
  writeFileSync(
    join(reactDist, 'index.js'),
    '"use client";\nimport { createErd } from "@erd-js/core";\nimport { useEffect } from "react";\nimport { jsx } from "react/jsx-runtime";\nexport function ErdEditor() { useEffect(() => createErd(), []); return jsx("div", {}); }\n',
  );
  mkdirSync(join(adapter, 'src'), { recursive: true });
  writeFileSync(
    join(dist, 'model.js'),
    'export function createFormatRegistry() { const list = []; return { register(a) { list.push(a); }, list: () => list.map((a) => a.name) }; }\n',
  );
  writeFileSync(join(dist, 'yaml.js'), 'export const yamlAdapter = { name: "yaml" };\n');
  writeFileSync(join(dist, 'layout.js'), 'export function layoutSchema() { return []; }\n');
  writeFileSync(
    join(dist, 'layout-worker.js'),
    'import { layoutSchema } from "./layout.js";\nself.onmessage = () => layoutSchema();\n',
  );
  writeFileSync(
    join(dist, 'index.js'),
    'export * from "./model.js";\nexport * from "./layout.js";\n',
  );
  // SPEC-LAYOUT-001 M7: 배치 실행기 지연 청크(보고만 하는 행)
  writeFileSync(
    join(dist, 'layout-runner.js'),
    'import { layoutSchema } from "./layout.js";\nexport const runLayoutRequest = () => layoutSchema();\n',
  );
  writeFileSync(join(dist, 'image.js'), 'export const captureImage = () => null;\n');
  // SPEC-UI-001 M1: 내장 UI 진입점. 엔진 진입점(index.js)은 이것을 import하지 않는다
  writeFileSync(
    join(dist, 'ui.js'),
    'export function mountUi(el) { el.setAttribute("data-erd-slot", "toolbar"); }\n',
  );
  // SPEC-DB-001 M1: 대응표 진입점. model 진입점의 어휘를 쓴다
  writeFileSync(
    join(dist, 'dialects.js'),
    'import { createFormatRegistry } from "./model.js";\nexport function physicalTypeText(c) { return String(c) + typeof createFormatRegistry; }\n',
  );
  // SPEC-PLUGIN-001 M1: 플러그인 런타임 진입점. 엔진 진입점(index.js)·model·ui는 이것을 import하지 않는다
  writeFileSync(
    join(dist, 'plugins.js'),
    'export const PLUGIN_API_VERSION = "0.1.0";\nexport function validateManifest(m) { return { ok: typeof m === "object", violations: [] }; }\n',
  );
  writeFileSync(
    join(adapter, 'package.json'),
    JSON.stringify({ name: 'fake-adapter', type: 'module', exports: { '.': './src/index.js' } }),
  );
  writeFileSync(
    join(adapter, 'src', 'index.js'),
    'export const fakeAdapter = { name: "fake", parse: (t) => JSON.parse(t), serialize: (s) => JSON.stringify(s) };\n',
  );
  const run = (...extra) =>
    spawnSync(
      process.execPath,
      [
        SCRIPT,
        '--dist',
        dist,
        '--react-dist',
        reactDist,
        '--markdown-dist',
        markdownDist,
        '--ddl-dist',
        ddlDist,
        '--mermaid-dist',
        mermaidDist,
        '--plugin-domain-dist',
        pluginDomainDist,
        '--baseline',
        baseline,
        '--adapter',
        adapter,
        ...extra,
      ],
      { encoding: 'utf8' },
    );

  it('기준선을 기록한 뒤 첫 실행은 통과한다', () => {
    assert.equal(run('--update-baseline').status, 0);
    const first = run();
    assert.equal(first.status, 0, first.stdout + first.stderr);
    assert.match(first.stdout, /zero-growth: ok/);
    assert.match(first.stdout, /@erd-js\/core\/ui/);
    assert.match(first.stdout, /@erd-js\/react/);
    assert.match(first.stdout, /@erd-js\/markdown \(renderErdBlocks\)/);
    assert.match(first.stdout, /@erd-js\/markdown\/markdown-it/);
    assert.match(first.stdout, /@erd-js\/markdown\/remark/);
    assert.match(first.stdout, /ui-separation: ok/);
    assert.match(first.stdout, /@erd-js\/core\/plugins/);
    assert.match(first.stdout, /plugins-separation: ok/);
    assert.match(first.stdout, /@erd-js\/ddl/);
    assert.match(first.stdout, /@erd-js\/mermaid/);
    assert.match(first.stdout, /@erd-js\/plugin-domain \(core part\)/);
    assert.match(first.stdout, /@erd-js\/plugin-domain \(web part\)/);
  });

  it('도메인 플러그인 행(--plugin-domain-dist)은 core.mjs 한 파일만 잰다 (SPEC-PLUGIN-001 M6)', async () => {
    const all = await measureAll({ distDir: dist, pluginDomainDistDir: pluginDomainDist });
    const row = all.find((m) => m.name === 'plugin-domain');
    assert.ok(row, 'plugin-domain row measured');
    assert.deepEqual(
      row.inputs.map((p) => p.endsWith(join('plugin-domain-dist', 'core.mjs'))),
      [true],
      row.inputs.join(', '),
    );
  });

  it('도메인 플러그인 web 행은 web.mjs 한 파일만 잰다 (SPEC-PLUGIN-002 M5)', async () => {
    const all = await measureAll({ distDir: dist, pluginDomainDistDir: pluginDomainDist });
    const row = all.find((m) => m.name === 'plugin-domain-web');
    assert.ok(row, 'plugin-domain-web row measured');
    assert.deepEqual(
      row.inputs.map((p) => p.endsWith(join('plugin-domain-dist', 'web.mjs'))),
      [true],
      row.inputs.join(', '),
    );
  });

  it('DDL 어댑터 패키지 행(--ddl-dist)은 peer @erd-js/core를 묶지 않고 자기 파일만 잰다 (SPEC-DB-001 design.md §9.2)', async () => {
    const all = await measureAll({ distDir: dist, ddlDistDir: ddlDist });
    const row = all.find((m) => m.name === 'ddl');
    assert.ok(row, 'ddl row measured');
    assert.deepEqual(
      row.inputs.map((p) => p.endsWith(join('ddl-dist', 'index.js'))),
      [true],
      row.inputs.join(', '),
    );
    assert.ok(row.text.includes('@erd-js/core/model'), 'peer import stays external');
  });

  it('마크다운 진입점·어댑터는 peer를 묶지 않고 자기 파일만 잰다 (REQ-UI-019 "excluding peer dependencies")', async () => {
    const all = await measureAll({
      distDir: dist,
      reactDistDir: reactDist,
      markdownDistDir: markdownDist,
    });
    for (const [name, file] of [
      ['markdown', 'index.js'],
      ['markdown-it', 'markdown-it.js'],
      ['remark', 'remark.js'],
    ]) {
      const row = all.find((m) => m.name === name);
      assert.ok(row, `${name} row measured`);
      assert.deepEqual(
        row.inputs.map((p) => p.endsWith(join('markdown-dist', file))),
        [true],
        row.inputs.join(', '),
      );
    }
    assert.ok(
      all.find((m) => m.name === 'markdown').text.includes('@erd-js/core'),
      'peer import stays external',
    );
  });

  it('마크다운 어댑터가 1.5 KB 예산을 넘으면 실패한다', () => {
    const before = readFileSync(join(markdownDist, 'remark.js'), 'utf8');
    appendFileSync(
      join(markdownDist, 'remark.js'),
      `export const growth = ${JSON.stringify(randomBytes(2 * KB).toString('base64'))};\n`,
    );
    const result = run();
    writeFileSync(join(markdownDist, 'remark.js'), before);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /remark: \d+ B exceeds budget 1536 B/);
  });

  it('마크다운 진입점이 8 KB 예산을 넘으면 실패한다', () => {
    const before = readFileSync(join(markdownDist, 'index.js'), 'utf8');
    appendFileSync(
      join(markdownDist, 'index.js'),
      `export const growth = ${JSON.stringify(randomBytes(9 * KB).toString('base64'))};\n`,
    );
    const result = run();
    writeFileSync(join(markdownDist, 'index.js'), before);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /markdown: \d+ B exceeds budget 8192 B/);
  });

  it('React 래퍼 진입점은 peer를 묶지 않고 자기 파일만 잰다 (REQ-UI-019 "excluding peer dependencies")', async () => {
    const all = await measureAll({ distDir: dist, reactDistDir: reactDist });
    const react = all.find((m) => m.name === 'react');
    assert.ok(react, 'react row measured');
    assert.deepEqual(
      react.inputs.map((p) => p.endsWith(join('react-dist', 'index.js'))),
      [true],
      react.inputs.join(', '),
    );
    assert.ok(react.text.includes('@erd-js/core'), 'peer import stays external');
  });

  it('React 래퍼 진입점이 3 KB 예산을 넘으면 실패한다', () => {
    const before = readFileSync(join(reactDist, 'index.js'), 'utf8');
    appendFileSync(
      join(reactDist, 'index.js'),
      `export const growth = ${JSON.stringify(randomBytes(4 * KB).toString('base64'))};\n`,
    );
    const result = run();
    writeFileSync(join(reactDist, 'index.js'), before);
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /react: \d+ B exceeds budget 3072 B/);
  });

  it('엔진 진입점이 내장 UI 진입점을 끌어들이면 UI 분리 검사가 실패한다 (REQ-UI-002)', () => {
    writeFileSync(
      join(dist, 'index.js'),
      'export * from "./model.js";\nexport * from "./layout.js";\nexport * from "./ui.js";\n',
    );
    const result = run();
    writeFileSync(
      join(dist, 'index.js'),
      'export * from "./model.js";\nexport * from "./layout.js";\n',
    );
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /ui-separation: FAIL/);
    assert.match(result.stderr, /ui-separation: .*ui\.js/);
  });

  it('core 진입점이 어댑터 패키지를 끌어들이면 0바이트 증가 검사가 실패한다', async () => {
    const before = await measureAll({ distDir: dist });
    writeFileSync(
      join(dist, 'yaml.js'),
      `import { fakeAdapter } from ${JSON.stringify(join(adapter, 'src', 'index.js'))};\nexport const yamlAdapter = { name: "yaml", fakeAdapter };\n`,
    );
    const result = run();
    writeFileSync(join(dist, 'yaml.js'), 'export const yamlAdapter = { name: "yaml" };\n');
    const restored = await measureAll({ distDir: dist });
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stdout, /zero-growth: FAIL/);
    assert.match(result.stderr, /yaml: bundle contains code from the adapter package/);
    assert.deepEqual(
      restored.map((m) => m.sha256),
      before.map((m) => m.sha256),
    );
  });

  // SPEC-UI-001 M6(AC-UI-020): 시험 변경 실행. --grow <진입점>은 그 진입점 번들 끝에 압축되지 않는 바이트를 붙인 것으로 치고 판정한다
  // (파일은 바꾸지 않는다). 실제 빌드 결과물로 CI에서 "검사가 실패하는지"를 확인하는 데 쓴다
  for (const name of [
    'ui',
    'dialects',
    'ddl',
    'mermaid',
    'plugin-domain',
    'plugin-domain-web',
    'react',
    'markdown',
    'markdown-it',
    'remark',
  ]) {
    it(`--grow ${name}: 그 진입점만 max(1 KB, 3%) 넘게 키운 시험 변경 실행은 실패한다(AC-UI-020)`, () => {
      const result = run('--grow', name);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.match(result.stdout, new RegExp(`test change: ${name} grown by \\d+ B gzip`));
      assert.match(
        result.stderr,
        new RegExp(`bundle-size: ${name}: grew \\d+ B over baseline \\d+ B \\(limit \\d+ B\\)`),
      );
      assert.equal((result.stderr.match(/: grew /g) ?? []).length, 1, result.stderr);
    });
  }

  it('--grow는 파일을 바꾸지 않는다: 이어서 시험 변경 없이 돌리면 통과한다', () => {
    const result = run();
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('--grow에 모르는 진입점 이름을 주면 실패한다', () => {
    const result = run('--grow', 'nope');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--grow: unknown entry "nope"/);
  });

  it('진입점 하나를 기준선보다 max(1 KB, 3%) 넘게 키우면 실패한다', () => {
    // 압축이 안 되는 임의 문자열을 내보내 gzip 크기를 4 KB 이상 키운다.
    appendFileSync(
      join(dist, 'model.js'),
      `export const growth = ${JSON.stringify(randomBytes(4 * KB).toString('base64'))};\n`,
    );
    const result = run();
    assert.equal(result.status, 1, result.stdout);
    assert.match(result.stderr, /model: grew \d+ B over baseline \d+ B \(limit 1024 B\)/);
  });
});

describe('ENTRIES — 내장 UI 진입점 행 (SPEC-UI-001 M1, REQ-UI-019 예산)', () => {
  // SPEC-AREA-001 design.md §8·§12.1(A10): M4 잰 값 46,999 B로 올렸다(상한 49,152 B). 제목의 45 KB도 고침
  // SPEC-AREA-001 감사 F1·F2 고침으로 잰 값 47,040 B(+41)로 올렸다(상한 그대로)
  // 2026-12-08 미니맵 끊김 고침으로 잰 값 47,301 B(+261)로 올렸다(상한 그대로)
  // 같은 날 층 차례·툴바 줄 피하기·탭 글자·미니맵 색으로 잰 값 47,519 B(+218)로 올렸다(상한 그대로)
  // 2026-12-10 SPEC-CANVAS-001 사용자 결정 K34로 예산 = 상한 59,392 B(58 KiB)로 올렸다(잰 값 59,021 B)
  // SPEC-PLUGIN-002 M1(60,264)이 이 기대값을 고치지 않고 남겼다. M2 잰 값 61,734 B로 맞춘다(공유 상한 65,536, D-25)
  // SPEC-PLUGIN-002 M3 잰 값 61,847 B(툴팁 장식 글)로 맞춘다(남은 몫 3,689)
  // 2026-12-24 검색 결과 차례로 보기에서 잰 값 65,519 B로 맞춘다(남은 몫 17)
  it('@erd-js/core/ui는 65,519 B 예산의 판정 대상이다', () => {
    const ui = ENTRIES.find((e) => e.name === 'ui');
    assert.ok(ui, 'ui entry row');
    assert.equal(ui.file, 'ui.js');
    assert.equal(ui.budget, 70_915);
    assert.equal(ui.gated, true);
  });
});

describe('ENTRIES — dialects 진입점 행 (SPEC-DB-001 M1, 결정 14 시작 예산)', () => {
  it('@erd-js/core/dialects는 core dist의 dialects.js를 재는 6 KB 예산의 판정 대상이다', () => {
    const dialects = ENTRIES.find((e) => e.name === 'dialects');
    assert.ok(dialects, 'dialects entry row');
    assert.equal(dialects.file, 'dialects.js');
    assert.equal(dialects.pkg, undefined);
    assert.equal(dialects.budget, 6 * KB);
    assert.equal(dialects.gated, true);
  });
});

describe('ENTRIES — DDL 어댑터 패키지 행 (SPEC-DB-001 M4, 결정 14 시작 예산)', () => {
  it('@erd-js/ddl은 packages/ddl/dist/index.js를 재는 16 KB 예산의 판정 대상이고 peer @erd-js/core를 외부로 둔다', () => {
    const ddl = ENTRIES.find((e) => e.name === 'ddl');
    assert.ok(ddl, 'ddl entry row');
    assert.equal(ddl.pkg, 'ddl');
    assert.equal(ddl.file, 'index.js');
    assert.equal(ddl.budget, 16 * KB);
    assert.equal(ddl.gated, true);
    assert.deepEqual(ddl.external, ['@erd-js/core', '@erd-js/core/*']);
  });
});

describe('ENTRIES — DDL 확장 하위 경로 행 (SPEC-PLUGIN-001 M5, 시작 예산 14 KB 안 측정 값)', () => {
  it('@erd-js/ddl/extend는 packages/ddl/dist/extend.js를 재는 판정 대상이고 예산은 14 KB 이하, peer @erd-js/core를 외부로 둔다', () => {
    const row = ENTRIES.find((e) => e.name === 'ddl-extend');
    assert.ok(row, 'ddl-extend entry row');
    assert.equal(row.pkg, 'ddl');
    assert.equal(row.file, 'extend.js');
    assert.equal(row.budget, 11_818);
    assert.ok(row.budget <= 14 * KB);
    assert.equal(row.gated, true);
    assert.deepEqual(row.external, ['@erd-js/core', '@erd-js/core/*']);
  });
});

describe('ENTRIES — 도메인 플러그인 행 (SPEC-PLUGIN-001 M6, 시작 예산 8 KB 안 측정 값)', () => {
  it('plugin-domain은 packages/plugin-domain/dist/core.mjs를 재는 판정 대상이고 예산은 8 KB 이하, external이 없다', () => {
    const row = ENTRIES.find((e) => e.name === 'plugin-domain');
    assert.ok(row, 'plugin-domain entry row');
    assert.equal(row.pkg, 'plugin-domain');
    assert.equal(row.file, 'core.mjs');
    assert.equal(row.budget, 2_330);
    assert.ok(row.budget <= 8 * KB);
    assert.equal(row.gated, true);
    assert.equal(row.external, undefined);
  });
});

describe('ENTRIES — 도메인 플러그인 web 행 (SPEC-PLUGIN-002 M5, 시작 예산 12 KB 안 측정 값)', () => {
  it('plugin-domain-web은 packages/plugin-domain/dist/web.mjs를 재는 판정 대상이고 예산은 12 KB 이하, external이 없다', () => {
    const row = ENTRIES.find((e) => e.name === 'plugin-domain-web');
    assert.ok(row, 'plugin-domain-web entry row');
    assert.equal(row.pkg, 'plugin-domain');
    assert.equal(row.file, 'web.mjs');
    assert.equal(row.budget, 3_286);
    assert.ok(row.budget <= 12 * KB);
    assert.equal(row.gated, true);
    assert.equal(row.external, undefined);
  });
});

describe('ENTRIES — Mermaid 어댑터 패키지 행 (SPEC-MERMAID-001 M4, REQ-MMD-021, 11 KB 예산)', () => {
  it('@erd-js/mermaid는 packages/mermaid/dist/index.js를 재는 11 KB 예산의 판정 대상이고 peer @erd-js/core를 외부로 둔다', () => {
    const mermaid = ENTRIES.find((e) => e.name === 'mermaid');
    assert.ok(mermaid, 'mermaid entry row');
    assert.equal(mermaid.pkg, 'mermaid');
    assert.equal(mermaid.file, 'index.js');
    assert.equal(mermaid.budget, 11 * KB);
    assert.equal(mermaid.gated, true);
    assert.deepEqual(mermaid.external, ['@erd-js/core', '@erd-js/core/*']);
  });
});

// SPEC-DB-001 M4(design.md §9.2, plan.md B-9, AC-DB-024): 0바이트 증가 검사를 core 공개 진입점을 런타임 import하는 어댑터로 넓힌다.
// (다) 소비자 번들 두 개(등록 전·후) 모두에 어댑터가 import하는 core 공개 진입점을 이름공간 import로 똑같이 넣고 core 몫 바이트를 비교한다.
// (가)·(나)는 어댑터 패키지 안에서 재는 행(ddl 행)을 뺀다
describe('checkZeroGrowth — core 공개 진입점을 import하는 어댑터 (design.md §9.2)', () => {
  const root = mkdtempSync(join(tmpdir(), 'erd-zero-growth-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const core = join(root, 'core');
  const dist = join(core, 'dist');
  mkdirSync(dist, { recursive: true });
  // core 결과물: 공개 진입점(model, dialects, …)과 공유 청크, 공개 진입점이 아닌 청크 하나
  writeFileSync(
    join(core, 'package.json'),
    JSON.stringify({
      name: '@erd-js/core',
      type: 'module',
      exports: {
        '.': { types: './dist/index.d.ts', import: './dist/index.js', default: './dist/index.js' },
        './model': {
          types: './dist/model.d.ts',
          import: './dist/model.js',
          default: './dist/model.js',
        },
        './dialects': {
          types: './dist/dialects.d.ts',
          import: './dist/dialects.js',
          default: './dist/dialects.js',
        },
      },
    }),
  );
  writeFileSync(join(dist, 'chunk-shared.js'), 'export const VOCAB = ["INTEGER", "VARCHAR"];\n');
  writeFileSync(
    join(dist, 'chunk-private.js'),
    'export function hidden(x) { return `private ${x} ${"y".repeat(40)}`; }\n',
  );
  writeFileSync(
    join(dist, 'model.js'),
    'import { VOCAB } from "./chunk-shared.js";\nexport function createFormatRegistry() { const list = []; return { register(a) { list.push(a); }, list: () => list.map((a) => a.name) }; }\nexport function interpret(t) { return VOCAB.includes(t) ? t : null; }\n',
  );
  writeFileSync(
    join(dist, 'dialects.js'),
    'import { interpret } from "./model.js";\nexport function physicalTypeText(c, db) { return `${interpret(c.dataType)}:${db}`; }\n',
  );
  writeFileSync(join(dist, 'yaml.js'), 'export const yamlAdapter = { name: "yaml" };\n');
  writeFileSync(join(dist, 'layout.js'), 'export function layoutSchema() { return []; }\n');
  writeFileSync(
    join(dist, 'layout-worker.js'),
    'import { layoutSchema } from "./layout.js";\nself.onmessage = () => layoutSchema();\n',
  );
  writeFileSync(join(dist, 'index.js'), 'export * from "./model.js";\n');
  // SPEC-LAYOUT-001 M7: 배치 실행기 지연 청크(보고만 하는 행)
  writeFileSync(
    join(dist, 'layout-runner.js'),
    'import { layoutSchema } from "./layout.js";\nexport const runLayoutRequest = () => layoutSchema();\n',
  );
  writeFileSync(join(dist, 'image.js'), 'export const captureImage = () => null;\n');
  writeFileSync(
    join(dist, 'ui.js'),
    'export function mountUi(el) { el.setAttribute("data-erd-slot", "x"); }\n',
  );
  // SPEC-PLUGIN-001 M1: 플러그인 런타임 진입점
  writeFileSync(join(dist, 'plugins.js'), 'export const PLUGIN_API_VERSION = "0.1.0";\n');

  /** 어댑터 패키지 하나: package.json exports["."]는 dist/index.js(빌드 결과물 모양) */
  const makeAdapter = (name, code) => {
    const dir = join(root, name);
    mkdirSync(join(dir, 'dist'), { recursive: true });
    writeFileSync(
      join(dir, 'package.json'),
      JSON.stringify({
        name: `@test/${name}`,
        type: 'module',
        exports: {
          '.': {
            types: './dist/index.d.ts',
            import: './dist/index.js',
            default: './dist/index.js',
          },
        },
      }),
    );
    writeFileSync(join(dir, 'dist', 'index.js'), code);
    return dir;
  };
  const publicAdapter = makeAdapter(
    'public-ddl',
    'import { interpret } from "@erd-js/core/model";\nimport { physicalTypeText } from "@erd-js/core/dialects";\nexport const pgDdl = { name: "postgresql.sql", parse() { throw new Error("no"); }, serialize: (s) => physicalTypeText(s.tables[0].columns[0], "postgresql") + interpret("X") };\n',
  );
  // SPEC-PLUGIN-001 M5: ddl-extend 행도 같은 dist에서 잰다(공개 진입점만 import)
  writeFileSync(
    join(publicAdapter, 'dist', 'extend.js'),
    'import { interpret } from "@erd-js/core/model";\nexport function createDdlAdapter(db) { return { name: `${db}.sql`, serialize: () => interpret("X") }; }\n',
  );
  const privateAdapter = makeAdapter(
    'private-ddl',
    `import { hidden } from ${JSON.stringify(join(dist, 'chunk-private.js'))};\nexport const xDdl = { name: "x.sql", parse() { throw new Error("no"); }, serialize: (s) => hidden(s) };\n`,
  );
  const typeOnlyAdapter = makeAdapter(
    'type-only',
    'export const dummy = { name: "dummy", parse: (t) => JSON.parse(t), serialize: (s) => JSON.stringify(s) };\n',
  );

  const run = async (adapterDir, ddlDistDir = null) => {
    const present = await measureAll({ distDir: dist, ddlDistDir });
    return checkZeroGrowth({ distDir: dist, adapterDir, present, ddlDistDir });
  };

  it('core 공개 진입점(/model, /dialects)을 이름공간 import하는 어댑터는 통과하고, 두 소비자 번들 모두에 그 진입점이 들어간다', async () => {
    const r = await run(publicAdapter, join(publicAdapter, 'dist'));
    assert.deepEqual(r.failures, []);
    assert.deepEqual(r.consumer.coreImports, ['@erd-js/core/dialects', '@erd-js/core/model']);
    assert.equal(r.consumer.registered, r.consumer.unregistered);
    const plain = await run(typeOnlyAdapter);
    assert.ok(
      r.consumer.unregistered > plain.consumer.unregistered,
      `namespace entries are in the base bundle (${r.consumer.unregistered} > ${plain.consumer.unregistered})`,
    );
  });

  it('어댑터의 최상위 이름이 core 안쪽 이름과 겹쳐 esbuild가 이름 뒤에 숫자를 붙여도(바이트만 다름) 통과한다', async () => {
    const colliding = makeAdapter(
      'colliding-ddl',
      'import { interpret } from "@erd-js/core/model";\nconst t = "x";\nconst c = "y";\nconst db = "z";\nexport const cDdl = { name: "c.sql", parse() { throw new Error("no"); }, serialize: () => interpret(t) + c + db };\n',
    );
    const r = await run(colliding);
    assert.deepEqual(r.failures, []);
    assert.equal(r.consumer.renamingOnly, true, JSON.stringify(r.consumer));
    assert.ok(r.consumer.registered > r.consumer.unregistered);
  });

  it('dist 안 비공개 청크를 직접 import하는 어댑터는 실패한다', async () => {
    const r = await run(privateAdapter);
    assert.equal(r.failures.length, 1, r.failures.join('\n'));
    assert.match(r.failures[0], /registering the adapter changes core bytes in a consumer bundle/);
  });

  it('런타임 import가 없는 어댑터는 기준 번들이 지금과 같다(createFormatRegistry 하나만 import)', async () => {
    const r = await run(typeOnlyAdapter);
    assert.deepEqual(r.failures, []);
    assert.deepEqual(r.consumer.coreImports, []);
    assert.equal(
      consumerSource(dist, []).without,
      `import { createFormatRegistry } from ${JSON.stringify(join(realpathSync(dist), 'model.js'))};\nconst registry = createFormatRegistry();\nexport { registry };\n`,
    );
  });

  it('어댑터 패키지 안에서 재는 행(ddl 행)은 (가) 숨긴 실행 비교와 (나) 입력 검사에서 뺀다', async () => {
    const present = await measureAll({ distDir: dist, ddlDistDir: join(publicAdapter, 'dist') });
    assert.ok(
      present.some((m) => m.name === 'ddl'),
      'ddl row is measured from inside the adapter',
    );
    assert.ok(
      present.some((m) => m.name === 'ddl-extend'),
      'ddl-extend row is measured from inside the adapter too',
    );
    const r = await checkZeroGrowth({
      distDir: dist,
      adapterDir: publicAdapter,
      present,
      ddlDistDir: join(publicAdapter, 'dist'),
    });
    assert.deepEqual(r.failures, []);
  });

  // SPEC-MERMAID-001 M4(design.md §12.2, V-5): --adapter packages/mermaid일 때의 mermaid 행도 같은 outside() 처리를 받는다
  it('어댑터 패키지 안에서 재는 mermaid 행도 (가) 숨긴 실행 비교와 (나) 입력 검사에서 뺀다', async () => {
    const mermaidDistDir = join(publicAdapter, 'dist');
    const present = await measureAll({ distDir: dist, mermaidDistDir });
    assert.ok(
      present.some((m) => m.name === 'mermaid'),
      'mermaid row is measured from inside the adapter',
    );
    const r = await checkZeroGrowth({
      distDir: dist,
      adapterDir: publicAdapter,
      present,
      mermaidDistDir,
    });
    assert.deepEqual(r.failures, []);
  });
});

describe('ENTRIES — React 래퍼 진입점 행 (SPEC-UI-001 M5, REQ-UI-019 예산)', () => {
  it('@erd-js/react는 3 KB 예산의 판정 대상이고 peer를 외부로 둔다', () => {
    const react = ENTRIES.find((e) => e.name === 'react');
    assert.ok(react, 'react entry row');
    assert.equal(react.pkg, 'react');
    assert.equal(react.file, 'index.js');
    assert.equal(react.budget, 3 * KB);
    assert.equal(react.gated, true);
    for (const peer of ['react', 'react-dom', '@erd-js/core']) {
      assert.ok(react.external.includes(peer), `${peer} is external`);
    }
  });
});

describe('ENTRIES — 마크다운 진입점·어댑터 행 (SPEC-UI-001 M2, REQ-UI-019 예산)', () => {
  it('@erd-js/markdown 8 KB, markdown-it·remark 어댑터 각 1.5 KB 예산의 판정 대상이고 peer를 외부로 둔다', () => {
    for (const [name, file, budget] of [
      ['markdown', 'index.js', 8 * KB],
      ['markdown-it', 'markdown-it.js', 1.5 * KB],
      ['remark', 'remark.js', 1.5 * KB],
    ]) {
      const row = ENTRIES.find((e) => e.name === name);
      assert.ok(row, `${name} entry row`);
      assert.equal(row.pkg, 'markdown');
      assert.equal(row.file, file);
      assert.equal(row.budget, budget);
      assert.equal(row.gated, true);
      for (const peer of ['@erd-js/core', 'markdown-it', 'unified']) {
        assert.ok(row.external.includes(peer), `${name}: ${peer} is external`);
      }
    }
  });
});

describe('checkUiSeparation — 엔진만 쓰는 시험 앱 번들에 내장 UI 모듈 0개 (AC-UI-001, REQ-UI-002)', () => {
  const root = mkdtempSync(join(tmpdir(), 'erd-ui-separation-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  /** 빌드 결과물처럼 진입 파일과 소스 맵(sources = 원본 소스 경로)을 둔다 */
  const write = (dir, file, code, sources) => {
    writeFileSync(join(dir, file), code);
    if (sources) {
      writeFileSync(
        join(dir, `${file}.map`),
        JSON.stringify({ version: 3, sources, names: [], mappings: '' }),
      );
    }
  };
  const makeDist = (name, { index, extra = [] }) => {
    const dist = join(root, name, 'dist');
    mkdirSync(dist, { recursive: true });
    write(dist, 'chunk-host.js', 'export const hosts = new WeakMap();\n', [
      '../src/editor/ui-host.ts',
    ]);
    write(
      dist,
      'ui.js',
      `import { hosts } from "./chunk-host.js";\nexport function mountUi(e, el) { hosts.get(e); el.setAttribute("${UI_MARKER}", "toolbar"); }\n`,
      ['../src/ui/mount.ts'],
    );
    write(dist, 'index.js', index, ['../src/index.ts', '../src/editor/create-erd.ts']);
    for (const [file, code, sources] of extra) write(dist, file, code, sources);
    return dist;
  };

  it('엔진 진입점이 공유 청크만 쓰면 통과하고 모듈 목록을 돌려준다', async () => {
    const dist = makeDist('ok', {
      index:
        'import { hosts } from "./chunk-host.js";\nexport function createErd(el) { const e = {}; hosts.set(e, el); return e; }\n',
    });
    const r = await checkUiSeparation({ distDir: dist });
    assert.deepEqual(r.failures, []);
    assert.deepEqual(r.uiModules, []);
    assert.ok(r.modules.some((p) => p.endsWith('index.js')));
    assert.ok(r.modules.some((p) => p.endsWith('chunk-host.js')));
  });

  it('엔진 진입점이 ui.js를 다시 내보내면 실패한다', async () => {
    const dist = makeDist('reexport', {
      index: 'export { mountUi } from "./ui.js";\nexport function createErd() { return {}; }\n',
    });
    const r = await checkUiSeparation({ distDir: dist });
    assert.ok(r.uiModules.some((p) => p.endsWith('ui.js')));
    assert.ok(r.failures.some((f) => /ui\.js/.test(f)));
  });

  it('src/ui 소스에서 나온 청크를 엔진 진입점이 쓰면 실패한다(소스 맵으로 판정)', async () => {
    const dist = makeDist('chunk', {
      index:
        'import { builtinPart } from "./chunk-ui.js";\nexport function createErd() { return builtinPart; }\n',
      extra: [['chunk-ui.js', 'export const builtinPart = () => 1;\n', ['../src/ui/parts.ts']]],
    });
    const r = await checkUiSeparation({ distDir: dist });
    assert.ok(r.uiModules.some((p) => p.endsWith('chunk-ui.js')));
    assert.ok(r.failures.some((f) => /chunk-ui\.js/.test(f)));
  });

  it('UI 표시 문자열이 엔진 번들에 들어 있으면 실패한다(소스 맵이 없어도 잡는다)', async () => {
    const dist = makeDist('marker', {
      index: `export function createErd(el) { el.setAttribute("${UI_MARKER}", "x"); return {}; }\n`,
    });
    const r = await checkUiSeparation({ distDir: dist });
    assert.ok(r.failures.some((f) => f.includes(UI_MARKER)));
  });
});

describe('ENTRIES — 플러그인 런타임 진입점 행 (SPEC-PLUGIN-001 M1, D-11)', () => {
  it('@erd-js/core/plugins는 core dist의 plugins.js를 재는 판정 대상이다', () => {
    const plugins = ENTRIES.find((e) => e.name === 'plugins');
    assert.ok(plugins, 'plugins entry row');
    assert.equal(plugins.file, 'plugins.js');
    assert.equal(plugins.pkg, undefined);
    assert.equal(plugins.gated, true);
    // SPEC-PLUGIN-001 시작 예산 10 KB → SPEC-PLUGIN-002 공유 상한 24 KB(D-25, M2 잰 값 10,388 B)
    assert.ok(plugins.budget !== null && plugins.budget <= 24 * KB);
  });
});

describe('checkPluginsSeparation — 루트·/model·/ui 번들에 플러그인 런타임 0개 (SPEC-PLUGIN-001 design.md §10)', () => {
  const root = mkdtempSync(join(tmpdir(), 'erd-plugins-separation-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const write = (dir, file, code, sources) => {
    writeFileSync(join(dir, file), code);
    if (sources) {
      writeFileSync(
        join(dir, `${file}.map`),
        JSON.stringify({ version: 3, sources, names: [], mappings: '' }),
      );
    }
  };
  const makeDist = (name, { index, model = 'export const m = 1;\n', pluginsSources }) => {
    const dist = join(root, name, 'dist');
    mkdirSync(dist, { recursive: true });
    write(dist, 'chunk-codec.js', 'export const isPlainObject = (v) => typeof v === "object";\n', [
      '../src/formats/object-codec.ts',
    ]);
    write(
      dist,
      'plugins.js',
      'import { isPlainObject } from "./chunk-codec.js";\nexport const validateManifest = (m) => isPlainObject(m);\n',
      pluginsSources ?? ['../src/plugins/index.ts', '../src/plugins/manifest.ts'],
    );
    write(dist, 'index.js', index, ['../src/index.ts']);
    write(dist, 'model.js', model, ['../src/model/index.ts']);
    write(dist, 'ui.js', 'export const mountUi = () => 1;\n', ['../src/ui/mount.ts']);
    return dist;
  };

  it('엔진·/model·/ui가 공유 청크만 쓰면 통과하고 셋을 모두 본다', async () => {
    const dist = makeDist('ok', {
      index:
        'import { isPlainObject } from "./chunk-codec.js";\nexport const createErd = (o) => isPlainObject(o);\n',
    });
    const r = await checkPluginsSeparation({ distDir: dist });
    assert.deepEqual(r.failures, []);
    assert.deepEqual(
      r.checked.map((c) => [c.file, c.leaked]),
      [
        ['index.js', 0],
        ['model.js', 0],
        ['ui.js', 0],
      ],
    );
  });

  it('엔진 진입점이 plugins.js를 다시 내보내면 실패한다', async () => {
    const dist = makeDist('reexport', {
      index:
        'export { validateManifest } from "./plugins.js";\nexport const createErd = () => 1;\n',
    });
    const r = await checkPluginsSeparation({ distDir: dist });
    assert.ok(r.failures.some((f) => /index\.js bundle contains .*plugins\.js/.test(f)));
  });

  it('src/plugins 소스에서 나온 청크를 /model이 쓰면 실패한다(소스 맵으로 판정)', async () => {
    const dist = makeDist('chunk', {
      index: 'export const createErd = () => 1;\n',
      model: 'import { runtime } from "./chunk-plugins.js";\nexport const m = runtime;\n',
    });
    write(dist, 'chunk-plugins.js', 'export const runtime = 2;\n', ['../src/plugins/runtime.ts']);
    const r = await checkPluginsSeparation({ distDir: dist });
    assert.ok(r.failures.some((f) => /model\.js bundle contains .*chunk-plugins\.js/.test(f)));
  });

  it('plugins.js 소스 맵에 src/plugins/ 원본이 없으면 실패한다(눈먼 검사 막기)', async () => {
    const dist = makeDist('blind', {
      index: 'export const createErd = () => 1;\n',
      pluginsSources: ['../src/other/index.ts'],
    });
    const r = await checkPluginsSeparation({ distDir: dist });
    assert.ok(r.failures.some((f) => /no src\/plugins\/ source/.test(f)));
  });
});

describe('루트 행 지연 청크 바깥 처리와 원본 목록 (SPEC-LAYOUT-001 M7, design.md §14.2)', () => {
  const root = mkdtempSync(join(tmpdir(), 'erd-lazy-runner-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, 'dist');
  mkdirSync(dist);
  const write = (file, code, sources) => {
    writeFileSync(join(dist, file), code);
    writeFileSync(
      join(dist, `${file}.map`),
      JSON.stringify({ version: 3, sources, names: [], mappings: '' }),
    );
  };
  // 지연 청크는 크고(압축 안 되는 문자열), 루트는 동적 import()로만 가리킨다
  const big = randomBytes(4 * KB).toString('base64');
  write('layout-runner.js', `export const runLayoutRequest = () => "${big}";\n`, [
    '../src/render/layout-runner.ts',
    '../src/layout/overlap.ts',
  ]);
  write(
    'index.js',
    'export async function run() { const m = await import("./layout-runner.js"); return m.runLayoutRequest(); }\n',
    ['../src/index.ts', '../src/render/layout-client.ts'],
  );
  for (const file of [
    'model.js',
    'yaml.js',
    'layout.js',
    'layout-worker.js',
    'ui.js',
    'dialects.js',
    'plugins.js',
    'image.js',
  ]) {
    write(file, `export const x = ${JSON.stringify(file)};\n`, [`../src/${file}.ts`]);
  }

  it('루트(index) 행은 동적 import() 대상을 묶지 않고, 지연 청크는 자기 행(보고만)으로 잰다', async () => {
    const rows = await measureAll({ distDir: dist });
    const index = rows.find((r) => r.name === 'index');
    const lazy = rows.find((r) => r.name === 'layout-runner');
    assert.ok(index && lazy);
    assert.ok(!index.inputs.some((p) => p.endsWith('layout-runner.js')));
    assert.ok(index.text.includes('import("./layout-runner.js")'));
    assert.ok(index.gzip < 1 * KB, `index ${index.gzip} B`);
    assert.ok(lazy.gzip > 3 * KB, `lazy ${lazy.gzip} B`);
    assert.equal(lazy.gated, false);
    assert.equal(lazy.label, '@erd-js/core (layout runner, lazy)');
  });

  it('원본 목록: 루트 행에는 지연 전용 소스가 없고, 지연 청크 행에는 있다', async () => {
    const rows = await measureAll({ distDir: dist });
    const index = rows.find((r) => r.name === 'index');
    const lazy = rows.find((r) => r.name === 'layout-runner');
    const indexSources = sourceModules(index);
    assert.ok(indexSources.some((s) => s.endsWith('layout-client.ts')));
    assert.deepEqual(checkLazySources('index', indexSources), []);
    const found = checkLazySources('layout-runner', sourceModules(lazy));
    assert.deepEqual(found, [
      'layout-runner: bundle contains lazy-only source src/layout/overlap.ts',
      'layout-runner: bundle contains lazy-only source src/render/layout-runner.ts',
    ]);
    assert.deepEqual(LAZY_ONLY_SOURCES, [
      'src/layout/overlap.ts',
      'src/layout/text-advance.ts',
      'src/render/layout-runner.ts',
    ]);
  });
});
