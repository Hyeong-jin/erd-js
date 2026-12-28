// PNG 만들기 (plan.ts의 짝). 보고 있는 엔진은 건드리지 않는다: 화면 밖에 읽기 전용 엔진을 하나 더 만들어
// 같은 문서를 넣고, 칸(1,024 px)마다 화면을 옮겨 읽은 픽셀을 2D 캔버스에 이어 붙인 뒤 빈 가장자리를 잘라 PNG로 바꾼다.
// 픽셀 비율을 1로 고정하므로(lowEnd) 배율이 곧 그림 배율이고, 어느 화면에서 만들어도 크기가 같다.
import { createErd, type CreateErdOptions } from '../editor/create-erd.js';
import type { ErdEditor } from '../editor/types.js';
import { editorHost } from '../editor/ui-host.js';
import { IMAGE_SCALE, contentBox, cropBox, imagePlan, union, type PixelBox } from './plan.js';

const TILE = 1024;
/** 한 칸을 읽는 간격과 횟수. 화면을 옮긴 뒤 두 번째 프레임부터 글자를 새로 만들므로 세 번은 읽고, 앞 프레임과 같아지면 끝낸다 */
const FRAME_MS = 16;
const MIN_READS = 3;
const TILE_TIMEOUT_MS = 3000;
/** 자리 없는 테이블의 자동 배치를 기다리는 한도 */
const LAYOUT_TIMEOUT_MS = 10_000;

/** 그릴 문서와 모양. 테마·토큰·글꼴은 보고 있는 에디터에 준 createErd 옵션과 같은 값을 준다 */
export interface CaptureRequest extends Pick<CreateErdOptions, 'theme' | 'themeTokens' | 'fonts'> {
  /** erd 텍스트(`editor.serialize('erd')`) */
  readonly text: string;
  /** 주제 영역 ID. null이면 전체 */
  readonly subjectAreaId: string | null;
}

/** 실패한 까닭: 문서를 읽지 못함, 없는 주제 영역, 그릴 것이 없음, 자동 배치가 끝나지 않음, 화면을 읽거나 PNG로 바꾸지 못함 */
export type ImageErrorCode = 'load' | 'area' | 'empty' | 'layout' | 'draw';

export class ImageError extends Error {
  readonly code: ImageErrorCode;
  constructor(code: ImageErrorCode, message: string) {
    super(message);
    this.name = 'ImageError';
    this.code = code;
  }
}

export interface CapturedImage {
  /** image/png */
  readonly blob: Blob;
  /** 너무 커서 배율을 낮췄는가 */
  readonly reduced: boolean;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

const sameFrame = (a: ImageData | null, b: ImageData): boolean => {
  if (!a || a.width !== b.width || a.height !== b.height) return false;
  const words = (image: ImageData): Uint32Array =>
    new Uint32Array(image.data.buffer, image.data.byteOffset, image.data.byteLength >> 2);
  const [x, y] = [words(a), words(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
};

/** 글자까지 다 그려진 프레임 */
async function settledFrame(editor: ErdEditor): Promise<ImageData> {
  const start = performance.now();
  let previous: ImageData | null = null;
  for (let reads = 1; ; reads++) {
    const frame = editor.readFrame();
    if (!frame) throw new ImageError('draw', 'the frame could not be read');
    if (reads >= MIN_READS && sameFrame(previous, frame)) return frame;
    if (performance.now() - start > TILE_TIMEOUT_MS) return frame;
    previous = frame;
    await wait(FRAME_MS);
  }
}

/** 자리 없는 테이블이 있으면 자동 배치가 끝날 때까지 기다린다 */
async function placed(editor: ErdEditor): Promise<void> {
  const start = performance.now();
  const missing = (): boolean =>
    (JSON.parse(editor.serialize('json')) as { tables: { position?: unknown }[] }).tables.some(
      (t) => t.position === undefined,
    );
  while (missing()) {
    if (performance.now() - start > LAYOUT_TIMEOUT_MS)
      throw new ImageError('layout', 'automatic layout did not finish');
    await wait(50);
  }
}

const canvasOf = (width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new ImageError('draw', 'no 2D canvas for the picture');
  return [canvas, context];
};

/** 다이어그램(또는 주제 영역) 하나를 PNG로 만든다. 그릴 것이 없거나 읽지 못하면 ImageError를 던진다 */
export async function captureImage(request: CaptureRequest): Promise<CapturedImage> {
  const host = document.createElement('div');
  host.inert = true;
  host.style.cssText = `position:fixed;left:-${2 * TILE}px;top:0;width:${TILE}px;height:${TILE}px`;
  document.body.append(host);
  let editor: ErdEditor | null = null;
  try {
    editor = createErd(host, {
      ...(request.theme && { theme: request.theme }),
      ...(request.themeTokens && { themeTokens: request.themeTokens }),
      ...(request.fonts && { fonts: request.fonts }),
      readOnly: true,
      lowEnd: { maxPixelRatio: 1 },
    });
    const loaded = editor.load({
      format: 'erd',
      text: request.text,
      subjectAreaId: request.subjectAreaId,
    });
    if (!loaded.ok) throw new ImageError('load', loaded.reason.message);
    // 없는 영역이면 엔진이 전체를 보이므로 여기서 막는다
    if (editor.getView().subjectAreaId !== request.subjectAreaId)
      throw new ImageError('area', 'the subject area was not found');
    await placed(editor);
    const bounds = editor.getContentBounds();
    if (!bounds) throw new ImageError('empty', 'there is nothing to draw');

    const plan = imagePlan(bounds);
    editorHost(editor)?.setTitleScale?.(plan.scale);
    const [sheet, ink] = canvasOf(plan.width, plan.height);
    let background: number[] | null = null;
    let content: PixelBox | null = null;
    for (let top = 0; top < plan.height; top += TILE) {
      for (let left = 0; left < plan.width; left += TILE) {
        editor.setViewport({
          x: plan.x + left / plan.scale,
          y: plan.y + top / plan.scale,
          zoom: plan.scale,
        });
        const frame = await settledFrame(editor);
        // 첫 칸의 왼쪽 위는 둘레 여유 자리라 늘 바탕이다
        background ??= [...frame.data.subarray(0, 3)];
        ink.putImageData(frame, left, top);
        const box = contentBox(frame.data, frame.width, frame.height, background);
        if (box)
          content = union(content, {
            left: box.left + left,
            top: box.top + top,
            right: box.right + left,
            bottom: box.bottom + top,
          });
      }
    }
    if (!content) throw new ImageError('empty', 'there is nothing to draw');
    const crop = cropBox(content, plan);
    const [picture, pen] = canvasOf(crop.right - crop.left, crop.bottom - crop.top);
    pen.drawImage(sheet, -crop.left, -crop.top);
    const blob = await new Promise<Blob | null>((resolve) => picture.toBlob(resolve, 'image/png'));
    if (!blob) throw new ImageError('draw', 'the picture could not be encoded');
    return { blob, reduced: plan.scale < IMAGE_SCALE };
  } finally {
    editor?.release();
    host.remove();
  }
}
