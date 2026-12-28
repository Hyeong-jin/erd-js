// 선언 파일 `erd-plugin.json` 검사(SPEC-PLUGIN-001 REQ-PLG-001, design.md §2).
// 코드를 실행하지 않고 데이터로만 본다. 첫 위반에서 멈추지 않고 모두 돌려준다. 오류는 던지지 않고 결과 객체로 낸다(S-18).
import { checkApiRange, parseRange, VERSION_CORE } from './range.js';
import { isValidPartName } from './parts.js';

// @MX:NOTE: [AUTO] formats/object-codec.ts의 isPlainObject와 같은 판정을 일부러 따로 둔다. 그것을 import하면 tsup 청크 분할이
// 공유 청크의 내보내기 목록을 바꿔 createErd·/model 번들이 몇 바이트 커진다(M1 계약: 두 행 증가 0, plan.md §D.3)
/** 프로토타입이 `Object.prototype` 또는 `null`인 일반 객체인가(배열·클래스 인스턴스 제외). `src/plugins` 안에서 함께 쓴다 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** 부분 이름(design.md §2.2). 이 SPEC은 `core`만 평가한다 */
export type PluginPartName = 'core' | 'web' | 'host';

/** 자리 이름 닫힌 목록(design.md §2.3) */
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

/** 기여가 도는 곳 */
export type PluginScope = 'editor' | 'headless';

/** 이유 코드 닫힌 목록(design.md §2.5). `ErdErrorCode`와 따로 둔다(D-10) */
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

/** 위반 하나: 필드 경로(`contributes[0].slot` 꼴, 최상위 전체는 빈 글), 이유 코드, 사람이 읽는 영어 문장 */
export interface PluginViolation {
  readonly path: string;
  readonly reason: PluginReasonCode;
  readonly message: string;
}

/** 기여 선언 항목 */
export interface PluginContribution {
  readonly slot: PluginSlot;
  readonly scope: readonly PluginScope[];
}

/** 필요한 다른 플러그인 */
export interface PluginRequirement {
  readonly id: string;
  /** 받는 범위(`api`와 같은 문법) */
  readonly version?: string;
  /** 참이면 없어도 싣는다 */
  readonly optional?: boolean;
}

/** 검사를 통과한 선언 파일(design.md §2.1) */
export interface PluginManifest {
  readonly manifestVersion: 1;
  readonly id: string;
  readonly version: string;
  readonly name?: string;
  readonly api: string;
  readonly parts: Readonly<Partial<Record<PluginPartName, string>>>;
  readonly contributes: readonly PluginContribution[];
  readonly permissions?: {
    readonly files?: readonly string[];
    readonly network?: readonly string[];
    readonly node?: boolean;
  };
  readonly data?: { readonly version: number };
  readonly requires?: readonly PluginRequirement[];
}

/** `validateManifest` 결과. 위반이 하나라도 있으면 `ok: false`이고 그 플러그인은 싣지 않는다 */
export type ManifestCheck =
  | { readonly ok: true; readonly manifest: PluginManifest; readonly violations: readonly [] }
  | {
      readonly ok: false;
      readonly manifest?: undefined;
      readonly violations: readonly PluginViolation[];
    };

const ID = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
const ID_MAX = 214;
const VERSION = new RegExp(`^${VERSION_CORE}(-[0-9A-Za-z-]+(\\.[0-9A-Za-z-]+)*)?$`);
const PARTS: readonly string[] = ['core', 'web', 'host'] satisfies readonly PluginPartName[];
const SLOTS: readonly string[] = [
  'data',
  'checks',
  'ddl',
  'clipboard',
  'inspector',
  'panel',
  'dialog',
  'command',
  'decoration',
  'theme',
  'export',
  'layout',
] satisfies readonly PluginSlot[];
/** 화면 자리(design.md §2.3): 동작은 PLUGIN-002, 선언에 `web` 부분이 있어야 한다 */
const WEB_SLOTS: readonly string[] = [
  'inspector',
  'panel',
  'dialog',
  'command',
  'decoration',
  'theme',
] satisfies readonly PluginSlot[];
const SCOPES: readonly string[] = ['editor', 'headless'] satisfies readonly PluginScope[];
const TOP_FIELDS = [
  'manifestVersion',
  'id',
  'version',
  'name',
  'api',
  'parts',
  'contributes',
  'permissions',
  'data',
  'requires',
];

