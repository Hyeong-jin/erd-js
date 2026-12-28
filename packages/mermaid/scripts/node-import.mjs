// @erd-js/mermaid 빌드 결과물 검사 (SPEC-MERMAID-001 M1, REQ-MMD-001·002, AC-MMD-001·002). 실행: pnpm --filter @erd-js/mermaid test:node (루트: pnpm test:node)
// 1. package.json 모양: MIT, type module, sideEffects false, version 0.0.0, files ["dist"], exports["."] 조건 types → import → default(모두 ./dist/),
//    peer @erd-js/core, 런타임 dependencies 없음, private·publishConfig 없음, build = tsup (@erd-js/ddl과 같은 게시할 수 있는 모양, 게시하지 않음).
// 2. 결과물(dist/index.js)이 import하는 모듈은 core 공개 진입점 @erd-js/core/model 하나뿐이다(mermaid·@mermaid-js/parser 없음, DD1).
// 3. DOM 전역(window, document, navigator)에 접근하면 실패하는 덫을 건 맨 Node에서 자기 이름(@erd-js/mermaid)으로 import하고,
//    작은 Mermaid 글을 read·parse·serialize한다(REQ-CORE-024와 같은 규칙). 진입점의 값은 mermaidAdapter 하나다.
import { readFileSync } from 'node:fs';

const TRAPPED = ['window', 'document', 'navigator'];
const accesses = [];
for (const name of TRAPPED) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: false,
    get() {
      accesses.push(name);
      throw new ReferenceError(`${name} is not available in Node (REQ-CORE-024 trap)`);
    },
  });
}

const failures = [];
const check = (ok, message) => {
  if (ok) console.log(`ok   ${message}`);
  else {
    failures.push(message);
    console.log(`FAIL ${message}`);
  }
};
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const pkg = JSON.parse(read('package.json'));
check(pkg.license === 'MIT', `package.json license is MIT (${pkg.license})`);
check(pkg.type === 'module', 'package.json type is module');
check(pkg.sideEffects === false, 'package.json sideEffects is false');
check(pkg.version === '0.0.0', `package.json version is 0.0.0 (${pkg.version})`);
check(
  JSON.stringify(pkg.files) === JSON.stringify(['dist']),
  `package.json files is ["dist"] (${JSON.stringify(pkg.files)})`,
);
check(pkg.scripts?.build === 'tsup', `package.json scripts.build is tsup (${pkg.scripts?.build})`);
check(
  pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0,
  `package.json has no runtime dependencies (${JSON.stringify(pkg.dependencies ?? {})})`,
);
check(pkg.peerDependencies?.['@erd-js/core'] !== undefined, 'peerDependencies has @erd-js/core');
check(
  !('private' in pkg) && !('publishConfig' in pkg),
  'package.json has no private or publishConfig field',
);
const main = pkg.exports?.['.'] ?? {};
check(
  JSON.stringify(Object.keys(main)) === JSON.stringify(['types', 'import', 'default']),
  `exports["."] conditions are [types, import, default] (${JSON.stringify(Object.keys(main))})`,
);
check(
  Object.values(main).every((target) => typeof target === 'string' && target.startsWith('./dist/')),
  `exports["."] targets start with ./dist/ (${JSON.stringify(Object.values(main))})`,
);

const specifiers = [
  ...read('dist/index.js').matchAll(
    /\bfrom\s*["\x27]([^"\x27]+)["\x27]|\bimport\s*\(?\s*["\x27]([^"\x27]+)["\x27]|\brequire\s*\(\s*["\x27]([^"\x27]+)["\x27]/g,
  ),
].map((m) => m[1] ?? m[2] ?? m[3]);
const imported = [...new Set(specifiers)].sort();
check(
  JSON.stringify(imported) === JSON.stringify(['@erd-js/core/model']),
  `dist/index.js imports only the public core entry @erd-js/core/model: [${imported.join(', ')}]`,
);

let mermaid = null;
try {
  mermaid = await import('@erd-js/mermaid');
} catch (error) {
  failures.push(`import @erd-js/mermaid failed in Node: ${error.message}`);
}
check(
  accesses.length === 0,
  `import @erd-js/mermaid touched no DOM global (${accesses.join(', ')})`,
);
if (mermaid !== null) {
  check(
    JSON.stringify(Object.keys(mermaid)) === JSON.stringify(['mermaidAdapter']),
    `exports exactly one value [${Object.keys(mermaid).join(', ')}]`,
  );
  const adapter = mermaid.mermaidAdapter;
  check(adapter?.name === 'mermaid', `mermaidAdapter.name is mermaid (${adapter?.name})`);
  const text = 'erDiagram\n    CUSTOMER ||--o{ ORDER : places\n';
  try {
    const { schema, errors } = adapter.read(text);
    check(
      schema.tables.length === 2 && schema.relationships.length === 1 && errors.length === 1,
      `read in Node → ${schema.tables.length} tables, ${schema.relationships.length} relationship, ${errors.length} warning`,
    );
    const parsed = adapter.parse(text);
    check(parsed.tables.length === 2, 'parse in Node returns the same tables');
    const out = adapter.serialize(parsed);
    check(
      typeof out === 'string' && out.startsWith('erDiagram\n'),
      `serialize in Node → ${JSON.stringify(out)}`,
    );
  } catch (error) {
    failures.push(`read/parse/serialize threw in Node: ${error.message}`);
  }
  check(accesses.length === 0, 'read, parse and serialize ran with no DOM global access');
}

if (failures.length > 0) {
  for (const f of failures) console.error(`node-import: ${f}`);
  process.exitCode = 1;
} else {
  console.log('node-import: @erd-js/mermaid ok');
}
