// 다른 확장이 더한 AI 서비스의 경계 검사.
// 상대 확장은 우리 타입 검사를 거치지 않을 수 있으므로 모양을 보고, 읽은 모델은 아는 필드만 옮긴다. vscode를 import하지 않는다(REQ-VSC-024).
import type { AiModel, AiService } from '@erd-js/ai';

/** 이보다 늦게 답하면 목록에서 뺀다: 한 서비스가 멈춰도 다른 모델은 고를 수 있어야 한다 */
export const LIST_TIMEOUT = 10_000;

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null;
const isName = (value: unknown): value is string => typeof value === 'string' && value !== '';
const isFunction = (value: unknown): boolean => typeof value === 'function';

function within<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timed out')), LIST_TIMEOUT);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** 모양이 맞는 모델만 옮긴다. 어느 서비스로 보내는지 보이게 이름 뒤에 서비스 이름을 붙인다 */
function modelOf(value: unknown, service: string): AiModel[] {
  if (!isFields(value) || !isName(value.id) || !isName(value.name)) return [];
  const { id, name, efforts, effortsExact, contexts, notice } = value;
  return [
    {
      id,
      name: `${name} (${service})`,
      efforts: Array.isArray(efforts) ? efforts.filter(isName) : [],
      effortsExact: effortsExact === true,
      contexts: Array.isArray(contexts)
        ? contexts.filter((c): c is number => Number.isInteger(c) && c > 0)
        : [],
      ...(isFields(notice) &&
        isName(notice.text) &&
        isName(notice.link) &&
        isName(notice.url) && {
          notice: { text: notice.text, link: notice.link, url: notice.url },
        }),
    },
  ];
}

/** 받은 서비스를 검사해 안전하게 부를 수 있는 모양으로 감싼다. 모양이 다르면 던진다 */
export function externalService(service: AiService): AiService {
  const given: unknown = service;
  const account = isFields(given) ? given.account : undefined;
  if (
    !isFields(given) ||
    typeof given.id !== 'string' ||
    !/^[a-z0-9][a-z0-9-]*$/.test(given.id) ||
    !isName(given.name) ||
    !isFunction(given.models) ||
    !isFunction(given.connect) ||
    !(given.onDidChange === undefined || isFunction(given.onDidChange)) ||
    !(
      account === undefined ||
      (isFields(account) &&
        (account.kind === 'key' || account.kind === 'login') &&
        (account.label === undefined || isName(account.label)) &&
        ['connected', 'connect', 'disconnect'].every((name) => isFunction(account[name])))
    )
  ) {
    throw new TypeError('registerAiService: the service does not have the expected shape');
  }
  const { id, name } = service;
  return {
    id,
    name,
    async models() {
      const list: unknown = await within(Promise.resolve(service.models()));
      return Array.isArray(list) ? list.flatMap((m) => modelOf(m, name)) : [];
    },
    connect: (model, settings) => service.connect(model, settings),
    ...(service.account && {
      account: {
        kind: service.account.kind,
        ...(service.account.label && { label: service.account.label }),
        connected: async () =>
          (await within(Promise.resolve(service.account?.connected()))) === true,
        connect: async () => service.account?.connect(),
        disconnect: async () => service.account?.disconnect?.(),
      },
    }),
    ...(service.onDidChange && {
      onDidChange: (listener: () => void) =>
        service.onDidChange?.(() => listener()) ?? { dispose: () => undefined },
    }),
  };
}
