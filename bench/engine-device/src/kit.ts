// 기준 기기 측정 키트 서버 (SPEC-ENGINE-001 T-006·T-067, design.md §9.3, acceptance.md §0.2).
// 측정 페이지를 빌드하고 127.0.0.1에서만 내준다. 페이지가 보낸 측정 결과를 검증한 뒤 마일스톤마다 기록 파일을 쓰고 끝난다
// (기본 = M8 일괄 측정: M3·M5·M2·M6·M7·M8 기록을 한 번에. M9 재판정(T-097)은 --milestone M9로 M9 기록 하나만).
// 페이지가 보낸 결과(깊이 버퍼 비트 수 depthBits 포함)는 그대로 renderRecord에 넘겨 기록 파일에 쓴다.
// 판정 시나리오의 엔진은 배포 빌드와 같은 설정(__ERD_DEV__ = false, 계측 래퍼 없음, minify)으로 묶는다 — 계측이 프레임 시간을 바꾸지 않게 한다.
// 내부 연결이 필요한 진단(관계선 상한·AC-ENG-006 (a))만 개발 빌드 설정의 별도 묶음(diag.js)으로 잰다.
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { DEFAULT_SEED, generateBenchmarkSchema } from '@erd-js/bench-data';
import { layoutSchema } from '@erd-js/core/layout';
import {
  classifyGpu,
  latestRecordFile,
  parseZoomP95,
  renderRecord,
  type DeviceRecord,
  type Milestone,
  type SessionPayload,
} from './metrics.js';

export const KIT_DIR = fileURLToPath(new URL('..', import.meta.url));
/**
 * 측정 페이지가 웹 글꼴 "Pretendard"로 내주는 글꼴(M4): 저장소의 시험용 글꼴(Pretendard 1.3.9 공식 부분집합, SIL OFL 1.1,
 * packages/core/e2e/fonts). 엔진 기본 웹 글꼴 목록(design-direction.md §4)의 "Pretendard"와 이름이 같아, 엔진을 기본 옵션 그대로
 * 붙여도 웹 글꼴 대기 → 도착 → SDF 글리프 생성 경로를 지난다.
 */
export const FONT_FILE = fileURLToPath(
  new URL('../../../packages/core/e2e/fonts/Pretendard-Regular.subset.woff2', import.meta.url),
);
export const FONT_FAMILY = 'Pretendard';
/**
 * 웹 글꼴 늦게 도착 시나리오(M6, 기록만)의 글꼴 이름. 같은 글꼴 파일을 다른 주소로, LATE_FONT_DELAY_MS만큼 늦게 내준다.
 * 엔진 대기 상한(3초)보다 짧아 글리프는 기다리고, 첫 프레임은 대체 글꼴 폭으로 그린 뒤 글꼴이 오면 테이블 크기를 다시 맞춘다
 */
export const LATE_FONT_FAMILY = 'PretendardLate';
export const LATE_FONT_DELAY_MS = 1_000;
/** 멀리 단계 관계선 상한 후보(design.md §3.3, 지금 5,000 — M8 측정 뒤 2026-11-11 사용자 결정, T-084). 후보 목록은 측정 자료라 그대로 둔다 */
export const CAP_CANDIDATES: readonly number[] = [1_000, 2_000, 3_000, 5_000];
export const REPO_DIR = resolve(KIT_DIR, '../..');
export const REPORTS_DIR = join(REPO_DIR, 'bench/engine-device/reports');

export interface KitOptions {
  /** 만들 기록의 마일스톤(실행 순서). 기본 일괄 측정은 SESSION_MILESTONES */
  readonly milestones: readonly Milestone[];
  /** 시나리오마다 잴 프레임 수(준비 프레임 제외) */
  readonly frames: number;
  /** 시나리오 앞에서 버리는 준비 프레임 수. 기본 30 */
  readonly warmup?: number;
  /** 시나리오 시작 화면에서 기다리는 프레임 수. 기본 120 */
  readonly settle?: number;
  /** 진단(관계선 상한) 지점마다 잴 프레임 수. 기본 240 */
  readonly diagFrames?: number;
  /** 관계선 상한 자료의 멀리 단계 배율 지점 수. 기본 6 */
  readonly zoomSteps?: number;
  readonly port: number;
  /** 기록 파일을 쓸 디렉터리 */
  readonly outDir: string;
  /** 시험 실행: GPU 판정을 건너뛰고 기록에 "기준 기기 기록 아님"을 적는다. 기록 디렉터리로는 쓸 수 없다 */
  readonly dryRun: boolean;
}

