// 시험용 가짜 WebGL2 컨텍스트 (SPEC-ENGINE-001 T-001).
// 진짜 GPU 없이 Node에서 렌더러·계측 래퍼를 돌리려고 쓴다. 모든 메서드 호출을 `log`에 이름과 인자로 남긴다.
// 알려진 상수는 WebGL2 명세의 실제 값을 쓰고, 모르는 대문자 이름은 고유한 가짜 숫자를 돌려준다.

export interface FakeGLCall {
  readonly name: string;
  readonly args: readonly unknown[];
}

export interface FakeGLOptions {
  /** `getExtension`이 돌려줄 확장. 없으면 null */
  readonly extensions?: Record<string, object>;
  /** `getParameter`가 돌려줄 값(상수 숫자 → 값) */
  readonly parameters?: Record<number, unknown>;
  /** 컴파일·링크 실패를 흉내 낸다 */
  readonly failCompile?: boolean;
  readonly failLink?: boolean;
  readonly drawingBufferWidth?: number;
  readonly drawingBufferHeight?: number;
}

export type FakeGL = WebGL2RenderingContext & {
  readonly log: FakeGLCall[];
  /** 이름이 같은 호출만 골라낸다 */
  calls(name: string): FakeGLCall[];
};

export const GL = {
  POINTS: 0x0000,
  TRIANGLES: 0x0004,
  TRIANGLE_STRIP: 0x0005,
  ARRAY_BUFFER: 0x8892,
  ELEMENT_ARRAY_BUFFER: 0x8893,
  STATIC_DRAW: 0x88e4,
  DYNAMIC_DRAW: 0x88e8,
  FLOAT: 0x1406,
  HALF_FLOAT: 0x140b,
  UNSIGNED_BYTE: 0x1401,
  UNSIGNED_SHORT: 0x1403,
  UNSIGNED_INT: 0x1405,
  TEXTURE_2D: 0x0de1,
  TEXTURE0: 0x84c0,
  RED: 0x1903,
  R8: 0x8229,
  RG: 0x8227,
  RGB: 0x1907,
  RGBA: 0x1908,
  RGBA8: 0x8058,
  ALPHA: 0x1906,
  LUMINANCE: 0x1909,
  LUMINANCE_ALPHA: 0x190a,
  VERTEX_SHADER: 0x8b31,
  FRAGMENT_SHADER: 0x8b30,
  COMPILE_STATUS: 0x8b81,
  LINK_STATUS: 0x8b82,
  COLOR_BUFFER_BIT: 0x4000,
  BLEND: 0x0be2,
  DEPTH_TEST: 0x0b71,
  SRC_ALPHA: 0x0302,
  ONE_MINUS_SRC_ALPHA: 0x0303,
  ONE: 1,
  TEXTURE_MIN_FILTER: 0x2801,
  TEXTURE_MAG_FILTER: 0x2800,
  TEXTURE_WRAP_S: 0x2802,
  TEXTURE_WRAP_T: 0x2803,
  LINEAR: 0x2601,
  CLAMP_TO_EDGE: 0x812f,
  UNPACK_ALIGNMENT: 0x0cf5,
  MAX_TEXTURE_SIZE: 0x0d33,
  DEPTH_BITS: 0x0d56,
  VERSION: 0x1f02,
} as const;

/** 가짜 WebGL2 컨텍스트를 만든다 */
export function createFakeGL(options: FakeGLOptions = {}): FakeGL {
  const log: FakeGLCall[] = [];
  let unknownConstant = 0x7f000000;
  const unknownConstants = new Map<string, number>();
  const own: Record<string | symbol, unknown> = {
    ...GL,
    log,
    calls: (name: string) => log.filter((c) => c.name === name),
    drawingBufferWidth: options.drawingBufferWidth ?? 300,
    drawingBufferHeight: options.drawingBufferHeight ?? 150,
  };

  const results: Record<string, (...args: unknown[]) => unknown> = {
    createBuffer: () => ({ kind: 'buffer' }),
    createTexture: () => ({ kind: 'texture' }),
    createVertexArray: () => ({ kind: 'vao' }),
    createShader: () => ({ kind: 'shader' }),
    createProgram: () => ({ kind: 'program' }),
    getShaderParameter: () => !options.failCompile,
    getProgramParameter: () => !options.failLink,
    getShaderInfoLog: () => (options.failCompile ? 'fake compile error' : ''),
    getProgramInfoLog: () => (options.failLink ? 'fake link error' : ''),
    getUniformLocation: (_program, name) => ({ kind: 'uniform', name }),
    getAttribLocation: () => 0,
    getExtension: (name) => options.extensions?.[name as string] ?? null,
    getParameter: (pname) => options.parameters?.[pname as number] ?? null,
    isContextLost: () => false,
  };

  const target = own;
  return new Proxy(target, {
    get(t, prop) {
      if (prop in t) return t[prop];
      if (typeof prop !== 'string') return undefined;
      if (/^[A-Z0-9_]+$/.test(prop)) {
        let value = unknownConstants.get(prop);
        if (value === undefined) {
          value = unknownConstant++;
          unknownConstants.set(prop, value);
        }
        return value;
      }
      const fn = (...args: unknown[]): unknown => {
        log.push({ name: prop, args });
        return results[prop]?.(...args);
      };
      t[prop] = fn;
      return fn;
    },
  }) as unknown as FakeGL;
}
