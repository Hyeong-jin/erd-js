// GL 계측 래퍼 (SPEC-ENGINE-001 design.md §9.1, REQ-ENG-001·002·023).
// 프레임별로 그리기 호출 수, 인스턴스 수, 업로드 바이트, 호출 순서, 글리프 생성 기록을 남긴다.
// 개발·시험 빌드에서만 켠다: 렌더러는 `__ERD_DEV__`가 참일 때만 이 래퍼를 씌운다(build-flags.ts).
// 배포 빌드(tsup define false)에서는 래퍼 연결 코드가 지워진다. 공개 API(design.md §8.1)가 아니다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(REQ-ENG-024).

export type GLCallKind = 'draw' | 'upload';

export interface GLCallRecord {
  readonly kind: GLCallKind;
  readonly name: string;
  /** 호출 당시 setPipeline으로 정한 이름. 없으면 null */
  readonly pipeline: string | null;
  /** 업로드 바이트(업로드 호출) */
  readonly bytes: number;
  /** 인스턴스 수(그리기 호출) */
  readonly instances: number;
}

export interface GlyphRecord {
  readonly char: string;
  /** 생성에 쓴 글꼴 이름 (AC-ENG-006 판정용) */
  readonly font: string;
}

export interface FrameRecord {
  /** 1부터 매기는 프레임 번호 */
  readonly index: number;
  readonly drawCalls: number;
  readonly instances: number;
  readonly uploadBytes: number;
  /** 첫 그리기 호출 뒤에 나온 업로드 호출 수. REQ-ENG-002는 0이어야 한다 */
  readonly uploadsAfterFirstDraw: number;
  readonly calls: readonly GLCallRecord[];
  readonly drawCallsByPipeline: Readonly<Record<string, number>>;
  readonly instancesByPipeline: Readonly<Record<string, number>>;
  readonly glyphsGenerated: readonly GlyphRecord[];
  /** "아틀라스 가득 참"으로 빈 자리로 둔 글자 수 (design.md §4) */
  readonly atlasFull: number;
  /** 그려진 테이블 인스턴스 ID 목록(그리기 순서, design.md §9.1). 렌더러가 알리지 않았으면 빈 목록 */
  readonly drawnTableIds: readonly string[];
  /** drawnTableIds와 같은 순서의 테이블별 그려진 행 수(멀리 단계는 0) */
  readonly drawnRowCounts: readonly number[];
  /** 이 프레임의 LOD 단계. 렌더러가 알리지 않았으면 null (AC-ENG-005 섞인 프레임 판정용) */
  readonly lod: string | null;
  /** 이 프레임의 글리프 생성 시간 합(ms, AC-ENG-006 (a) 예산 판정용) */
  readonly glyphGenMs: number;
  /** 이 프레임에 아틀라스를 비운 횟수(웹 글꼴 도착 뒤 재생성, AC-ENG-006 (b′)·(c)) */
  readonly atlasCleared: number;
  /** 프레임 끝의 글리프 대기 상태(glyphPending). 렌더러가 알리지 않았으면 null */
  readonly glyphPending: boolean | null;
  /** 프레임 시작 시각(ms). 기록기에 시계를 넣지 않았으면 null */
  readonly time: number | null;
  /** 파이프라인별 업로드 바이트(M9: 순위 텍스처는 'rank', design.md §9.1) */
  readonly uploadBytesByPipeline: Readonly<Record<string, number>>;
  /** 이 프레임에 올린 순위 텍스처 칸과 값 [칸 번호, 순위] (M9 AC-ENG-011 복원 판정) */
  readonly rankUploads: readonly (readonly [slot: number, rank: number])[];
  /** 파이프라인별 획 굵기 유니폼 값(CSS px). 관계선 'edge', 끝 기호 선 'marker' (M9 AC-ENG-008 (10)) */
  readonly strokeWidths: Readonly<Record<string, number>>;
}