const isId = (value: unknown): boolean =>
  typeof value === 'string' && value.length <= ID_MAX && ID.test(value);

const isStringArray = (value: unknown): boolean =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');

const isPositiveInteger = (value: unknown): boolean =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1;

// @MX:ANCHOR: [AUTO] 선언 파일 검사의 단일 입구 — 공개 진입점(`@erd-js/core/plugins`), 폴더 싣기(parts.ts), M4 런타임이 모두 부른다
// @MX:REASON: 위반 차례·경로·이유 코드가 AC-PLG-001~003과 작성자 안내의 계약이다. 첫 위반에서 멈추면 REQ-PLG-001이 깨진다
/**
 * 선언 파일을 데이터로 검사한다. 입력은 JSON 글 또는 이미 읽은 값이다. JSON이 아니면 `manifest-json` 하나만 낸다.
 * 위반은 필드 표 차례(manifestVersion → … → requires, 그 뒤 모르는 필드)로 모두 돌려준다
 */
export function validateManifest(input: unknown): ManifestCheck {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = JSON.parse(input) as unknown;
    } catch {
      return fail([{ path: '', reason: 'manifest-json', message: 'manifest is not valid JSON' }]);
    }
  }
  if (!isPlainObject(value)) {
    return fail([
      { path: '', reason: 'manifest-field', message: 'manifest must be a JSON object' },
    ]);
  }
  const violations: PluginViolation[] = [];
  const add = (path: string, reason: PluginReasonCode, message: string): void => {
    violations.push({ path, reason, message });
  };
  const has = (key: string): boolean => Object.hasOwn(value, key);
  const required = (key: string): boolean => {
    if (has(key)) return true;
    add(key, 'manifest-field', `${key} is required`);
    return false;
  };

  if (required('manifestVersion') && value.manifestVersion !== 1) {
    add('manifestVersion', 'manifest-field', 'manifestVersion must be 1');
  }
  if (required('id') && !isId(value.id)) {
    add('id', 'id-invalid', 'id must be an npm package name of at most 214 characters');
  }
  if (required('version') && !(typeof value.version === 'string' && VERSION.test(value.version))) {
    add('version', 'manifest-field', 'version must be X.Y.Z with an optional -tag');
  }
  if (
    has('name') &&
    !(typeof value.name === 'string' && value.name.length >= 1 && value.name.length <= 100)
  ) {
    add('name', 'manifest-field', 'name must be a string of 1 to 100 characters');
  }
  if (required('api')) {
    const reason = typeof value.api === 'string' ? checkApiRange(value.api) : 'api-range-invalid';
    if (reason === 'api-range') add('api', reason, 'api range does not include plugin API 0.1.0');
    if (reason === 'api-range-invalid') {
      add('api', reason, 'api must be written as X.Y.Z, ^X.Y.Z or ~X.Y.Z');
    }
  }
  const parts = required('parts') ? checkParts(value.parts, add) : null;
  const slots = required('contributes') ? checkContributes(value.contributes, add) : [];
  if (parts !== null && !parts.includes('web') && slots.some((s) => WEB_SLOTS.includes(s))) {
    add('parts.web', 'manifest-field', 'screen slots need a web part');
  }
  if (has('permissions')) checkPermissions(value.permissions, add);
  if (has('data')) checkData(value.data, add);
  else if (slots.includes('data') || slots.includes('clipboard')) {
    add('data', 'manifest-field', 'data is required when the data or clipboard slot is declared');
  }
  if (has('requires')) checkRequires(value.requires, add);
  for (const key of Object.keys(value)) {
    if (!TOP_FIELDS.includes(key)) add(key, 'manifest-field', `unknown field ${key}`);
  }

  if (violations.length > 0) return fail(violations);
  return { ok: true, manifest: value as unknown as PluginManifest, violations: [] };
}

type Add = (path: string, reason: PluginReasonCode, message: string) => void;

const fail = (violations: readonly PluginViolation[]): ManifestCheck => ({ ok: false, violations });

