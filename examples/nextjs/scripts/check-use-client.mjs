// "use client" 잔존 관찰과 검사 (SPEC-UI-001 M6, plan.md B-1, research.md U2). 실행: pnpm --filter @erd-js/example-nextjs check:use-client
// 먼저 pnpm build(@erd-js/react 결과물과 이 예제의 next build)가 끝나 있어야 한다.
//
// 소비자 쪽 번들러가 @erd-js/react 결과물(dist/index.js 첫 줄 "use client")을 거친 뒤 지시어가 남는지 본다.
// 시험 진입 파일은 디스크에 쓰지 않는다(esbuild stdin, rollup·vite 가상 모듈). 결과물도 쓰지 않는다(--out <폴더>를 주면 그 폴더에만 쓴다).
//   esbuild  (a) 앱 진입이 @erd-js/react를 import해 묶음  (b) @erd-js/react 결과물을 진입으로 다시 묶음(라이브러리 재번들)
//   rollup   (a) 앱 진입이 import해 묶음  (b) 같은 묶음 + output.banner로 지시어를 되붙이는 완화책
//   vite     (a) 라이브러리 모드로 앱 진입을 묶음(vite 8의 기본 번들러)
//   next     next build 결과: /direct(서버 컴포넌트가 ErdEditor를 직접 씀)의 클라이언트 참조 목록에 packages/react/dist/index.js가 있다
//            = Next.js가 결과물의 지시어를 클라이언트 경계로 알아봤다. 서버 HTML은 빈 자리표시뿐이다
// 판정(종료 코드): next 관찰과 두 완화 경로(esbuild (b), rollup (b))는 지시어가 있어야 한다. 나머지는 보고만 한다(번들러 동작 기록).
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { build as esbuild } from 'esbuild';
import { rollup } from 'rollup';
import { build as viteBuild } from 'vite';

const exampleDir = fileURLToPath(new URL('..', import.meta.url));
const reactDist = fileURLToPath(new URL('../../../packages/react/dist/index.js', import.meta.url));
const { values } = parseArgs({ options: { out: { type: 'string' } } });

const PEERS = ['react', 'react-dom', 'react/jsx-runtime', '@erd-js/core', '@erd-js/core/ui'];
const isPeer = (id) => PEERS.includes(id) || id.startsWith('react/') || id.startsWith('react-dom/');
const APP_ENTRY = `import { ErdEditor } from '@erd-js/react';\nexport { ErdEditor };\n`;
const DIRECTIVE = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/;

const results = [];
const failures = [];
function record(bundler, scenario, code, rawWarnings, required) {
  // 경고는 첫 줄만, 터미널 색 코드는 뺀다(rolldown 경고는 여러 줄 코드 틀을 붙인다)
  // eslint-disable-next-line no-control-regex
  const warnings = rawWarnings.map((w) => w.replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0]);
  const kept = DIRECTIVE.test(code);
  const anywhere = /["']use client["']/.test(code);
  results.push({ bundler, scenario, kept, anywhere, warnings });
  console.log(
    `[B-1] ${bundler.padEnd(7)} ${scenario.padEnd(46)} first statement "use client": ${kept ? 'yes' : 'NO '}` +
      `  anywhere: ${anywhere ? 'yes' : 'no '}  warnings: ${warnings.length === 0 ? 'none' : warnings.join(' | ')}`,
  );
  if (required && !kept)
    failures.push(`${bundler} ${scenario}: "use client" is not the first statement`);
  if (values.out) {
    mkdirSync(values.out, { recursive: true });
    writeFileSync(join(values.out, `${bundler}-${scenario.replace(/\W+/g, '-')}.js`), code);
  }
}

if (!existsSync(reactDist)) throw new Error(`missing ${reactDist} (run pnpm build first)`);
console.log(
  `[B-1] library output ${reactDist}: first statement "use client": ${DIRECTIVE.test(readFileSync(reactDist, 'utf8')) ? 'yes' : 'NO'}`,
);

