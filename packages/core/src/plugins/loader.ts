// 로컬 폴더 싣기(SPEC-PLUGIN-001 REQ-PLG-001~003·020, design.md §6 1·2단계 앞부분).
// 검사(선언 파일 → 범위 → 부분 이름 → 부분 있음)와 core 평가를 나눈다. 둘 사이에서 런타임(runtime.ts)이
// 안전 모드·중복 id·requires·skip을 정한다(M4).
// 플랫폼 중립: 파일 읽기와 모듈 불러오기는 호스트가 준다(design.md S-16, REQ-CORE-024).
import {
  validateManifest,
  type PluginManifest,
  type PluginPartName,
  type PluginReasonCode,
  type PluginViolation,
} from './manifest.js';

/** 부분 이름의 차례. 있음 검사와 결과 차례가 이 순서를 따른다 */
const PART_ORDER: readonly PluginPartName[] = ['core', 'web', 'host'];

/** 플러그인 폴더의 선언 파일 이름(design.md S-1) */
export const MANIFEST_FILE = 'erd-plugin.json';

/** 폴더 싣기 호스트(design.md S-16). 경로는 `<폴더>/<부분 이름>` 꼴로 넘긴다 */
export interface PluginFolderHost {
  /** 글 파일을 읽는다. 파일이 없으면 거부(reject)한다 */
  readonly readText: (path: string) => Promise<string>;
  /** 모듈을 불러와 평가한다. 경로를 URL로 바꾸는 일은 호스트 몫이다 */
  readonly importModule: (path: string) => Promise<unknown>;
}

/** 폴더 싣기 앞 단계의 결과 */
export type PluginFolderResult =
  | {
      readonly ok: true;
      readonly manifest: PluginManifest;
      /** 선언된 부분의 파일 경로 */
      readonly parts: Readonly<Partial<Record<PluginPartName, string>>>;
      /** 평가한 `core` 부분 모듈. `core`가 선언되지 않았으면 `null` */
      readonly core: unknown;
    }
  | {
      readonly ok: false;
      /** 선언 파일에서 읽은 id(검사를 통과했을 때) */
      readonly id?: string;
      readonly violations: readonly PluginViolation[];
    };

const joinPath = (dir: string, name: string): string =>
  `${dir.endsWith('/') ? dir.slice(0, -1) : dir}/${name}`;

const violation = (path: string, reason: PluginReasonCode, message: string): PluginViolation => ({
  path,
  reason,
  message,
});

/**
 * 플러그인 폴더 하나를 읽어 검사만 한다(코드 평가 없음): 선언 파일 → 범위 → 부분 이름 → 부분 있음.
 * 성공하면 `core`는 아직 `null`이다. 런타임은 모든 폴더를 이렇게 본 뒤 중복 id·requires·skip·안전 모드를 정하고 불러온다(M4)
 */
export async function inspectPluginFolder(
  dir: string,
  host: PluginFolderHost,
): Promise<PluginFolderResult> {
  let text: string;
  try {
    text = await host.readText(joinPath(dir, MANIFEST_FILE));
  } catch {
    return {
      ok: false,
      violations: [violation('', 'manifest-json', `cannot read ${MANIFEST_FILE}`)],
    };
  }
  const checked = validateManifest(text);
  if (!checked.ok) return { ok: false, violations: checked.violations };
  const { manifest } = checked;

  const parts: Partial<Record<PluginPartName, string>> = {};
  const missing: PluginViolation[] = [];
  for (const part of PART_ORDER) {
    const name = manifest.parts[part];
    if (name === undefined) continue;
    const path = joinPath(dir, name);
    parts[part] = path;
    try {
      await host.readText(path);
    } catch {
      missing.push(violation(`parts.${part}`, 'part-missing', `part file ${name} is missing`));
    }
  }
  if (missing.length > 0) return { ok: false, id: manifest.id, violations: missing };
  return { ok: true, manifest, parts, core: null };
}

// @MX:WARN: [AUTO] 받은 코드를 평가하는 경계다. inspectPluginFolder가 통과한 폴더만, 그리고 런타임의 안전 모드·중복 id·requires·skip 판정 뒤에만 부른다
// @MX:REASON: 검사 하나라도 실패한 플러그인이나 안전 모드에서 코드가 평가되면 REQ-PLG-001~003·019(불러오기 0회)가 깨진다
/** 검사를 통과한 폴더의 `core` 부분을 평가한다. 실패하면 `import-failed` */
export async function importPluginCore(
  inspected: Extract<PluginFolderResult, { ok: true }>,
  host: PluginFolderHost,
): Promise<PluginFolderResult> {
  const { manifest, parts } = inspected;
  if (parts.core === undefined) return inspected;
  try {
    return { ok: true, manifest, parts, core: await host.importModule(parts.core) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      id: manifest.id,
      violations: [violation('parts.core', 'import-failed', `cannot import core part: ${message}`)],
    };
  }
}

/**
 * 폴더 하나를 검사하고 `core` 부분만 평가한다(검사 + 평가). `web`·`host` 부분은 이름과 있음만 본다.
 * 선언된 부분 파일이 하나라도 없으면 `part-missing`으로 거절하고 아무것도 평가하지 않는다
 */
export async function loadPluginFolder(
  dir: string,
  host: PluginFolderHost,
): Promise<PluginFolderResult> {
  const inspected = await inspectPluginFolder(dir, host);
  return inspected.ok ? importPluginCore(inspected, host) : inspected;
}
