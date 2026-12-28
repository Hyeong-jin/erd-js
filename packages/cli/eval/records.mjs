// 평가 기록의 셈 규칙(SPEC-CLI-001 design.md §8.4·§8.5, AC-CLI-023). 파일을 읽지 않는 순수 함수만 둔다.
// 기록 하나 = 띄우기 하나. 칸 = (iteration, sample, case, arm, model)이고 칸마다 마지막 줄이 정확히 하나다.
// `results`는 { 1: [줄...], 2: [...], 3: [...] }, `plan`은 { caseIds, kinds }(grade.mjs loadPlan).
// @MX:ANCHOR: [AUTO] 기록 한 줄의 키와 셈 규칙 — 띄우기 전 예약, launchSeq, 칸의 줄 순서, 표본 2 조건, 다시 셈한 표
// @MX:REASON: AC-CLI-023 판정(grade.mjs --check-results)과 오케스트레이터의 실행 순서(--next·--record·--stop)가 모두 이 규칙을 쓴다.

/** 기록 한 줄의 키(AC-CLI-023 순서) */
export const RECORD_KEYS = [
  'iteration',
  'sample',
  'case',
  'kind',
  'arm',
  'model',
  'status',
  'success',
  'rounds',
  'silentLoss',
  'tokens',
  'budgetTokens',
  'launchSeq',
  'iterBefore',
  'totalBefore',
  'reservation',
  'toolUses',
  'replyPaths',
];
export const MODELS = ['haiku', 'sonnet', 'opus'];
/** 팔: 기준 쪽(loadSchema 원시 출력 JSON)과 처리 쪽(erd check 글 출력) */
export const ARMS = ['baseline', 'treatment'];
const STATUSES = ['graded', 'retried', 'discarded', 'budget-stopped'];
const FINAL = new Set(['graded', 'discarded', 'budget-stopped']);
/** 토큰 상한(사용자 결정 D9, D15에서 올림): 반복마다, 평가 전체. 예약의 바닥값 */
export const ITERATION_CAP = 12_000_000;
export const TOTAL_CAP = 36_000_000;
export const MIN_RESERVATION = 20_000;
/**
 * 토큰을 알리지 않은 차수의 대체 값 하한(design.md §8.4, D15·plan-audit 7회차 F2).
 * 알려진 차수 토큰이 하나도 없을 때 쓴다. 하위 에이전트 띄우기 하나 약 12만(추정)
 */
export const UNREPORTED_ROUND_FLOOR = 120_000;
/** `rounds`의 최댓값(design.md §8.3 표) */
const MAX_ROUND = { repair: 2, edit: 3 };

const armsFor = (iteration) => (iteration === 1 ? ARMS : ['treatment']);
const iterationsOf = (results) =>
  Object.keys(results)
    .map(Number)
    .sort((a, b) => a - b);
const allLines = (results) => iterationsOf(results).flatMap((n) => results[n]);
const isLaunched = (line) => line.status !== 'budget-stopped';
const launchedLines = (results) =>
  allLines(results)
    .filter(isLaunched)
    .sort((a, b) => a.launchSeq - b.launchSeq);
/** 앞서 띄운 줄 하나의 차수 평균 토큰(design.md §8.4): `tokens` ÷ 답 수, 올림. 모르면 null */
const perRoundTokens = (line) =>
  line.tokens === null ? null : Math.ceil(line.tokens / line.replyPaths.length);
const maxOrNull = (values) => {
  const known = values.filter((v) => v !== null);
  return known.length === 0 ? null : Math.max(...known);
};
const sameCell = (line, cell) =>
  line.iteration === cell.iteration &&
  line.sample === cell.sample &&
  line.case === cell.caseId &&
  line.arm === cell.arm &&
  line.model === cell.model;
const cellKey = (line) => `${line.iteration}|${line.sample}|${line.case}|${line.arm}|${line.model}`;
const sum = (values) => values.reduce((a, b) => a + b, 0);

