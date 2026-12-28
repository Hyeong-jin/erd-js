// 평가 채점기(SPEC-CLI-001 design.md §8.4·§8.5). 답에서 첫 erd 코드 블록을 꺼내, 빌드한 `erd check --json`(종료 코드와 진단)과
// 과제 단정(부분 스키마에 대한 순수 함수)으로 채점하고, 실행 하나를 기록 한 줄(results/I<n>.jsonl)로 남긴다.
// 모델을 부르지 않고 네트워크를 쓰지 않는다. 빌드한 CLI(packages/cli/dist/cli.js)와 core(packages/core/dist)가 있어야 한다.
// 명령은 README.md "명령" 절을 본다. 기록의 셈 규칙은 records.mjs에 있다.
import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { erdAdapter, loadSchema } from '@erd-js/core/model';
import { runAssertions } from './assertions.mjs';
import {
  MODELS,
  RECORD_KEYS,
  budgetStop,
  buildRecord,
  checkRecords,
  checkResultsMd,
  nextLaunch,
  tablesMarkdown,
} from './records.mjs';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

export const CASES_DIR = here('./cases/');
const RESULTS_MD = here('./RESULTS.md');
const CLI_JS = here('../dist/cli.js');
/** 저장소 뿌리(packages/cli/eval → 세 단계 위). 기록에 남기는 경로는 이 뿌리 기준 상대 경로다 */
export const REPO_DIR = here('../../../');
// 시범(채점기 확인)은 두 환경 변수로 진짜 평가와 다른 곳(저장소 뿌리 기준 상대 경로)을 쓴다.
const env = (name, fallback) => (process.env[name] ?? fallback).replace(/\/+$/, '');
/** 원시 답·프롬프트를 두는 곳(커밋하지 않음, design.md §8.1) */
export const STATE_DIR = env('ERD_EVAL_STATE_DIR', '.local/eval/SPEC-CLI-001');
/** 기록 디렉터리(results/I<n>.jsonl) */
const resultsDir = `${REPO_DIR}${env('ERD_EVAL_RESULTS_DIR', 'packages/cli/eval/results')}/`;
/** 검사기에 넘길 파일을 두는 곳. 이름은 늘 schema.erd다(출력에 절대 경로가 들지 않게) */
const WORK_DIR = `${REPO_DIR}${STATE_DIR}/work/`;
export const SAMPLE_NAME = 'schema.erd';
/** 실행 하나의 최대 답 수(design.md §8.3 표): 수리 0~2, 편집 0~3 */
export const MAX_REPLIES = { repair: 3, edit: 4 };

/** 과제 id 목록(이름순: B01~B12, P1~P3) */
export function caseIds() {
  return readdirSync(CASES_DIR).sort();
}

/** 과제 하나: case.json과 입력·정답 파일 */
export function loadCase(id) {
  const dir = `${CASES_DIR}${id}/`;
  const def = JSON.parse(readFileSync(`${dir}case.json`, 'utf8'));
  return {
    ...def,
    input: readFileSync(`${dir}input.erd`, 'utf8'),
    fixed: readFileSync(`${dir}fixed.erd`, 'utf8'),
  };
}

/** 셈 규칙에 넘길 과제 목록과 종류 */
export function loadPlan() {
  const ids = caseIds();
  return { caseIds: ids, kinds: Object.fromEntries(ids.map((id) => [id, loadCase(id).kind])) };
}

/** 답의 첫 erd 코드 블록 내용(끝 줄바꿈 하나). 없으면 null */
export function extractErd(reply) {
  const match = /^[ \t]*```erd[ \t]*\r?\n([\s\S]*?)^[ \t]*```[ \t]*$/m.exec(reply);
  if (match === null) return null;
  const body = match[1].replace(/\r\n/g, '\n');
  return body.endsWith('\n') ? body : `${body}\n`;
}

