// 플러그인 런타임(SPEC-PLUGIN-001 REQ-PLG-016~020, design.md §3.5·§6·S-16·S-17·S-25).
// 1단계 찾기·검사(선언 파일·범위·부분, 안전 모드, 중복 id, requires, skip) → 2단계 기여(런타임마다 한 번) → 3단계 붙이기(편집기마다).
// 오류는 던지지 않고 결과(rejected·failures)로 낸다(S-18). 플랫폼 중립: 파일 읽기와 모듈 불러오기는 호스트가 준다(REQ-CORE-024).
import { pluginUi } from '../editor/plugin-ui-host.js';
import type { ErdEditor } from '../editor/types.js';
import { LOGICAL_TYPES } from '../model/data-types.js';
import type { JsonValue, Schema } from '../model/types.js';
import {
  attachPlugins,
  type AttachablePlugin,
  type AttachableWeb,
  type PluginState,
} from './attach.js';
import { runPluginChecks, type PluginCheckEntry, type PluginCheckRun } from './checks.js';
import {
  compareIds,
  pluginDataCommands,
  readPluginData,
  type DataScope,
  type PluginClipboardHooks,
  type PluginClipboardWrite,
  type PluginDataCommandsResult,
  type PluginDataReadResult,
  type PluginFailureReason,
} from './data.js';
import { inspectPluginFolder, importPluginCore, type PluginFolderHost } from './loader.js';
import {
  isPlainObject,
  validateManifest,
  type PluginManifest,
  type PluginReasonCode,
  type PluginSlot,
  type PluginViolation,
} from './manifest.js';
import { parseRange, PLUGIN_API_VERSION, rangeIncludes } from './range.js';
import { requireHost } from './context.js';
import { attachChecksPanel } from './checks-panel.js';
import { missingPlugins } from './dependencies.js';
import { attachShortcuts } from './shortcuts.js';
import type { SchemaSnapshot } from './snapshot.js';
import type { WebPluginContext } from './web.js';

/**
 * 런타임에 넘기는 플러그인 하나: 빌드된 로컬 폴더, 또는 코드 등록(선언 객체·글 + 모듈 객체).
 * 코드 등록의 `web`은 web 부분 모듈 객체다(SPEC-PLUGIN-002 §2.1). 폴더는 parts.web을 호스트로 불러온다
 */
export type PluginEntry =
  | { readonly folder: string }
  | { readonly manifest: unknown; readonly module: unknown; readonly web?: unknown };

/** 실패 목록 항목. `skip`으로 다음 런타임에 그대로 넘긴다 */
export interface PluginFailure {
  readonly pluginId: string;
  readonly reason: PluginFailureReason;
}

/** 런타임 옵션(design.md §3.5) */
export interface PluginRuntimeOptions {
  readonly plugins: readonly PluginEntry[];
  /** 폴더 싣기 호스트. 폴더 항목이 있으면 필요하다 */
  readonly host?: PluginFolderHost | undefined;
  /** 참이면 모듈을 하나도 평가하지 않는다. 환경 변수 `ERD_JS_SAFE_MODE=1`도 같다 */
  readonly safeMode?: boolean | undefined;
  /** 앞 런타임의 `failures()`. 든 플러그인은 `skipped-failed`로 싣지 않는다 */
  readonly skip?:
    | readonly { readonly pluginId: string; readonly reason?: PluginFailureReason | undefined }[]
    | undefined;
  /** 점검 시간 한도(ms). 기본 500 */
  readonly checkTimeLimitMs?: number | undefined;
  /** 참이면 web 부분을 런타임마다 한 번 불러와 core 붙이기 뒤에 붙인다(SPEC-PLUGIN-002 §2). 기본 거짓 */
  readonly web?: boolean | undefined;
  /** web context의 지역(BCP 47). 기본 'ko' */
  readonly locale?: string | undefined;
}

/** 런타임 경고 한 줄(SPEC-PLUGIN-002 §6.3). 붙이기를 막지 않는다 */
export interface PluginWarning {
  readonly pluginId: string;
  readonly reason: 'command-key';
  readonly detail: string;
}

