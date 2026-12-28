// @erd-js/plugin-api — erd-js 플러그인 작성용 타입(SPEC-PLUGIN-001 REQ-PLG-004, D-3, design.md §2·§3·§7·§8).
// 실행 코드가 없다: 이 파일의 내보내기는 모두 타입이다(빌드 결과물 dist/index.js는 빈 모듈).
// 내보낸 타입과 그 멤버마다 바로 앞에 문서 주석을 둔다(test/doc-comments.test.ts가 지킨다).
// @MX:ANCHOR: [AUTO] 플러그인 작성자 계약 — 선언 파일·모듈 모양·context 타입. core 런타임(@erd-js/core/plugins)과 도메인 플러그인이 이 모양을 따른다
// @MX:REASON: 멤버를 빼거나 뜻을 바꾸면 배포된 플러그인이 깨진다. 바꿀 때는 PLUGIN_API_VERSION 범위(design.md §2.4)와 함께 바꾼다
import type {
  Column,
  Command,
  JsonValue,
  LogicalType,
  Relationship,
  Schema,
  Table,
} from '@erd-js/core/model';

/** 깊은 읽기 전용(배열·객체를 끝까지). 함수는 그대로 둔다. core `plugins/snapshot.ts`와 같은 모양 */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly (infer U)[]
    ? readonly DeepReadonly<U>[]
    : T extends object
      ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
      : T;

/**
 * 스키마 스냅숏(REQ-PLG-011, design.md S-6). 저장소의 지금 스키마 객체이고 타입만 깊은 읽기 전용이다.
 * 같은 판이면 같은 객체, 알린 변경(보기 변경 포함) 뒤에는 다른 객체다. 고치지 말고 `execute`로 바꾼다
 */
export type SchemaSnapshot = DeepReadonly<Schema>;

/** 이 타입이 기술하는 플러그인 API 버전 `0.1.0`. 런타임 `PLUGIN_API_VERSION`과 같다 */
export type PluginApiVersion = '0.1.0';

/** 플러그인 부분 이름. 이 API 판은 `core`만 평가하고 `web`·`host`는 이름과 파일 있음만 확인한다 */
export type PluginPartName = 'core' | 'web' | 'host';

/**
 * 자리 이름 닫힌 목록. `data`·`checks`·`ddl`·`clipboard`는 이 판에서 동작한다.
 * 화면 자리(`inspector`·`panel`·`dialog`·`command`·`decoration`·`theme`)는 이름만 받고 `web` 부분이 있어야 한다.
 * `export`·`layout`은 실험 자리로 이름만 받는다
 */
export type PluginSlot =
  | 'data'
  | 'checks'
  | 'ddl'
  | 'clipboard'
  | 'inspector'
  | 'panel'
  | 'dialog'
  | 'command'
  | 'decoration'
  | 'theme'
  | 'export'
  | 'layout';

/** 기여가 도는 곳: 편집기 안(`editor`), 편집기 없는 호스트(`headless`, CLI·VS Code 확장 호스트 등) */
export type PluginScope = 'editor' | 'headless';

/** 플러그인 실패·거절 이유 코드 닫힌 목록. 런타임은 던지지 않고 이 코드를 담은 결과로 낸다 */
export type PluginReasonCode =
  | 'manifest-json'
  | 'manifest-field'
  | 'id-invalid'
  | 'api-range'
  | 'api-range-invalid'
  | 'part-name'
  | 'part-missing'
  | 'slot-unknown'
  | 'requires-missing'
  | 'duplicate-id'
  | 'safe-mode'
  | 'import-failed'
  | 'contribute-threw'
  | 'undeclared-slot'
  | 'attach-threw'
  | 'handler-threw'
  | 'clipboard-hook-threw'
  | 'slot-threw'
  | 'migrate-threw'
  | 'check-threw'
  | 'check-code'
  | 'check-timeout'
  | 'plugin-execute-in-change'
  | 'data-newer'
  | 'data-target-missing'
  | 'data-engine-key'
  | 'skipped-failed';

/** 선언 파일 검사 위반 하나 */
export interface PluginViolation {
  /** 필드 경로(`contributes[0].slot` 꼴). 선언 파일 전체면 빈 글 */
  readonly path: string;
  /** 이유 코드 */
  readonly reason: PluginReasonCode;
  /** 사람이 읽는 영어 문장 */
  readonly message: string;
}

/** 기여 선언 항목 하나 */
export interface PluginContribution {
  /** 기여하는 자리 */
  readonly slot: PluginSlot;
  /** 그 기여가 도는 곳(빈 목록이 아닌 집합) */
  readonly scope: readonly PluginScope[];
}