// 칸 순서는 과제가 바깥이다(과제 → 모델 → 팔). 예약 규칙이 반복을 중간에 멈춰도
// 남은 칸이 뒤쪽 과제에 모이고 모델·팔마다 고르게 남아, 모델·팔 비교가 한쪽으로 쏠리지 않는다.
function sampleOneCells(plan, iteration) {
  const cells = [];
  for (const caseId of plan.caseIds) {
    for (const model of MODELS) {
      for (const arm of armsFor(iteration))
        cells.push({ iteration, sample: 1, caseId, arm, model });
    }
  }
  return cells;
}

const sampleTwoCells = (plan, iteration, models) =>
  plan.caseIds.flatMap((caseId) =>
    models.map((model) => ({ iteration, sample: 2, caseId, arm: 'treatment', model })),
  );

/** 칸마다 마지막 줄 */
function finalLines(lines) {
  const map = new Map();
  for (const line of lines) if (FINAL.has(line.status)) map.set(cellKey(line), line);
  return map;
}

/**
 * 성공률 셈(design.md §8.4 "세는 곳"): 마지막 줄이 `graded`인 칸만. 분모가 0이면 null.
 * `sample`이 null이면 표본 1과 2를 합친다.
 */
function gradedFinals(lines, iteration, model, arm, sample) {
  return [...finalLines(lines).values()].filter(
    (l) =>
      l.status === 'graded' &&
      l.iteration === iteration &&
      l.model === model &&
      l.arm === arm &&
      (sample === null || l.sample === sample),
  );
}

function rate(lines, iteration, model, arm, sample) {
  const graded = gradedFinals(lines, iteration, model, arm, sample);
  if (graded.length === 0) return null;
  return { s: graded.filter((l) => l.success === true).length, d: graded.length };
}

/**
 * 표본 2를 도는 모델(design.md §8.4): 그 반복 처리 쪽 표본 1 성공률과 기준 쪽 성공률(I1, 표본 1)의 차이가 20%p 미만.
 * null이 들어간 비교는 참이 아니다. 부동소수점을 피해 정수로 비교한다: |ts/td − bs/bd| < 1/5.
 */
export function sampleTwoModels(results, iteration) {
  return MODELS.filter((model) => {
    const t = rate(results[iteration] ?? [], iteration, model, 'treatment', 1);
    const b = rate(results[1] ?? [], 1, model, 'baseline', 1);
    if (t === null || b === null) return false;
    return 5 * Math.abs(t.s * b.d - b.s * t.d) < t.d * b.d;
  });
}

/** 띄우기 직전의 예약 상태(design.md §8.4) */
function budgetState(results, iteration) {
  const launched = launchedLines(results);
  const iterBefore = sum(
    launched.filter((l) => l.iteration === iteration).map((l) => l.budgetTokens),
  );
  const totalBefore = sum(launched.map((l) => l.budgetTokens));
  const reservation = Math.max(MIN_RESERVATION, ...launched.map((l) => l.budgetTokens));
  const overTotal = totalBefore + reservation > TOTAL_CAP;
  const overIteration = iterBefore + reservation > ITERATION_CAP;
  return {
    launchSeq: launched.length + 1,
    iterBefore,
    totalBefore,
    reservation,
    allowed: !overTotal && !overIteration,
    reason: overTotal ? 'total' : overIteration ? 'iteration' : null,
  };
}

/** 지금 단계(표본 1, 끝나면 표본 2)의 칸 목록과, 반복이 이미 끝났는지 */
function phase(results, plan, iteration) {
  const lines = results[iteration] ?? [];
  const finals = finalLines(lines);
  const one = sampleOneCells(plan, iteration);
  const open = (cells) => cells.filter((c) => !finals.has(cellKey({ ...c, case: c.caseId })));
  const stopped = (cells) =>
    cells.some((c) => finals.get(cellKey({ ...c, case: c.caseId }))?.status === 'budget-stopped');
  if (open(one).length > 0) return { cells: open(one) };
  if (stopped(one)) return { done: 'budget-stopped' };
  const two = sampleTwoCells(plan, iteration, sampleTwoModels(results, iteration));
  if (open(two).length > 0) return { cells: open(two) };
  return { done: stopped(two) ? 'budget-stopped' : 'complete' };
}

/**
 * 다음에 띄울 칸과 예약 판정. 칸 순서: 과제(이름순) → 모델(haiku, sonnet, opus) → 팔(기준, 처리), 표본 1 다음 표본 2.
 * 앞 반복이 끝나지 않았으면 던진다.
 */