/** 실린 플러그인(기여 단계까지 마침) */
export interface LoadedPlugin {
  readonly id: string;
  readonly version: string;
  /** 폴더에서 실었으면 `local`, 코드로 등록했으면 `code` */
  readonly source: 'local' | 'code';
  /** 검토 표시. 이 판은 검토 절차가 없어 늘 false다(로컬 폴더는 해시 없이 싣는다) */
  readonly reviewed: false;
}

/** 싣지 않은 플러그인 하나. 선언 파일을 읽지 못했으면 `pluginId`가 없다 */
export interface RejectedPlugin {
  readonly pluginId: string | undefined;
  readonly source: 'local' | 'code';
  readonly reason: PluginFailureReason;
  /** 선언 파일·부분 검사 위반(그 밖의 이유면 빈 목록) */
  readonly violations: readonly PluginViolation[];
}

/** DDL 확장 하나(모양 검사는 M5 `@erd-js/ddl/extend`가 한다) */
export type PluginDdlExtensionEntry = { readonly pluginId: string } & Readonly<
  Record<string, unknown>
>;

/** 만들어진 런타임 */
export interface PluginRuntime {
  /** 실린 플러그인(id 차례) */
  readonly plugins: readonly LoadedPlugin[];
  /** 싣지 않은 플러그인(검사 단계는 받은 차례, 기여 단계는 id 차례) */
  readonly rejected: readonly RejectedPlugin[];
  /** 편집기에 붙인다. 같은 편집기에 다시 부르면 같은 떼기 함수를 돌려준다 */
  attach(editor: ErdEditor): () => void;
  /** 점검을 돌린다(design.md §7). 실패한 점검은 결과만 버리고 실패 목록에 넣지 않는다 */
  runChecks(schema: SchemaSnapshot): PluginCheckRun;
  /** `createDdlAdapter`에 넘길 값: ddl 기여와 실린 id 전부 */
  ddlOptions(): {
    readonly extensions: readonly PluginDdlExtensionEntry[];
    readonly loadedPluginIds: readonly string[];
  };
  /** 다음 런타임에서 건너뛸 실패 목록(contribute·attach·처리기·복사 훅) */
  failures(): readonly PluginFailure[];
  /** 실린 플러그인의 공개 기능(design.md §3.2). 없으면 undefined */
  exportsOf(id: string): Readonly<Record<string, unknown>> | undefined;
  /** 실린 플러그인(id 차례, `plugins`와 같다). 정보 화면이 읽는다(SPEC-PLUGIN-002 §3) */
  loaded(): readonly LoadedPlugin[];
  /** 붙이기를 막지 않는 경고(덧붙이기만 한다) */
  warnings(): readonly PluginWarning[];
}

/** 기여 키 → 선언 자리(design.md §3.2: migrate·exports는 data 자리에 딸림) */
const CONTRIBUTION_SLOTS: Readonly<Record<string, PluginSlot>> = {
  checks: 'checks',
  ddl: 'ddl',
  clipboard: 'clipboard',
  migrate: 'data',
  exports: 'data',
};

interface Candidate {
  readonly source: 'local' | 'code';
  readonly manifest: PluginManifest;
  /** 코드 등록 모듈, 폴더면 불러오기 전 검사 결과 */
  readonly load: () => Promise<
    { ok: true; module: unknown } | { ok: false; reject: RejectedPlugin }
  >;
  /** web 부분 불러오기(parts.web이 있을 때만). 실패하면 던진다 */
  readonly loadWeb?: (() => Promise<unknown>) | undefined;
}

const reject = (
  pluginId: string | undefined,
  source: 'local' | 'code',
  code: PluginReasonCode,
  message: string,
  violations: readonly PluginViolation[] = [],
): RejectedPlugin => ({ pluginId, source, reason: { code, message }, violations });

const fromViolations = (
  pluginId: string | undefined,
  source: 'local' | 'code',
  violations: readonly PluginViolation[],
): RejectedPlugin => {
  const first = violations[0] as PluginViolation;
  return reject(pluginId, source, first.reason, first.message, violations);
};

