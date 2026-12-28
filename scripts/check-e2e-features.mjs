// 기능 표면표 E2E 대응 검사 (SPEC-UI-001 M6, REQ-UI-020, AC-UI-021, design.md §8). CI 필수 검사다.
//
// 항목 목록: scripts/ui-tables/feature-surfaces.json.
// 대상 시험: packages/*/e2e, examples/*/e2e 아래 *.spec.ts. 시험 제목의 [F-xx]가 그 시험이 맡은 항목이다.
// 판정:
//   1. 대응 시험이 없는 항목이 0개이고, 표에 없는 [F-xx]가 0개다.
//   2. [F-xx]를 단 시험의 본문(그 본문이 부르는 같은 파일·import한 도우미까지 따라감)이 엔진 공개 API를 직접 부르는 곳이 0곳이다.
//      초기 데이터 불러오기와 결과 읽기는 뺀다: 엔진 공개 함수 34개 중 읽기·구독·불러오기(ENGINE_READS)는 허용, 나머지(ENGINE_MUTATORS)는 위반.
//      시험 페이지 하네스(window.erd…)는 허용 목록(HARNESS_ALLOWED: 불러오기·읽기·DOM 초점)에 있는 함수만 부를 수 있다.
//   3. ENGINE_MUTATORS ∪ ENGINE_READS가 scripts/ui-tables/engine-api.json의 공개 함수 목록과 같다(분류가 빠지거나 낡지 않게).
// 읽기 방식: 소스에서 주석·문자열·정규식 내용을 지운 뒤(줄 번호는 그대로) 괄호를 맞춰 시험 본문과 도우미 본문을 자른다. 타입 검사는 하지 않는다.
//
// 사용: node scripts/check-e2e-features.mjs   (루트: pnpm check:e2e-features)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENGINE_API_JSON, FEATURE_SURFACES_JSON } from './check-ui-tables.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// @MX:NOTE: [AUTO] AC-UI-021 "초기 데이터 불러오기와 결과 읽기는 제외"의 기계 분류. 엔진 공개 함수 40개(SPEC-ENGINE-001 design.md §8.1, SPEC-CANVAS-001 getTool·setTool 포함)를 둘로 나눈다.
// search는 결과 목록만 돌려주는 읽기(design.md §3 U-11 종류 "읽기")이고, load는 데이터 불러오기다. 상태를 바꾸거나 사용자 동작을 대신하는 함수는 모두 위반이다
/** 상태를 바꾸거나 사용자 동작을 대신하는 엔진 공개 함수(기능 표면 시험에서 직접 부르면 위반) */
export const ENGINE_MUTATORS = [
  'execute',
  'focusElement',
  'undo',
  'redo',
  'copySelection',
  'paste',
  'relayout',
  'setView',
  'fitAll',
  'setTheme',
  'zoomBy',
  'fitSelection',
  'drawOverview',
  'setViewport',
  'setFocus',
  'clearSelection',
  'release',
  // SPEC-UI-003 개정 E11: 순서 끌기를 시작하는 사용자 동작 대신이라 변경 쪽이다(F 행 시험은 DOM 손잡이를 포인터로 누른다)
  'startColumnReorder',
  // SPEC-UI-005 개정 E1: 화면 맞춤이 피하는 보기 여백을 바꾼다(첫 변경은 화면을 다시 맞출 수 있다)
  'setViewInsets',
  // SPEC-EDIT-001 REQ-EDIT-017: 편집 묶음 손잡이를 열고 그 안 명령으로 모델을 바꾼다
  'beginTransaction',
  // SPEC-CANVAS-001 REQ-CAN-016: 도구를 바꾸는 사용자 동작 대신(F 행 시험은 막대 단추·글자 키를 누른다)
  'setTool',
];