/** 살아 있는 GPU 리소스 수(만들고 아직 지우지 않았고, 그 컨텍스트를 잃지 않은 것). AC-ENG-011 누수 판정 */
export interface LiveResources {
  readonly buffers: number;
  readonly textures: number;
  readonly programs: number;
  readonly vertexArrays: number;
}

export type GLResourceKind = keyof LiveResources;

export interface OutsideFrameCounters {
  drawCalls: number;
  uploadBytes: number;
}

export interface GLRecorder {
  /** 보관 중인 최근 프레임 기록(오래된 것부터) */
  readonly frames: readonly FrameRecord[];
  /** 프레임 밖(초기화 등)에서 나온 호출 합계 */
  readonly outsideFrame: Readonly<OutsideFrameCounters>;
  /** 초기화 때 읽은 깊이 버퍼 비트 수와 쓴 B_eff(M9 design.md §3.7). 렌더러가 알리지 않았으면 null */
  readonly depthBits: { readonly read: number; readonly effective: number } | null;
  /** 깊이 버퍼 비트 수를 남긴다(렌더러 초기화) */
  recordDepthBits(read: number, effective: number): void;
  /** 순위 텍스처에 올린 칸 하나 */
  recordRankUpload(slot: number, rank: number): void;
  /** 파이프라인의 획 굵기 유니폼 값(CSS px) */
  recordStrokeWidth(pipeline: string, width: number): void;
  beginFrame(): void;
  endFrame(): FrameRecord;
  /** 이후 그리기·업로드 호출에 붙일 파이프라인 이름 */
  setPipeline(name: string | null): void;
  recordGlyph(char: string, font: string): void;
  recordAtlasFull(): void;
  /** 이 프레임에 그린 테이블 인스턴스와 테이블별 행 수 (design.md §9.1) */
  recordDrawn(tableIds: readonly string[], rowCounts: readonly number[]): void;
  /** 이 프레임의 LOD 단계 */
  recordLod(band: string): void;
  /** 글리프 생성에 쓴 시간(ms). 한 프레임에 여러 번 부르면 더한다 */
  recordGlyphTime(ms: number): void;
  /** 아틀라스를 비웠다 */
  recordAtlasClear(): void;
  /** 프레임 끝의 glyphPending 상태 */
  recordGlyphPending(pending: boolean): void;
  /** 내부 사용: 래퍼가 호출을 넘긴다 */
  onCall(kind: GLCallKind, name: string, bytes: number, instances: number): void;
  /** 내부 사용: 래퍼가 GPU 리소스 만들기(+)·지우기(-)를 넘긴다 */
  onResource(kind: GLResourceKind, handle: unknown, created: boolean): void;
  /** 컨텍스트를 잃었다: 그 컨텍스트의 리소스는 모두 사라진 것으로 센다(래퍼가 캔버스 손실 이벤트에서 부른다) */
  recordContextLost(): void;
  /** 지금 살아 있는 GPU 리소스 수 */
  liveResources(): LiveResources;
  /** 프레임 기록과 프레임 밖 합계를 지운다. 살아 있는 리소스 수는 지우지 않는다(GPU 상태이므로) */
  reset(): void;
}

export interface GLRecorderOptions {
  /** 보관할 최근 프레임 수. 기본 600 (60fps 10초) */
  readonly maxFrames?: number;
  /** 프레임 시작 시각을 남길 시계(ms). 없으면 time은 null */
  readonly now?: () => number;
}

interface FrameDraft {
  index: number;
  calls: GLCallRecord[];
  glyphs: GlyphRecord[];
  atlasFull: number;
  drawnTableIds: readonly string[];
  drawnRowCounts: readonly number[];
  lod: string | null;
  glyphGenMs: number;
  atlasCleared: number;
  glyphPending: boolean | null;
  time: number | null;
  rankUploads: [number, number][];
  strokeWidths: Record<string, number>;
}

