// `.txt` 가져오기는 파일 글 전체를 문자열로 준다(빌드: esbuild text 로더, 시험: vitest.config.ts의 load 플러그인).
declare module '*.txt' {
  const text: string;
  export default text;
}