/** 결과 읽기·알림 구독·데이터 불러오기 엔진 공개 함수(허용) */
export const ENGINE_READS = [
  'on',
  'serialize',
  'getView',
  'getTheme',
  'getViewport',
  'getSelection',
  'getFocus',
  'readFrame',
  'search',
  'listFormats',
  'load',
  'getNameRect',
  'getCellRect',
  'getElementRect',
  'getHoverInfo',
  'describeSelection',
  // SPEC-UI-005 개정 E1: 그린 내용의 월드 범위와 보기 여백 읽기
  'getContentBounds',
  'getViewInsets',
  // SPEC-CANVAS-001 REQ-CAN-016: 지금 도구 읽기
  'getTool',
];

/**
 * 기능 표면 시험이 부를 수 있는 시험 페이지 하네스 함수. 'load' = 초기 데이터 넣기, 'read' = 결과 읽기, 'dom' = 엔진 API가 아닌 DOM 동작.
 * 여기에 없는 하네스 함수(예: 시작 상태를 공개 API로 맞추는 select, 해제 release)를 부르면 위반이다
 */
export const HARNESS_ALLOWED = {
  erdUiParts: {
    mount: 'load', // 에디터 생성(스키마·처음 화면 위치·읽기 전용 옵션)과 기본 부품 붙이기
    model: 'read', // serialize('json')
    state: 'read', // getViewport·getView·getTheme·getSelection·getFocus
    changes: 'read', // 변경 알림 원인 기록
    namePoint: 'read', // getNameRect → 페이지 좌표
    nameRect: 'read',
    inputRect: 'read', // 인라인 편집기 입력칸 DOM 사각형
    relationshipPoint: 'read', // 관계선 위 점(내부 hitTest 읽기)
    worldPoint: 'read', // 월드 좌표 → 페이지 좌표
    tableRect: 'read', // 테이블 사각형(렌더링 데이터 읽기) → 페이지 좌표
    rowPoint: 'read', // 테이블 행 위 점 → 페이지 좌표
    guides: 'read', // 드래그 중 정렬 보조선(상호작용 상태 읽기)
    inputMode: 'read', // 입력 상태(panning·dragging·connecting …)
    overview: 'read', // 미니맵이 마지막으로 받은 drawOverview 인자·반환값(관찰만)
    minimap: 'read', // 미니맵 DOM 사각형
    lastDrawn: 'read', // GL 계측 래퍼의 그려진 테이블·행 수
    contexts: 'read',
    pageContexts: 'read',
    host: 'read', // 캔버스 호스트 요소
    root: 'read', // 에디터 루트 요소
    editor: 'read', // 엔진 객체(그 위의 변경 함수 호출은 ENGINE_MUTATORS 규칙이 잡는다)
    focusHost: 'dom', // 캔버스 호스트에 DOM 초점(AC-UI-011 (3)의 "컨테이너에 초점")
    // SPEC-REL-001 M3: 메뉴·키보드 목록 요청 알림 기록, 재연결·연결 손잡이 자리(상호작용 상태 읽기)
    notices: 'read',
    reconnectHandles: 'read',
    // SPEC-REL-001 M4: 통로 손잡이 자리(상호작용 상태 읽기)
    laneHandles: 'read',
    connectHandleCount: 'read',
    // SPEC-UI-003 M5: 엔진 겹침 그림 사각형(순서 변경 표시선 읽기, AC-TED-005 (18))
    overlayRects: 'read',
    // SPEC-VIEW-001 M6: 보기 카드·손잡이 막대·줄 DOM 사각형과 접힘 표시 읽기(AC-VIEW-010 [F-48])
    viewCard: 'read',
    // SPEC-EDIT-001 M6: 그룹 상자(펼친 상자 또는 접힌 제목 상자) 사각형 → 페이지 좌표(렌더링 데이터 읽기, [F-51]·[F-52])
    groupRect: 'read',
    // SPEC-AREA-001 design.md:392: 기록 단계 수(받은 change 알림 가운데 'command' 세기), "바깥 관계 N" 표시 글·사각형,
    // 테이블 글리프의 한 역할 글자, 그려지는 관계 ID(렌더링 데이터 읽기, [F-56]~[F-60])
    commandSteps: 'read',
    outsideMarker: 'read',
    glyphText: 'read',
    drawnRelationships: 'read',
  },
  // SPEC-UI-002 M5(design.md §8.3): 내장 UI 호스트 옵션 시험(F-34~F-37)의 하네스 window.erdUi(e2e/support/ui-harness.ts).
  // 호스트 옵션은 에디터를 만들 때 정하므로 mountLayout·mountSecond가 그 옵션으로 에디터를 만들고 부품을 붙인다(처음 화면 위치 포함).
  // 나머지는 자리 사각형·미니맵 영역·DOM 요소 읽기다. 루트에 변수·숨김 속성을 다는 것은 호스트 옵션 표면(DOM)이다
  erdUi: {
    mountLayout: 'load', // 에디터 생성(루트 크기·변수·캔버스 호스트 위치·툴바 컨테이너·ui 옵션, 처음 화면 위치)과 mountUi
    mountSecond: 'load', // 두 번째 에디터 생성과 mountUi(숨김 속성 범위 시험)
    rects: 'read', // 자리·부품·겹침 층 경계 상자(에디터 루트 기준)
    overview: 'read', // 미니맵이 마지막으로 받은 drawOverview 영역(관찰만)
    namePoint: 'read', // getNameRect → 페이지 좌표
    host: 'read', // 캔버스 호스트 요소
    root: 'read', // 에디터 루트 요소
    editor: 'read', // 엔진 객체(그 위의 변경 함수 호출은 ENGINE_MUTATORS 규칙이 잡는다)
  },
  // SPEC-PLUGIN-002 M1(design.md §11): 플러그인 화면 자리 시험(F-67·F-68)의 하네스 window.erdPlugins(e2e/support/plugin-harness.ts).
  // mount가 에디터·내장 UI와 web 단계 런타임의 시험 플러그인을 붙이고(처음 화면 위치 포함), 나머지는 런타임 목록·좌표·요소 읽기다
  erdPlugins: {
    mount: 'load', // 에디터 생성·mountUi·런타임 만들기와 붙이기
    failures: 'read', // 런타임 실패 목록
    warnings: 'read', // 런타임 경고 목록
    namePoint: 'read', // getNameRect → 페이지 좌표
    host: 'read', // 캔버스 호스트 요소
    editor: 'read', // 엔진 객체(그 위의 변경 함수 호출은 ENGINE_MUTATORS 규칙이 잡는다)
    // SPEC-PLUGIN-002 M2(F-69~F-74): 시험 플러그인 test.cmd의 기록(부른 횟수·대화상자 결과)과 테이블 물리 이름(serialize 읽기)
    cmd: 'read',
    tableName: 'read',
    // SPEC-PLUGIN-002 M4(AC-PLG2-022 Blob URL 쪽): 폴더 흉내를 createBlobFolderHost로 싣고 실린·거부 목록을 읽는다
    folderLoad: 'load',
  },
};