/** 선언된 부분 이름 목록(값이 틀려도 키가 아는 이름이면 넣는다). 객체가 아니면 `null` */
function checkParts(parts: unknown, add: Add): string[] | null {
  if (!isPlainObject(parts) || Object.keys(parts).length === 0) {
    add('parts', 'manifest-field', 'parts must declare at least one of core, web, host');
    return null;
  }
  const declared: string[] = [];
  for (const [key, name] of Object.entries(parts)) {
    if (!PARTS.includes(key)) {
      add(`parts.${key}`, 'manifest-field', `unknown part ${key}`);
      continue;
    }
    declared.push(key);
    if (!isValidPartName(name)) {
      add(`parts.${key}`, 'part-name', 'part file must be a relative .mjs path inside the folder');
    }
  }
  return declared;
}

/** 아는 자리 이름 목록(틀린 항목은 빼고) */
function checkContributes(contributes: unknown, add: Add): string[] {
  if (!Array.isArray(contributes)) {
    add('contributes', 'manifest-field', 'contributes must be an array');
    return [];
  }
  const slots: string[] = [];
  contributes.forEach((item: unknown, i) => {
    const at = `contributes[${i}]`;
    if (!isPlainObject(item)) {
      add(at, 'manifest-field', 'contribution must be an object with slot and scope');
      return;
    }
    if (!Object.hasOwn(item, 'slot')) add(`${at}.slot`, 'manifest-field', 'slot is required');
    else if (typeof item.slot === 'string' && SLOTS.includes(item.slot)) slots.push(item.slot);
    else add(`${at}.slot`, 'slot-unknown', `unknown slot ${String(item.slot)}`);
    checkScope(item.scope, `${at}.scope`, add);
    for (const key of Object.keys(item)) {
      if (key !== 'slot' && key !== 'scope')
        add(`${at}.${key}`, 'manifest-field', `unknown field ${key}`);
    }
  });
  return slots;
}

function checkScope(scope: unknown, at: string, add: Add): void {
  if (!Array.isArray(scope) || scope.length === 0 || new Set(scope).size !== scope.length) {
    add(at, 'manifest-field', 'scope must be a non-empty set of editor, headless');
    return;
  }
  scope.forEach((s: unknown, j) => {
    if (typeof s !== 'string' || !SCOPES.includes(s)) {
      add(`${at}[${j}]`, 'manifest-field', `unknown scope ${String(s)}`);
    }
  });
}

function checkPermissions(permissions: unknown, add: Add): void {
  if (!isPlainObject(permissions)) {
    add('permissions', 'manifest-field', 'permissions must be an object');
    return;
  }
  for (const [key, entry] of Object.entries(permissions)) {
    const ok =
      key === 'files' || key === 'network'
        ? isStringArray(entry)
        : key === 'node'
          ? typeof entry === 'boolean'
          : false;
    if (!ok) add(`permissions.${key}`, 'manifest-field', `invalid permission ${key}`);
  }
}

function checkData(data: unknown, add: Add): void {
  if (!isPlainObject(data)) {
    add('data', 'manifest-field', 'data must be an object with version');
    return;
  }
  if (!isPositiveInteger(data.version)) {
    add('data.version', 'manifest-field', 'data.version must be an integer of at least 1');
  }
  for (const key of Object.keys(data)) {
    if (key !== 'version') add(`data.${key}`, 'manifest-field', `unknown field ${key}`);
  }
}

function checkRequires(requires: unknown, add: Add): void {
  if (!Array.isArray(requires)) {
    add('requires', 'manifest-field', 'requires must be an array');
    return;
  }
  requires.forEach((item: unknown, i) => {
    const at = `requires[${i}]`;
    if (!isPlainObject(item)) {
      add(at, 'manifest-field', 'requirement must be an object with id');
      return;
    }
    if (!Object.hasOwn(item, 'id')) add(`${at}.id`, 'manifest-field', 'id is required');
    else if (!isId(item.id)) add(`${at}.id`, 'id-invalid', 'id must be an npm package name');
    if (
      Object.hasOwn(item, 'version') &&
      !(typeof item.version === 'string' && parseRange(item.version) !== null)
    ) {
      add(
        `${at}.version`,
        'api-range-invalid',
        'version must be written as X.Y.Z, ^X.Y.Z or ~X.Y.Z',
      );
    }
    if (Object.hasOwn(item, 'optional') && typeof item.optional !== 'boolean') {
      add(`${at}.optional`, 'manifest-field', 'optional must be a boolean');
    }
    for (const key of Object.keys(item)) {
      if (key !== 'id' && key !== 'version' && key !== 'optional') {
        add(`${at}.${key}`, 'manifest-field', `unknown field ${key}`);
      }
    }
  });
}