/** 빌드한 CLI로 `erd check [--json] schema.erd`를 돌린다(셸 없이). 종료 코드와 표준 출력 */
function runCheck(text, json) {
  if (!existsSync(CLI_JS)) {
    throw new Error('packages/cli/dist/cli.js가 없다. 먼저 pnpm --filter @erd-js/cli build');
  }
  mkdirSync(WORK_DIR, { recursive: true });
  writeFileSync(`${WORK_DIR}${SAMPLE_NAME}`, text);
  const args = [CLI_JS, 'check', ...(json ? ['--json'] : []), SAMPLE_NAME];
  try {
    const stdout = execFileSync(process.execPath, args, { cwd: WORK_DIR, encoding: 'utf8' });
    return { code: 0, stdout };
  } catch (error) {
    if (typeof error.status !== 'number') throw error;
    return { code: error.status, stdout: String(error.stdout) };
  }
}

/** 처리 쪽 되먹임: `erd check schema.erd` 글 출력 그대로(design.md §8.3) */
export function treatmentFeedback(text) {
  return runCheck(text, false).stdout;
}

/** 기준 쪽 되먹임: loadSchema 결과의 errors·findings를 그대로 JSON으로(DD16) */
export function baselineFeedback(text) {
  const { errors, findings } = loadSchema(text, erdAdapter);
  return JSON.stringify({ errors, findings });
}

/**
 * 파일 하나를 채점한다. `ok` = 검사기에 오류 없음(종료 코드 ≤ 1)이고 모든 단정이 참.
 * `silentLoss` = 오류는 없는데 단정이 하나라도 거짓(design.md §8.5).
 */
export function gradeFile(caseDef, text) {
  const { code, stdout } = runCheck(text, true);
  const diagnostics = JSON.parse(stdout).files[0].diagnostics;
  const { schema } = loadSchema(text, erdAdapter);
  const assertions = runAssertions(caseDef.assertions, { schema, diagnostics });
  const clean = code <= 1;
  const allTrue = assertions.every((a) => a.ok);
  return { exitCode: code, clean, assertions, ok: clean && allTrue, silentLoss: clean && !allTrue };
}

/** 답 하나(모델 출력 전문)를 채점한다. 블록이 없으면 그 차수는 실패이고 조용한 손실도 아니다 */
export function gradeReply(caseDef, reply) {
  const text = extractErd(reply);
  if (text === null)
    return { hasBlock: false, exitCode: null, assertions: [], ok: false, silentLoss: false };
  return { hasBlock: true, ...gradeFile(caseDef, text) };
}

/**
 * 글자 수 추정 토큰: (프롬프트 글자 수 + 답 글자 수) ÷ 4, 올림(design.md §8.4).
 * 토큰을 알리지 않은 차수의 대체 값은 이 값과 알려진 차수 토큰 최댓값(없으면 120,000) 중 큰 값이다(records.mjs buildRecord)
 */
export function estimateTokens(prompt, reply) {
  return Math.ceil(([...prompt].length + [...reply].length) / 4);
}

// ── 파일 경로(저장소 뿌리 기준 상대 경로, design.md §8.1) ──

/** 차수 0 프롬프트: 모델과 무관하므로 반복·팔마다 하나 */
export function roundZeroPromptPath(iteration, arm, caseId) {
  return `${STATE_DIR}/I${iteration}/prompts/${arm}/${caseId}-r0.txt`;
}

/** 표본 2는 `-s2`, 재시도는 `-retry`를 붙인다(표본 1 첫 띄우기는 design.md §8.1 이름 그대로) */
function stem({ iteration, model, arm, caseId, sample, retry }) {
  const suffix = `${sample === 2 ? '-s2' : ''}${retry ? '-retry' : ''}`;
  return `${STATE_DIR}/I${iteration}/${model}/${arm}/${caseId}${suffix}`;
}

/** 원시 답 `<case>-r<k>.md` */
export function replyPath(cell, round) {
  return `${stem(cell)}-r${round}.md`;
}

/** 차수 k(1 이상) 프롬프트: 답 옆 `<case>-r<k>.prompt.txt` */
export function promptPath(cell, round) {
  return round === 0
    ? roundZeroPromptPath(cell.iteration, cell.arm, cell.caseId)
    : `${stem(cell)}-r${round}.prompt.txt`;
}

// ── 기록 읽기·쓰기 ──