/** 안전 모드: 옵션 또는 환경 변수. 모듈 최상위에서 읽지 않는다(REQ-CORE-024) */
function safeModeOn(option: boolean | undefined): boolean {
  if (option === true) return true;
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env;
  return env?.['ERD_JS_SAFE_MODE'] === '1';
}

function createState(): PluginState {
  const values = new Map<string, unknown>();
  return {
    get: (key) => values.get(key),
    set: (key, value) => {
      values.set(key, value);
    },
  };
}

// @MX:ANCHOR: [AUTO] 공개 플러그인 API 경계 — 모든 호스트(편집기·CLI·VS Code 확장 호스트)와 시험이 이 함수로 런타임을 만든다
// @MX:REASON: 세 단계 순서(검사 → 기여 → 붙이기), 안전 모드에서 불러오기 0회, 실패를 던지지 않고 결과로 내기가 REQ-PLG-016~020의 계약이다
/**
 * 플러그인 런타임을 만든다. 1·2단계(찾기·검사·기여)가 끝나면 풀린다(S-25). 풀린 런타임만 `attach`를 가지므로 기여가 붙이기보다 늘 먼저다
 */
export async function createPluginRuntime(options: PluginRuntimeOptions): Promise<PluginRuntime> {
  const safeMode = safeModeOn(options.safeMode);
  const rejected: RejectedPlugin[] = [];
  const failures: PluginFailure[] = [];
  const report = (pluginId: string, reason: PluginFailureReason): void => {
    failures.push({ pluginId, reason });
  };

  // 1단계: 선언 파일 검사(코드 평가 없음). 받은 차례
  const candidates: Candidate[] = [];
  for (const entry of options.plugins) {
    const found = await inspect(entry, options.host, safeMode);
    if ('source' in found && 'manifest' in found) candidates.push(found);
    else rejected.push(found);
  }
  const accepted: Candidate[] = [];
  const skip = new Set((options.skip ?? []).map((s) => s.pluginId));
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const { id } = candidate.manifest;
    if (seen.has(id)) {
      rejected.push(reject(id, candidate.source, 'duplicate-id', `plugin ${id} is already listed`));
      continue;
    }
    seen.add(id);
    accepted.push(candidate);
  }
  const byId = new Map(accepted.map((c) => [c.manifest.id, c.manifest]));
  const ready: Candidate[] = [];
  for (const candidate of accepted) {
    const { manifest, source } = candidate;
    const missing = (manifest.requires ?? []).find((need) => {
      if (need.optional === true) return false;
      const other = byId.get(need.id);
      if (other === undefined) return true;
      if (need.version === undefined) return false;
      const range = parseRange(need.version);
      return range === null || !rangeIncludes(range, other.version);
    });
    if (missing !== undefined) {
      rejected.push(
        reject(
          manifest.id,
          source,
          'requires-missing',
          `plugin ${manifest.id} requires ${missing.id}`,
        ),
      );
    } else if (skip.has(manifest.id)) {
      rejected.push(
        reject(
          manifest.id,
          source,
          'skipped-failed',
          `plugin ${manifest.id} failed in an earlier runtime`,
        ),
      );
    } else {
      ready.push(candidate);
    }
  }

  // 2단계: 불러오기와 기여. id 차례(S-24)
  const loaded: Loaded[] = [];
  for (const candidate of ready.sort((a, b) => compareIds(a.manifest.id, b.manifest.id))) {
    const result = await contributeOne(candidate);
    if ('reject' in result) {
      rejected.push(result.reject);
      if (result.failed) report(result.reject.pluginId as string, result.reject.reason);
    } else if (options.web === true && candidate.loadWeb !== undefined) {
      // web 단계 준비(SPEC-PLUGIN-002 §2.2): 런타임마다 한 번 불러온다. 실패는 붙일 때 core 몫까지 되돌리며 알린다
      loaded.push({
        ...result,
        attachable: {
          ...result.attachable,
          web: await webPartOf(candidate, result.contributions, options.locale ?? 'ko'),
        },
      });
    } else {
      loaded.push(result);
    }
  }

  const warnings: PluginWarning[] = [];
  /** 이미 알린 command-key(명령 id + 키). 등록이 바뀔 때마다 다시 맞춰도 한 번만 덧붙인다 */
  const warned = new Set<string>();
  const sessions = new WeakMap<ErdEditor, () => void>();
  const plugins = loaded.map((p) => p.info);
  const runtime: PluginRuntime = {
    plugins,
    loaded: () => plugins,
    warnings: () => [...warnings],
    rejected,
    attach(editor) {
      const existing = sessions.get(editor);
      if (existing !== undefined) return existing;
      // web 단계(SPEC-PLUGIN-002 M2 결정 D-M2-1): 플러그인 web attach보다 먼저 화면 등록부 hosts를 올려 내장 UI가 대화상자 층·알림 영역을 두게 하고,
      // 붙인 뒤 단축키 층을 단다. 떼기는 거꾸로다
      const registry = options.web === true ? pluginUi(editor) : null;
      if (registry) {
        registry.hosts++;
        registry.notify();
      }
      const detach = attachPlugins(
        editor,
        loaded.map((p) => p.attachable),
        report,
      );
      const offKeys = registry
        ? attachShortcuts(
            editor,
            () => requireHost(editor).getSchema(),
            (command, key) => {
              const mark = `${command.id}\n${key}`;
              if (warned.has(mark)) return;
              warned.add(mark);
              warnings.push({ pluginId: command.pluginId, reason: 'command-key', detail: key });
            },
          )
        : null;
      // 점검 패널과 빠진 플러그인 안내(SPEC-PLUGIN-002 M4, design.md §7.1·§7.3)
      const offChecks = registry
        ? attachChecksPanel(editor, registry, {
            locale: options.locale ?? 'ko',
            hasChecks: loaded.some((p) => p.contributions['checks'] !== undefined),
            safeMode,
            skipped: rejected.filter((r) => r.reason.code === 'safe-mode').length,
            loaded: plugins,
            failed: () => failedPlugins(rejected, failures),
            schema: () => requireHost(editor).getSchema(),
            runChecks: (schema) => runtime.runChecks(schema),
          })
        : null;
      if (registry) {
        const ids = plugins.map((p) => p.id);
        registry.missing = () => missingPlugins(requireHost(editor).getSchema() as Schema, ids);
      }
      let done = false;
      const once = (): void => {
        if (done) return;
        done = true;
        sessions.delete(editor);
        if (registry) registry.missing = () => [];
        offChecks?.();
        offKeys?.();
        detach();
        if (registry) {
          registry.hosts--;
          registry.notify();
        }
      };
      sessions.set(editor, once);
      return once;
    },
    runChecks(schema) {
      const entries: PluginCheckEntry[] = [];
      for (const p of loaded) {
        const check = p.contributions['checks'];
        if (check !== undefined) {
          entries.push({
            pluginId: p.info.id,
            check: check as PluginCheckEntry['check'],
            context: p.context,
          });
        }
      }
      return runPluginChecks(schema, entries, { timeLimitMs: options.checkTimeLimitMs });
    },
    ddlOptions() {
      const extensions: PluginDdlExtensionEntry[] = [];
      for (const p of loaded) {
        const ddl = p.contributions['ddl'];
        if (isPlainObject(ddl)) extensions.push({ ...ddl, pluginId: p.info.id });
      }
      return { extensions, loadedPluginIds: loaded.map((p) => p.info.id) };
    },
    failures: () => [...failures],
    exportsOf(id) {
      const exported = loaded.find((p) => p.info.id === id)?.contributions['exports'];
      return isPlainObject(exported) ? exported : undefined;
    },
  };
  return runtime;
}