/** 프레임 기록기를 만든다 */
export function createGLRecorder(options: GLRecorderOptions = {}): GLRecorder {
  const maxFrames = options.maxFrames ?? 600;
  const { now } = options;
  const frames: FrameRecord[] = [];
  const outsideFrame: OutsideFrameCounters = { drawCalls: 0, uploadBytes: 0 };
  let current: FrameDraft | null = null;
  let pipeline: string | null = null;
  let nextIndex = 1;
  let depthBits: { read: number; effective: number } | null = null;
  const live: Record<GLResourceKind, Set<unknown>> = {
    buffers: new Set(),
    textures: new Set(),
    programs: new Set(),
    vertexArrays: new Set(),
  };

  return {
    frames,
    outsideFrame,
    get depthBits() {
      return depthBits;
    },
    recordDepthBits(read, effective) {
      depthBits = { read, effective };
    },
    recordRankUpload(slot, rank) {
      current?.rankUploads.push([slot, rank]);
    },
    recordStrokeWidth(name, width) {
      if (current) current.strokeWidths[name] = width;
    },
    beginFrame() {
      current = {
        index: nextIndex++,
        calls: [],
        glyphs: [],
        atlasFull: 0,
        drawnTableIds: [],
        drawnRowCounts: [],
        lod: null,
        glyphGenMs: 0,
        atlasCleared: 0,
        glyphPending: null,
        time: now ? now() : null,
        rankUploads: [],
        strokeWidths: {},
      };
    },
    endFrame() {
      if (current === null) throw new Error('endFrame() called without beginFrame()');
      const record = summarize(current);
      current = null;
      frames.push(record);
      if (frames.length > maxFrames) frames.splice(0, frames.length - maxFrames);
      return record;
    },
    setPipeline(name) {
      pipeline = name;
    },
    recordGlyph(char, font) {
      current?.glyphs.push({ char, font });
    },
    recordAtlasFull() {
      if (current) current.atlasFull++;
    },
    recordDrawn(tableIds, rowCounts) {
      if (!current) return;
      current.drawnTableIds = tableIds;
      current.drawnRowCounts = rowCounts;
    },
    recordLod(band) {
      if (current) current.lod = band;
    },
    recordGlyphTime(ms) {
      if (current) current.glyphGenMs += ms;
    },
    recordAtlasClear() {
      if (current) current.atlasCleared++;
    },
    recordGlyphPending(pending) {
      if (current) current.glyphPending = pending;
    },
    onCall(kind, name, bytes, instances) {
      if (current === null) {
        if (kind === 'draw') outsideFrame.drawCalls++;
        else outsideFrame.uploadBytes += bytes;
        return;
      }
      current.calls.push({ kind, name, pipeline, bytes, instances });
    },
    onResource(kind, handle, created) {
      if (handle === null || handle === undefined) return;
      if (created) live[kind].add(handle);
      else live[kind].delete(handle);
    },
    recordContextLost() {
      for (const set of Object.values(live)) set.clear();
    },
    liveResources: () => ({
      buffers: live.buffers.size,
      textures: live.textures.size,
      programs: live.programs.size,
      vertexArrays: live.vertexArrays.size,
    }),
    reset() {
      frames.length = 0;
      outsideFrame.drawCalls = 0;
      outsideFrame.uploadBytes = 0;
      current = null;
      pipeline = null;
      nextIndex = 1;
    },
  };
}

