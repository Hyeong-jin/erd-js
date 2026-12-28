# @erd-js/plugin-domain

erd-js 도메인 플러그인입니다(코어 SPEC-PLUGIN-001, 화면 SPEC-PLUGIN-002). 화면 없는 코어 부분 `core.mjs`와 도메인 화면 `web.mjs`가 있습니다. 아직 npm에 게시하지 않았습니다(`private`).

빌드(`pnpm --filter @erd-js/plugin-domain build`)하면 `dist/`에 세 파일이 생깁니다.

- `erd-plugin.json`: 선언 파일. id `@erd-js/plugin-domain`, `api` `^0.1.0`, 부분 `core`·`web`, 자리 `data`·`checks`·`ddl`·`clipboard`·`inspector`·`panel`·`dialog`·`command`·`decoration`·`theme`
- `core.mjs`: 다른 모듈을 import하지 않는 부분 파일(gzip 2,330 B)
- `web.mjs`: 도메인 화면. 역시 아무것도 import하지 않고(gzip 3,286 B), 도메인 연산은 같은 플러그인 core의 공개 기능(`context.exports`)으로만 부릅니다

하는 일:

- **도메인 사본**: 도메인(이름, 물리 이름, 논리 타입, 길이·정밀도·스케일, 값 목록)을 문서 데이터(`@meta`의 `plugins` 아래)에 두고, 컬럼을 도메인에 잇습니다(`@ext`의 `plugins` 아래). 도메인 ID는 `d-` + 16자리 16진수입니다.
- **점검**: `@erd-js/plugin-domain:type-mismatch`(컬럼 타입이 도메인과 다름), `:missing-domain`(없는 도메인을 가리킴), `:name-conflict`(같은 이름·다른 ID).
- **복사·붙여넣기**: 복사한 테이블의 컬럼이 쓰는 도메인만 함께 싣고, 붙여넣을 때 받는 문서에 같은 ID가 있으면 건너뛰고 없으면 더합니다.
- **ENUM DDL**: 값 목록이 있는 도메인을 PostgreSQL은 `CREATE TYPE … AS ENUM`, MySQL은 컬럼 타입 `ENUM(…)`, Oracle·SQLite·SQL Server는 `CHECK (… IN (…))`으로 씁니다(`@erd-js/ddl/extend` 필요).

화면(`web.mjs`, 런타임을 `web: true`로 만들었을 때만 실림):

- **도메인 패널**: 속성 패널 구역 안 패널 모음에 도메인 목록과 만들기·고치기·지우기가 있습니다. 그 도메인에 이은 컬럼이 있으면 지우기 전에 확인 대화상자를 띄우고, 없으면 바로 지웁니다.
- **컬럼 섹션 "도메인"**: 컬럼을 고르면 속성 패널에 도메인 고르기 칸이 붙고, 고르면 컬럼 타입을 도메인 값으로 맞춘 뒤 "도메인 price을 컬럼 1개에 적용" 같은 토스트를 띄웁니다. "없음"은 연결을 끊습니다.
- **타입 불일치 장식**: 도메인과 타입이 다른 컬럼 줄에 배지를 달고, 툴팁과 선택 설명에 "도메인 amount과 타입이 다름" 같은 글을 붙입니다.
- **명령 "도메인 편집"**: 툴바의 "플러그인" 단추 목록에 들어가며, 누르면 도메인 패널로 갑니다.

런타임에 싣는 법은 저장소 루트 `README.md`의 "플러그인" 절에 있고, 쇼케이스 `/plugins` 페이지에서 실제로 돌려 볼 수 있습니다.
