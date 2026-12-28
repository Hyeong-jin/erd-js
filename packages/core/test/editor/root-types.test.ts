import { describe, expect, it } from 'vitest';
import type {
  CellField,
  CellRect,
  CreateErdOptions,
  EditRequest,
  ErdEditor,
  ViewInsets,
  WorldRect,
} from '../../src/index.js';
import { createErd } from '../../src/index.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// SPEC-UI-003 M5 AC-TED-009 (7), SPEC-ENGINE-001 개정 E9: 루트 @erd-js/core가 칸 편집 타입 셋을 내보낸다.
// 판정은 타입 검사(pnpm --filter @erd-js/core typecheck)다. 세 타입을 루트에서 가져와 getCellRect 반환값과 editrequest 값에 대입한다.

describe('AC-TED-009 (7) 루트 타입 내보내기', () => {
  it('CellRect·CellField·EditRequest를 루트 진입점에서 가져와 공개 API 값에 쓸 수 있다', () => {
    const host = createFakeDomHost();
    const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
    const field: CellField = 'name';
    const rect: CellRect | null = editor.getCellRect('nope', field);
    const seen: EditRequest[] = [];
    const off = editor.on('editrequest', (request) => {
      const value: EditRequest = request;
      seen.push(value);
    });
    expect(rect).toBeNull();
    expect(seen).toEqual([]);
    off();
    editor.release();
  });
});

// SPEC-UI-005 AC-FIT-012 (5): 루트에서 WorldRect·ViewInsets를 가져오고, fitAll·fitSelection은 인자가 없으며,
// createErd 옵션에 여백·내용 범위 키가 없다(판정은 타입 검사).
type Exact<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const fitAllHasNoParams: Exact<Parameters<ErdEditor['fitAll']>, []> = true;
const fitSelectionHasNoParams: Exact<Parameters<ErdEditor['fitSelection']>, []> = true;
type InsetLikeOption = Extract<
  keyof CreateErdOptions,
  `${string}${'nset' | 'ontent' | 'ounds'}${string}`
>;
const noInsetOption: Exact<InsetLikeOption, never> = true;

describe('AC-FIT-012 (5) 루트 타입과 인자 없는 화면 맞춤', () => {
  it('WorldRect·ViewInsets를 루트에서 가져와 getContentBounds·getViewInsets 값에 쓸 수 있다', () => {
    const host = createFakeDomHost();
    const editor = createErd(host.container, { schema: keyboardSchema(), fonts: { webFonts: [] } });
    const bounds: WorldRect | null = editor.getContentBounds();
    const insets: ViewInsets = editor.getViewInsets();
    expect(bounds).not.toBeNull();
    expect(insets).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
    expect(fitAllHasNoParams && fitSelectionHasNoParams && noInsetOption).toBe(true);
    expect(editor.fitAll.length + editor.fitSelection.length).toBe(0);
    editor.release();
  });
});
