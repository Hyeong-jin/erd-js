// 문법 요약(SPEC-AGENT-001 REQ-AGT-001·004·007, design.md §2.1·§3.1, D-a). `erd syntax`가 이 글을 그대로 쓴다.
// @MX:NOTE: [AUTO] 요약 원본은 packages/cli/erd-syntax.txt 하나다. CLI 출력·웹 파일(쇼케이스 빌드)·평가 프롬프트가 모두
// 이 파일에서 나온다. 빌드(tsup/esbuild text 로더)가 글을 번들에 문자열로 넣으므로 설치본에는 원본 파일이 없어도 된다.
// 고치면 가드 시험(test/syntax-summary.test.ts)이 실제 문법·파서 목록과 맞는지 본다.
// @MX:SPEC: SPEC-AGENT-001
import SUMMARY from '../erd-syntax.txt';

export { SUMMARY };
