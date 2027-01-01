// AI 서비스를 등록하고, 모델 목록과 연결을 한데 모은다.
// 여러 서비스를 함께 쓰는 호스트(VS Code 확장 등)가 쓴다. 키와 로그인은 서비스가 맡고, 여기서는 다루지 않는다.
import type {
  AiBackend,
  AiConnection,
  AiModel,
  AiModelOption,
  AiModelSettings,
  AiProvider,
} from './types.ts';

/** 사용자가 잇고 끊는 계정이나 키. 묻고 두는 일은 서비스가 한다 */
export interface AiAccount {
  /** 화면의 단추 문구를 정한다: API 키를 넣는가, 로그인하는가 */
  readonly kind: 'key' | 'login';
  /** 잇는 단추의 글. 서비스가 정한 문구가 있을 때 쓴다 */
  readonly label?: string;
  connected(): Promise<boolean>;
  connect(): Promise<void>;
  /** 없으면 이어진 뒤에 끊는 단추가 없다(다른 곳에서 로그아웃하는 계정) */
  disconnect?(): Promise<void>;
}

/** 붙일 수 있는 AI 서비스 하나 */
export interface AiService extends Pick<AiBackend, 'models'> {
  readonly id: string;
  readonly name: string;
  /** 없으면 화면에 잇는 단추가 없다(이미 로그인되어 있는 곳의 모델 등) */
  readonly account?: AiAccount;
  /** 고른 모델과 잇는다. models()가 알려 준 모델로만 부른다 */
  connect(model: string, settings: AiModelSettings): AiProvider | Promise<AiProvider>;
  /** 모델 목록이나 연결 상태가 바뀌면 알린다 */
  onDidChange?(listener: () => void): { dispose(): void };
}

/** 저장해 둔 모델과 모델마다의 설정 */
export interface AiSaved {
  readonly model?: string | undefined;
  readonly settings: Readonly<Record<string, Partial<AiModelSettings>>>;
}

/** 저장해 둔 설정에서 지금 모델에 맞는 것만 남긴다 */
export function fitSettings(
  { efforts, contexts }: Pick<AiModel, 'efforts' | 'contexts'>,
  { effort = null, context = null }: Partial<AiModelSettings> = {},
): AiModelSettings {
  return {
    effort: effort !== null && efforts.includes(effort) ? effort : null,
    // 최대 크기는 조금씩 달라질 수 있으므로, 목록에 없는 크기면 지금의 최대로 본다
    context:
      context === null || contexts.length < 2
        ? null
        : contexts.includes(context)
          ? context
          : (contexts.at(-1) ?? null),
  };
}

export interface AiServicesOptions {
  readonly saved: () => AiSaved;
  /** 목록이나 연결 상태가 바뀌었다 */
  readonly onChange: () => void;
  /** 한 서비스가 목록을 읽지 못했다. 나머지 서비스는 그대로 보인다 */
  readonly warn?: (text: string) => void;
  /** 모델을 고른 적이 없을 때 쓸 서비스와, 그 서비스의 모델에서 하나를 고르는 규칙 */
  readonly fallback?: {
    readonly service: string;
    pick(models: readonly string[]): string | undefined;
  };
  /** 고른 모델의 서비스를 사용자가 끊었다. 저장한 모델을 지우면 기본 모델로 돌아간다 */
  readonly forget?: () => void | Promise<void>;
}

export class AiServices {
  private readonly entries: { readonly service: AiService; readonly prefix: string }[] = [];

  constructor(private readonly options: AiServicesOptions) {}

  /**
   * 서비스를 더하고, 빼는 함수를 돌려준다. 같은 id가 이미 있으면 던진다.
   * prefix는 저장하는 모델 ID 앞에 붙어 서비스끼리 모델이 겹치지 않게 한다
   */
  add(service: AiService, prefix = `service/${service.id}/`): () => void {
    if (this.entries.some((e) => e.service.id === service.id)) {
      throw new Error(`AI service "${service.id}" is already registered`);
    }
    const entry = { service, prefix };
    this.entries.push(entry);
    const watching = service.onDidChange?.(() => this.options.onChange());
    this.options.onChange();
    return () => {
      const at = this.entries.indexOf(entry);
      if (at < 0) return;
      this.entries.splice(at, 1);
      watching?.dispose();
      this.options.onChange();
    };
  }