function summarize(draft: FrameDraft): FrameRecord {
  let drawCalls = 0;
  let instances = 0;
  let uploadBytes = 0;
  let uploadsAfterFirstDraw = 0;
  const drawCallsByPipeline: Record<string, number> = {};
  const instancesByPipeline: Record<string, number> = {};
  const uploadBytesByPipeline: Record<string, number> = {};
  for (const call of draft.calls) {
    if (call.kind === 'upload') {
      uploadBytes += call.bytes;
      if (call.pipeline !== null)
        uploadBytesByPipeline[call.pipeline] =
          (uploadBytesByPipeline[call.pipeline] ?? 0) + call.bytes;
      if (drawCalls > 0) uploadsAfterFirstDraw++;
      continue;
    }
    drawCalls++;
    instances += call.instances;
    if (call.pipeline !== null) {
      drawCallsByPipeline[call.pipeline] = (drawCallsByPipeline[call.pipeline] ?? 0) + 1;
      instancesByPipeline[call.pipeline] =
        (instancesByPipeline[call.pipeline] ?? 0) + call.instances;
    }
  }
  return {
    index: draft.index,
    drawCalls,
    instances,
    uploadBytes,
    uploadsAfterFirstDraw,
    calls: draft.calls,
    drawCallsByPipeline,
    instancesByPipeline,
    glyphsGenerated: draft.glyphs,
    atlasFull: draft.atlasFull,
    drawnTableIds: draft.drawnTableIds,
    drawnRowCounts: draft.drawnRowCounts,
    lod: draft.lod,
    glyphGenMs: draft.glyphGenMs,
    atlasCleared: draft.atlasCleared,
    glyphPending: draft.glyphPending,
    time: draft.time,
    uploadBytesByPipeline,
    rankUploads: draft.rankUploads,
    strokeWidths: draft.strokeWidths,
  };
}

// WebGL 상수(명세 값). 래퍼는 컨텍스트 객체의 상수를 읽지 않고 이 값으로 바이트를 계산한다.
const FORMAT_CHANNELS: Readonly<Record<number, number>> = {
  0x1903: 1, // RED
  0x8d94: 1, // RED_INTEGER
  0x1906: 1, // ALPHA
  0x1909: 1, // LUMINANCE
  0x8227: 2, // RG
  0x8228: 2, // RG_INTEGER
  0x190a: 2, // LUMINANCE_ALPHA
  0x1907: 3, // RGB
  0x8d98: 3, // RGB_INTEGER
  0x1908: 4, // RGBA
  0x8d99: 4, // RGBA_INTEGER
};
const TYPE_BYTES: Readonly<Record<number, number>> = {
  0x1400: 1, // BYTE
  0x1401: 1, // UNSIGNED_BYTE
  0x1402: 2, // SHORT
  0x1403: 2, // UNSIGNED_SHORT
  0x1404: 4, // INT
  0x1405: 4, // UNSIGNED_INT
  0x1406: 4, // FLOAT
  0x140b: 2, // HALF_FLOAT
};

const isView = (value: unknown): value is ArrayBufferView => ArrayBuffer.isView(value);

function elementBytes(view: ArrayBufferView): number {
  const perElement = (view as unknown as { BYTES_PER_ELEMENT?: number }).BYTES_PER_ELEMENT;
  return perElement ?? 1;
}

/** bufferData(target, sizeOrData, usage, srcOffset?, length?) */
function bufferDataBytes(args: readonly unknown[]): number {
  const data = args[1];
  if (typeof data === 'number') return data;
  if (!isView(data)) return 0;
  return viewBytes(data, args[3], args[4]);
}

/** bufferSubData(target, dstOffset, srcData, srcOffset?, length?) */
function bufferSubDataBytes(args: readonly unknown[]): number {
  const data = args[2];
  return isView(data) ? viewBytes(data, args[3], args[4]) : 0;
}

function viewBytes(view: ArrayBufferView, srcOffset: unknown, length: unknown): number {
  const per = elementBytes(view);
  if (typeof length === 'number' && length > 0) return length * per;
  const offset = typeof srcOffset === 'number' ? srcOffset * per : 0;
  return Math.max(0, view.byteLength - offset);
}

function pixelBytes(format: unknown, type: unknown): number {
  const channels = FORMAT_CHANNELS[format as number] ?? 4;
  const bytes = TYPE_BYTES[type as number] ?? 1;
  return channels * bytes;
}

function sourceBytes(source: unknown): number {
  const s = source as { width?: number; height?: number } | null;
  return s && typeof s.width === 'number' && typeof s.height === 'number'
    ? s.width * s.height * 4
    : 0;
}

/** texImage2D: 9인자 이상(크기 지정) 또는 6인자(TexImageSource) */
function texImage2DBytes(args: readonly unknown[]): number {
  if (args.length >= 8 && typeof args[3] === 'number' && typeof args[4] === 'number') {
    return (args[3] as number) * (args[4] as number) * pixelBytes(args[6], args[7]);
  }
  return sourceBytes(args[5]);
}

