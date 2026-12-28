// @erd-js/ddl 빌드 결과물 검사 (SPEC-DB-001 M4, REQ-DB-024, AC-DB-024). 실행: pnpm --filter @erd-js/ddl test:node (루트: pnpm test:node)
// 1. package.json: 런타임 dependencies 없음, sideEffects false, @erd-js/core peer, exports 조건은 types로 시작해 default로 끝난다.
// 2. 결과물(dist/index.js, dist/extend.js와 그 공유 청크)이 import하는 모듈은 peer @erd-js/core의 공개 서브패스(/model, /dialects)뿐이다(외부 SQL 파서 없음, 결정 11).
// 3. DOM 전역(window, document, navigator)에 접근하면 실패하는 덫을 건 맨 Node에서 자기 이름(@erd-js/ddl)으로 import하고,
//    어댑터 다섯 개로 작은 스키마를 내보낸다(REQ-CORE-024와 같은 규칙).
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
check(
  pkg.dependencies === undefined || Object.keys(pkg.dependencies).length === 0,
  `package.json has no runtime dependencies (${JSON.stringify(pkg.dependencies ?? {})})`,
);
check(pkg.sideEffects === false, 'package.json sideEffects is false');
check(pkg.peerDependencies?.['@erd-js/core'] !== undefined, 'peerDependencies has @erd-js/core');
for (const [path, target] of Object.entries(pkg.exports)) {
  if (typeof target === 'string') continue;
  const keys = Object.keys(target);
  check(
    keys[0] === 'types' && keys[keys.length - 1] === 'default',
    `exports["${path}"] conditions ${JSON.stringify(keys)} start with types and end with default`,
  );
}

// 진입점 둘(index, extend)은 공유 청크(./chunk-*.js)를 import한다(splitting, SPEC-PLUGIN-001 M5). 상대 경로는 따라가서
// 진입점이 닿는 파일 전체의 바깥 import만 모은다
const outsideImports = (entry) => {
  const seen = new Set();
  const outside = new Set();
  const visit = (path) => {
    if (seen.has(path)) return;
    seen.add(path);
    for (const m of read(path).matchAll(
      /\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']/g,
    )) {
      const spec = m[1] ?? m[2] ?? m[3];
      if (spec.startsWith('./')) visit(`dist/${spec.slice(2)}`);
      else outside.add(spec);
    }
  };
  visit(entry);
  return [...outside].sort();
};
for (const entry of ['dist/index.js', 'dist/extend.js']) {
  const imported = outsideImports(entry);
  check(
    JSON.stringify(imported) === JSON.stringify(['@erd-js/core/dialects', '@erd-js/core/model']),
    `${entry} imports only the public core subpaths: [${imported.join(', ')}]`,
  );
}

let ddl = null;
try {
  ddl = await import('@erd-js/ddl');
} catch (error) {
  failures.push(`import @erd-js/ddl failed in Node: ${error.message}`);
}
check(accesses.length === 0, `import @erd-js/ddl touched no DOM global (${accesses.join(', ')})`);
if (ddl !== null) {
  const names = Object.values(ddl).map((a) => a.name);
  check(
    JSON.stringify(Object.keys(ddl).sort()) ===
      JSON.stringify(['mssqlDdl', 'mysqlDdl', 'oracleDdl', 'postgresqlDdl', 'sqliteDdl']),
    `exports five adapters [${names.join(', ')}]`,
  );
  const schema = {
    version: 1,
    tables: [
      {
        id: 't',
        physicalName: 't',
        columns: [
          {
            id: 't.id',
            physicalName: 'id',
            dataType: 'INTEGER',
            nullable: false,
            primaryKey: true,
          },
        ],
      },
    ],
    relationships: [],
    groups: [],
    subjectAreas: [],
  };
  const out = ddl.postgresqlDdl.serialize(schema);
  check(
    out ===
      '-- erd-js ddl: postgresql\n\nCREATE TABLE t (\n  id integer NOT NULL,\n  PRIMARY KEY (id)\n);\n',
    `postgresql.sql serialize in Node → ${JSON.stringify(out)}`,
  );
  for (const adapter of Object.values(ddl)) adapter.serialize(schema);
  check(accesses.length === 0, 'five adapters serialized with no DOM global access');

  // 하위 경로 @erd-js/ddl/extend: createDdlAdapter 하나, 옵션이 없으면 루트 어댑터와 같은 글(SPEC-PLUGIN-001 M5)
  let extend = null;
  try {
    extend = await import('@erd-js/ddl/extend');
  } catch (error) {
    failures.push(`import @erd-js/ddl/extend failed in Node: ${error.message}`);
  }
  if (extend !== null) {
    check(
      JSON.stringify(Object.keys(extend)) === JSON.stringify(['createDdlAdapter']),
      `@erd-js/ddl/extend exports [${Object.keys(extend).join(', ')}]`,
    );
    check(
      extend.createDdlAdapter('postgresql').serialize(schema) === out,
      'createDdlAdapter(postgresql) without options writes the same text as postgresqlDdl',
    );
    const hooked = extend
      .createDdlAdapter('postgresql', {
        extensions: [{ pluginId: 'p', after: () => [{ key: 'k', sql: 'SELECT 1;' }] }],
      })
      .serialize(schema);
    check(
      hooked === `${out}\nSELECT 1;\n`,
      `createDdlAdapter with an extension → ${JSON.stringify(hooked)}`,
    );
    check(accesses.length === 0, '@erd-js/ddl/extend touched no DOM global');
  }
}

if (failures.length > 0) {
  for (const f of failures) console.error(`node-import: ${f}`);
  process.exitCode = 1;
} else {
  console.log('node-import: @erd-js/ddl ok');
}
