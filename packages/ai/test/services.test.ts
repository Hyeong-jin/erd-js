// AI 서비스 등록: 목록 합치기, 저장한 모델 찾기, 한 서비스의 실패가 다른 서비스를 막지 않는 것
import { describe, expect, it, vi } from 'vitest';
import { AiServices, fitSettings, type AiSaved, type AiService } from '../src/services.ts';
import type { AiModel, AiProvider } from '../src/types.ts';

const PROVIDER: AiProvider = {
  async *send() {},
};
const model = (id: string, more: Partial<AiModel> = {}): AiModel => ({
  id,
  name: id,
  efforts: ['low', 'high'],
  contexts: [100],
  ...more,
});
function service(id: string, models: AiModel[], more: Partial<AiService> = {}) {
  return {
    id,
    name: id.toUpperCase(),
    models: () => Promise.resolve(models),
    connect: vi.fn(() => PROVIDER),
    ...more,
  };
}
function setup(saved: AiSaved = { settings: {} }) {
  const onChange = vi.fn();
  const warn = vi.fn();
  return { onChange, warn, services: new AiServices({ saved: () => saved, onChange, warn }) };
}

describe('AI services', () => {
  it('lists the models of every service in order, with the settings saved for each', async () => {
    const { services } = setup({
      model: 'service/b/m',
      settings: { 'service/b/m': { effort: 'high' }, m: { effort: 'gone' } },
    });
    services.add(service('a', [model('m')]), '');
    services.add(service('b', [model('m')]));
    const { model: chosen, models, connections } = await services.list();
    expect(models.map((m) => [m.id, m.effort])).toEqual([
      ['m', null],
      ['service/b/m', 'high'],
    ]);
    expect(chosen).toBe('service/b/m');
    expect(connections).toEqual([]);
  });

  it('connects the saved model through its own service, even when another one has no prefix', async () => {
    const { services } = setup({
      model: 'service/b/m',
      settings: { 'service/b/m': { effort: 'low' } },
    });
    const a = service('a', [model('service/b/m')]);
    const b = service('b', [model('m')]);
    services.add(a, '');
    const remove = services.add(b);
    expect(await services.provider()).toBe(PROVIDER);
    expect(b.connect).toHaveBeenCalledWith('m', { effort: 'low', context: null });
    expect(a.connect).not.toHaveBeenCalled();
    remove();
    await services.provider();
    expect(a.connect).toHaveBeenCalledTimes(1);
  });

  it('gives no provider when nothing is chosen or the model is gone', async () => {
    const chosen = setup({ model: 'service/a/old', settings: {} });
    chosen.services.add(service('a', [model('m')]));
    expect(await chosen.services.provider()).toBeNull();
    expect((await chosen.services.list()).model).toBeNull();
    const none = setup();
    none.services.add(service('a', [model('m')]), '');
    expect(await none.services.provider()).toBeNull();
  });

  it('uses the default service until a model is chosen, but never instead of a chosen one', async () => {
    let saved: AiSaved = { settings: { 'main/auto': { effort: 'low' } } };
    const services = new AiServices({
      saved: () => saved,
      onChange: vi.fn(),
      fallback: { service: 'main', pick: (ids) => ids.find((id) => id.endsWith('auto')) },
    });
    const other = service('other', [model('auto')]);
    const main = service('main', [model('main/big'), model('main/auto')]);
    services.add(other);
    expect((await services.list()).model).toBeNull();
    expect(await services.provider()).toBeNull();
    services.add(main, '');
    expect((await services.list()).model).toBe('main/auto');
    expect(await services.provider()).toBe(PROVIDER);
    expect(main.connect).toHaveBeenCalledWith('main/auto', { effort: 'low', context: null });
    // 고른 모델이 잠깐 없어도 기본 서비스로 보내지 않는다
    saved = { model: 'service/other/gone', settings: {} };
    expect((await services.list()).model).toBeNull();
    expect(await services.provider()).toBeNull();
    expect(other.connect).not.toHaveBeenCalled();
  });

  it('forgets the chosen model when its service is disconnected, not when the user backs out', async () => {
    let connected = true;
    let backOut = true;
    const forget = vi.fn();
    const services = new AiServices({
      saved: () => ({ model: 'service/a/m', settings: {} }),
      onChange: vi.fn(),
      forget,
    });
    const account = {
      kind: 'login' as const,
      connected: () => Promise.resolve(connected),
      connect: () => Promise.resolve(),
      disconnect: () => {
        connected = backOut;
        return Promise.resolve();
      },
    };
    services.add(service('a', [model('m')], { account }));
    services.add(service('b', [], { account }));
    await services.setConnected('a', false);
    expect(forget).not.toHaveBeenCalled();
    backOut = false;
    await services.setConnected('b', false);
    expect(forget).not.toHaveBeenCalled();
    await services.setConnected('a', false);
    expect(forget).toHaveBeenCalledTimes(1);
  });

  it('shows the model chosen while the list was being read', async () => {
    let saved: AiSaved = { settings: {} };
    const services = new AiServices({ saved: () => saved, onChange: vi.fn() });
    services.add(service('a', [model('m')]), '');
    const reading = services.list();
    saved = { model: 'm', settings: { m: { effort: 'low' } } };
    expect(await reading).toMatchObject({ model: 'm', models: [{ effort: 'low' }] });
  });

  it('keeps the other services when one cannot be read', async () => {
    const { services, warn } = setup();
    const fail = () => Promise.reject(new Error('down'));
    services.add(
      service('broken', [], {
        models: fail,
        account: { kind: 'login', connected: fail, connect: fail, disconnect: fail },
      }),
    );
    services.add(service('a', [model('m')]));
    const { models, connections } = await services.list();
    expect(models.map((m) => m.id)).toEqual(['service/a/m']);
    expect(connections).toEqual([
      { id: 'broken', name: 'BROKEN', connected: false, kind: 'login' },
    ]);
    expect(warn).toHaveBeenCalledWith('AI service broken: Error: down');
  });

  it('passes connect and disconnect to the account of that service only', async () => {
    const { services } = setup();
    const account = {
      kind: 'key' as const,
      connected: () => Promise.resolve(true),
      connect: vi.fn(() => Promise.resolve()),
      disconnect: vi.fn(() => Promise.resolve()),
    };
    services.add(service('a', [], { account }));
    services.add(service('b', []));
    await services.setConnected('a', true);
    await services.setConnected('a', false);
    await services.setConnected('b', true);
    await services.setConnected('gone', true);
    expect(account.connect).toHaveBeenCalledTimes(1);
    expect(account.disconnect).toHaveBeenCalledTimes(1);
  });

  it('offers to sign in to an account that is signed out elsewhere, and nothing once it is connected', async () => {
    const { services } = setup();
    let connected = false;
    const account = {
      kind: 'login' as const,
      connected: () => Promise.resolve(connected),
      connect: () => Promise.resolve(),
    };
    services.add(service('a', [], { account }));
    expect((await services.list()).connections).toMatchObject([{ id: 'a', connected: false }]);
    connected = true;
    expect((await services.list()).connections).toEqual([]);
    await services.setConnected('a', false);
  });

  it('refuses a second service with the same id and tells when the list changes', () => {
    const { services, onChange } = setup();
    let changed = (): void => undefined;
    const dispose = vi.fn();
    const remove = services.add(
      service('a', [], {
        onDidChange(listener) {
          changed = listener;
          return { dispose };
        },
      }),
    );
    expect(() => services.add(service('a', []))).toThrow(/already registered/);
    changed();
    expect(onChange).toHaveBeenCalledTimes(2);
    remove();
    remove();
    expect(onChange).toHaveBeenCalledTimes(3);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(() => services.add(service('a', []))).not.toThrow();
  });
});

describe('fitSettings', () => {
  const big = { efforts: ['low', 'high'], contexts: [200, 900] };
  it('keeps what the model still offers and drops the rest', () => {
    expect(fitSettings(big)).toEqual({ effort: null, context: null });
    expect(fitSettings(big, { effort: 'high', context: 200 })).toEqual({
      effort: 'high',
      context: 200,
    });
    // 최대 크기가 조금 달라졌어도 최대로 남는다
    expect(fitSettings(big, { effort: 'gone', context: 899 })).toEqual({
      effort: null,
      context: 900,
    });
    expect(fitSettings({ ...big, contexts: [900] }, { context: 900 }).context).toBeNull();
    expect(fitSettings({ ...big, contexts: [] }, { context: 900 }).context).toBeNull();
  });
});