export interface PageConfig {
  readonly milestones: readonly Milestone[];
  readonly frames: number;
  readonly warmup: number;
  readonly settle: number;
  readonly diagFrames: number;
  readonly zoomSteps: number;
  readonly caps: readonly number[];
  readonly lateFont: { readonly family: string; readonly delayMs: number };
  readonly dryRun: boolean;
  readonly data: DeviceRecord['data'];
}

export interface RunningKit {
  readonly url: string;
  /** 기록 파일들을 쓰면 그 경로 목록으로 끝난다 */
  readonly recorded: Promise<string[]>;
  close(): Promise<void>;
}

function gitCommit(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: REPO_DIR,
      encoding: 'utf8',
    }).trim();
  } catch {
    return 'unknown';
  }
}

/** 기록 파일 경로: <마일스톤>-<날짜>.md, 이미 있으면 -2, -3 … (기존 기록은 덮어쓰지 않는다) */
export function recordPath(outDir: string, milestone: Milestone, date: string): string {
  let path = join(outDir, `${milestone}-${date}.md`);
  for (let n = 2; existsSync(path); n++) path = join(outDir, `${milestone}-${date}-${n}.md`);
  return path;
}

/** 저장소의 가장 늦은 M4 기록과 그 확대·축소 p95(M8 최종 판정의 M4 재판정 비교값). 읽기만 한다 */
function previousM4Zoom(): { file: string; p95: number } | null {
  if (!existsSync(REPORTS_DIR)) return null;
  const file = latestRecordFile(readdirSync(REPORTS_DIR), 'M4');
  if (file === null) return null;
  const p95 = parseZoomP95(readFileSync(join(REPORTS_DIR, file), 'utf8'));
  return p95 === null ? null : { file, p95 };
}

/** 묶음 셋: 측정 페이지(배포 빌드), 진단 묶음(개발 빌드), 자동 배치 모듈 워커(엔진은 page.js 옆 layout-worker.js를 연다) */
async function buildPage(siteDir: string, config: PageConfig): Promise<void> {
  mkdirSync(siteDir, { recursive: true });
  const common = {
    bundle: true,
    minify: true,
    format: 'esm' as const,
    platform: 'browser' as const,
    target: 'es2022',
    tsconfig: join(KIT_DIR, 'tsconfig.json'),
    logLevel: 'silent' as const,
  };
  await build({
    ...common,
    entryPoints: [join(KIT_DIR, 'src/page.ts')],
    outfile: join(siteDir, 'page.js'),
    define: { __ERD_DEV__: 'false' },
  });
  // 진단 묶음은 엔진 내부 연결(상한 옵션·공간 인덱스·GL 계측 프레임 기록)이 있어야 해서 개발 빌드 설정으로 묶는다(판정 시나리오와 별개)
  await build({
    ...common,
    entryPoints: [join(KIT_DIR, 'src/diag.ts')],
    outfile: join(siteDir, 'diag.js'),
    define: { __ERD_DEV__: 'true' },
  });
  await build({
    ...common,
    entryPoints: [join(REPO_DIR, 'packages/core/src/render/layout-worker-entry.ts')],
    outfile: join(siteDir, 'layout-worker.js'),
    define: { __ERD_DEV__: 'false' },
  });
  writeFileSync(
    join(siteDir, 'index.html'),
    `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><title>erd-js 기준 기기 측정</title>
<style>@font-face{font-family:"${FONT_FAMILY}";src:url("font/pretendard.woff2") format("woff2")}
@font-face{font-family:"${config.lateFont.family}";src:url("font/pretendard-late.woff2") format("woff2")}
html,body{margin:0;height:100%;overflow:hidden;background:#F4F6F8;font:14px/1.5 system-ui,sans-serif}</style>
</head><body><script type="module" src="page.js"></script></body></html>
`,
  );
  writeFileSync(join(siteDir, 'config.json'), JSON.stringify(config));
  mkdirSync(join(siteDir, 'font'), { recursive: true });
  copyFileSync(FONT_FILE, join(siteDir, 'font/pretendard.woff2'));
  copyFileSync(FONT_FILE, join(siteDir, 'font/pretendard-late.woff2'));
}