/** texSubImage2D: 9인자(크기 지정) 또는 7인자(TexImageSource) */
function texSubImage2DBytes(args: readonly unknown[]): number {
  if (args.length >= 9) {
    return (args[4] as number) * (args[5] as number) * pixelBytes(args[6], args[7]);
  }
  return sourceBytes(args[6]);
}

const UPLOADS: Readonly<Record<string, (args: readonly unknown[]) => number>> = {
  bufferData: bufferDataBytes,
  bufferSubData: bufferSubDataBytes,
  texImage2D: texImage2DBytes,
  texSubImage2D: texSubImage2DBytes,
};

/** 그리기 호출의 인스턴스 수 위치. 인스턴싱이 아닌 호출은 1로 센다 */
const DRAWS: Readonly<Record<string, number | null>> = {
  drawArrays: null,
  drawElements: null,
  drawArraysInstanced: 3,
  drawElementsInstanced: 4,
};

/** GPU 리소스 만들기·지우기 메서드 → 종류 (AC-ENG-011 살아 있는 리소스 수) */
const RESOURCES: readonly (readonly [GLResourceKind, string, string])[] = [
  ['buffers', 'createBuffer', 'deleteBuffer'],
  ['textures', 'createTexture', 'deleteTexture'],
  ['programs', 'createProgram', 'deleteProgram'],
  ['vertexArrays', 'createVertexArray', 'deleteVertexArray'],
];

// @MX:WARN: [AUTO] 컨텍스트 객체의 메서드를 제자리에서 덮어쓴다. 같은 컨텍스트에 두 번 씌우면 이중 기록된다.
// @MX:REASON: 프록시는 모든 속성 접근을 가로채 느리고, 렌더러가 컨텍스트 하나만 만들므로 제자리 교체가 가장 단순하다
/**
 * 컨텍스트의 그리기·업로드 메서드를 기록 함수로 감싼다. 같은 객체를 돌려준다.
 * 개발·시험 빌드 전용이며 배포 빌드에서는 호출 코드가 지워진다.
 */
export function instrumentGL<T extends object>(gl: T, recorder: GLRecorder): T {
  const target = gl as unknown as Record<string, unknown>;
  for (const [name, bytesOf] of Object.entries(UPLOADS)) {
    const original = target[name] as (...args: unknown[]) => unknown;
    target[name] = (...args: unknown[]): unknown => {
      recorder.onCall('upload', name, bytesOf(args), 0);
      return original.apply(gl, args);
    };
  }
  for (const [name, instanceArg] of Object.entries(DRAWS)) {
    const original = target[name] as (...args: unknown[]) => unknown;
    target[name] = (...args: unknown[]): unknown => {
      const instances = instanceArg === null ? 1 : (args[instanceArg] as number);
      recorder.onCall('draw', name, 0, instances);
      return original.apply(gl, args);
    };
  }
  for (const [kind, create, remove] of RESOURCES) {
    const originalCreate = target[create] as (...args: unknown[]) => unknown;
    target[create] = (...args: unknown[]): unknown => {
      const handle = originalCreate.apply(gl, args);
      recorder.onResource(kind, handle, true);
      return handle;
    };
    const originalDelete = target[remove] as (...args: unknown[]) => unknown;
    target[remove] = (...args: unknown[]): unknown => {
      recorder.onResource(kind, args[0], false);
      return originalDelete.apply(gl, args);
    };
  }
  // 컨텍스트를 잃으면 그 컨텍스트의 리소스는 모두 사라진다. 엔진과 따로, 캔버스 이벤트를 직접 듣는다(캡처 단계라 엔진보다 먼저)
  const canvas = target.canvas as
    { addEventListener?: (type: string, fn: () => void, capture?: boolean) => void } | undefined;
  if (canvas && typeof canvas.addEventListener === 'function') {
    canvas.addEventListener('webglcontextlost', () => recorder.recordContextLost(), true);
  }
  return gl;
}