/** 필요한 다른 플러그인 하나 */
export interface PluginRequirement {
  /** 그 플러그인의 id */
  readonly id: string;
  /** 받는 버전 범위(`X.Y.Z`, `^X.Y.Z`, `~X.Y.Z`) */
  readonly version?: string;
  /** 참이면 그 플러그인이 없어도 싣는다 */
  readonly optional?: boolean;
}

/** 플러그인이 쓰겠다고 밝히는 권한. 이 판은 기록만 하고 막지 않는다 */
export interface PluginPermissions {
  /** 읽을 파일 경로 패턴 */
  readonly files?: readonly string[];
  /** 접속할 주소 패턴 */
  readonly network?: readonly string[];
  /** Node 내장 모듈을 쓰는가 */
  readonly node?: boolean;
}

/** 선언 파일 `erd-plugin.json`의 모양(design.md §2.1) */
export interface PluginManifest {
  /** 선언 파일 형식 판. 늘 `1` */
  readonly manifestVersion: 1;
  /** npm 패키지 이름 꼴의 id(214자 이하) */
  readonly id: string;
  /** 플러그인 버전 `X.Y.Z`(뒤에 `-태그` 허용) */
  readonly version: string;
  /** 보여 줄 이름(1~100자) */
  readonly name?: string;
  /** 받는 플러그인 API 범위(`X.Y.Z`, `^X.Y.Z`, `~X.Y.Z`). `^0.1.0`이면 0.1.x를 받는다 */
  readonly api: string;
  /** 부분 이름 → 폴더 안 상대 경로의 `.mjs` 파일 */
  readonly parts: Readonly<Partial<Record<PluginPartName, string>>>;
  /** 기여 선언 목록 */
  readonly contributes: readonly PluginContribution[];
  /** 권한 선언 */
  readonly permissions?: PluginPermissions;
  /** 플러그인 데이터 형식 판. `data`·`clipboard` 자리가 있으면 반드시 적는다 */
  readonly data?: { readonly version: number };
  /** 필요한 다른 플러그인 */
  readonly requires?: readonly PluginRequirement[];
}

/** 플러그인 데이터가 붙는 곳. `document`는 `id`가 없다 */
export type DataScope = 'document' | 'table' | 'column' | 'relationship';

/** 플러그인 데이터 읽기 결과. 저장 판이 선언 판보다 새것이면 읽기 전용이다 */
export interface PluginDataRead {
  /** 값(없으면 `undefined`). 옛 판이면 `migrate`를 거친 값이다 */
  readonly value: JsonValue | undefined;
  /** 참이면 저장 판이 더 새것이라 쓰기를 거절한다(`data-newer`) */
  readonly readOnly: boolean;
}

/** 실패·거절 이유. 런타임은 던지지 않고 이 값을 담은 결과를 돌려준다 */
export interface PluginFailureReason {
  /** 이유 코드 */
  readonly code: PluginReasonCode;
  /** 사람이 읽는 영어 문장 */
  readonly message: string;
}

/** 읽기 결과: 성공이면 값과 읽기 전용 표시, 실패면 이유(`data-target-missing`, `migrate-threw`) */
export type PluginDataReadResult =
  | ({ readonly ok: true } & PluginDataRead)
  | { readonly ok: false; readonly reason: PluginFailureReason };

/** 쓰기 명령 만들기 결과: 성공이면 `batch` 하나, 거절이면 이유(`data-engine-key`, `data-target-missing`, `data-newer`) */
export type PluginDataCommandsResult =
  | { readonly ok: true; readonly command: Command }
  | { readonly ok: false; readonly reason: PluginFailureReason };

/** 플러그인 데이터 쓰기 항목 하나(플러그인 id는 자기 것) */
export interface PluginDataWrite {
  /** 쓸 곳 */
  readonly scope: DataScope;
  /** 대상 요소 id(`document`면 없음) */
  readonly id?: string;
  /** 새 값. 없으면 플러그인 키는 그대로 두고 `set`만 보탠다 */
  readonly value?: JsonValue;
  /** 같은 대상의 엔진 필드 묶음(예: `{ dataType: 'VARCHAR' }`). `meta`·`extra`는 넣을 수 없다(`data-engine-key`) */
  readonly set?: Readonly<Record<string, unknown>>;
}

/**
 * 순수 데이터 함수(기여 단계). 여러 쓰기를 한 `batch`로 묶으려면 목록 하나로 `commands`를 한 번 부른다.
 * 여러 번 부른 결과를 이어 붙인 `batch`는 합치기를 거치지 않는다
 */
