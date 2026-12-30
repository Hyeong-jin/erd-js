# 플러그인 `@erd-js/core/plugins`

점검, DDL, 화면을 더하는 플러그인을 만드는 방법입니다. 실험 기능이라 API가 바뀔 수 있습니다.

## 플러그인 `@erd-js/core/plugins`

플러그인은 선언 파일 `erd-plugin.json`과 부분 파일(다른 모듈을 import하지 않는 `.mjs` 하나)로 이루어집니다. 모듈은 이름 있는 export `contribute`·`attach`를 둡니다. 작성자용 타입은 `@erd-js/plugin-api`에 있습니다. 지금은 웹 페이지에서만 실을 수 있고, VS Code 확장과 CLI에서는 아직 싣지 못합니다.

```ts
import { createErd } from '@erd-js/core';
import { createPluginRuntime } from '@erd-js/core/plugins';
import { createDdlAdapter } from '@erd-js/ddl/extend';
// packages/plugin-domain/dist의 두 파일을 앱 안에 둔 경우(패키지 exports는 아직 없음)
import * as domain from './plugins/domain/core.mjs';
import manifest from './plugins/domain/erd-plugin.json' with { type: 'json' };

// 찾기·검사 → 기여 → 붙이기. 싣지 못한 플러그인은 runtime.rejected에 이유와 함께 남습니다.
const runtime = await createPluginRuntime({ plugins: [{ manifest, module: domain }] });

const editor = createErd(container);
const detach = runtime.attach(editor); // 떼어 낼 때 부릅니다

// headless 점검과 DDL 확장(schema는 loadSchema 등으로 얻은 모델)
const { findings } = runtime.runChecks(schema);
const ddl = createDdlAdapter('postgresql', runtime.ddlOptions()).serialize(schema);
```

- **세 단계와 되돌리기**: 붙이기가 실패하면 붙인 것을 되돌립니다. `contribute`가 던지면 그 플러그인을 아예 싣지 않습니다. `attach`·처리기·복사 훅이 던지면 그 플러그인을 그 편집기에서 떼고 `runtime.failures()`에 남기며, 다음 런타임에 `skip`으로 넘기면 싣지 않습니다.
- **안전 모드**: `createPluginRuntime({ ..., safeMode: true })` 또는 환경 변수 `ERD_JS_SAFE_MODE=1`이면 모듈을 하나도 평가하지 않습니다.
- **context**: `attach(context)`는 DOM과 엔진 내부를 받지 않습니다. 읽기 전용 스키마 스냅숏, id로 요소 찾기, 감싼 `on`·`execute`, 자기 데이터 읽기·쓰기, 상태 저장소만 받습니다.
- **문서 데이터**: 플러그인 데이터는 기존 `@meta`·`@ext` 안 예약 키 `plugins` 아래 플러그인 id별로 들어갑니다. 새 `.erd` 줄 종류는 없습니다. 문서가 쓰는 플러그인이 실리지 않았으면 `missingPlugins`가 경고하고, DDL 내보내기는 `-- erd-js: plugin <id> is not loaded; its DDL is not included` 줄을 씁니다.
- **점검**: `runtime.runChecks(schema)`가 플러그인 점검을 돌립니다. 기본 시간 한도는 500 ms(`checkTimeLimitMs`)이고 끝난 뒤에 판정하므로, 무한 반복이나 긴 동기 작업은 막지 못합니다.
- **도메인 플러그인**(`packages/plugin-domain`): 도메인 사본을 문서에 두고 컬럼을 잇습니다. 점검 코드 `@erd-js/plugin-domain:type-mismatch`·`:missing-domain`·`:name-conflict`, 복사·붙여넣기 때 도메인 함께 나르기, ENUM DDL(PostgreSQL `CREATE TYPE … AS ENUM`, MySQL `ENUM(…)`, 나머지는 `CHECK (… IN (…))`)을 냅니다. 도메인을 고치는 화면은 아직 없습니다.
- **번들**: `@erd-js/core/plugins` gzip 12,109 B(화면 몫 포함), `@erd-js/ddl/extend` 11,818 B, 도메인 `core.mjs` 2,330 B, `web.mjs` 3,286 B입니다.
- **알려진 한계**: 비동기 처리기의 오류는 가두지 못합니다. VS Code 1.74 확장 호스트(Node 16.14)와 VS Code에서 싣기는 시험하지 않았습니다.

### 플러그인 화면