/** results/I<n>.jsonl을 읽는다. { 1: [줄...], 2: [...] } */
export function readResults(dir = resultsDir) {
  const results = {};
  if (!existsSync(dir)) return results;
  for (const name of readdirSync(dir).sort()) {
    const m = /^I(\d+)\.jsonl$/.exec(name);
    if (m === null) continue;
    const text = readFileSync(`${dir}${name}`, 'utf8');
    results[Number(m[1])] = text
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line));
  }
  return results;
}

function appendLines(iteration, lines) {
  mkdirSync(resultsDir, { recursive: true });
  const text = lines.map((line) => `${JSON.stringify(line, RECORD_KEYS)}\n`).join('');
  appendFileSync(`${resultsDir}I${iteration}.jsonl`, text);
}

const readRepo = (path) => readFileSync(`${REPO_DIR}${path}`, 'utf8');

/**
 * 끝난 실행 하나를 기록한다. 다음에 띄울 칸(nextLaunch)과 같은 칸이어야 한다.
 * 답과 프롬프트는 경로 규칙대로 STATE_DIR에서 읽는다. `tokens`는 차수마다 알린 토큰(모르면 null).
 */
export function recordRun(opts) {
  const plan = loadPlan();
  const results = readResults();
  const next = nextLaunch(results, plan, opts.iteration);
  const { iteration, sample, caseId, arm, model } = opts;
  const asked = JSON.stringify({ iteration, sample, caseId, arm, model });
  if (next.done || JSON.stringify(next.cell) !== asked) {
    throw new Error(`다음 칸이 아니다: ${asked} (--next로 다음 칸을 본다)`);
  }
  const cell = { ...opts, retry: next.retry };
  const caseDef = loadCase(opts.caseId);
  const replyPaths = opts.tokens.map((_, k) => replyPath(cell, k));
  const replies = replyPaths.map(readRepo);
  const prompts = opts.tokens.map((_, k) => readRepo(promptPath(cell, k)));
  const grades = opts.toolUses === 0 ? replies.map((r) => gradeReply(caseDef, r)) : [];
  const line = buildRecord(results, plan, {
    iteration: opts.iteration,
    sample: opts.sample,
    caseId: opts.caseId,
    arm: opts.arm,
    model: opts.model,
    toolUses: opts.toolUses,
    tokens: opts.tokens,
    estimates: replies.map((r, k) => estimateTokens(prompts[k], r)),
    grades,
    replyPaths,
  });
  appendLines(opts.iteration, [line]);
  return line;
}

// ── 자기 시험(채점기 검증, AC-CLI-022 (2)) ──

/** 과제 15개: 정답은 통과, 깨진 입력은 단정 하나 이상 실패 */
function selfTestCases(failures) {
  const ids = caseIds();
  if (ids.length !== 15) failures.push(`과제 수 ${ids.length} (15여야 함)`);
  for (const id of ids) {
    const c = loadCase(id);
    if (c.id !== id) failures.push(`${id}: case.json id ${c.id}`);
    if (c.kind !== 'repair' && c.kind !== 'edit') failures.push(`${id}: kind ${c.kind}`);
    const fixed = gradeFile(c, c.fixed);
    if (!fixed.ok) {
      const bad = fixed.assertions.filter((a) => !a.ok).map((a) => a.label);
      failures.push(`${id}: 정답 파일 실패 (종료 코드 ${fixed.exitCode}, 거짓 ${bad.join(' ')})`);
    }
    const input = gradeFile(c, c.input);
    if (input.assertions.every((a) => a.ok)) failures.push(`${id}: 입력이 모든 단정을 통과함`);
  }
}

/** 채점기 시범: 정답·깨진 파일을 가짜 답으로 채점 */
function selfTestReplies(failures) {
  const c = loadCase('B01');
  const wrap = (text) => `Here is the file.\n\n\`\`\`erd\n${text}\`\`\`\n`;
  if (!gradeReply(c, wrap(c.fixed)).ok) failures.push('시범: 정답 답이 성공이 아님');
  const broken = gradeReply(c, wrap(c.input));
  if (broken.ok || broken.silentLoss)
    failures.push('시범: 깨진 답이 실패(조용한 손실 아님)가 아님');
  const dropped = c.fixed.replace(/^ {2}index .*\n/m, '');
  const loss = gradeReply(c, wrap(dropped));
  if (loss.ok || !loss.silentLoss) failures.push('시범: 인덱스를 지운 답이 조용한 손실이 아님');
  const none = gradeReply(c, 'no code block');
  if (none.ok || none.hasBlock || none.silentLoss) failures.push('시범: 블록 없는 답');
  const two = `\`\`\`erd\nerd 1\n\`\`\`\n\`\`\`erd\nerd 2\n\`\`\`\n`;
  if (extractErd(two) !== 'erd 1\n') failures.push('꺼내기: 첫 블록이 아님');
  if (extractErd('```\nerd 1\n```\n') !== null) failures.push('꺼내기: erd가 아닌 블록을 꺼냄');
}