// ── 소스 읽기 ──────────────────────────────────────────────────────────────────────────────

/**
 * 주석과 문자열·템플릿·정규식 리터럴의 내용을 공백으로 바꾼 사본(길이·줄바꿈 그대로)과 문자열 리터럴 구간(시작 → 닫는 따옴표 위치).
 * 템플릿의 ${…} 안은 코드로 남긴다
 */
export function mask(src) {
  const out = src.split('');
  const strings = new Map();
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== '\n') out[k] = ' ';
  };
  let prev = '';
  const regexStart = /^$|[(,=:[!&|?{};+\-*%<>~^]$/;

  function regex(start) {
    let i = start + 1;
    let inClass = false;
    while (i < src.length && src[i] !== '\n') {
      const c = src[i];
      if (c === '\\') {
        i += 2;
        continue;
      }
      if (c === '[') inClass = true;
      else if (c === ']') inClass = false;
      else if (c === '/' && !inClass) break;
      i++;
    }
    blank(start + 1, i);
    i++;
    while (/[a-z]/i.test(src[i] ?? '')) i++;
    return i;
  }

  function template(start) {
    let i = start + 1;
    let segment = i;
    while (i < src.length) {
      if (src[i] === '\\') {
        i += 2;
        continue;
      }
      if (src[i] === '`') {
        blank(segment, i);
        strings.set(start, i);
        return i + 1;
      }
      if (src[i] === '$' && src[i + 1] === '{') {
        blank(segment, i);
        i = code(i + 2, true);
        segment = i;
        continue;
      }
      i++;
    }
    blank(segment, i);
    strings.set(start, i);
    return i;
  }

  function code(start, nested) {
    let i = start;
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      const n = src[i + 1];
      if (c === '/' && n === '/') {
        const e = src.indexOf('\n', i);
        const end = e < 0 ? src.length : e;
        blank(i, end);
        i = end;
        continue;
      }
      if (c === '/' && n === '*') {
        const e = src.indexOf('*/', i + 2);
        const end = e < 0 ? src.length : e + 2;
        blank(i, end);
        i = end;
        continue;
      }
      if (c === "'" || c === '"') {
        let j = i + 1;
        while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
        strings.set(i, j);
        blank(i + 1, j);
        i = j + 1;
        prev = c;
        continue;
      }
      if (c === '`') {
        i = template(i);
        prev = '`';
        continue;
      }
      if (c === '/' && regexStart.test(prev)) {
        i = regex(i);
        prev = '/';
        continue;
      }
      if (c === '{') depth++;
      else if (c === '}') {
        if (nested && depth === 0) return i + 1;
        depth--;
      }
      if (!/\s/.test(c)) prev = c;
      i++;
    }
    return i;
  }

  code(0, false);
  return { text: out.join(''), strings };
}

