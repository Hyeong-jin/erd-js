// @erd-js/plugin-domain 맨 Node 싣기 검사 (SPEC-PLUGIN-001 M6, AC-PLG-020 (d)). 실행: pnpm --filter @erd-js/plugin-domain test:node
// 1. DOM 전역(window, document, navigator)에 접근하면 실패하는 덫을 건다(REQ-CORE-024와 같은 규칙).
// 2. 공개 진입점 셋(@erd-js/core/plugins, @erd-js/core/model, @erd-js/ddl/extend)만 import한다.
// 3. 빌드된 플러그인 폴더(dist/)를 createPluginRuntime으로 싣고(파일 호스트), 기여·공개 연산·점검을 부른다.
// 4. runtime.ddlOptions() → createDdlAdapter('postgresql')로 ENUM 문장이 나오는지 끝까지 본다(M4에서 남긴 확인).
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

const { createPluginRuntime } = await import('@erd-js/core/plugins');
const { createStore } = await import('@erd-js/core/model');
const { createDdlAdapter } = await import('@erd-js/ddl/extend');

const folder = fileURLToPath(new URL('../dist', import.meta.url));
const host = {
  readText: (path) => readFile(path, 'utf8'),
  importModule: (path) => import(pathToFileURL(path).href),
};
const runtime = await createPluginRuntime({ plugins: [{ folder }], host });
const plugin = runtime.plugins.find((p) => p.id === '@erd-js/plugin-domain');
check(
  plugin !== undefined && runtime.rejected.length === 0,
  `loaded ${plugin?.id ?? '(none)'} from dist/ — contribute ok (rejected ${JSON.stringify(runtime.rejected)})`,
);

const ops = runtime.exportsOf('@erd-js/plugin-domain');
const store = createStore({
  version: 1,
  tables: [
    {
      id: 'T1',
      physicalName: 'orders',
      columns: [
        { id: 'C1', physicalName: 'id', dataType: 'INTEGER', nullable: false, primaryKey: true },
        { id: 'C2', physicalName: 'status', dataType: 'TEXT', nullable: true, primaryKey: false },
      ],
    },
  ],
  relationships: [],
  groups: [],
  subjectAreas: [],
});
const made = ops?.createDomain(store.getSchema(), {
  name: 'status',
  physicalName: 'status_code',
  logicalType: 'VARCHAR',
  length: 10,
  nullable: false,
  values: [
    { code: 'A', label: 'active' },
    { code: "it's", label: 'quote' },
  ],
});
check(made?.ok === true && store.execute(made.command).ok, `createDomain ok (${made?.id})`);
const applied = made?.ok ? ops.applyDomain(store.getSchema(), made.id, ['C2']) : undefined;
check(applied?.ok === true && store.execute(applied.command).ok, 'applyDomain ok (one batch)');
const checks = runtime.runChecks(store.getSchema());
check(
  checks.findings.length === 0 && checks.failures.length === 0,
  `runChecks: 0 findings, 0 failures (${JSON.stringify(checks)})`,
);
const ddl = createDdlAdapter('postgresql', runtime.ddlOptions()).serialize(store.getSchema());
check(
  ddl.includes("CREATE TYPE status_code AS ENUM ('A', 'it''s');") &&
    ddl.includes('status status_code'),
  'ddlOptions() → createDdlAdapter(postgresql): CREATE TYPE … AS ENUM and column type status_code',
);
check(accesses.length === 0, `DOM globals accessed 0 times (${accesses.join(', ') || 'none'})`);

if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed`);
  process.exit(1);
}
console.log('\n@erd-js/plugin-domain node load: all checks passed');
