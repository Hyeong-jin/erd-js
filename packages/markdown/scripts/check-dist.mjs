// @erd-js/markdown 빌드 결과물 검사 (SPEC-UI-001 M2, REQ-UI-017·018·025, AC-UI-017). 실행: pnpm --filter @erd-js/markdown test:node
// 1. DOM이 없는 Node에서 package.json exports 경로(., ./markdown-it, ./remark)를 하나씩 import한다(자기 이름 참조).
// 2. 어댑터 결과물(dist/markdown-it.js, dist/remark.js)에는 import·require 문이 0개다(런타임 의존성 0).
// 3. 진입점(dist/index.js)이 import하는 모듈은 peer @erd-js/core뿐이다(엔진을 묶어 넣지 않았다).
// 4. package.json: 런타임 dependencies 없음, sideEffects false, exports 조건 types → … → default, @erd-js/core peer,
//    마크다운 도구·타입 패키지는 optional peer.
// 5. Node에서 실제 markdown-it와 결과물 어댑터로 자리표시 요소 HTML을 만든다(서버에서 다이어그램을 그리지 않는다).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkgDir = fileURLToPath(new URL('..', import.meta.url));
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

check(typeof globalThis.window === 'undefined', 'Node test environment unexpectedly has window');
check(
  typeof globalThis.document === 'undefined',
  'Node test environment unexpectedly has document',
);

const pkg = JSON.parse(read('package.json'));
const subpaths = Object.keys(pkg.exports).filter((p) => p !== './package.json');
check(
  JSON.stringify(subpaths) === JSON.stringify(['.', './markdown-it', './remark']),
  `exports subpaths are ${JSON.stringify(subpaths)}`,
);
for (const [path, target] of Object.entries(pkg.exports)) {
  if (typeof target === 'string') continue;
  const keys = Object.keys(target);
  check(keys[0] === 'types', `exports["${path}"] does not start with types`);
  check(keys[keys.length - 1] === 'default', `exports["${path}"] does not end with default`);
  // M6(AC-UI-018, design.md §7): 조건은 정확히 types → import → default이고 import와 default는 같은 파일이다
  check(
    JSON.stringify(keys) === JSON.stringify(['types', 'import', 'default']) &&
      target.import === target.default,
    `exports["${path}"] conditions are ${JSON.stringify(keys)} (expected types, import, default)`,
  );
}
check(pkg.sideEffects === false, 'package.json sideEffects is not false');
check(
  pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0,
  `package.json has runtime dependencies: ${JSON.stringify(pkg.dependencies)}`,
);
check(pkg.peerDependencies?.['@erd-js/core'] !== undefined, 'peerDependencies lacks @erd-js/core');
const OPTIONAL = ['markdown-it', '@types/markdown-it', '@types/mdast', 'unified'];
for (const name of OPTIONAL) {
  check(pkg.peerDependencies?.[name] !== undefined, `peerDependencies lacks ${name}`);
  check(pkg.peerDependenciesMeta?.[name]?.optional === true, `${name} is not an optional peer`);
}

const specifiersOf = (code) =>
  [
    ...code.matchAll(
      /\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']/g,
    ),
  ].map((m) => m[1] ?? m[2] ?? m[3]);

const adapterImports = {};
for (const file of ['markdown-it.js', 'remark.js']) {
  const specs = specifiersOf(read(`dist/${file}`));
  adapterImports[file] = specs;
  check(specs.length === 0, `dist/${file} has runtime imports: ${specs.join(', ')}`);
}
const indexImports = [...new Set(specifiersOf(read('dist/index.js')))];
check(
  JSON.stringify(indexImports) === JSON.stringify(['@erd-js/core']),
  `dist/index.js imports ${JSON.stringify(indexImports)} (expected only the peer @erd-js/core)`,
);

const imported = {};
for (const sub of subpaths) {
  const spec = sub === '.' ? '@erd-js/markdown' : `@erd-js/markdown/${sub.slice(2)}`;
  try {
    imported[sub] = Object.keys(await import(spec)).sort();
  } catch (error) {
    failures.push(`import ${spec} failed in Node: ${error.message}`);
  }
}
// M6(AC-UI-018): 남은 exports 경로 "./package.json"도 자기 이름으로 import한다
try {
  const { default: self } = await import('@erd-js/markdown/package.json', {
    with: { type: 'json' },
  });
  imported['./package.json'] = [self.name];
} catch (error) {
  failures.push(`import @erd-js/markdown/package.json failed in Node: ${error.message}`);
}
check(
  imported['.']?.includes('renderErdBlocks'),
  '@erd-js/markdown does not export renderErdBlocks',
);

const { default: MarkdownIt } = await import('markdown-it');
const { markdownItErd } = await import('@erd-js/markdown/markdown-it');
const md = new MarkdownIt();
md.use(markdownItErd);
const html = md.render('```erd\nerd 1\ntable a "<script>" {\n}\n```\n');
check(
  html ===
    '<div class="erd-js-block" data-erd-js="1" data-erd-line="1"><pre><code class="language-erd">erd 1\ntable a &quot;&lt;script&gt;&quot; {\n}\n</code></pre></div>\n',
  `markdown-it adapter rendered ${JSON.stringify(html)}`,
);

if (failures.length > 0) {
  for (const f of failures) console.error(`check-dist: ${f}`);
  process.exitCode = 1;
} else {
  console.log(`check-dist: ok — ${pkgDir}dist`);
  for (const [sub, names] of Object.entries(imported)) {
    console.log(`check-dist: import ${sub} in Node → [${names.join(', ')}]`);
  }
  for (const [file, specs] of Object.entries(adapterImports)) {
    console.log(`check-dist: dist/${file} runtime imports: ${specs.length}`);
  }
  console.log(`check-dist: dist/index.js imports [${indexImports.join(', ')}] (peer only)`);
  console.log(`check-dist: markdown-it adapter in Node → ${JSON.stringify(html)}`);
}
