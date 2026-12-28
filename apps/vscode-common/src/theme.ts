// VS Code 테마 → 엔진 테마 (SPEC-VSCODE-001 REQ-VSC-018, design.md §4.5). 두 확장이 함께 쓴다:
// ERD 편집기(apps/vscode-extension)는 themeForKind를, 마크다운 미리보기(apps/vscode-markdown)는 EngineTheme 형식을 쓴다.
// 확장 호스트가 보내는 window.activeColorTheme.kind 숫자(init.themeKind, theme 메시지) 하나만 기준으로 한다.
// 웹뷰 body의 vscode-* 클래스는 쓰지 않는다(모순 X-4: 고대비 밝음 클래스 확인 여부가 관점마다 다르다).
// vscode를 import하지 않는다(REQ-VSC-024): ColorThemeKind 값은 숫자로 적는다.

/** 엔진 테마 이름(@erd-js/core ThemeName과 같은 값) */
export type EngineTheme = 'light' | 'dark';

/** vscode.ColorThemeKind.Dark */
const DARK = 2;
/** vscode.ColorThemeKind.HighContrast(어두운 고대비) */
const HIGH_CONTRAST = 3;

// @MX:NOTE: [AUTO] 테마 대응 표(design.md §4.5, 결정 T3): Light 1 → light, Dark 2 → dark, HighContrast 3 → dark,
// HighContrastLight 4 → light, 그 밖의 값(앞으로 VS Code가 더할 종류 포함) → light. 고대비 전용 엔진 테마는 후속 F-7이다
// @MX:SPEC: SPEC-VSCODE-001 REQ-VSC-018
/** ColorThemeKind 숫자를 엔진 테마로 바꾼다. 모르는 값은 밝은 테마 */
export function themeForKind(kind: number): EngineTheme {
  return kind === DARK || kind === HIGH_CONTRAST ? 'dark' : 'light';
}
