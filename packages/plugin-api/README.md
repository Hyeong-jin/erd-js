# @erd-js/plugin-api

erd-js 플러그인 작성자용 타입 패키지입니다(SPEC-PLUGIN-001). 런타임 코드는 없고 타입만 있습니다. 아직 npm에 게시하지 않았습니다(`private`, 버전 0.0.0).

담은 타입:

- 선언 파일 `erd-plugin.json`의 모양(`PluginManifest`, 자리 `PluginSlot`, 범위 `PluginScope`, 위반 `PluginViolation`)
- 모듈 모양: 이름 있는 export `contribute(context)`와 `attach(context)`, 기여 `PluginContributions`(점검, DDL 확장, 복사 훅, 데이터 이관, 공개 기능)
- 붙이기 context `EditorPluginContext`(읽기 전용 스키마 스냅숏, 요소 찾기, 감싼 `on`·`execute`, 데이터 읽기·쓰기, 상태 저장소)
- 점검 `PluginCheck`·`Finding`, DDL 확장 `PluginDdlExtension`, 복사 훅 `PluginClipboardHooks`, 이관 `PluginMigrate`

모든 공개 타입과 멤버에 문서 주석이 있고, 각 함수가 던졌을 때 런타임이 어떻게 하는지(`contribute-threw`, `attach-threw`, `handler-threw`, `clipboard-hook-threw`, `migrate-threw`, `check-threw`)도 적었습니다. 런타임은 `@erd-js/core/plugins`이며, 쓰는 법은 저장소 루트 `README.md`의 "플러그인" 절에 있습니다.

API 판은 `0.1.0`입니다. 선언 파일의 `api` 범위(예: `^0.1.0`)가 이 판을 받아야 실립니다.

화면 부분(`web.mjs`, SPEC-PLUGIN-002)의 타입은 아직 이 패키지에 없고 `@erd-js/core/plugins`가 내보냅니다. web `attach(context)`가 받는 `WebPluginContext`는 위 `EditorPluginContext`에 다섯 멤버를 더한 것입니다.

- `ui`(`PluginUi`): `section`(속성 패널 섹션), `panel`(패널 모음 안 패널, `PanelController`를 돌려줌), `dialog`(대화상자, 고른 단추 값을 프로미스로), `toast`, `command`(툴바 "플러그인" 단추 목록 등에 들 명령), `decorate`(선언형 장식), `style`(플러그인 CSS)
- `theme()`: 지금 테마 `'light' | 'dark'`
- `locale`: 런타임 지역(기본 `'ko'`)
- `tokens`: 내장 UI CSS 변수 이름 목록(`--erd-…`)
- `exports`: 같은 플러그인 core의 공개 기능을 얼린 얕은 사본(core가 없거나 실패하면 얼린 `{}`)

선언하지 않은 자리의 `ui` 함수를 부르면 `undeclared-slot`으로 던져 붙이기가 되돌아갑니다. 자리 함수가 던지면 그 플러그인을 그 편집기에서 떼고 `slot-threw`로 `failures()`에 남깁니다. 명령 단축키를 묶지 못하면(수식 키 없음, 엔진 기본 키와 같음, F6·Tab·Esc, 다른 명령이 먼저 가진 키) 떼지 않고 `runtime.warnings()`에 `command-key` 경고 한 줄을 더합니다.
