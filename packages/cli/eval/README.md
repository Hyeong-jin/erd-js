# erd check LLM 평가

`erd check` 출력이 코딩 에이전트가 깨진 `.erd` 파일을 고치는 데 얼마나 도움이 되는지 재는 도구다(SPEC-CLI-001 M4, `design.md` §8). 기록(`results/`)과 표(`RESULTS.md`)는 돌릴 때 생기며 이 저장소에는 넣지 않는다.

이 디렉터리는 `test`·`test:coverage`·`test:node` 스크립트, vitest `include`(`test/**/*.test.ts`), `pnpm ci:local`, GitHub 작업 흐름 어디에도 들지 않는다. 모델 실행은 사람이(또는 오케스트레이터가) 따로 돌리고, 여기 있는 스크립트는 모델을 부르지 않는다. 성공률은 기록만 하고 합격 기준으로 쓰지 않는다.

## 구성

| 파일                   | 하는 일                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `cases/<id>/input.erd` | 깨진 파일(수리 과제 B01~B12) 또는 표본(편집 과제 P1~P3)                              |
| `cases/<id>/fixed.erd` | 사람이 쓴 정답. 채점기 자기 시험에 쓴다                                              |
| `cases/<id>/case.json` | `{ id, kind, intent, assertions, source }`. `kind`는 `repair`·`edit`                 |
| `assertions.mjs`       | 단정 함수(부분 스키마에 대한 순수 함수). 단정 하나는 `[이름, ...인자]`               |
| `prompts.mjs`          | 과제·팔·차수마다 프롬프트 글을 만든다(같은 입력이면 같은 바이트)                     |
| `grade.mjs`            | 채점, 기록 한 줄 쓰기, 다음 칸과 예약 판정, 표 다시 셈, 기록 검사, 자기 시험         |
| `records.mjs`          | 기록의 셈 규칙(예약, `launchSeq`, 칸의 줄 순서, 표본 2 조건, 표). 파일을 읽지 않는다 |
| `results/I<n>.jsonl`   | 반복마다 기록(띄우기 하나에 한 줄). M4b에서 생긴다                                   |
| `RESULTS.md`           | 실행 조건, 반복마다 표, 과제별 표, 힌트 반복, D4 결론                                |

원시 답과 프롬프트는 커밋하지 않고 `.local/eval/SPEC-CLI-001/`에 둔다.

## 팔과 차수

- **기준 쪽**(`baseline`): 검사기 출력 = `loadSchema`의 `errors`·`findings`를 그대로 `JSON.stringify`한 한 줄.
- **처리 쪽**(`treatment`): 검사기 출력 = `erd check schema.erd` 글 출력 그대로(`--json` 아님). 파일 이름은 늘 `schema.erd`다.
- 두 팔의 프롬프트는 "Checker output" 칸만 다르다. 프롬프트 틀은 고정이고 영어이며 형식 설명이 없다.
- **차수** = 프롬프트를 주고 답을 받는 한 번. 차수마다 새 에이전트를 띄운다. 되먹임은 실행마다 최대 3번이다.

| 과제 종류 | 차수 0                    | 차수 1~                  | `rounds` 범위 | 최대 답 수 |
| --------- | ------------------------- | ------------------------ | ------------- | ---------- |
| repair    | 깨진 파일 + 의도 + 되먹임 | 직전 답 파일 + 그 되먹임 | 0~2           | 3          |
| edit      | 표본 + 과제(되먹임 없음)  | 직전 답 파일 + 그 되먹임 | 0~3           | 4          |

직전 답에 erd 블록이 없으면 그 전에 보여 준 파일을 다시 보이고, 검사기 출력 앞에 `The previous reply had no erd code block.` 줄을 붙인다.

## 측정값

- **성공**: 어떤 차수 뒤 `erd check`에 오류가 없고(종료 코드 ≤ 1, 경고는 괜찮다) 모든 단정이 참.
- **고친 차수**(`rounds`): 성공한 차수 번호. 실패면 `null`.
- **조용한 데이터 손실**(`silentLoss`): 어떤 차수 뒤 오류는 없는데 단정이 하나라도 거짓(문제 줄을 지워 "고친" 경우 등).
- **토큰**(`tokens`): 에이전트 결과가 알린 토큰의 합. 한 차수라도 알리지 않았으면 `null`이고 추정하지 않는다.
- **상한 셈 토큰**(`budgetTokens`): 알린 토큰, 알리지 않은 차수는 대체 값 max((프롬프트 글자 수 + 답 글자 수) ÷ 4(올림), 알려진 차수 토큰 최댓값, 알려진 값이 없으면 120,000). 알려진 차수 토큰은 이 실행에서 알린 차수 값과, 앞서 띄운 줄 가운데 `tokens`가 있는 줄의 `tokens` ÷ 답 수(올림)다(design.md §8.4).
- 성공률류는 마지막 줄이 `graded`인 칸만 센다. 그런 칸이 0개이면 `null`(표에는 `—`).

## 돌리는 법 (M4b)

