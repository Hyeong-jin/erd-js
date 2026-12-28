// AC-CORE-024 실행 검사: 빌드 결과물(dist)의 네 진입점을 평범한 Node에서 import하고 기능 함수를 한 번씩 실행한다.
// 사용: pnpm --filter @erd-js/core build && pnpm --filter @erd-js/core test:node  (루트: pnpm test:node)
// Vitest를 거치지 않는 맨 Node 프로세스다. 패키지 자기 참조(@erd-js/core/...)로 exports 경로 그대로 불러온다.
//
// DOM 전역이 "없는" 환경을 만들기 위해 window, document, navigator를 접근하면 기록하고 예외를 던지는 속성으로 바꾼다.
// (Node 21부터는 navigator가 전역에 있다. 그대로 두면 "접근했지만 오류는 안 남"을 놓친다.)
// import 중이든 함수 실행 중이든 한 번이라도 접근하면 실패한다.
// SPEC-ENGINE-001 AC-ENG-024(M7b T-063): 엔진 진입점(., createErd 포함) import도 Worker, FontFace, matchMedia에 접근하지 않는다.
// 세 이름을 같은 덫에 더한다(Node에는 없는 전역이지만, 접근을 기록하려면 덫이 있어야 한다).

const TRAPPED = ['window', 'document', 'navigator', 'Worker', 'FontFace', 'matchMedia'];
const accesses = [];

for (const name of TRAPPED) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: false,
    get() {
      accesses.push(name);
      throw new ReferenceError(`${name} is not available in Node (AC-CORE-024 trap)`);
    },
  });
}

// 덫이 실제로 걸리는지 먼저 확인한다(덫이 없으면 아래 검사는 의미가 없다). 여섯 이름 모두.
for (const name of TRAPPED) {
  try {
    void globalThis[name];
    throw new Error(`trap self-check failed: ${name} access did not throw`);
  } catch (error) {
    if (!(error instanceof ReferenceError)) throw error;
  }
}
if (accesses.length !== TRAPPED.length)
  throw new Error('trap self-check failed: accesses not recorded');
accesses.length = 0;

const failures = [];
function check(label, condition) {
  if (condition) console.log(`ok   ${label}`);
  else {
    failures.push(label);
    console.log(`FAIL ${label}`);
  }
}

