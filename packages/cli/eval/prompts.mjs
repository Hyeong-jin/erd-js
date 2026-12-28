// 평가 프롬프트(SPEC-CLI-001 design.md §8.3). 같은 입력이면 같은 바이트다: 시각·절대 경로·무작위 값을 넣지 않는다.
// 프롬프트 틀은 고정이고 영어다. 형식 설명은 넣지 않는다(DD18). 두 팔은 "Checker output" 칸만 다르다.
// 차수마다 새 에이전트를 띄우므로 프롬프트 하나가 그 차수에 필요한 것을 모두 담는다:
// 의도(또는 편집 과제), 직전 차수에 모델이 낸 파일(차수 0은 과제 입력), 그 파일에 대한 그 팔의 검사기 출력.
// 편집 과제의 차수 0만 되먹임이 없다.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import {
  REPO_DIR,
  baselineFeedback,
  caseIds,
  extractErd,
  loadCase,
  promptPath,
  replyPath,
  roundZeroPromptPath,
  treatmentFeedback,
} from './grade.mjs';
import { ARMS } from './records.mjs';

const readRepo = (relative) => readFileSync(`${REPO_DIR}${relative}`, 'utf8');

/** 그 팔의 검사기 출력 */
export function feedback(arm, text) {
  if (arm === 'baseline') return baselineFeedback(text);
  if (arm === 'treatment') return treatmentFeedback(text);
  throw new Error(`모르는 팔 ${arm}`);
}

const fence = (lang, text) => `\`\`\`${lang}\n${text.endsWith('\n') ? text : `${text}\n`}\`\`\`\n`;

/** 프롬프트 글 하나. `checker`가 null이면 검사기 출력 칸이 없다(편집 과제 차수 0) */
export function buildPrompt(caseDef, file, checker) {
  const goal = caseDef.kind === 'edit' ? 'Task' : 'Intent';
  const verb = caseDef.kind === 'edit' && checker === null ? 'edited' : 'fixed';
  return [
    'There is a `.erd` file.\n',
    `${goal}: ${caseDef.intent}\n`,
    `File:\n${fence('erd', file)}`,
    ...(checker === null ? [] : [`Checker output:\n${fence('', checker)}`]),
    `Reply with the whole ${verb} file in one erd code block only. Do not use tools.\n`,
  ].join('\n');
}

/** 차수 0: 과제 입력과(수리 과제만) 그 입력의 검사기 출력 */
export function roundZeroPrompt(caseDef, arm) {
  const checker = caseDef.kind === 'edit' ? null : feedback(arm, caseDef.input);
  return buildPrompt(caseDef, caseDef.input, checker);
}

/**
 * 차수 k(= replies.length) 프롬프트. 직전 답의 erd 블록과 그 블록의 검사기 출력을 준다.
 * 직전 답에 블록이 없으면 그 전에 보여 준 파일을 다시 보이고, 블록이 없었다는 줄을 검사기 출력 앞에 붙인다.
 */
export function nextRoundPrompt(caseDef, arm, replies) {
  let file = caseDef.input;
  let missing = false;
  for (const reply of replies) {
    const block = extractErd(reply);
    missing = block === null;
    if (block !== null) file = block;
  }
  const note = missing ? 'The previous reply had no erd code block.\n' : '';
  return buildPrompt(caseDef, file, `${note}${feedback(arm, file)}`);
}

// ── 명령 ──

const write = (relative, text) => {
  const path = `${REPO_DIR}${relative}`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return relative;
};

const USAGE = `usage:
  node eval/prompts.mjs --iteration <n>
      차수 0 프롬프트를 모든 과제 × 팔에 쓴다(${roundZeroPromptPath('<n>', '<arm>', '<case>')})
  node eval/prompts.mjs --iteration <n> --model <m> --arm <a> --case <id> --round <k> [--sample 2] [--retry]
      직전 차수 답들(<case>-r0.md … -r<k-1>.md)로 차수 k 프롬프트를 답 옆에 쓴다`;

function main(argv) {
  const { values: v } = parseArgs({
    args: argv,
    strict: true,
    options: {
      iteration: { type: 'string' },
      model: { type: 'string' },
      arm: { type: 'string' },
      case: { type: 'string' },
      round: { type: 'string' },
      sample: { type: 'string' },
      retry: { type: 'boolean' },
    },
  });
  if (v.iteration === undefined || !/^[1-3]$/.test(v.iteration)) {
    console.error(USAGE);
    return 3;
  }
  const iteration = Number(v.iteration);
  if (v.round === undefined) {
    for (const arm of ARMS) {
      for (const id of caseIds()) {
        const path = roundZeroPromptPath(iteration, arm, id);
        write(path, roundZeroPrompt(loadCase(id), arm));
        console.log(path);
      }
    }
    return 0;
  }
  const round = Number(v.round);
  if (!/^[1-3]$/.test(v.round) || !ARMS.includes(v.arm) || v.model === undefined) {
    console.error(USAGE);
    return 3;
  }
  const caseDef = loadCase(v.case);
  const cell = {
    iteration,
    model: v.model,
    arm: v.arm,
    caseId: v.case,
    sample: v.sample === '2' ? 2 : 1,
    retry: v.retry === true,
  };
  const replies = Array.from({ length: round }, (_, k) => readRepo(replyPath(cell, k)));
  console.log(write(promptPath(cell, round), nextRoundPrompt(caseDef, v.arm, replies)));
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(`prompts.mjs: ${error.message}`);
    process.exitCode = 3;
  }
}