// esbuild
for (const [scenario, input, required] of [
  [
    '(a) app entry imports @erd-js/react',
    { stdin: { contents: APP_ENTRY, resolveDir: exampleDir, loader: 'js' } },
    false,
  ],
  ['(b) re-bundle dist/index.js as the entry', { entryPoints: [reactDist] }, true],
]) {
  const r = await esbuild({
    ...input,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    write: false,
    external: PEERS,
    logLevel: 'silent',
  });
  record(
    'esbuild',
    scenario,
    r.outputFiles[0].text,
    r.warnings.map((w) => w.text),
    required,
  );
}

// rollup (가상 진입 모듈, @erd-js/react는 작업 공간 링크의 결과물 파일로 푼다)
// 진입 이름은 디스크에 없는 파일 이름이다. vite 라이브러리 모드는 진입을 root 기준 절대 경로로 바꿔 넘기므로 끝 이름으로 알아본다
const ENTRY_NAME = 'erd-b1-virtual-entry.js';
const virtualEntry = {
  name: 'virtual-entry',
  resolveId(id) {
    if (id === ENTRY_NAME || id.endsWith(`/${ENTRY_NAME}`)) return id;
    if (id === '@erd-js/react') return reactDist;
    return null;
  },
  load(id) {
    return id === ENTRY_NAME || id.endsWith(`/${ENTRY_NAME}`) ? APP_ENTRY : null;
  },
};
for (const [scenario, output, required] of [
  ['(a) app entry imports @erd-js/react', {}, false],
  ['(b) same + output.banner mitigation', { banner: '"use client";' }, true],
]) {
  const warnings = [];
  const bundle = await rollup({
    input: ENTRY_NAME,
    plugins: [virtualEntry],
    external: isPeer,
    onwarn: (w) => warnings.push(`${w.code}: ${w.message}`),
  });
  const { output: chunks } = await bundle.generate({ format: 'es', ...output });
  await bundle.close();
  record('rollup', scenario, chunks[0].code, warnings, required);
}

// vite (라이브러리 모드, 쓰지 않음)
{
  const warnings = [];
  const out = await viteBuild({
    configFile: false,
    root: exampleDir,
    logLevel: 'silent',
    plugins: [virtualEntry],
    build: {
      write: false,
      minify: false,
      lib: { entry: ENTRY_NAME, formats: ['es'], fileName: 'entry' },
      rollupOptions: { external: isPeer, onwarn: (w) => warnings.push(`${w.code}: ${w.message}`) },
    },
  });
  const chunk = [out].flat()[0].output.find((o) => o.type === 'chunk');
  record('vite', '(a) library build of the app entry', chunk.code, warnings, false);
}

// next build 결과
{
  const manifestFile = join(
    exampleDir,
    '.next/server/app/direct/page_client-reference-manifest.js',
  );
  const htmlFile = join(exampleDir, '.next/server/app/direct.html');
  if (!existsSync(manifestFile)) {
    failures.push(`next: ${manifestFile} not found (run next build first)`);
  } else {
    const manifest = readFileSync(manifestFile, 'utf8');
    const html = readFileSync(htmlFile, 'utf8');
    const listed = manifest.includes('packages/react/dist/index.js');
    const placeholderOnly =
      html.includes(
        '<div data-example="direct-editor"><div style="width:960px;height:560px"></div></div>',
      ) && !html.includes('<canvas');
    results.push({
      bundler: 'next',
      scenario: '/direct server component',
      kept: listed && placeholderOnly,
    });
    console.log(
      `[B-1] next    /direct client reference manifest lists packages/react/dist/index.js: ${listed ? 'yes' : 'NO'}` +
        `; prerendered HTML is the empty placeholder only: ${placeholderOnly ? 'yes' : 'NO'}`,
    );
    if (!listed || !placeholderOnly)
      failures.push('next: "use client" boundary of @erd-js/react was not honoured');
  }
}

if (failures.length > 0) {
  for (const f of failures) console.error(`check-use-client: ${f}`);
  process.exitCode = 1;
} else {
  console.log(
    'check-use-client: required checks passed (next boundary, esbuild re-bundle, rollup banner mitigation)',
  );
}
