// 두 VS Code 확장의 esbuild 빌드 도우미 (SPEC-VSCODE-001 design.md §1.2·§4.2, SPEC-MDVIEW-001 design.md §7.2).
// ERD 편집기(apps/vscode-extension/scripts/build.mjs)와 마크다운 미리보기(apps/vscode-markdown/scripts/build.mjs)가 Node 형식 제거로
// 이 파일을 import한다. 확장 번들에는 들어가지 않는다. 판단(워커 식 바꾸기, 번들 검사, 고지문)은 worker-rewrite.ts·notices.ts에 있다.
//   - buildLayoutWorker: core layout-worker-entry.ts를 자체 완결 ESM 문자열로 묶는다(파일로 쓰지 않음)
//   - browserBundle: 웹뷰·미리보기 스크립트를 IIFE로 묶는다. core layout-client.ts의 워커 식은 번들 안에서만 그 문자열로 만든
//     blob: URL로 바꾸고(번들마다 정확히 1번), 묶은 뒤 checkWebviewBundle로 검사한다(AC-VSC-015)
//   - hostBundle: 확장 호스트 CJS 하나(vscode만 외부). smokeBundle: smoke/*.test.ts(@vscode/test-cli + mocha)
//   - writeThirdPartyNotices: 번들 입력 중 node_modules 패키지의 라이선스 전문을 고지문 파일로 쓴다
// 작업 공간 패키지(@erd-js/*)는 확장 tsconfig.json paths(또는 package.json exports)로 소스를 직접 묶는다(패키지 dist/가 없어도 된다).
// 모든 빌드는 absWorkingDir를 저장소 루트로 둔다: metafile 입력 경로가 저장소 기준(`packages/...`, `node_modules/...`)이 된다.
import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { build, type Metafile, type Plugin } from 'esbuild';
import {
  licenseFileName,
  noticesText,
  thirdPartyPackageDirs,
  type ThirdPartyPackage,
} from './notices.ts';
import { checkWebviewBundle, rewriteLayoutWorkerUrl } from './worker-rewrite.ts';

/** 브라우저 대상: VS Code 1.74의 Electron 19(Chromium 102) */
export const BROWSER_TARGET = 'chrome102';
/** 확장 호스트 대상: VS Code 1.74의 확장 호스트 Node 16 */
export const HOST_TARGET = 'node16';

export interface BuildContext {
  /** 로그·오류 앞에 붙이는 이름(패키지 이름) */
  readonly label: string;
  /** 확장 패키지 폴더 */
  readonly root: string;
  /** 저장소 루트(absWorkingDir, metafile 입력 경로의 기준) */
  readonly repoRoot: string;
  readonly tsconfig: string;
  readonly define: Readonly<Record<string, string>>;
  readonly minify: boolean;
}

const inputsOf = (metafile: Metafile | undefined): string[] => Object.keys(metafile?.inputs ?? {});

/** 워커 소스(자체 완결 ESM 문자열)와 그 입력 경로. 축약은 늘 켠다(문자열로 번들 안에 들어간다) */
export async function buildLayoutWorker(
  ctx: BuildContext,
): Promise<{ readonly source: string; readonly inputs: string[] }> {
  const result = await build({
    entryPoints: [join(ctx.repoRoot, 'packages/core/src/render/layout-worker-entry.ts')],
    absWorkingDir: ctx.repoRoot,
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'browser',
    target: BROWSER_TARGET,
    minify: true,
    tsconfig: ctx.tsconfig,
    define: ctx.define,
    logLevel: 'warning',
  });
  const source = result.outputFiles[0]?.text;
  if (source === undefined) throw new Error(`${ctx.label}: the layout worker build wrote nothing`);
  return { source, inputs: inputsOf(result.metafile) };
}

/** 워커 식 바꾸기 플러그인. 번들마다 새로 만들어 바꾼 횟수를 따로 센다 */
export function layoutWorkerPlugin(
  label: string,
  workerSource: string,
): { readonly counter: { rewritten: number }; readonly plugin: Plugin } {
  const counter = { rewritten: 0 };
  const plugin: Plugin = {
    name: `${label}:layout-worker`,
    setup(pluginBuild) {
      pluginBuild.onLoad({ filter: /layout-client\.ts$/ }, async ({ path }) => {
        const code = await readFile(path, 'utf8');
        const contents = rewriteLayoutWorkerUrl(code, path, workerSource);
        if (contents === null) return undefined;
        counter.rewritten += 1;
        return { contents, loader: 'ts' };
      });
    },
  };
  return { counter, plugin };
}