const OPEN = '([{';
const CLOSE = ')]}';

/** 지운 사본에서 open 위치의 괄호에 맞는 닫는 괄호 위치 */
function matchClose(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (OPEN.includes(text[i])) depth++;
    else if (CLOSE.includes(text[i])) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return text.length - 1;
}

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

/** 시험 제목의 기능 항목 ID */
export function featureIdsOf(title) {
  return [...title.matchAll(/\[(F-\d{2})\]/g)].map((m) => m[1]);
}

/** test( / test.only( 호출마다 제목(문자열 리터럴 그대로), 줄 번호, 본문(원문)과 지운 본문 */
export function findTests(source) {
  const { text, strings } = mask(source);
  const tests = [];
  for (const m of text.matchAll(/(?<![\w$.])test(?:\.only)?\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    let at = open + 1;
    while (/\s/.test(text[at] ?? '')) at++;
    const end = strings.get(at);
    if (end === undefined) continue;
    const close = matchClose(text, open);
    tests.push({
      title: source.slice(at + 1, end),
      line: lineOf(source, m.index),
      body: source.slice(open, close + 1),
      masked: text.slice(open, close + 1),
    });
  }
  return tests;
}

/** 파일 최상위의 function 선언과 const·let 선언: 이름 → 지운 본문 */
export function topLevelDeclarations(source) {
  const { text } = mask(source);
  const decls = new Map();
  const re =
    /^(?:export\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)|^(?:export\s+)?(?:const|let)\s+([\w$]+)\s*(?::[^=\n]+)?=/gm;
  for (const m of text.matchAll(re)) {
    const isFunction = m[1] !== undefined;
    let depth = 0;
    let end = text.length;
    for (let i = m.index + m[0].length; i < text.length; i++) {
      const c = text[i];
      if (OPEN.includes(c)) depth++;
      else if (CLOSE.includes(c)) {
        depth--;
        if (isFunction && c === '}' && depth === 0 && (text[i + 1] ?? '\n') === '\n') {
          end = i + 1;
          break;
        }
      } else if (c === ';' && depth === 0) {
        end = i + 1;
        break;
      }
    }
    decls.set(m[1] ?? m[2], text.slice(m.index, end));
  }
  return decls;
}

/** 엔진 공개 API 직접 호출과 허용 목록 밖의 하네스 호출. 주석·문자열 안은 세지 않는다 */
export function violationsIn(code) {
  const { text } = mask(code);
  const found = [];
  for (const m of text.matchAll(/window\.(erd\w+)\.([\w$]+)\s*\(/g)) {
    if (HARNESS_ALLOWED[m[1]]?.[m[2]] === undefined) {
      found.push({ call: `window.${m[1]}.${m[2]}(`, index: m.index });
    }
  }
  const mutator = new RegExp(`\\.(${ENGINE_MUTATORS.join('|')})\\s*\\(`, 'g');
  for (const m of text.matchAll(mutator)) {
    // window.erd….이름( 은 위 하네스 규칙이 본다
    if (/window\.erd\w+$/.test(text.slice(Math.max(0, m.index - 64), m.index))) continue;
    found.push({ call: `.${m[1]}(`, index: m.index });
  }
  return found.sort((a, b) => a.index - b.index);
}

// ── 파일 분석(도우미 따라가기) ────────────────────────────────────────────────────────────────

/** 상대 경로 import를 실제 파일로 푼다(.js → .ts 등). 못 찾으면 null */
function resolveImport(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec);
  const candidates = [
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    base,
    `${base}.ts`,
  ];
  return candidates.find((p) => existsSync(p) && !p.endsWith('/')) ?? null;
}

/** 모듈: 최상위 선언과 이름 범위(지역 선언 + 상대 경로 named import) */
function loadModule(path, cache) {
  const hit = cache.get(path);
  if (hit) return hit;
  const source = readFileSync(path, 'utf8');
  const decls = topLevelDeclarations(source);
  const scope = new Map([...decls.keys()].map((name) => [name, `${path}#${name}`]));
  const mod = { path, decls, scope, source };
  cache.set(path, mod);
  for (const m of source.matchAll(/^import\s+(?!type\b)\{([^}]*)\}\s+from\s+'(\.[^']+)'/gm)) {
    const target = resolveImport(path, m[2]);
    if (!target) continue;
    const other = loadModule(target, cache);
    for (const part of m[1].split(',')) {
      const item = part.trim();
      if (item === '' || item.startsWith('type ')) continue;
      const [imported, local = imported] = item.split(/\s+as\s+/);
      if (other.decls.has(imported)) scope.set(local, `${target}#${imported}`);
    }
  }
  return mod;
}

