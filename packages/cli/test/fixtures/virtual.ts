// 메모리 표본: 파일로 두면 저장소의 형식 검사(prettier --check .)가 문법 오류로 실패하는 깨진 JSON·YAML.
// 시험은 run(argv, io)의 readFile을 바꿔 이 내용을 같은 이름의 파일처럼 내어 준다(test/helpers.ts).
// 내용은 acceptance.md AC-CLI-011 (2)·(4)의 설명 그대로다.
export const VIRTUAL_FIXTURES: Readonly<Record<string, string>> = {
  /** AC-CLI-011 (2): `{ bad` — JSON 문법 오류, 위치 2(1행 3열) */
  'json-syntax.erd.json': '{ bad\n',
  /** AC-CLI-011 (4): 4행의 들여쓰기 오류(js-yaml: bad indentation of a sequence entry, 4행 4열) */
  'yaml-syntax.erd.yaml': 'version: 1\ntables:\n  - id: a\n   - id: b\n',
};
