// 내장 UI 단추 이름 (SPEC-SITE-003 REQ-DOC-017, design.md §9). 페이지 문구는 단추 이름을 손으로 적지 않고 {label:키} 자리표를 쓴다.
// 이름은 내장 UI가 그 언어로 보이는 글 그대로다: 한국어는 core UI_LABELS, 영어는 사이트의 UI_LABELS_EN.
import { UI_LABELS, type UiLabels } from '@erd-js/core/ui';
import { UI_LABELS_EN } from '../demos/ui-labels-en';
import type { Lang } from '../i18n/i18n';

export type UiLabelKey = keyof UiLabels;

/** 시험이 바꿔 끼운 표(AC-DOC-017 (2)). 배포 코드는 쓰지 않는다 */
let override: Partial<Record<Lang, UiLabels>> | null = null;

const tableFor = (lang: Lang): UiLabels =>
  override?.[lang] ?? (lang === 'ko' ? UI_LABELS : UI_LABELS_EN);

export function uiLabel(lang: Lang, key: UiLabelKey): string {
  return tableFor(lang)[key];
}

/** 문구 안의 {label:키}를 그 언어의 내장 UI 이름으로 바꾼다. 모르는 키는 그대로 둔다(시험이 남은 자리표를 잡는다) */
export function withUiLabels(text: string, lang: Lang): string {
  const table = tableFor(lang);
  return text.replace(/\{label:(\w+)\}/g, (match, key: string) =>
    key in table ? table[key as UiLabelKey] : match,
  );
}

/** 시험 고리: 언어별 표를 바꿔 끼운다. null이면 실제 표로 되돌린다 */
export function setUiLabelsForTests(tables: Partial<Record<Lang, UiLabels>> | null): void {
  override = tables;
}