export interface PluginDataFunctions {
  /** 스키마에서 자기 데이터를 읽는다 */
  readonly read: (schema: SchemaSnapshot, scope: DataScope, id?: string) => PluginDataReadResult;
  /** 쓰기 목록을 엔진 명령 하나(`batch`)로 만든다. 같은 대상의 쓰기는 명령 하나로 합친다 */
  readonly commands: (
    schema: SchemaSnapshot,
    writes: readonly PluginDataWrite[],
  ) => PluginDataCommandsResult;
}

/** 플러그인별 상태 저장소(메모리, 저장되지 않음) */
export interface PluginState {
  /** 값을 읽는다 */
  readonly get: (key: string) => unknown;
  /** 값을 쓴다 */
  readonly set: (key: string, value: unknown) => void;
}

/** 기여 단계 `contribute(context)`가 받는 context(design.md §3.2) */
export interface PluginContext {
  /** 자기 플러그인 id */
  readonly pluginId: string;
  /** 런타임 플러그인 API 버전 */
  readonly apiVersion: PluginApiVersion;
  /** 17개 논리 타입 어휘 */
  readonly logicalTypes: readonly LogicalType[];
  /** 순수 데이터 함수 */
  readonly data: PluginDataFunctions;
  /** 플러그인별 상태 저장소 */
  readonly state: PluginState;
}

/** 점검 결과 하나(design.md §7) */
export interface Finding {
  /** `<플러그인 id>:<이름>` 꼴 코드. 접두어가 틀리면 그 실행 결과 전체를 버린다(`check-code`) */
  readonly code: string;
  /** 심각도 */
  readonly severity: 'error' | 'warning' | 'info';
  /** 걸린 요소 */
  readonly target?: {
    /** 요소 종류 */
    readonly kind: 'table' | 'column' | 'relationship';
    /** 요소 id */
    readonly id: string;
  };
  /** 사람이 읽는 문장 */
  readonly message: string;
  /** 고치기 제안 */
  readonly fix?: {
    /** 버튼 글 */
    readonly label: string;
    /** 실행할 엔진 명령 */
    readonly commands: readonly Command[];
  };
}

/**
 * 점검 함수. 한도 시간(기본 500 ms)을 넘으면 결과를 버린다(`check-timeout`). 던지면 그 실행 결과를 버린다(`check-threw`).
 * The runtime cannot contain a check: the time limit is judged only after the function returns, so an
 * infinite loop or long synchronous work still blocks the host. Keep checks short and synchronous.
 */
export type PluginCheck = (schema: SchemaSnapshot, context: PluginContext) => readonly Finding[];

/** DDL 확장이 받는 context(design.md §8) */
export interface DdlContext {
  /** 대상 데이터베이스 id */
  readonly db: string;
  /** 생성 중인 스키마 */
  readonly schema: Schema;
  /** 그 데이터베이스 규칙으로 식별자를 따옴한다 */
  readonly identifier: (name: string) => string;
  /** 그 데이터베이스 규칙으로 문자열 리터럴을 만든다 */
  readonly stringLiteral: (value: string) => string;
}

/** DDL 문장 하나. 한 확장 안에서 같은 `key`는 한 번만 나간다 */
export interface DdlStatement {
  /** 겹침 막기 키 */
  readonly key: string;
  /** SQL 글 */
  readonly sql: string;
}

/** DDL 생성 확장(`ddl` 자리). 던지면 그 확장 출력 전체를 버리고 경고 줄 하나를 낸다 */
export interface PluginDdlExtension {
  /** 첫 테이블 앞에 둘 문장 */
  readonly before?: (ctx: DdlContext) => readonly DdlStatement[];
  /** 마지막 문장 뒤에 둘 문장 */
  readonly after?: (ctx: DdlContext) => readonly DdlStatement[];
  /** 컬럼 물리 타입 글을 바꾼다. `undefined`면 그대로 */
  readonly columnType?: (ctx: DdlContext, table: Table, column: Column) => string | undefined;
  /** 컬럼 정의 끝에 덧붙일 제약 */
  readonly columnConstraints?: (ctx: DdlContext, table: Table, column: Column) => readonly string[];
}

/**
 * 복사·붙여넣기 훅(`clipboard` 자리). 문서 데이터는 이 훅으로만 따라간다.
 * 훅이 던지면 그 편집기에서 이 플러그인을 떼고 실패 목록에 남긴다(`clipboard-hook-threw`)
 */
export interface PluginClipboardHooks {
  /** 복사할 때 함께 실을 자기 문서 데이터를 고른다 */
  readonly copy?: (schema: SchemaSnapshot, tableIds: readonly string[]) => JsonValue | undefined;
  /** 붙여넣을 때 실린 데이터를 받아 쓰기 목록을 낸다(붙여넣기 전 스키마를 받는다) */
  readonly paste?: (schema: SchemaSnapshot, payload: JsonValue) => readonly PluginDataWrite[];
}