/** 같은 범위의 도우미 호출을 따라가며 모은 위반. via는 거친 도우미 이름 사슬 */
function collect(code, mod, cache, memo, stack) {
  const found = violationsIn(code).map((v) => ({ call: v.call, via: [] }));
  const { text } = mask(code);
  for (const m of text.matchAll(/(?<![\w$.])([\w$]+)\s*\(/g)) {
    const key = mod.scope.get(m[1]);
    if (!key || stack.includes(key)) continue;
    for (const v of helperViolations(key, cache, memo, stack)) found.push(v);
  }
  return found;
}

function helperViolations(key, cache, memo, stack) {
  if (memo.has(key)) return memo.get(key);
  const [path, name] = [key.slice(0, key.lastIndexOf('#')), key.slice(key.lastIndexOf('#') + 1)];
  const mod = loadModule(path, cache);
  const result = collect(mod.decls.get(name) ?? '', mod, cache, memo, [...stack, key]).map((v) => ({
    call: v.call,
    via: [name, ...v.via],
  }));
  memo.set(key, result);
  return result;
}

/** 시험 파일 하나: [F-xx]를 단 시험마다 항목 ID와 위반 목록. 표시 없는 시험 수도 센다 */
export function analyzeFile(file, cache = new Map(), memo = new Map()) {
  const mod = loadModule(file, cache);
  const tests = [];
  let untagged = 0;
  for (const t of findTests(mod.source)) {
    const ids = featureIdsOf(t.title);
    if (ids.length === 0) {
      untagged++;
      continue;
    }
    const violations = collect(t.masked, mod, cache, memo, []).map((v) => ({
      call: v.call,
      via: v.via.join(' → '),
    }));
    tests.push({ file, line: t.line, title: t.title, ids, violations });
  }
  return { file, tests, untagged };
}

/** 항목별 대응 시험, 빈 항목, 표에 없는 ID */
export function checkCoverage(rows, tests) {
  const byId = Object.fromEntries(rows.map((r) => [r.id, []]));
  const unknown = new Set();
  for (const t of tests) {
    for (const id of t.ids) {
      if (byId[id]) byId[id].push(`${t.file}:${t.line}`);
      else unknown.add(id);
    }
  }
  return {
    byId,
    uncovered: rows.map((r) => r.id).filter((id) => byId[id].length === 0),
    unknown: [...unknown].sort(),
  };
}

/** packages/*\/e2e, examples/*\/e2e 아래 *.spec.ts (out·node_modules 제외) */
export function specFiles(root = REPO) {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'out' || entry.name === 'node_modules') continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.spec.ts')) files.push(path);
    }
  };
  for (const group of ['packages', 'examples']) {
    const base = join(root, group);
    if (!existsSync(base)) continue;
    for (const pkg of readdirSync(base, { withFileTypes: true })) {
      const e2e = join(base, pkg.name, 'e2e');
      if (pkg.isDirectory() && existsSync(e2e)) walk(e2e);
    }
  }
  return files.sort();
}