/** 브라우저 번들(웹뷰·미리보기 스크립트)을 묶어 outfile에 쓰고 검사한다. 번들 코드와 입력 경로를 돌려준다 */
export async function browserBundle(
  ctx: BuildContext,
  options: {
    readonly entry: string;
    readonly outfile: string;
    readonly workerSource: string;
    readonly define?: Readonly<Record<string, string>>;
  },
): Promise<{ readonly code: string; readonly inputs: string[] }> {
  const { counter, plugin } = layoutWorkerPlugin(ctx.label, options.workerSource);
  const name = `dist/${basename(options.outfile)}`;
  const result = await build({
    entryPoints: [join(ctx.root, options.entry)],
    outfile: options.outfile,
    absWorkingDir: ctx.repoRoot,
    bundle: true,
    metafile: true,
    format: 'iife',
    platform: 'browser',
    target: BROWSER_TARGET,
    minify: ctx.minify,
    tsconfig: ctx.tsconfig,
    define: { ...ctx.define, ...options.define },
    plugins: [plugin],
    logLevel: 'warning',
  });
  if (counter.rewritten !== 1) {
    throw new Error(
      `${ctx.label}: layout worker rewrite applied ${counter.rewritten} times in ${name} (expected 1)`,
    );
  }
  if (result.warnings.length > 0) throw new Error(`${ctx.label}: ${name} has warnings`);
  const code = await readFile(options.outfile, 'utf8');
  checkWebviewBundle(code);
  return { code, inputs: inputsOf(result.metafile) };
}

/** 확장 호스트 번들(CJS 하나, vscode만 외부)을 쓴다. 입력 경로를 돌려준다 */
export async function hostBundle(
  ctx: BuildContext,
  options: { readonly entry: string; readonly outfile: string },
): Promise<string[]> {
  const result = await build({
    entryPoints: [join(ctx.root, options.entry)],
    outfile: options.outfile,
    absWorkingDir: ctx.repoRoot,
    bundle: true,
    metafile: true,
    format: 'cjs',
    platform: 'node',
    target: HOST_TARGET,
    external: ['vscode'],
    minify: ctx.minify,
    tsconfig: ctx.tsconfig,
    define: ctx.define,
    logLevel: 'warning',
    // 확장 호스트는 @erd-js/core/image의 이름 계산만 쓴다. 함께 읽히는 엔진의 워커 식(import.meta)은 트리 셰이킹으로 빠진다
    logOverride: { 'empty-import-meta': 'silent' },
  });
  return inputsOf(result.metafile);
}

/** 스모크 시험(smoke/*.test.ts)을 out/smoke/로 묶는다. vscode·mocha는 시험 실행기가 준다. 묶은 파일 수를 돌려준다 */
export async function smokeBundle(ctx: BuildContext): Promise<number> {
  const files = (await readdir(join(ctx.root, 'smoke'))).filter((f) => f.endsWith('.test.ts'));
  // 지난 빌드가 남긴 시험 파일(옮기거나 지운 smoke/*.test.ts)이 실행기에 잡히지 않도록 먼저 비운다
  await rm(join(ctx.root, 'out/smoke'), { recursive: true, force: true });
  await build({
    entryPoints: files.map((f) => join(ctx.root, 'smoke', f)),
    outdir: join(ctx.root, 'out/smoke'),
    absWorkingDir: ctx.repoRoot,
    bundle: true,
    format: 'cjs',
    platform: 'node',
    target: 'node20',
    external: ['vscode', 'mocha'],
    tsconfig: ctx.tsconfig,
    define: ctx.define,
    logLevel: 'warning',
  });
  return files.length;
}

/**
 * 번들 입력 중 node_modules 패키지의 라이선스 전문을 outfile에 쓴다. 실은 패키지 이름들을 돌려준다.
 * 제3자 코드가 없으면 남은 옛 파일을 지우고 빈 배열(.vsix 허용 목록에서 이 파일은 그 패키지에 따라 필수 또는 선택이다).
 * 라이선스 파일이 없는 패키지가 섞이면 빌드를 멈춘다(고지 없이 싣지 않게)
 */
export async function writeThirdPartyNotices(
  ctx: BuildContext,
  inputs: readonly string[],
  outfile: string,
): Promise<string[]> {
  const dirs = thirdPartyPackageDirs(inputs);
  if (dirs.length === 0) {
    await rm(outfile, { force: true });
    return [];
  }
  const packages: ThirdPartyPackage[] = [];
  for (const dir of dirs) {
    const abs = join(ctx.repoRoot, dir);
    const manifest = JSON.parse(await readFile(join(abs, 'package.json'), 'utf8')) as {
      name?: string;
      version?: string;
      license?: string;
    };
    const file = licenseFileName(await readdir(abs));
    if (file === null) throw new Error(`${ctx.label}: no license file in ${dir}`);
    packages.push({
      name: manifest.name ?? basename(dir),
      version: manifest.version ?? '0.0.0',
      license: manifest.license ?? 'UNKNOWN',
      text: await readFile(join(abs, file), 'utf8'),
    });
  }
  await writeFile(outfile, noticesText(ctx.label, packages));
  return packages.map((p) => `${p.name}@${p.version}`);
}