`createPluginRuntime({ ..., web: true })`이면 런타임이 core 붙이기 뒤에 `web.mjs`를 불러와 붙입니다. web 부분의 `attach(context)`는 core context에 `ui`·`theme()`·`locale`·`tokens`·`exports` 다섯을 더 받습니다. `exports`는 같은 플러그인 core의 공개 기능이라, web 부분은 아무것도 import하지 않고 core 연산을 부릅니다. `web`을 주지 않거나 안전 모드이면 web 부분을 하나도 불러오지 않습니다.

```ts
import { createErd } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import { createPluginRuntime } from '@erd-js/core/plugins';
import * as domainCore from './plugins/domain/core.mjs';
import * as domainWeb from './plugins/domain/web.mjs';
import manifest from './plugins/domain/erd-plugin.json' with { type: 'json' };

const runtime = await createPluginRuntime({
  plugins: [{ manifest, module: domainCore, web: domainWeb }],
  web: true,
});
const editor = createErd(container, { ui: erdUi() });
const detach = runtime.attach(editor);
```

- **화면 자리**: `ui.section`은 속성 패널 끝에 섹션을, `ui.panel`은 속성 패널 구역 안 패널 모음에 패널을 붙입니다(F6 구역 수 4는 그대로). `ui.dialog`는 한 번에 하나씩 뜨는 모달 대화상자이고 Esc나 취소로 닫으면 연 단추로 초점이 돌아갑니다. `ui.toast`는 알림 영역에 한 번 읽히는 짧은 글입니다. `ui.command`로 등록한 명령은 툴바 "플러그인" 단추의 목록에 모이고, 단축키를 묶지 못하면 `runtime.warnings()`에 `command-key` 경고를 남깁니다. 선언하지 않은 자리를 부르면 `undeclared-slot`, 자리 함수가 던지면 `slot-threw`로 그 플러그인을 뗍니다.
- **장식**: `ui.decorate`로 테이블·컬럼 줄에 강조 바탕과 배지, 툴팁·선택 설명 끝에 붙는 글을 선언합니다. 그림 코드는 플러그인이 아니라 엔진이 그립니다.
- **점검 패널**: 점검 기여·싣기 실패·안전 모드·폴더에서 실은 플러그인 가운데 하나라도 있으면 패널 모음 맨 앞에 "점검" 패널이 생깁니다. 머리에 상태 줄(실린 수, 폴더에서 실은 플러그인의 "검토 안 됨: id", 실패, 안전 모드), 몸통에 결과 목록이 있고, 결과에서 Enter를 누르면 그 요소를 고릅니다. 모델이 바뀐 뒤 300 ms 쉬면 다시 점검합니다.
- **안전 모드와 빠진 플러그인**: 안전 모드이면 점검 패널에 "안전 모드: 플러그인을 싣지 않았습니다(N개 건너뜀)"가 보입니다. 문서가 쓰는 플러그인이 실리지 않았으면 가져오기·내보내기 메뉴의 형식 목록 앞에 플러그인마다 안내 한 줄이 보입니다.
- **브라우저 폴더 싣기**: `createBlobFolderHost(files)`는 `<input type="file" webkitdirectory>`가 준 파일로 폴더 호스트를 만듭니다. 부분 파일을 Blob URL로 불러오므로 다른 파일을 상대 경로로 import하면 `import-failed`입니다.
- **도메인 화면**: 도메인 플러그인의 `web.mjs`가 도메인 패널, 컬럼 섹션 "도메인", 타입 불일치 장식, 지우기 확인 대화상자, 명령 "도메인 편집"을 더합니다(`packages/plugin-domain/README.md`).
- **쇼케이스**: `/plugins` 페이지가 도메인 플러그인을 코드로 등록해 띄우고, 안전 모드를 켜 보고, 개발자 모드에서 로컬 플러그인 폴더를 실어 볼 수 있게 합니다. 아무것도 저장하지 않습니다.
- **접근성**: 키보드만으로 모든 흐름을 돌 수 있고, 밝은·어두운 테마 모두 axe 위반 0입니다(`packages/core/e2e/plugin-a11y.spec.ts`). VoiceOver 확인표 일곱 항목은 사용자가 손으로 확인했습니다.
- **알려진 한계**: WebKit·Firefox에서는 돌려 보지 않았습니다. 포인터를 테이블 머리 줄에 올렸을 때는 테이블 장식 툴팁이 뜨지 않고, 키보드 초점일 때만 뜹니다.