export function nextLaunch(results, plan, iteration) {
  if (![1, 2, 3].includes(iteration)) throw new Error(`반복은 1~3이다: ${iteration}`);
  if (iteration > 1 && !nextLaunch(results, plan, iteration - 1).done) {
    throw new Error(`I${iteration - 1}이 끝나지 않았다`);
  }
  const now = phase(results, plan, iteration);
  if (now.done !== undefined) return { done: true, reason: now.done };
  const cell = now.cells[0];
  const retry = (results[iteration] ?? []).some((l) => sameCell(l, cell) && l.status === 'retried');
  return { done: false, cell, retry, ...budgetState(results, iteration) };
}

/**
 * 끝난 실행 하나의 기록 줄. `input` = 칸 + { toolUses, tokens[], estimates[], grades[], replyPaths[] }.
 * tokens·estimates·replyPaths는 차수마다 하나. grades는 도구를 안 쓴 실행만(차수마다 { ok, silentLoss }).
 */
export function buildRecord(results, plan, input) {
  const next = nextLaunch(results, plan, input.iteration);
  const cell = {
    iteration: input.iteration,
    sample: input.sample,
    caseId: input.caseId,
    arm: input.arm,
    model: input.model,
  };
  if (next.done) throw new Error(`I${input.iteration}은 끝났다(${next.reason})`);
  if (JSON.stringify(next.cell) !== JSON.stringify(cell)) {
    throw new Error(`다음 칸은 ${JSON.stringify(next.cell)}이다(받은 칸 ${JSON.stringify(cell)})`);
  }
  if (!next.allowed) throw new Error(`예약 규칙이 띄우기를 막는다(${next.reason}): --stop을 쓴다`);
  const kind = plan.kinds[input.caseId];
  const n = input.tokens.length;
  if (n === 0 || input.estimates.length !== n || input.replyPaths.length !== n) {
    throw new Error('tokens·estimates·replyPaths는 차수마다 하나씩, 하나 이상이어야 한다');
  }
  let status;
  let success = null;
  let rounds = null;
  let silentLoss = null;
  if (input.toolUses === 0) {
    if (input.grades.length !== n)
      throw new Error('도구를 안 쓴 실행은 차수마다 채점 결과가 있어야 한다');
    const first = input.grades.findIndex((g) => g.ok);
    const expected = first >= 0 ? first + 1 : MAX_ROUND[kind] + 1;
    if (n !== expected) throw new Error(`답 수 ${n}: 이 실행은 답 ${expected}개로 끝나야 한다`);
    status = 'graded';
    success = first >= 0;
    rounds = first >= 0 ? first : null;
    silentLoss = input.grades.some((g) => g.silentLoss);
  } else {
    status = next.retry ? 'discarded' : 'retried';
  }
  // 알리지 않은 차수의 대체 값(design.md §8.4): max(글자 수 추정, 알려진 차수 토큰 최댓값 ?? 120,000).
  // 알려진 값 = 이 실행에서 알린 차수 값들 + 앞서 띄운 줄의 차수 평균
  const knownMax = maxOrNull([...input.tokens, ...launchedLines(results).map(perRoundTokens)]);
  const fallback = (k) => Math.max(input.estimates[k], knownMax ?? UNREPORTED_ROUND_FLOOR);
  return {
    iteration: input.iteration,
    sample: input.sample,
    case: input.caseId,
    kind,
    arm: input.arm,
    model: input.model,
    status,
    success,
    rounds,
    silentLoss,
    tokens: input.tokens.every((t) => t !== null) ? sum(input.tokens) : null,
    budgetTokens: sum(input.tokens.map((t, k) => t ?? fallback(k))),
    launchSeq: next.launchSeq,
    iterBefore: next.iterBefore,
    totalBefore: next.totalBefore,
    reservation: next.reservation,
    toolUses: input.toolUses,
    replyPaths: input.replyPaths,
  };
}