function main() {
  const failures = [];
  const engine = JSON.parse(readFileSync(ENGINE_API_JSON, 'utf8')).functions;
  const classified = [...ENGINE_MUTATORS, ...ENGINE_READS];
  const missing = engine.filter((n) => !classified.includes(n));
  const extra = classified.filter((n) => !engine.includes(n));
  if (missing.length > 0 || extra.length > 0) {
    failures.push(
      `engine API classification differs from scripts/ui-tables/engine-api.json: unclassified [${missing.join(', ')}], unknown [${extra.join(', ')}]`,
    );
  }

  const rows = JSON.parse(readFileSync(FEATURE_SURFACES_JSON, 'utf8')).rows;
  const cache = new Map();
  const memo = new Map();
  const results = specFiles().map((f) => analyzeFile(f, cache, memo));
  const tests = results
    .flatMap((r) => r.tests)
    .map((t) => ({ ...t, file: relative(REPO, t.file) }));
  const { byId, uncovered, unknown } = checkCoverage(rows, tests);

  console.log(
    `check-e2e-features: ${rows.length} feature rows; ${results.length} spec files; ` +
      `${tests.length} tagged tests, ${results.reduce((s, r) => s + r.untagged, 0)} untagged`,
  );
  for (const row of rows) {
    console.log(
      `  ${row.id} ${String(byId[row.id].length).padStart(2)}  ${byId[row.id].join(', ')}`,
    );
  }
  for (const id of uncovered) failures.push(`${id}: no E2E test is tagged [${id}]`);
  for (const id of unknown)
    failures.push(`${id}: tagged in a test but not in feature-surfaces.json`);
  let direct = 0;
  for (const t of tests) {
    for (const v of t.violations) {
      direct++;
      failures.push(
        `${t.file}:${t.line} "${t.title.slice(0, 60)}" calls ${v.call}${v.via ? ` via ${v.via}` : ''} ` +
          '(feature tests may only load initial data and read results)',
      );
    }
  }
  console.log(
    `check-e2e-features: uncovered ${uncovered.length}, unknown ${unknown.length}, ` +
      `direct engine API calls in tagged tests ${direct}; engine API classified ${classified.length}/${engine.length}`,
  );
  if (failures.length > 0) {
    for (const f of failures) console.error(`check-e2e-features: ${f}`);
    return 1;
  }
  console.log('check-e2e-features: every feature row has an E2E test that uses only its surfaces');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