/** 옛 판 데이터를 지금 판으로 바꾼다(읽을 때만, 쓰지 않음). 던지면 그 읽기만 실패한다(`migrate-threw`) */
export type PluginMigrate = (value: JsonValue, fromVersion: number) => JsonValue;

/** `contribute`가 돌려주는 기여. 키마다 선언된 자리가 있어야 한다(`migrate`·`exports`는 `data` 자리에 딸림) */
export interface PluginContributions {
  /** 점검 함수 */
  readonly checks?: PluginCheck;
  /** DDL 확장 */
  readonly ddl?: PluginDdlExtension;
  /** 복사·붙여넣기 훅 */
  readonly clipboard?: PluginClipboardHooks;
  /** 데이터 판 올리기 */
  readonly migrate?: PluginMigrate;
  /** 같은 플러그인의 다른 부분과 호스트가 읽는 공개 기능(다른 플러그인은 못 읽음) */
  readonly exports?: Readonly<Record<string, unknown>>;
}

/** 해제 함수 */
export type Cleanup = () => void;

/** 스키마 요소 조회 결과 */
export type FoundElement =
  | {
      /** 요소 종류 */
      readonly kind: 'table';
      /** 테이블 */
      readonly table: DeepReadonly<Table>;
    }
  | {
      /** 요소 종류 */
      readonly kind: 'column';
      /** 컬럼이 든 테이블 */
      readonly table: DeepReadonly<Table>;
      /** 컬럼 */
      readonly column: DeepReadonly<Column>;
    }
  | {
      /** 요소 종류 */
      readonly kind: 'relationship';
      /** 관계 */
      readonly relationship: DeepReadonly<Relationship>;
    };

/** 붙이기 단계 `attach(context)`가 받는 context(design.md §3.3). DOM·편집기 객체·렌더러는 없다 */
export interface EditorPluginContext {
  /** 자기 플러그인 id */
  readonly pluginId: string;
  /** 런타임 플러그인 API 버전 */
  readonly apiVersion: PluginApiVersion;
  /** 17개 논리 타입 어휘 */
  readonly logicalTypes: readonly LogicalType[];
  /** 플러그인별 상태 저장소 */
  readonly state: PluginState;
  /** 지금 스키마 스냅숏(깊은 읽기 전용) */
  readonly schema: () => SchemaSnapshot;
  /** 테이블·컬럼·관계를 id로 찾는다 */
  readonly find: (id: string) => FoundElement | undefined;
  /**
   * 편집기 알림을 받는다. 돌려받는 해제 함수는 런타임이 떼어 낼 때도 부른다.
   * 처리기가 동기적으로 던지면 런타임이 잡아 이 플러그인을 그 편집기에서 떼고 실패 목록에 남긴다(`handler-threw`).
   * The runtime cannot contain asynchronous errors (a rejected Promise or a throw in a later callback)
   * or long synchronous work: both escape isolation, so keep handlers short and catch your own async errors.
   */
  readonly on: (name: string, handler: (event: unknown) => void) => Cleanup;
  /** 엔진 명령을 실행한다. 변경 처리 중이면 거절한다(`plugin-execute-in-change`) */
  readonly execute: (command: Command) => unknown;
  /** 자기 데이터를 읽고 쓴다 */
  readonly data: {
    /** 읽기(이관·읽기 전용 표시 포함) */
    readonly get: (scope: DataScope, id?: string) => PluginDataReadResult;
    /** 쓰기(합치기 `batch` 하나 실행) */
    readonly set: (scope: DataScope, id: string | undefined, value: JsonValue) => unknown;
  };
}

/** `core.mjs` 모듈 모양(design.md §3.1). 다른 모듈을 import하지 않는 스스로 완결된 ESM 파일 하나다 */
export interface PluginCoreModule {
  /** 기여 단계: 자리별 기여를 돌려준다(돌려주지 않아도 된다). 던지거나 객체가 아닌 값을 돌려주면 그 플러그인은 실리지 않는다(`contribute-threw`) */
  readonly contribute?: (context: PluginContext) => PluginContributions | void; // eslint-disable-line @typescript-eslint/no-invalid-void-type -- design.md §3.1 계약: 아무것도 돌려주지 않는 함수도 받는다
  /** 붙이기 단계: 편집기에 붙고 해제 함수를 돌려줄 수 있다. 던지면 그때까지 붙인 것을 되돌리고 실패 목록에 남긴다(`attach-threw`) */
  readonly attach?: (context: EditorPluginContext) => void | Cleanup | readonly Cleanup[]; // eslint-disable-line @typescript-eslint/no-invalid-void-type -- design.md §3.1 계약: 해제 함수 없이 끝나도 된다
}