/** 예약 규칙이 막았을 때 지금 단계의 남은 칸마다 `budget-stopped` 줄 */
export function budgetStop(results, plan, iteration) {
  const next = nextLaunch(results, plan, iteration);
  if (next.done) throw new Error(`I${iteration}은 이미 끝났다`);
  if (next.allowed) throw new Error('예약 규칙이 막지 않는다: 띄울 수 있다');
  return phase(results, plan, iteration).cells.map((c) => ({
    iteration,
    sample: c.sample,
    case: c.caseId,
    kind: plan.kinds[c.caseId],
    arm: c.arm,
    model: c.model,
    status: 'budget-stopped',
    success: null,
    rounds: null,
    silentLoss: null,
    tokens: null,
    budgetTokens: null,
    launchSeq: null,
    iterBefore: null,
    totalBefore: null,
    reservation: null,
    toolUses: null,
    replyPaths: [],
  }));
}

// ── AC-CLI-023 기록 검사 ──

const isInt = (v, min = 0) => Number.isInteger(v) && v >= min;

function checkLine(line, plan, n, where, out) {
  const keys = Object.keys(line);
  if (keys.length !== RECORD_KEYS.length || RECORD_KEYS.some((k) => !keys.includes(k))) {
    out.push(`${where}: 키가 AC-CLI-023 목록과 다름`);
    return false;
  }
  const bad = (what) => out.push(`${where}: ${what}`);
  if (line.iteration !== n) bad(`iteration ${line.iteration}`);
  if (line.sample !== 1 && line.sample !== 2) bad(`sample ${line.sample}`);
  if (!plan.caseIds.includes(line.case)) bad(`case ${line.case}`);
  else if (line.kind !== plan.kinds[line.case]) bad(`kind ${line.kind}`);
  if (!ARMS.includes(line.arm)) bad(`arm ${line.arm}`);
  if (!MODELS.includes(line.model)) bad(`model ${line.model}`);
  if (!STATUSES.includes(line.status)) {
    bad(`status ${line.status}`);
    return false;
  }
  if (line.status === 'budget-stopped') {
    const nulls = ['success', 'rounds', 'silentLoss', 'tokens', 'budgetTokens', 'launchSeq'];
    nulls.push('iterBefore', 'totalBefore', 'reservation', 'toolUses');
    for (const k of nulls) if (line[k] !== null) bad(`budget-stopped 줄의 ${k}가 null이 아님`);
    if (!Array.isArray(line.replyPaths) || line.replyPaths.length !== 0)
      bad('budget-stopped 줄의 replyPaths');
    return true;
  }
  if (!isInt(line.launchSeq, 1)) bad(`launchSeq ${line.launchSeq}`);
  for (const k of ['iterBefore', 'totalBefore', 'reservation', 'budgetTokens']) {
    if (!isInt(line[k])) bad(`${k} ${line[k]}`);
  }
  if (line.tokens !== null && line.tokens !== line.budgetTokens)
    bad('tokens가 있는데 budgetTokens와 다름');
  if (line.status === 'graded' ? line.toolUses !== 0 : !isInt(line.toolUses, 1)) {
    bad(`${line.status} 줄의 toolUses ${line.toolUses}`);
  }
  if (!Array.isArray(line.replyPaths) || line.replyPaths.length === 0)
    bad('replyPaths가 비어 있음');
  if (line.status === 'graded') {
    if (typeof line.success !== 'boolean' || typeof line.silentLoss !== 'boolean') {
      bad('graded 줄의 success·silentLoss');
    }
    const max = MAX_ROUND[line.kind];
    if (line.rounds !== null && !(isInt(line.rounds) && line.rounds <= max)) {
      bad(`${line.kind} 줄의 rounds ${line.rounds} (0~${max} 또는 null)`);
    }
    if (line.success !== (line.rounds !== null)) bad('success와 rounds가 맞지 않음');
  } else {
    for (const k of ['success', 'rounds', 'silentLoss']) {
      if (line[k] !== null) bad(`${line.status} 줄의 ${k}가 null이 아님`);
    }
  }
  return true;
}