/** 프롬프트: 결정적이고, 두 팔은 검사기 출력 칸만 다르다 */
async function selfTestPrompts(failures) {
  const { roundZeroPrompt, nextRoundPrompt } = await import('./prompts.mjs');
  const repair = loadCase('B01');
  const edit = loadCase('P1');
  const a = roundZeroPrompt(repair, 'baseline');
  const b = roundZeroPrompt(repair, 'treatment');
  if (a !== roundZeroPrompt(repair, 'baseline')) failures.push('프롬프트: 같은 입력에 다른 글');
  const strip = (text) => text.replace(/Checker output:\n```\n[\s\S]*?\n```\n/, '');
  if (!a.includes('Checker output:') || strip(a) !== strip(b) || a === b) {
    failures.push('프롬프트: 두 팔이 검사기 출력 칸만 달라야 함');
  }
  if (!b.includes('error ERD20')) failures.push('프롬프트: 처리 쪽에 erd check 글 출력이 없음');
  if (!a.includes('"errors"') || !a.includes('"findings"')) {
    failures.push('프롬프트: 기준 쪽에 errors·findings JSON이 없음');
  }
  const e0 = roundZeroPrompt(edit, 'treatment');
  if (e0.includes('Checker output:') || e0 !== roundZeroPrompt(edit, 'baseline')) {
    failures.push('프롬프트: 편집 차수 0은 되먹임이 없어야 함');
  }
  const reply = `\`\`\`erd\n${repair.fixed}\`\`\`\n`;
  const r1 = nextRoundPrompt(repair, 'treatment', [reply]);
  if (!r1.includes(repair.fixed) || !r1.includes('schema.erd: ok')) {
    failures.push('프롬프트: 차수 1은 직전 답 파일과 그 검사기 출력이어야 함');
  }
  const r1none = nextRoundPrompt(repair, 'treatment', ['no block']);
  if (!r1none.includes(repair.input) || !r1none.includes('no erd code block')) {
    failures.push('프롬프트: 블록 없는 답 다음 차수는 직전 파일을 다시 보여야 함');
  }
  if (/\/Users\/|\d{4}-\d{2}-\d{2}T/.test(a + b + e0 + r1)) {
    failures.push('프롬프트: 절대 경로나 시각이 들어감');
  }
}

/** 가짜 기록으로 셈 규칙을 확인: 기준 쪽 모두 실패, 처리 쪽 모두 성공(차이 100%p → 표본 2 없음) */
function syntheticI1(plan) {
  const results = { 1: [] };
  const tokens = (n) => 1000 + (n % 7) * 100;
  for (;;) {
    const next = nextLaunch(results, plan, 1);
    if (next.done) break;
    const { cell } = next;
    const kind = plan.kinds[cell.caseId];
    const extraRetry = cell.caseId === 'B02' && cell.model === 'sonnet' && cell.arm === 'treatment';
    const discard = cell.caseId === 'B03' && cell.model === 'opus' && cell.arm === 'baseline';
    const usesTool = (extraRetry && !next.retry) || discard;
    const success = cell.arm === 'treatment';
    const count = usesTool ? 1 : success ? 1 : MAX_REPLIES[kind];
    const grades = Array.from({ length: count }, (_, k) => ({
      ok: success && k === count - 1,
      silentLoss: false,
    }));
    const line = buildRecord(results, plan, {
      ...cell,
      toolUses: usesTool ? 2 : 0,
      tokens: grades.map((_, k) => (k === 1 ? null : tokens(next.launchSeq))),
      estimates: grades.map(() => 500),
      grades: usesTool ? [] : grades,
      replyPaths: grades.map((_, k) => replyPath({ ...cell, retry: next.retry }, k)),
    });
    results[1].push(line);
  }
  return results;
}

