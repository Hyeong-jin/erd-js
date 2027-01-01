// AI 모델 고르기 규칙. vscode를 import하지 않는다(REQ-VSC-024).

import type { AiModel, AiModelSettings } from '@erd-js/ai';

/** VS Code 모델 API가 알려 주는 것 가운데 고르는 데 쓰는 부분 */
export interface ModelInfo {
  readonly vendor: string;
  readonly id: string;
  readonly name: string;
  readonly maxInputTokens: number;
}

/** 안내문(문법 포함)만 약 4천 토큰이다. 이보다 작게 읽는 모델은 다이어그램이 조금만 커져도 모자란다 */
export const MIN_INPUT_TOKENS = 32_000;

/** 고를 수 있는 모델: 충분히 읽고, Copilot이 안에서 쓰는 보조 모델(copilot-…)이 아닌 것 */
export const usableModels = <M extends ModelInfo>(models: readonly M[]): M[] =>
  models.filter(
    (m) =>
      m.maxInputTokens >= MIN_INPUT_TOKENS &&
      !(m.vendor === 'copilot' && m.id.startsWith('copilot-')),
  );

/** 저장해 두는 모델 이름표 */
export const modelKey = (model: ModelInfo): string => `${model.vendor}/${model.id}`;

/** 모델을 고른 적이 없으면 Copilot을 쓴다. 모델도 Copilot이 고르는 자동(auto)이 먼저다 */
export const defaultModel = (keys: readonly string[]): string | undefined =>
  keys.find((key) => key === 'copilot/auto') ?? keys.find((key) => key.startsWith('copilot/'));

/**
 * 고를 수 있는 생각 깊이. VS Code는 모델마다 지원하는 깊이를 다른 확장에 알려 주지 않으므로 모두 보인다.
 * Copilot은 모델이 지원하지 않는 값을 버리고 기본값으로 답한다(1.147에서 확인)
 */
export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
/** 긴 컨텍스트를 가진 모델에서 고를 수 있는 보통 크기 */
export const STANDARD_CONTEXT = 200_000;

/** 화면에 보일 모델 */
export function modelOption(model: ModelInfo): AiModel {
  // 자동 고르기는 모델과 깊이를 스스로 정한다
  const auto = model.vendor === 'copilot' && model.id === 'auto';
  const max = model.maxInputTokens;
  return {
    id: modelKey(model),
    name: model.name,
    service: model.vendor === 'copilot' ? 'GitHub Copilot' : model.vendor,
    efforts: auto ? [] : EFFORTS,
    contexts: !auto && max > STANDARD_CONTEXT ? [STANDARD_CONTEXT, max] : [max],
  };
}

/** 요청에 실어 보낼 설정(Copilot이 읽는 이름). 모두 기본값이면 undefined */
export function requestConfiguration({
  effort,
  context,
}: AiModelSettings): Readonly<Record<string, string | number>> | undefined {
  if (effort === null && context === null) return undefined;
  return {
    ...(effort === null ? {} : { reasoningEffort: effort }),
    ...(context === null ? {} : { contextSize: context }),
  };
}

const REASONS: Readonly<Record<string, string>> = {
  NoPermissions: 'AI 모델을 쓰도록 허용되지 않았어요. 다시 요청하면 VS Code가 허용할지 물어요.',
  Blocked: '사용 한도를 넘었거나 막혀 있어요. 잠시 뒤 다시 하거나 다른 모델을 골라 주세요.',
  NotFound: '고른 모델을 찾지 못했어요. 다른 모델을 골라 주세요.',
};

/** 모델 오류를 사용자에게 보일 글로 */
export function modelErrorText(error: unknown): string {
  const code = String((error as { code?: unknown } | null)?.code ?? '');
  const detail = error instanceof Error ? error.message : String(error);
  if (/exceeds token limit/i.test(detail)) {
    return '보낼 내용이 이 모델이 한 번에 읽을 수 있는 양보다 커요. 테이블을 더 적게 고르거나 컨텍스트가 큰 모델을 골라 주세요. 사용량을 다 쓴 것은 아니에요.';
  }
  if ((error as { name?: unknown } | null)?.name === 'ChatQuotaExceeded') {
    return `GitHub Copilot 사용량을 다 썼어요. (${detail})`;
  }
  return REASONS[code] ?? detail;
}
