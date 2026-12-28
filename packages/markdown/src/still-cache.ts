// 클릭 방식의 블록 이미지 캐시 (SPEC-MDVIEW-001 design.md §6, REQ-MDV-014~017).
// 캐시 키, 읽은 이미지 크기 검사, 저장소 호출(실패는 "항목 없음"), 무손실 인코딩(2D 캔버스 toBlob PNG), 해독 두 경로.
// 패키지는 저장 방식·수명·용량을 모른다: 호스트가 넘긴 ErdImageStore의 get·set만 부른다.
// 모듈 최상위에는 상수와 함수 정의만 둔다(Node import 안전). 브라우저 전역은 함수 안에서만 쓴다.

/** 호스트가 넘기는 이미지 저장소(REQ-MDV-014). 거부·예외는 "항목 없음"으로 다룬다(REQ-MDV-016) */
export interface ErdImageStore {
  /** 키의 이미지. 없으면 null */
  get(key: string): Promise<Blob | null>;
  /** 키에 이미지를 쓴다 */
  set(key: string, image: Blob): Promise<void>;
}

/** 캐시 키 입력(design.md §6.1) */
export interface CacheKeyInput {
  /** 블록 원문(최종 erd 텍스트) */
  readonly text: string;
  /** 엔진 테마 이름 */
  readonly theme: string;
  /** 자리 CSS 폭·높이(정수 px) */
  readonly width: number;
  readonly height: number;
  /** 창의 devicePixelRatio */
  readonly pixelRatio: number;
  /** 호스트 엔진 버전 문자열 */
  readonly version: string;
}

/** FNV-1a 32비트(시작값을 받아 두 갈래로 쓴다) */
function fnv1a(text: string, seed: number): number {
  let h = seed;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
const hex8 = (n: number): string => n.toString(16).padStart(8, '0');

// @MX:NOTE: [AUTO] 캐시 키(design.md §6.1, 결정 D1·D6) — 픽셀 비율은 창의 devicePixelRatio다. 엔진의 실제 비율(lowEnd 등 호스트 옵션으로 정함)은
// 엔진을 만들기 전에 알 수 없으므로, 그림을 바꾸는 호스트 엔진 옵션은 버전 문자열이 대표한다는 계약이다(호스트가 그런 옵션을 바꾸면 버전도 바꾼다).
// 원문과 버전은 FNV-1a 두 갈래(64비트)로 해시하고 원문 길이로 경계를 고정한다. 나머지는 사람이 읽게 그대로 적는다
/** 블록 이미지의 캐시 키: `v1:<16진 16자>:<원문 길이>:<테마>:<폭>x<높이>@<비율>` */
export function cacheKey(input: CacheKeyInput): string {
  const hashed = `${input.text}\u0000${input.version}`;
  const digest = hex8(fnv1a(hashed, 0x811c9dc5)) + hex8(fnv1a(hashed, 0x9e3779b9));
  return `v1:${digest}:${input.text.length}:${input.theme}:${input.width}x${input.height}@${input.pixelRatio}`;
}

/** 저장소 호출 감싸기: 거부·예외·Blob이 아닌 값은 모두 "항목 없음"이고, 처음 실패 때만 경고를 한 번 낸다(REQ-MDV-016) */
export interface SafeStore {
  get(key: string): Promise<Blob | null>;
  set(key: string, image: Blob): void;
}

export function safeStore(store: ErdImageStore): SafeStore {
  let warned = false;
  const fail = (error: unknown): null => {
    if (!warned) {
      warned = true;
      console.warn('[erd-js] image store failed; continuing without it:', error);
    }
    return null;
  };
  return {
    get(key) {
      try {
        return Promise.resolve(store.get(key)).then(
          (value) => (value instanceof Blob ? value : null),
          fail,
        );
      } catch (error) {
        return Promise.resolve(fail(error));
      }
    },
    set(key, image) {
      try {
        Promise.resolve(store.set(key, image)).catch(fail);
      } catch (error) {
        fail(error);
      }
    },
  };
}

/** 해독한 그림(2D 캔버스 drawImage에 넣을 수 있다) */
export interface DecodedImage {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

// @MX:NOTE: [AUTO] 해독 두 경로(design.md §6.2, R2) — createImageBitmap(Blob)이 먼저, 없거나 거부하면 FileReader로 data: URL을 만들어 Image로 해독한다.
// blob: URL은 쓰지 않는다(VS Code 미리보기 img-src가 막는다). 어느 경로가 미리보기에서 되는지는 M3 스파이크 S2가 본다. 둘 다 실패하면 null(항목 없음)
/** 압축 이미지를 해독한다. 실패하면 null */
export async function decodeImage(blob: Blob): Promise<DecodedImage | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    return { source: bitmap, width: bitmap.width, height: bitmap.height };
  } catch {
    // 대체 경로로 간다(createImageBitmap 없음·거부)
  }
  try {
    const url = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = reject;
      image.src = url;
    });
    return { source: image, width: image.naturalWidth, height: image.naturalHeight };
  } catch {
    return null;
  }
}

/** 해독한 그림을 2D 캔버스에 그 크기로 그린다(해독한 비트맵은 닫는다) */
export function drawDecoded(canvas: HTMLCanvasElement, image: DecodedImage): void {
  canvas.width = image.width;
  canvas.height = image.height;
  canvas.getContext('2d')?.drawImage(image.source, 0, 0);
  if ('close' in image.source) image.source.close();
}

/** 표시 캔버스를 무손실 압축 이미지(PNG)로 인코딩한다. 실패하거나 비었으면 null(원시 픽셀을 그대로 둔다) */
export function encodeCanvas(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob && blob.size > 0 ? blob : null), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

/** 읽은 이미지(픽셀)의 가로세로 비가 자리 CSS 크기의 비와 1 px 반올림 안에서 같은가(spec.md §4.3 입력 신뢰) */
export function fitsFrame(
  width: number,
  height: number,
  frameWidth: number,
  frameHeight: number,
): boolean {
  if (!(width > 0 && height > 0 && frameWidth > 0 && frameHeight > 0)) return false;
  return Math.abs(height - (width * frameHeight) / frameWidth) <= 1;
}
