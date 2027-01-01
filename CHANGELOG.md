# 변경 기록

이 프로젝트의 주요 변경 사항을 적습니다. 형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를 따릅니다.

## [Unreleased]

첫 공개 버전 0.1.0을 준비하고 있습니다.

### Added

- `@erd-js/core`: 데이터 모델, `.erd`·JSON·YAML 형식, 자동 배치, WebGL2 엔진 `createErd`, 내장 UI(가장자리에 붙는 배치, 속성·테이블 목록 패널), PNG 저장
- `@erd-js/react`: React 18·19 컴포넌트 `ErdEditor`
- `@erd-js/markdown`: 마크다운의 `erd` 코드 블록을 다이어그램으로 표시
- `@erd-js/ddl`: Oracle, SQL Server, PostgreSQL, MySQL, SQLite의 DDL 가져오기와 내보내기
- `@erd-js/mermaid`: Mermaid `erDiagram` 읽기와 쓰기
- `@erd-js/cli`: `.erd` 파일을 검사하는 `erd check`, 자리를 잡는 `erd layout`
- `@erd-js/ai`: 말로 ERD를 그리고 고치는 명령창
- 플러그인 API와 도메인 플러그인(실험)
- VS Code 확장: ERD 편집기, 마크다운 미리보기