const root = await import('@erd-js/core');
const model = await import('@erd-js/core/model');
const yaml = await import('@erd-js/core/yaml');
const layout = await import('@erd-js/core/layout');
check('import ".", "./model", "./yaml", "./layout" — DOM 전역 접근 0회', accesses.length === 0);
// SPEC-DB-001 M1(REQ-DB-024의 core 몫, design.md §9.2): 대응표 진입점도 Node에서 DOM 전역 없이 import하고 실행한다
const dialects = await import('@erd-js/core/dialects');
check(
  'SPEC-DB-001 "./dialects": physicalTypeText 실행(VARCHAR(40) → oracle VARCHAR2(40)), import 때 여섯 이름 접근 0회',
  dialects.physicalTypeText(
    { id: 'c', physicalName: 'c', dataType: 'VARCHAR(40)', nullable: true, primaryKey: false },
    'oracle',
  ) === 'VARCHAR2(40)' && accesses.length === 0,
);
// SPEC-UI-001 M1(REQ-UI-002·025): 내장 UI 진입점은 따로 있고 Node에서 import해도 DOM 전역을 건드리지 않는다
const ui = await import('@erd-js/core/ui');
check(
  'SPEC-UI-001 "./ui": mountUi·erdUi를 내보내고 import 때 여섯 이름 접근 0회',
  typeof ui.mountUi === 'function' && typeof ui.erdUi === 'function' && accesses.length === 0,
);
check('루트 진입점: 내장 UI를 다시 내보내지 않는다', !('mountUi' in root) && !('erdUi' in root));
// SPEC-PLUGIN-001 M1(REQ-CORE-024, plan.md §D.1): 플러그인 진입점도 Node에서 DOM 전역 없이 import하고 실행한다
const plugins = await import('@erd-js/core/plugins');
check(
  'SPEC-PLUGIN-001 "./plugins": PLUGIN_API_VERSION 0.1.0, validateManifest 실행(id 대문자 → id-invalid), import 때 여섯 이름 접근 0회',
  plugins.PLUGIN_API_VERSION === '0.1.0' &&
    plugins.validateManifest({
      manifestVersion: 1,
      id: 'Bad',
      version: '1.0.0',
      api: '^0.1.0',
      parts: { core: 'core.mjs' },
      contributes: [],
    }).violations[0]?.reason === 'id-invalid' &&
    accesses.length === 0,
);
// PNG 만들기 진입점(2026-12-24): Node에서 import하고 파일 이름 계산을 실행한다
const image = await import('@erd-js/core/image');
check(
  '"./image": areaTargets 실행, import 때 여섯 이름 접근 0회',
  image.areaTargets('d', [{ id: 'a', name: 'A/B', tableIds: [] }])[0]?.fileName === 'd.A_B.png' &&
    accesses.length === 0,
);
check(
  '루트 진입점: 플러그인 런타임을 다시 내보내지 않는다',
  !('validateManifest' in root) && !('PLUGIN_API_VERSION' in root),
);
// SPEC-UI-001 M4: 한국어 기본 문구(src/ui/labels.ts)가 빌드 결과물 dist/ui.js에 그대로 있다. esbuild 기본 charset은 ascii라
// 문구는 \uXXXX 이스케이프로 나올 수 있다(그대로의 UTF-8 글자도 허용). dist/ui.js의 ASCII가 아닌 글자는 모두 문구 안의 글자여야 한다
{
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/ui/labels.ts', import.meta.url), 'utf8');
  const sourceLabels = Object.fromEntries(
    [...source.matchAll(/^ {2}(\w+): '([^']*)',$/gm)].map((m) => [m[1], m[2]]),
  );
  const dist = readFileSync(new URL('../dist/ui.js', import.meta.url), 'utf8');
  // esbuild는 U+0100 이상을 \uXXXX로, U+0080~U+00FF(가운뎃점 등)를 \xHH로 쓴다
  const decoded = dist.replace(/\\u([0-9a-fA-F]{4})|\\x([0-9a-fA-F]{2})/g, (_, u, x) =>
    String.fromCharCode(Number.parseInt(u ?? x, 16)),
  );
  const korean = Object.values(sourceLabels).filter((v) => /[\u0080-￿]/.test(v));
  let rest = decoded;
  for (const value of [...korean].sort((a, b) => b.length - a.length))
    rest = rest.split(value).join('');
  const stray = [...new Set(rest.match(/[\u0080-￿]+/g) ?? [])];
  console.log(
    `     ui labels: ${Object.keys(sourceLabels).length} in src, ${korean.length} Korean; ` +
      `dist/ui.js escaped=${/\\u[0-9a-fA-F]{4}/.test(dist)}; stray non-ASCII outside labels: ${stray.length}`,
  );
  check(
    'SPEC-UI-001 M4 "./ui": 한국어 기본 문구가 dist/ui.js에 그대로 있고(UI_LABELS = src 문구) 그 밖에 ASCII가 아닌 글자가 없다',
    korean.length >= 50 &&
      JSON.stringify(ui.UI_LABELS) === JSON.stringify(sourceLabels) &&
      korean.every((v) => decoded.includes(v)) &&
      ui.UI_LABELS.zoomIn === '확대' &&
      stray.length === 0,
  );
}
check(
  'AC-ENG-024 엔진 진입점 ".": createErd를 내보내고 import 때 window·document·navigator·Worker·FontFace·matchMedia 접근 0회',
  typeof root.createErd === 'function' && accesses.length === 0,
);