/** AC-CLI-023의 기록 규칙. 어긴 것의 설명 목록(빈 배열이면 통과) */
export function checkRecords(results, plan) {
  const out = [];
  const iterations = iterationsOf(results);
  if (iterations.length < 1 || iterations.length > 3)
    out.push(`I*.jsonl 파일 수 ${iterations.length} (1~3)`);
  if (iterations.some((n, i) => n !== i + 1))
    out.push(`반복 번호가 1부터 이어지지 않음: ${iterations}`);
  if (out.length > 0) return out;

  let shapeOk = true;
  for (const n of iterations) {
    results[n].forEach((line, i) => {
      if (!checkLine(line, plan, n, `I${n}.jsonl ${i + 1}줄`, out)) shapeOk = false;
    });
  }
  if (!shapeOk) return out;

  // 띄우기 하나 = 줄 하나: launchSeq가 1부터 빠짐없이 겹치지 않는다
  const launched = launchedLines(results);
  launched.forEach((line, i) => {
    if (line.launchSeq !== i + 1)
      out.push(`launchSeq가 1..${launched.length}과 다름 (${i + 1}번째: ${line.launchSeq})`);
  });

  // 띄우기 전 예약: 앞선 줄로 다시 셈
  const iterSum = {};
  let total = 0;
  let max = 0;
  // 앞선 줄의 차수 평균 토큰 최댓값. 기록은 차수별 값을 남기지 않으므로 대체 값은 하한만 본다(§8.4)
  let knownBefore = null;
  for (const line of launched) {
    if (line.tokens === null && knownBefore !== null && line.budgetTokens < knownBefore) {
      out.push(
        `launchSeq ${line.launchSeq}: budgetTokens ${line.budgetTokens}가 알리지 않은 차수의 대체 값 하한 ${knownBefore}보다 작음`,
      );
    }
    knownBefore = maxOrNull([knownBefore, perRoundTokens(line)]);
    const where = `launchSeq ${line.launchSeq}`;
    const before = iterSum[line.iteration] ?? 0;
    const reservation = Math.max(MIN_RESERVATION, max);
    if (line.iterBefore !== before)
      out.push(`${where}: iterBefore ${line.iterBefore} (다시 셈 ${before})`);
    if (line.totalBefore !== total)
      out.push(`${where}: totalBefore ${line.totalBefore} (다시 셈 ${total})`);
    if (line.reservation !== reservation) {
      out.push(`${where}: reservation ${line.reservation} (다시 셈 ${reservation})`);
    }
    if (line.iterBefore + line.reservation > ITERATION_CAP)
      out.push(`${where}: 반복 상한을 넘어 띄움`);
    if (line.totalBefore + line.reservation > TOTAL_CAP)
      out.push(`${where}: 전체 상한을 넘어 띄움`);
    iterSum[line.iteration] = before + line.budgetTokens;
    total += line.budgetTokens;
    max = Math.max(max, line.budgetTokens);
  }

  // 칸마다: retried 0~1줄 뒤 마지막 줄 하나, discarded 앞에는 retried
  const groups = new Map();
  for (const line of allLines(results)) {
    const key = cellKey(line);
    groups.set(key, [...(groups.get(key) ?? []), line]);
  }
  for (const [key, lines] of groups) {
    const order = [...lines].sort((a, b) => (a.launchSeq ?? Infinity) - (b.launchSeq ?? Infinity));
    const pattern = order.map((l) => l.status).join(',');
    if (!/^(retried,)?(graded|budget-stopped)$|^retried,discarded$/.test(pattern)) {
      out.push(`칸 ${key}: 줄 순서 ${pattern}`);
    }
  }

  // 표본: 반복마다 표본 1 칸이 모두 있고, 표본 2는 조건이 맞는 모델의 처리 쪽만
  for (const n of iterations) {
    const lines = results[n];
    for (const line of lines) {
      if (!armsFor(n).includes(line.arm))
        out.push(`I${n}: ${line.arm} 줄이 있음(I2·I3은 처리 쪽만)`);
    }
    const expected = new Set(sampleOneCells(plan, n).map((c) => cellKey({ ...c, case: c.caseId })));
    for (const key of expected) if (!groups.has(key)) out.push(`칸 ${key}이 없음`);
    const finals = finalLines(lines);
    const stopped = [...expected].some((k) => finals.get(k)?.status === 'budget-stopped');
    const models = sampleTwoModels(results, n);
    for (const line of lines.filter((l) => l.sample === 2)) {
      if (line.arm !== 'treatment' || !models.includes(line.model) || stopped) {
        out.push(`I${n}: 표본 2 줄 ${line.model}/${line.arm}/${line.case}이 조건 없이 있음`);
      }
    }
    if (!stopped) {
      for (const c of sampleTwoCells(plan, n, models)) {
        const key = cellKey({ ...c, case: c.caseId });
        if (!groups.has(key)) out.push(`칸 ${key}이 없음(표본 2 조건이 맞음)`);
      }
    }
  }
  return out;
}