/** 토큰을 알리지 않은 차수의 대체 값(design.md §8.4, plan-audit 7회차 F2) */
function selfTestFallback(plan, cell, failures) {
  const run = (results, tokens, estimates) =>
    buildRecord(results, plan, {
      ...cell,
      toolUses: 2,
      tokens,
      estimates,
      grades: [],
      replyPaths: tokens.map((_, k) => replyPath({ ...cell, retry: false }, k)),
    });
  const expect = (label, line, budget) => {
    if (line.tokens !== null || line.budgetTokens !== budget) {
      failures.push(
        `기록: 대체 값 ${label} budgetTokens ${line.budgetTokens} (${budget}이어야 함)`,
      );
    }
  };
  // 알려진 값이 없으면 120,000
  expect('알려진 값 없음', run({}, [null], [500]), 120_000);
  // 이 실행에서 알린 차수 값, 추정이 더 크면 추정
  expect('이 실행의 값', run({}, [2000, null], [500, 500]), 4000);
  expect('추정이 더 큼', run({}, [2000, null], [500, 9000]), 11_000);
  // 앞서 띄운 줄의 차수 평균: 60,001 ÷ 2 올림 = 30,001
  const known = run({}, [30_001, 30_000], [1, 1]);
  expect('앞선 줄의 값', run({ 1: [known] }, [null], [500]), 30_001);
  // tokens가 null인 앞선 줄은 알려진 값이 아니다(budgetTokens를 쓰지 않음)
  const unknown = run({}, [null, 50], [1, 1]);
  expect('앞선 줄이 null', run({ 1: [unknown] }, [null], [500]), 120_000);
}