/** 위치 있는 데이터(schema.json)와 같은 데이터에서 위치만 뺀 것(schema-unpositioned.json, 자동 배치 중 패닝) */
function benchData(siteDir: string): DeviceRecord['data'] {
  const schema = generateBenchmarkSchema({ profile: 'mixed', seed: DEFAULT_SEED });
  writeFileSync(join(siteDir, 'schema-unpositioned.json'), JSON.stringify(schema));
  const { positions } = layoutSchema(schema);
  schema.tables.forEach((table, i) => {
    table.position = { x: positions[i * 2] as number, y: positions[i * 2 + 1] as number };
  });
  writeFileSync(join(siteDir, 'schema.json'), JSON.stringify(schema));
  return {
    profile: 'mixed',
    seed: DEFAULT_SEED,
    tables: schema.tables.length,
    relationships: schema.relationships.length,
  };
}

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);

/** 측정 페이지를 빌드하고 서버를 띄운다 */
export async function startKit(options: KitOptions): Promise<RunningKit> {
  const outDir = resolve(options.outDir);
  if (options.dryRun && normalize(outDir) === normalize(REPORTS_DIR)) {
    throw new Error('--dry-run cannot write into bench/engine-device/reports (use --out <dir>)');
  }
  const siteDir = join(KIT_DIR, 'out/site');
  mkdirSync(siteDir, { recursive: true });
  const data = benchData(siteDir);
  await buildPage(siteDir, {
    milestones: options.milestones,
    frames: options.frames,
    warmup: options.warmup ?? 30,
    settle: options.settle ?? 120,
    diagFrames: options.diagFrames ?? 240,
    zoomSteps: options.zoomSteps ?? 6,
    caps: CAP_CANDIDATES,
    lateFont: { family: LATE_FONT_FAMILY, delayMs: LATE_FONT_DELAY_MS },
    dryRun: options.dryRun,
    data,
  });
  const toolCommit = gitCommit();
  const root = normalize(siteDir + sep);

  let resolveRecorded: (paths: string[]) => void = () => {};
  const recorded = new Promise<string[]>((r) => (resolveRecorded = r));
  let written = false;

  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    if (req.method === 'POST' && path === '/record') {
      void readBody(req).then((body) => {
        try {
          const posted = JSON.parse(body) as SessionPayload;
          if (written) throw new Error('records were already written in this run');
          if (
            !sameList(posted.milestones, options.milestones) ||
            posted.dryRun !== options.dryRun
          ) {
            throw new Error('record does not match this run (milestones / dry-run)');
          }
          const gpu = classifyGpu(posted.gpu.renderer);
          if (!options.dryRun && !gpu.ok) throw new Error(`rejected: ${gpu.reason}`);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(posted.date)) throw new Error('bad date');
          const { milestones, ...measured } = posted;
          const session = { milestones, previousM4Zoom: previousM4Zoom() };
          // 모든 본문을 먼저 만든 뒤 쓴다(중간에 실패해 일부만 남지 않게)
          const files = milestones.map((milestone) => ({
            path: recordPath(outDir, milestone, posted.date),
            body: renderRecord({ ...measured, milestone, toolCommit, session }),
          }));
          mkdirSync(outDir, { recursive: true });
          for (const f of files) writeFileSync(f.path, f.body);
          written = true;
          const paths = files.map((f) => f.path);
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ paths }));
          resolveRecorded(paths);
        } catch (error) {
          res
            .writeHead(400, { 'content-type': 'application/json' })
            .end(JSON.stringify({ error: String(error) }));
        }
      });
      return;
    }
    const file = normalize(join(root, path === '/' ? 'index.html' : decodeURIComponent(path)));
    if (!file.startsWith(root) || !existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    const send = (): void => {
      res.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-store',
      });
      res.end(readFileSync(file));
    };
    // 웹 글꼴 늦게 도착 시나리오: 이 글꼴만 늦게 내준다
    if (path === '/font/pretendard-late.woff2') setTimeout(send, LATE_FONT_DELAY_MS);
    else send();
  });

  await new Promise<void>((r) => server.listen(options.port, '127.0.0.1', () => r()));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : options.port;
  return {
    url: `http://127.0.0.1:${port}/`,
    recorded,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}