/** 싣지 못한 플러그인(안전 모드로 건너뛴 것 제외)과 붙일 때 실패한 플러그인. id·코드가 같으면 한 번 */
function failedPlugins(
  rejected: readonly RejectedPlugin[],
  failures: readonly PluginFailure[],
): { id: string; code: string }[] {
  const out: { id: string; code: string }[] = [];
  const seen = new Set<string>();
  const add = (id: string, code: string): void => {
    const mark = `${id}\n${code}`;
    if (seen.has(mark)) return;
    seen.add(mark);
    out.push({ id, code });
  };
  for (const r of rejected)
    if (r.reason.code !== 'safe-mode') add(r.pluginId ?? '?', r.reason.code);
  for (const f of failures) add(f.pluginId, f.reason.code);
  return out;
}

/** 기여 단계 context(plugin-api `PluginContext`와 같은 모양) */
interface PluginContextValue {
  readonly pluginId: string;
  readonly apiVersion: string;
  readonly logicalTypes: readonly string[];
  readonly data: {
    read(schema: SchemaSnapshot, scope: DataScope, id?: string): PluginDataReadResult;
    commands(
      schema: SchemaSnapshot,
      writes: readonly PluginClipboardWrite[],
    ): PluginDataCommandsResult;
  };
  readonly state: PluginState;
}

