// @erd-js/react 빌드 결과물 검사 (SPEC-UI-001 M5, REQ-UI-013·018·025, research.md U2). 실행: pnpm --filter @erd-js/react test:node
// 1. dist/index.js가 "use client" 지시어로 시작한다(빌드 도구가 지우지 않았다).
// 2. 결과물이 import하는 모듈은 peer(react, react/jsx-runtime, @erd-js/core)뿐이다(엔진·React 코드를 묶어 넣지 않았다).
// 3. package.json에 런타임 dependencies가 없고 react·react-dom·@erd-js/core가 peer다(NC-12).
// 4. DOM이 없는 Node에서 결과물을 import하고 renderToString으로 지정한 크기의 빈 div 하나를 얻는다.
// 5. (M6, AC-UI-018) sideEffects false, exports 조건 types → import → default, exports 경로를 자기 이름으로 하나씩 import.
// 다른 번들러를 거친 뒤의 지시어 잔존은 examples/nextjs/scripts/check-use-client.mjs가 본다(M6, plan.md B-1).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const pkgDir = fileURLToPath(new URL('..', import.meta.url));
const entry = new URL('../dist/index.js', import.meta.url);
const failures = [];
const check = (ok, message) => {
  if (!ok) failures.push(message);
};

const code = readFileSync(entry, 'utf8');
check(
  /^\s*["']use client["'];?/.test(code),
  `dist/index.js does not start with "use client" (got ${JSON.stringify(code.slice(0, 40))})`,
);

// 화면 문구는 core의 labels.ts에만 있다. 이 패키지 결과물에는 ASCII 밖 글자가 없어야 한다(주석 포함)
const nonAscii = code.match(/[^\t\n\r\x20-\x7e]/g) ?? [];
check(nonAscii.length === 0, `dist/index.js has ${nonAscii.length} non-ASCII characters`);

const PEERS = new Set(['react', 'react/jsx-runtime', '@erd-js/core']);
const specifiers = [
  ...code.matchAll(/\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']/g),
].map((m) => m[1] ?? m[2]);
for (const s of specifiers) {
  check(PEERS.has(s), `dist/index.js imports a non-peer module: ${s}`);
}
check(specifiers.includes('@erd-js/core'), 'dist/index.js does not import @erd-js/core');

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
check(
  pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0,
  `package.json has runtime dependencies: ${JSON.stringify(pkg.dependencies)}`,
);
for (const peer of ['react', 'react-dom', '@erd-js/core']) {
  check(pkg.peerDependencies?.[peer] !== undefined, `package.json peerDependencies lacks ${peer}`);
}
// SPEC-UI-001 M6(AC-UI-018): sideEffects false, exports 조건 순서 types → import → default(design.md §7).
// 문자열 대상("./package.json")은 조건이 없어 순서 검사 밖이다
check(pkg.sideEffects === false, 'package.json sideEffects is not false');
for (const [sub, target] of Object.entries(pkg.exports)) {
  if (typeof target === 'string') continue;
  check(
    JSON.stringify(Object.keys(target)) === JSON.stringify(['types', 'import', 'default']) &&
      target.import === target.default,
    `exports["${sub}"] conditions are ${JSON.stringify(Object.keys(target))} (expected types, import, default)`,
  );
}

check(typeof globalThis.window === 'undefined', 'Node test environment unexpectedly has window');
// M6(AC-UI-018): exports 경로를 패키지 자기 이름으로 하나씩 import한다(Node의 exports 해석을 그대로 거친다)
const imported = [];
for (const sub of Object.keys(pkg.exports)) {
  const spec = sub === '.' ? pkg.name : `${pkg.name}/${sub.slice(2)}`;
  try {
    const mod = sub.endsWith('.json')
      ? await import(spec, { with: { type: 'json' } })
      : await import(spec);
    imported.push(`${sub} → [${Object.keys(mod).sort().join(', ')}]`);
  } catch (error) {
    failures.push(`import ${spec} failed in Node: ${error.message}`);
  }
}
const { ErdEditor } = await import(entry.href);
const { ErdEditor: viaExports } = await import(pkg.name);
check(viaExports === ErdEditor, `import ${pkg.name} does not resolve to dist/index.js`);
const { createElement } = await import('react');
const { renderToString } = await import('react-dom/server');
const html = renderToString(createElement(ErdEditor, { width: 800, height: 600 }));
check(
  html === '<div style="width:800px;height:600px"></div>',
  `renderToString gave ${JSON.stringify(html)}`,
);

if (failures.length > 0) {
  for (const f of failures) console.error(`check-dist: ${f}`);
  process.exitCode = 1;
} else {
  console.log(`check-dist: ok — ${pkgDir}dist/index.js starts with "use client"`);
  console.log(`check-dist: imports [${[...new Set(specifiers)].join(', ')}] (peers only)`);
  console.log(`check-dist: renderToString in Node → ${html}`);
  for (const line of imported) console.log(`check-dist: import ${line}`);
}