  /** 화면에 보일 모델과 연결. 등록한 차례대로 보인다 */
  async list(): Promise<{
    readonly model: string | null;
    readonly models: AiModelOption[];
    readonly connections: AiConnection[];
  }> {
    const all = await Promise.all(
      this.entries.map(async ({ service, prefix }) => {
        const { id, name, account } = service;
        const guard = async <T>(read: () => Promise<T>, otherwise: T): Promise<T> => {
          try {
            return await read();
          } catch (error) {
            this.options.warn?.(`AI service ${id}: ${String(error)}`);
            return otherwise;
          }
        };
        const [models, connected] = await Promise.all([
          guard(() => service.models(), []),
          account ? guard(() => account.connected(), false) : false,
        ]);
        return {
          id,
          models: models.map((m) => ({ service: name, ...m, id: prefix + m.id })),
          connections:
            account && !(connected && !account.disconnect)
              ? [
                  {
                    id,
                    name,
                    connected,
                    kind: account.kind,
                    ...(account.label && { label: account.label }),
                  },
                ]
              : [],
        };
      }),
    );
    // 목록을 읽는 사이에 모델을 고를 수 있으므로 저장한 것은 맨 나중에 읽는다
    const { model: saved, settings } = this.options.saved();
    const { fallback } = this.options;
    // 고른 모델을 잠깐 못 쓰는 때에는 바꾸지 않는다: 내용이 고르지 않은 서비스로 가면 안 된다
    const model =
      saved ??
      fallback?.pick(all.find((s) => s.id === fallback.service)?.models.map((m) => m.id) ?? []);
    const models = all.flatMap((s) =>
      s.models.map((m): AiModelOption => ({ ...m, ...fitSettings(m, settings[m.id]) })),
    );
    return {
      models,
      model: models.some((m) => m.id === model) ? (model ?? null) : null,
      connections: all.flatMap((s) => s.connections),
    };
  }

  private async defaultModel(): Promise<string | undefined> {
    const { fallback } = this.options;
    const entry = this.entries.find((e) => e.service.id === fallback?.service);
    if (!fallback || !entry) return undefined;
    return fallback.pick((await entry.service.models()).map((m) => entry.prefix + m.id));
  }

  /** 저장해 둔 모델(없으면 기본 모델)과 잇는다. 지금 쓸 수 없는 모델이면 null */
  async provider(): Promise<AiProvider | null> {
    const { model, settings } = this.options.saved();
    const key = model ?? (await this.defaultModel());
    if (key === undefined) return null;
    // 접두사가 없는 서비스는 모든 ID와 맞으므로 맨 뒤에 본다
    const matching = this.entries
      .filter((e) => key.startsWith(e.prefix))
      .sort((a, b) => b.prefix.length - a.prefix.length);
    for (const { service, prefix } of matching) {
      const found = (await service.models()).find((m) => prefix + m.id === key);
      if (found) return service.connect(found.id, fitSettings(found, settings[key]));
    }
    return null;
  }

  /** 화면에서 누른 대로 계정을 잇거나 끊는다 */
  async setConnected(id: string, on: boolean): Promise<void> {
    const entry = this.entries.find((e) => e.service.id === id);
    const account = entry?.service.account;
    if (!account) return;
    if (on) return account.connect();
    await account.disconnect?.();
    // 지울지 묻는 창에서 그만뒀으면 그대로 둔다
    if (!this.options.saved().model?.startsWith(entry.prefix) || (await account.connected()))
      return;
    await this.options.forget?.();
    this.options.onChange();
  }
}