먼저 빌드한다: `pnpm --filter @erd-js/core build && pnpm --filter @erd-js/cli build`. 아래 명령은 `packages/cli`에서 돌린다(`pnpm --filter @erd-js/cli eval:grade …`도 같다).

1. 채점기를 확인한다: `node eval/grade.mjs --self-test` (종료 코드 0이어야 한다).
2. 반복의 차수 0 프롬프트를 만든다: `node eval/prompts.mjs --iteration 1`
3. 칸마다 되풀이한다(한 번에 하나씩, 동시에 띄우지 않는다). 칸 순서는 과제(이름순) → 모델(haiku, sonnet, opus) → 팔(기준, 처리)이다. 예약 규칙이 반복을 중간에 멈춰도 남는 칸이 모델·팔마다 고르게 남는다.
   1. `node eval/grade.mjs --next --iteration 1` — 다음 칸, 재시도 여부, `launchSeq`, 예약 판정(`allowed`), 답·프롬프트 경로를 JSON으로 보인다. `done: true`이면 그 반복은 끝났다.
   2. `allowed`가 `false`이면 띄우지 않고 `node eval/grade.mjs --stop --iteration 1`로 남은 칸을 `budget-stopped`로 기록한다. `reason`이 `total`이면 평가를 끝낸다.
   3. 차수 0 프롬프트(`promptPath`)를 그대로 새 에이전트(`model: haiku|sonnet|opus`)에 주고, 답 전문을 `replyPath`에 저장한다. `node eval/grade.mjs --case <id> --reply <답 파일>`로 채점해 성공이면 실행이 끝난다.
   4. 실패이고 답 수가 남았으면 `node eval/prompts.mjs --iteration 1 --model <m> --arm <a> --case <id> --round <k>`(표본 2는 `--sample 2`, 재시도는 `--retry`)로 다음 프롬프트를 만들고 3을 되풀이한다.
   5. 실행이 끝나면 기록한다: `node eval/grade.mjs --record --iteration 1 --sample 1 --case <id> --arm <a> --model <m> --tool-uses <모든 차수의 도구 사용 수 합> --tokens <차수마다 토큰, 모르면 null>`. 도구를 한 번이라도 썼으면 그 실행은 채점하지 않고 `retried`(같은 칸을 한 번 더 띄운다)나 `discarded`로 남는다.
4. 표본 1이 모두 끝나면 `--next`가 표본 2 칸(조건이 맞는 모델의 처리 쪽)을 내준다. 다 끝나면 `done: true`.
5. `node eval/grade.mjs --tables`의 표를 `RESULTS.md`에 옮기고 `node eval/grade.mjs --check-results`로 확인한다. I2·I3은 힌트 문장(`src/hints.ts`)을 고치고 다시 빌드한 뒤 처리 쪽만 돈다(`design.md` §8.6).

경로 규칙(저장소 뿌리 기준): 차수 0 프롬프트 `.local/eval/SPEC-CLI-001/I<n>/prompts/<arm>/<case>-r0.txt`, 답 `.local/eval/SPEC-CLI-001/I<n>/<model>/<arm>/<case>-r<k>.md`, 차수 1~ 프롬프트는 답 옆 `<case>-r<k>.prompt.txt`. 표본 2는 `<case>-s2-…`, 재시도는 `<case>-retry-…`(둘 다면 `-s2-retry`).

시범(채점기 확인)은 환경 변수 `ERD_EVAL_STATE_DIR`·`ERD_EVAL_RESULTS_DIR`(저장소 뿌리 기준)로 진짜 평가와 다른 곳을 쓴다.

## 명령

| 명령                                                                 | 하는 일                                                                                                  |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `grade.mjs --self-test`                                              | 정답 15개가 모든 단정을 통과하고 깨진 입력이 하나 이상 실패하는지, 꺼내기·프롬프트·셈 규칙이 맞는지 본다 |
| `grade.mjs --case <id> --reply <file>`                               | 답 하나를 채점해 JSON으로 보인다                                                                         |
| `grade.mjs --next --iteration <n>`                                   | 다음 칸과 예약 판정                                                                                      |
| `grade.mjs --record …`                                               | 끝난 실행 하나를 `results/I<n>.jsonl`에 한 줄로 더한다(다음 칸이 아니거나 예약이 막으면 거부)            |
| `grade.mjs --stop --iteration <n>`                                   | 예약이 막을 때 남은 칸을 `budget-stopped`로 더한다                                                       |
| `grade.mjs --tables`                                                 | 기록에서 다시 셈한 `RESULTS.md` 표                                                                       |
| `grade.mjs --check-results`                                          | AC-CLI-023: 기록 규칙과 `RESULTS.md` 표가 다시 셈한 값과 같은지                                          |
| `prompts.mjs --iteration <n>`                                        | 차수 0 프롬프트 30개(과제 15 × 팔 2)                                                                     |
| `prompts.mjs --iteration <n> --model … --arm … --case … --round <k>` | 직전 답들로 차수 k 프롬프트                                                                              |