function selfTestRecords(failures) {
  const plan = loadPlan();
  const first = nextLaunch({}, plan, 1);
  const want = { iteration: 1, sample: 1, caseId: 'B01', arm: 'baseline', model: 'haiku' };
  if (
    first.done ||
    JSON.stringify(first.cell) !== JSON.stringify(want) ||
    first.launchSeq !== 1 ||
    first.reservation !== 20000 ||
    first.iterBefore !== 0 ||
    !first.allowed
  ) {
    failures.push(`기록: 첫 띄우기 ${JSON.stringify(first)}`);
  }
  const results = syntheticI1(plan);
  const lines = results[1];
  if (lines.length !== 92) failures.push(`기록: 가짜 I1 줄 수 ${lines.length} (90칸 + retried 2)`);
  // 첫 줄은 [1100, null, 1100]: 알리지 않은 차수는 max(추정 500, 이 실행의 1100) = 1100
  if (lines[0].tokens !== null || lines[0].budgetTokens !== 3300) {
    failures.push(`기록: 첫 줄 budgetTokens ${lines[0].budgetTokens} (3300이어야 함)`);
  }
  selfTestFallback(plan, want, failures);
  const bad = checkRecords(results, plan);
  if (bad.length > 0)
    failures.push(`기록: 맞는 가짜 기록이 검사에 걸림: ${bad.slice(0, 3).join(' / ')}`);
  for (const line of lines) {
    if (JSON.stringify(Object.keys(line)) !== JSON.stringify(RECORD_KEYS)) {
      failures.push('기록: 키 순서가 AC-CLI-023과 다름');
      break;
    }
  }
  const doc = [
    '## 실행 조건\n',
    tablesMarkdown(results, plan),
    '## 힌트 반복\n',
    '| 반복 | 바뀐 코드 | 이유 |\n| --- | --- | --- |\n',
    '## D4 결론\n',
    '| 구문 | 쓴 모델·실행 수 | 처리 쪽에서 고친 비율 | 권고 |\n| --- | --- | --- | --- |\n',
  ].join('\n');
  const docBad = checkResultsMd(doc, results, plan);
  if (docBad.length > 0) failures.push(`기록: 다시 셈한 표가 RESULTS.md 검사에 걸림: ${docBad[0]}`);
  if (!doc.includes('15/15 (100%)')) failures.push('기록: 처리 쪽 성공률 15/15 (100%)가 표에 없음');
  if (checkResultsMd(doc.replace('15/15 (100%)', '14/15 (93%)'), results, plan).length === 0) {
    failures.push('기록: 숫자를 바꾼 표가 검사에 걸리지 않음');
  }
  if (checkResultsMd(doc.replace('## D4 결론', '## 결론'), results, plan).length === 0) {
    failures.push('기록: D4 결론 절이 없는데 검사에 걸리지 않음');
  }
  // 깨뜨린 기록마다 검사가 걸려야 한다
  const mutate = (label, fn) => {
    const copy = { 1: lines.map((l) => ({ ...l })) };
    fn(copy[1]);
    if (checkRecords(copy, plan).length === 0)
      failures.push(`기록: 깨뜨린 기록이 통과함 (${label})`);
  };
  const graded = (ls) => ls.find((l) => l.status === 'graded' && l.kind === 'repair');
  mutate('줄 하나 빠짐', (ls) => ls.splice(10, 1));
  mutate('graded인데 도구 사용', (ls) => (graded(ls).toolUses = 1));
  mutate('iterBefore 틀림', (ls) => (ls[5].iterBefore += 1));
  mutate('reservation 틀림', (ls) => (ls[5].reservation = 30000));
  mutate('수리 차수 3', (ls) => (graded(ls).rounds = 3));
  mutate('graded 아닌 줄에 차수', (ls) => (ls.find((l) => l.status === 'retried').rounds = 0));
  mutate('키 빠짐', (ls) => delete ls[0].replyPaths);
  mutate('status 모름', (ls) => (ls[0].status = 'done'));
  mutate('launchSeq 겹침', (ls) => (ls[1].launchSeq = 1));
  mutate('반복 상한 넘음', (ls) => {
    ls[0].budgetTokens = 12_100_000;
    ls[0].tokens = 12_100_000;
  });
  mutate('대체 값이 앞선 줄의 차수 토큰보다 작음', (ls) => {
    ls.at(-1).tokens = null;
    ls.at(-1).budgetTokens = 1;
  });
  mutate('표본 2 줄이 조건 없이 있음', (ls) => ls.push({ ...ls.at(-1), sample: 2 }));
  mutate('discarded 앞에 retried 없음', (ls) => {
    const i = ls.findIndex((l) => l.status === 'retried' && l.case !== 'B02');
    ls.splice(i, 1);
  });
  // 상한에 닿으면 남은 칸은 budget-stopped
  // 3줄 × 3,990,000: 셋째 줄 앞 7,980,000 + 예약 3,990,000 ≤ 12,000,000이라 띄우고,
  // 넷째 줄 앞 11,970,000 + 예약 3,990,000 > 12,000,000이라 막는다(전체 상한 36,000,000엔 안 닿음)
  const tight = {
    1: lines.slice(0, 3).map((l) => ({ ...l, budgetTokens: 3_990_000, tokens: 3_990_000 })),
  };
  for (const [i, l] of tight[1].entries()) {
    l.iterBefore = 3_990_000 * i;
    l.totalBefore = 3_990_000 * i;
    l.reservation = i === 0 ? 20000 : 3_990_000;
  }
  const stopNext = nextLaunch(tight, plan, 1);
  if (stopNext.done || stopNext.allowed || stopNext.reason !== 'iteration') {
    failures.push(`기록: 반복 상한에서 막지 않음 ${JSON.stringify(stopNext)}`);
  } else {
    tight[1].push(...budgetStop(tight, plan, 1));
    const stopped = tight[1].filter((l) => l.status === 'budget-stopped');
    if (stopped.length !== 87 || stopped.some((l) => l.launchSeq !== null || l.tokens !== null)) {
      failures.push(`기록: budget-stopped 줄 ${stopped.length} (87이어야 함)`);
    }
    if (!nextLaunch(tight, plan, 1).done) failures.push('기록: 상한으로 멈춘 반복이 끝나지 않음');
  }
}

/** 실패한 항목의 설명 목록을 돌려준다. 빈 배열이면 통과 */
export async function selfTest() {
  const failures = [];
  const sections = [selfTestCases, selfTestReplies, selfTestPrompts, selfTestRecords];
  for (const section of sections) {
    try {
      await section(failures);
    } catch (error) {
      failures.push(`${section.name}: ${error.message}`);
    }
  }
  return failures;
}