// ── 다시 셈한 표(RESULTS.md, design.md §8.7) ──

const comma = (v) => String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const pct = (s, d) => `${s}/${d} (${Math.round((100 * s) / d)}%)`;
const ARM_KO = { baseline: '기준', treatment: '처리' };

function rateCell(lines, n, model, arm) {
  const all = rate(lines, n, model, arm, null);
  if (all === null) return '—';
  if (!lines.some((l) => l.sample === 2 && l.model === model && l.arm === arm))
    return pct(all.s, all.d);
  const part = (sample) => {
    const r = rate(lines, n, model, arm, sample);
    return r === null ? '—' : `${r.s}/${r.d}`;
  };
  const p = Math.round((100 * all.s) / all.d);
  return `${all.s}/${all.d} (${p}%; 표본 1 ${part(1)}, 표본 2 ${part(2)})`;
}

function modelArmRow(lines, n, model, arm) {
  const graded = gradedFinals(lines, n, model, arm, null);
  const wins = graded.filter((l) => l.success);
  const launched = lines.filter((l) => isLaunched(l) && l.model === model && l.arm === arm);
  const measured = launched.filter((l) => l.tokens !== null);
  const missing = launched.length - measured.length;
  const tokenSum = comma(sum(measured.map((l) => l.tokens)));
  return [
    model,
    ARM_KO[arm],
    rateCell(lines, n, model, arm),
    graded.length === 0 ? '—' : pct(graded.filter((l) => l.rounds === 0).length, graded.length),
    wins.length === 0 ? '—' : (sum(wins.map((l) => l.rounds)) / wins.length).toFixed(2),
    graded.length === 0 ? '—' : String(graded.filter((l) => l.silentLoss).length),
    launched.length === 0 ? '—' : missing > 0 ? `${tokenSum} (측정 없음 ${missing}줄)` : tokenSum,
  ];
}

function caseCell(lines, n, model, arm, caseId) {
  const finals = finalLines(lines);
  const label = (sample) => {
    const l = finals.get(`${n}|${sample}|${caseId}|${arm}|${model}`);
    if (l === undefined) return '—';
    if (l.status === 'discarded') return '버림';
    if (l.status === 'budget-stopped') return '상한';
    return l.success ? `성공(${l.rounds})` : '실패';
  };
  const hasTwo = lines.some((l) => l.sample === 2 && l.model === model && l.arm === arm);
  return hasTwo ? `${label(1)} · ${label(2)}` : label(1);
}