interface Loaded {
  readonly info: LoadedPlugin;
  readonly contributions: Readonly<Record<string, unknown>>;
  readonly context: PluginContextValue;
  readonly attachable: AttachablePlugin;
}

async function inspect(
  entry: PluginEntry,
  host: PluginFolderHost | undefined,
  safeMode: boolean,
): Promise<Candidate | RejectedPlugin> {
  if ('folder' in entry) {
    if (host === undefined) {
      return reject(
        undefined,
        'local',
        safeMode ? 'safe-mode' : 'manifest-json',
        'no host to read plugin folders',
      );
    }
    const inspected = await inspectPluginFolder(entry.folder, host);
    // 안전 모드: 선언 파일은 읽어도 되지만 코드는 평가하지 않는다. 읽은 id로 모두 safe-mode
    if (safeMode) {
      const id = inspected.ok ? inspected.manifest.id : inspected.id;
      return reject(id, 'local', 'safe-mode', 'safe mode is on; no plugin code was evaluated');
    }
    if (!inspected.ok) return fromViolations(inspected.id, 'local', inspected.violations);
    return {
      source: 'local',
      manifest: inspected.manifest,
      load: async () => {
        const imported = await importPluginCore(inspected, host);
        // core가 없는 폴더(web만 있는 플러그인)는 빈 모듈로 싣는다(SPEC-PLUGIN-002 §2.1)
        return imported.ok
          ? { ok: true, module: inspected.parts.core === undefined ? {} : imported.core }
          : { ok: false, reject: fromViolations(imported.id, 'local', imported.violations) };
      },
      loadWeb:
        inspected.parts.web === undefined
          ? undefined
          : (() => {
              const path = inspected.parts.web;
              return () => host.importModule(path);
            })(),
    };
  }
  const checked = validateManifest(entry.manifest);
  if (safeMode) {
    return reject(
      checked.manifest?.id,
      'code',
      'safe-mode',
      'safe mode is on; no plugin code was evaluated',
    );
  }
  if (!checked.ok) return fromViolations(undefined, 'code', checked.violations);
  const webModule = entry.web;
  return {
    source: 'code',
    manifest: checked.manifest,
    load: async () => ({ ok: true, module: entry.module }),
    loadWeb:
      webModule === undefined && checked.manifest.parts.web === undefined
        ? undefined
        : async () => {
            if (webModule === undefined) throw new Error('no web module object was given');
            return webModule;
          },
  };
}

/** web 부분을 불러와 붙일 꼴로 만든다. 불러오기가 던지거나 모양이 틀리면 module null과 오류 */
async function webPartOf(
  candidate: Candidate,
  contributions: Readonly<Record<string, unknown>>,
  locale: string,
): Promise<AttachableWeb> {
  const exported = contributions['exports'];
  const base = {
    slots: new Set(candidate.manifest.contributes.map((c) => c.slot)),
    locale,
    exports: Object.freeze(isPlainObject(exported) ? { ...exported } : {}),
  };
  try {
    const module = await (candidate.loadWeb as () => Promise<unknown>)();
    const attach: unknown =
      typeof module === 'object' && module !== null
        ? (module as Record<string, unknown>)['attach']
        : undefined;
    if (typeof module !== 'object' || module === null) {
      throw new Error('web part must be a module object');
    }
    if (attach !== undefined && typeof attach !== 'function') {
      throw new Error('web part attach must be a function');
    }
    return {
      ...base,
      module: { attach: attach as ((context: WebPluginContext) => unknown) | undefined },
      error: undefined,
    };
  } catch (error) {
    return { ...base, module: null, error };
  }
}

