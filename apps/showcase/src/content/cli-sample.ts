// 파일 검사 페이지의 명령과 출력 예 (SPEC-SITE-003 REQ-DOC-015, design.md §6 "글을 두는 자리"·§8.2).
// 데모가 없는 조각이라 페이지 파일이 아니라 여기에 둔다. CLI는 Node 명령이라 브라우저에서 돌리지 않고 글만 보인다.

// @MX:NOTE: [AUTO] 출력 글(CLI_OUTPUT, CLI_JSON_OUTPUT)과 종료 코드는 손으로 지은 글이 아니다. 시험(test/cli-sample.test.ts)이
// CLI 소스의 run(argv, io)를 대역 io로 불러 같은 입력의 표준 출력을 다시 만들어 한 글자까지 비교한다(AC-DOC-015 (1)).
// 입력을 고치거나 CLI 출력이 바뀌면 시험이 실패하므로, 그때 `node packages/cli/dist/cli.js check schema.erd`의 출력으로 바꾼다.
// 이 모듈은 CLI 코드를 가져오지 않는다(브라우저 번들에 CLI가 들어가지 않음, AC-DOC-015 (4)).
// @MX:SPEC: SPEC-SITE-003

/** 예제 파일 이름. 설치 명령(content/install-commands.ts)의 파일 이름과 같다 */
export const CLI_FILE = 'schema.erd';

/** 출력 예 조각의 제목줄: 그 출력을 낸 명령 */
export const CLI_COMMAND = `erd check ${CLI_FILE}`;
export const CLI_JSON_COMMAND = `erd check --json ${CLI_FILE}`;

/** 예제 입력: 7번째 줄의 `increment`는 다른 도구의 낱말이라 .erd에는 없는 속성이다(오류 하나) */
export const CLI_INPUT = `erd 1
table member {
  member_id BIGINT [pk, auto]
  email VARCHAR(255) [nn, unique]
}
table orders {
  order_id BIGINT [pk, increment]
  member_id BIGINT [nn]
}
rel member(member_id) ||--o{ orders(member_id)
`;

/** `erd check schema.erd`의 표준 출력 전체(renderText + 끝 안내 줄) */
export const CLI_OUTPUT = `schema.erd:7:24: error ERD33: unknown attribute "increment"
  >   order_id BIGINT [pk, increment]
  dropped: this column (line 7)
  hint: "increment" is not an attribute here. Allowed: pk, nn, unique, auto, default, precision, scale, note.
  did you mean: auto?
  example:   order_id BIGINT [pk, auto]
schema.erd: 1 error, 0 warnings
syntax reference: npx @erd-js/cli syntax
`;

/** 위 입력의 종료 코드: 오류가 하나 이상이면 2 */
export const CLI_EXIT_CODE = 2;

/** `erd check --json schema.erd`의 표준 출력 전체(JSON 판 1) */
export const CLI_JSON_OUTPUT = String.raw`{
  "version": 1,
  "exitCode": 2,
  "files": [
    {
      "file": "schema.erd",
      "format": "erd",
      "status": "errors",
      "counts": {
        "error": 1,
        "warning": 0
      },
      "diagnostics": [
        {
          "severity": "error",
          "code": "ERD33",
          "source": "syntax",
          "message": "unknown attribute \"increment\"",
          "line": 7,
          "column": 24,
          "path": null,
          "drop": "element",
          "skipped": null,
          "suppressed": null,
          "element": {
            "kind": "column",
            "name": "order_id"
          },
          "details": {
            "key": "increment",
            "allowed": [
              "pk",
              "nn",
              "unique",
              "auto",
              "default",
              "precision",
              "scale",
              "note"
            ]
          },
          "sourceLine": "  order_id BIGINT [pk, increment]",
          "hint": "\"increment\" is not an attribute here. Allowed: pk, nn, unique, auto, default, precision, scale, note.",
          "suggestion": "auto",
          "example": "  order_id BIGINT [pk, auto]",
          "related": null
        }
      ],
      "error": null,
      "contents": {
        "tables": 2,
        "columns": 3,
        "relationships": 1,
        "indexes": 0,
        "groups": 0,
        "subjectAreas": 0,
        "canvasObjects": 0
      }
    }
  ]
}
`;

/** 사용법 조각: erd check의 꼴. `erd `로 시작하는 줄은 시험이 CLI에 그대로 넘겨 사용법 오류가 아님을 본다 */
export const CLI_USAGE = `# Check one file: each problem with its line, then a summary line
erd check schema.erd

# Check several files in one run
erd check schema.erd model.erd.json

# One JSON document instead of text
erd check --json schema.erd

# Read every file as erd, json or yaml, whatever the name ends with
erd check --format yaml model.txt
`;

/** 문법 요약 명령 */
export const CLI_SYNTAX = `# Print the .erd syntax summary for coding agents
erd syntax
`;