/** RESULTS.md에 들어갈 표들: { heading, header, rows }. 숫자는 모두 기록에서 다시 셈한다 */
export function renderTables(results, plan) {
  const iterations = iterationsOf(results);
  const launched = launchedLines(results);
  const tables = [];
  tables.push({
    heading: '### 실행 수',
    header: [
      '반복',
      '표본 1 칸',
      '표본 2 모델',
      '띄운 줄',
      'retried 줄',
      'discarded 칸',
      'budget-stopped 칸',
    ],
    rows: iterations.map((n) => {
      const lines = results[n];
      const count = (status) => String(lines.filter((l) => l.status === status).length);
      const twos = MODELS.filter((m) => lines.some((l) => l.sample === 2 && l.model === m));
      return [
        `I${n}`,
        String(new Set(lines.filter((l) => l.sample === 1).map(cellKey)).size),
        twos.length === 0 ? '—' : twos.join(', '),
        String(lines.filter(isLaunched).length),
        count('retried'),
        count('discarded'),
        count('budget-stopped'),
      ];
    }),
  });
  let running = 0;
  tables.push({
    heading: '### 반복마다 토큰',
    header: [
      '반복',
      '측정 토큰 합',
      '측정 없는 줄',
      '상한 셈 토큰 합',
      '반복 상한',
      '전체 누적',
      '전체 상한',
    ],
    rows: iterations.map((n) => {
      const mine = launched.filter((l) => l.iteration === n);
      const budget = sum(mine.map((l) => l.budgetTokens));
      running += budget;
      return [
        `I${n}`,
        comma(sum(mine.filter((l) => l.tokens !== null).map((l) => l.tokens))),
        String(mine.filter((l) => l.tokens === null).length),
        comma(budget),
        comma(ITERATION_CAP),
        comma(running),
        comma(TOTAL_CAP),
      ];
    }),
  });
  tables.push({
    heading: '### 예약을 넘긴 줄',
    header: ['launchSeq', '반복', '표본', '과제', '팔', '모델', 'budgetTokens', 'reservation'],
    rows: launched
      .filter((l) => l.budgetTokens > l.reservation)
      .map((l) => [
        String(l.launchSeq),
        `I${l.iteration}`,
        String(l.sample),
        l.case,
        ARM_KO[l.arm],
        l.model,
        comma(l.budgetTokens),
        comma(l.reservation),
      ]),
  });
  for (const n of iterations) {
    const lines = results[n];
    const columns = MODELS.flatMap((m) => armsFor(n).map((a) => [m, a]));
    tables.push({
      section: `## I${n}`,
      heading: `### 모델 × 팔 (I${n})`,
      header: ['모델', '팔', '성공률', '차수 0 성공률', '평균 고친 차수', '조용한 손실', '토큰'],
      rows: columns.map(([m, a]) => modelArmRow(lines, n, m, a)),
    });
    tables.push({
      heading: `### 과제별 (I${n})`,
      header: ['과제', ...columns.map(([m, a]) => `${m} ${ARM_KO[a]}`)],
      rows: plan.caseIds.map((id) => [
        id,
        ...columns.map(([m, a]) => caseCell(lines, n, m, a, id)),
      ]),
    });
  }
  return tables;
}

const tableText = (header, rows) =>
  [header, header.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');

/** `--tables` 출력: RESULTS.md에 붙여 넣을 마크다운 */
export function tablesMarkdown(results, plan) {
  return renderTables(results, plan)
    .map(
      (t) =>
        `${t.section === undefined ? '' : `${t.section}\n\n`}${t.heading}\n\n${tableText(t.header, t.rows)}\n`,
    )
    .join('\n');
}

/** 마크다운에서 그 제목 아래 첫 표(다음 제목 전까지). 칸은 앞뒤 공백을 지운다. 없으면 null */
function tableAfter(lines, heading) {
  const start = lines.findIndex((l) => l.trim() === heading);
  if (start < 0) return null;
  const rows = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith('#')) break;
    if (line.trim().startsWith('|')) {
      rows.push(
        line
          .trim()
          .replace(/^\||\|$/g, '')
          .split('|')
          .map((c) => c.trim()),
      );
    } else if (rows.length > 0) break;
  }
  if (rows.length === 0) return null;
  return rows.filter((r) => !r.every((c) => /^:?-+:?$/.test(c)));
}

/** RESULTS.md 검사: 필요한 절이 있고, 숫자 표가 기록에서 다시 셈한 값과 같다(D4·힌트 표는 있는지만 본다) */
export function checkResultsMd(md, results, plan) {
  const out = [];
  const lines = md.split('\n');
  for (const heading of ['## 실행 조건', '## 힌트 반복', '## D4 결론']) {
    if (!lines.some((l) => l.trim() === heading)) out.push(`RESULTS.md에 "${heading}" 절이 없음`);
  }
  for (const heading of ['## 힌트 반복', '## D4 결론']) {
    if (lines.some((l) => l.trim() === heading) && tableAfter(lines, heading) === null) {
      out.push(`RESULTS.md "${heading}" 절에 표가 없음`);
    }
  }
  for (const t of renderTables(results, plan)) {
    const found = tableAfter(lines, t.heading);
    if (found === null) {
      out.push(`RESULTS.md에 "${t.heading}" 표가 없음`);
      continue;
    }
    const want = [t.header, ...t.rows];
    if (JSON.stringify(found) !== JSON.stringify(want)) {
      out.push(
        `RESULTS.md "${t.heading}" 표가 기록에서 다시 셈한 값과 다름 (grade.mjs --tables 참고)`,
      );
    }
  }
  return out;
}