/** 불러오고 contribute를 부른다. `failed`면 실패 목록에도 넣는다(contribute-threw) */
async function contributeOne(
  candidate: Candidate,
): Promise<Loaded | { reject: RejectedPlugin; failed: boolean }> {
  const { manifest, source } = candidate;
  const { id } = manifest;
  const loaded = await candidate.load();
  if (!loaded.ok) return { reject: loaded.reject, failed: false };
  const module = loaded.module;
  const contribute: unknown = isPlainObject(module) ? module['contribute'] : undefined;
  const attach: unknown = isPlainObject(module) ? module['attach'] : undefined;
  const isNamespace = typeof module === 'object' && module !== null;
  if (
    !isNamespace ||
    (contribute !== undefined && typeof contribute !== 'function') ||
    (attach !== undefined && typeof attach !== 'function')
  ) {
    return {
      reject: reject(
        id,
        source,
        'import-failed',
        `plugin ${id} module must export functions contribute and attach`,
      ),
      failed: false,
    };
  }
  const version = manifest.data?.version ?? 1;
  const data: {
    id: string;
    version: number;
    migrate?: (value: JsonValue, from: number) => JsonValue;
  } = {
    id,
    version,
  };
  const versions = { [id]: version };
  const state = createState();
  const context: PluginContextValue = {
    pluginId: id,
    apiVersion: PLUGIN_API_VERSION,
    logicalTypes: LOGICAL_TYPES,
    data: {
      read: (schema, scope, elementId) => readPluginData(schema as Schema, data, scope, elementId),
      commands: (schema, writes) =>
        pluginDataCommands(
          schema as Schema,
          writes.map((w) => ({ ...w, pluginId: id })),
          versions,
        ),
    },
    state,
  };
  let returned: unknown;
  try {
    returned =
      typeof contribute === 'function'
        ? (contribute as (c: unknown) => unknown)(context)
        : undefined;
  } catch (error) {
    const message = `contribute threw: ${error instanceof Error ? error.message : String(error)}`;
    return { reject: reject(id, source, 'contribute-threw', message), failed: true };
  }
  if (returned !== undefined && !isPlainObject(returned)) {
    return {
      reject: reject(id, source, 'contribute-threw', 'contribute must return an object or nothing'),
      failed: true,
    };
  }
  const contributions: Record<string, unknown> = returned ?? {};
  const declared = new Set(manifest.contributes.map((c) => c.slot));
  const undeclared = Object.keys(contributions).find(
    (key) =>
      contributions[key] !== undefined &&
      !(
        Object.hasOwn(CONTRIBUTION_SLOTS, key) &&
        declared.has(CONTRIBUTION_SLOTS[key] as PluginSlot)
      ),
  );
  if (undeclared !== undefined) {
    return {
      reject: reject(
        id,
        source,
        'undeclared-slot',
        `contribution ${undeclared} has no declared slot`,
      ),
      failed: false,
    };
  }
  const migrate = contributions['migrate'];
  if (typeof migrate === 'function')
    data.migrate = migrate as (value: JsonValue, from: number) => JsonValue;
  const clipboardInEditor = manifest.contributes.some(
    (c) => c.slot === 'clipboard' && c.scope.includes('editor'),
  );
  const clipboard = contributions['clipboard'];
  return {
    info: { id, version: manifest.version, source, reviewed: false },
    contributions,
    context,
    attachable: {
      id,
      apiVersion: PLUGIN_API_VERSION,
      logicalTypes: LOGICAL_TYPES,
      state,
      data,
      attach: attach as AttachablePlugin['attach'],
      clipboard:
        clipboardInEditor && isPlainObject(clipboard)
          ? (clipboard as PluginClipboardHooks)
          : undefined,
    },
  };
}