// ── 명령 ──

const USAGE = `usage:
  node eval/grade.mjs --self-test
  node eval/grade.mjs --case <id> --reply <file>
  node eval/grade.mjs --next --iteration <n>
  node eval/grade.mjs --record --iteration <n> --sample <1|2> --case <id> --arm <baseline|treatment>
                      --model <haiku|sonnet|opus> --tool-uses <k> --tokens <t0,t1,...|null,...>
  node eval/grade.mjs --stop --iteration <n>
  node eval/grade.mjs --tables
  node eval/grade.mjs --check-results`;

const OPTIONS = {
  'self-test': { type: 'boolean' },
  case: { type: 'string' },
  reply: { type: 'string' },
  next: { type: 'boolean' },
  record: { type: 'boolean' },
  stop: { type: 'boolean' },
  tables: { type: 'boolean' },
  'check-results': { type: 'boolean' },
  iteration: { type: 'string' },
  sample: { type: 'string' },
  arm: { type: 'string' },
  model: { type: 'string' },
  'tool-uses': { type: 'string' },
  tokens: { type: 'string' },
};

const int = (value, name) => {
  if (value === undefined || !/^\d+$/.test(value)) throw new Error(`--${name}에 정수가 필요하다`);
  return Number(value);
};

async function main(argv) {
  const { values: v } = parseArgs({ args: argv, options: OPTIONS, strict: true });
  if (v['self-test']) {
    const failures = await selfTest();
    for (const f of failures) console.log(`FAIL ${f}`);
    console.log(failures.length === 0 ? 'self-test: PASS' : `self-test: FAIL (${failures.length})`);
    return failures.length === 0 ? 0 : 1;
  }
  if (v['check-results']) {
    const plan = loadPlan();
    const results = readResults();
    const md = existsSync(RESULTS_MD) ? readFileSync(RESULTS_MD, 'utf8') : '';
    const failures = [...checkRecords(results, plan), ...checkResultsMd(md, results, plan)];
    for (const f of failures) console.log(`FAIL ${f}`);
    console.log(
      failures.length === 0 ? 'check-results: PASS' : `check-results: FAIL (${failures.length})`,
    );
    return failures.length === 0 ? 0 : 1;
  }
  if (v.tables) {
    process.stdout.write(tablesMarkdown(readResults(), loadPlan()));
    return 0;
  }
  if (v.next) {
    const iteration = int(v.iteration, 'iteration');
    const next = nextLaunch(readResults(), loadPlan(), iteration);
    const out = next.done
      ? next
      : {
          ...next,
          replyPath: replyPath({ ...next.cell, retry: next.retry }, 0),
          promptPath: promptPath({ ...next.cell, retry: next.retry }, 0),
        };
    console.log(JSON.stringify(out, null, 2));
    return 0;
  }
  if (v.stop) {
    const iteration = int(v.iteration, 'iteration');
    const lines = budgetStop(readResults(), loadPlan(), iteration);
    appendLines(iteration, lines);
    console.log(`budget-stopped ${lines.length}줄을 I${iteration}.jsonl에 더했다`);
    return 0;
  }
  if (v.record) {
    const tokens = (v.tokens ?? '').split(',').map((t) => (t === 'null' ? null : int(t, 'tokens')));
    const line = recordRun({
      iteration: int(v.iteration, 'iteration'),
      sample: int(v.sample, 'sample'),
      caseId: v.case,
      arm: v.arm,
      model: v.model,
      toolUses: int(v['tool-uses'], 'tool-uses'),
      tokens,
    });
    console.log(JSON.stringify(line, RECORD_KEYS));
    return 0;
  }
  if (v.case !== undefined && v.reply !== undefined) {
    const result = gradeReply(loadCase(v.case), readFileSync(v.reply, 'utf8'));
    console.log(JSON.stringify(result, null, 2));
    return 0;
  }
  console.error(USAGE);
  return 3;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`grade.mjs: ${error.message}`);
      process.exitCode = 3;
    },
  );
}

export { MODELS };