// SPEC-UI-001 M6(AC-UI-018, REQ-UI-018·025): package.json 선언과 exports 경로 전부.
// 조건 순서는 design.md §7대로 types → import → default(문자열 대상인 "./package.json"은 조건이 없어 순서 검사 밖이다).
// exports 경로를 목록에서 읽어 하나씩 import한다(위에 적은 다섯 경로를 빠뜨리지 않았는지도 함께 본다).
// 결과물 진입 파일에는 "use client" 지시어가 없다(직렬화 진입점 ./model은 서버 컴포넌트에서 쓴다, research.md U2).
{
  const { readFileSync } = await import('node:fs');
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  check('M6 package.json: sideEffects false', pkg.sideEffects === false);
  const conditioned = Object.entries(pkg.exports).filter(([, t]) => typeof t !== 'string');
  for (const [sub, target] of conditioned) {
    check(
      `M6 exports["${sub}"] 조건 순서 types → import → default`,
      JSON.stringify(Object.keys(target)) === JSON.stringify(['types', 'import', 'default']) &&
        target.import === target.default,
    );
  }
  const imported = [];
  for (const sub of Object.keys(pkg.exports)) {
    const spec = sub === '.' ? pkg.name : `${pkg.name}/${sub.slice(2)}`;
    const mod = sub.endsWith('.json')
      ? await import(spec, { with: { type: 'json' } })
      : await import(spec);
    imported.push(`${sub}(${Object.keys(mod).length})`);
  }
  console.log(`     exports imported in Node: ${imported.join(', ')}`);
  check(
    'M6 exports 경로 전부(., ./model, ./yaml, ./layout, ./ui, ./dialects, ./plugins, ./package.json)를 import했고 DOM 전역 접근 0회',
    imported.length === Object.keys(pkg.exports).length &&
      ['.', './model', './yaml', './layout', './ui', './dialects', './plugins'].every(
        (s) => s in pkg.exports,
      ) &&
      accesses.length === 0,
  );
  const directive = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use client["']/;
  const withDirective = conditioned
    .map(([sub, t]) => [sub, readFileSync(new URL(`../${t.default}`, import.meta.url), 'utf8')])
    .filter(([, code]) => directive.test(code))
    .map(([sub]) => sub);
  check(
    `M6 core 결과물 진입 파일(직렬화 ./model 포함)에 "use client"가 없다 (있음: [${withDirective.join(', ')}])`,
    withDirective.length === 0,
  );
}

const schema = {
  version: 1,
  tables: [
    {
      id: 'member',
      physicalName: 'member',
      logicalName: '회원',
      columns: [
        {
          id: 'member.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
      ],
    },
    {
      id: 'orders',
      physicalName: 'orders',
      logicalName: '주문',
      columns: [
        {
          id: 'orders.id',
          physicalName: 'id',
          dataType: 'BIGINT',
          nullable: false,
          primaryKey: true,
        },
        {
          id: 'orders.member_id',
          physicalName: 'member_id',
          dataType: 'BIGINT',
          nullable: true,
          primaryKey: false,
        },
      ],
    },
  ],
  relationships: [
    {
      id: 'fk_orders_member',
      parentTableId: 'member',
      parentColumnIds: ['member.id'],
      childTableId: 'orders',
      childColumnIds: ['orders.member_id'],
      identifying: false,
      parentCardinality: 'zeroOrOne',
      childCardinality: 'zeroOrMany',
    },
  ],
  groups: [],
  subjectAreas: [],
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 직렬화 (JSON, erd, YAML)
const json = model.serializeJsonSchema(schema);
check('직렬화: JSON 왕복', model.serializeJsonSchema(model.parseJsonSchema(json)) === json);
check('직렬화: 형식 등록부 기본 목록', same(model.createFormatRegistry().list(), ['json', 'erd']));
const erdText = model.serializeErd(schema);
check('직렬화: erd 왕복', model.serializeErd(model.erdAdapter.parse(erdText)) === erdText);
const yamlText = yaml.serializeYamlSchema(schema);
check('직렬화: YAML 왕복', yaml.serializeYamlSchema(yaml.parseYamlSchema(yamlText)) === yamlText);

// 검사 (불러오기 검사)
const loaded = model.loadSchema(json);
check('검사: loadSchema 문법 오류 0', loaded.errors.length === 0);
check('검사: validateSchema 결과는 배열', Array.isArray(model.validateSchema(loaded.schema)));

// 클립보드 (조각 만들기 → 읽기 → 붙여넣기)
const fragment = model.createClipboardFragment(schema, ['member', 'orders']);
check('클립보드: 조각 읽기', model.readClipboardFragment(fragment).ok === true);
const store = model.createStore(schema);
const pasted = model.pasteClipboard(store, fragment);
check('클립보드: 붙여넣기', pasted.ok === true && store.getSchema().tables.length === 4);

// 자동 배치 (/layout 진입점, 루트 진입점)
const result = layout.layoutSchema(schema);
check('자동 배치: layoutSchema 위치 4개 값', result.positions.length === 4);
const outcome = layout.applyAutoLayout(model.createStore(schema));
check('자동 배치: applyAutoLayout 테이블 2개 배치', outcome.applied.length === 2);
check('루트 진입점: layoutSchema 실행', root.layoutSchema(schema).positions.length === 4);
check('루트 진입점: yaml을 다시 내보내지 않는다', !('serializeYamlSchema' in root));

check('함수 실행 중 DOM 전역 접근 0회', accesses.length === 0);

if (failures.length > 0 || accesses.length > 0) {
  console.error(
    `node-import: ${failures.length} failed; DOM global accesses: [${accesses.join(', ')}]`,
  );
  process.exit(1);
}
console.log(`node-import: all checks passed on Node ${process.version}`);
