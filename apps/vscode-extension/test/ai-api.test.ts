// 다른 확장이 더한 AI 서비스의 경계 검사
import type { AiService } from '@erd-js/ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { externalService, LIST_TIMEOUT } from '../src/logic/ai-api.ts';

const account = () => ({
  kind: 'login' as const,
  label: 'Go on',
  connected: vi.fn(() => Promise.resolve(true)),
  connect: vi.fn(() => Promise.resolve()),
  disconnect: vi.fn(() => Promise.resolve()),
});
const provider = { send: vi.fn() };
const service = (more: object = {}): AiService =>
  ({
    id: 'chat-plan',
    name: 'Chat',
    models: () => Promise.resolve([]),
    connect: vi.fn(() => provider),
    ...more,
  }) as unknown as AiService;

afterEach(() => vi.useRealTimers());

describe('externalService', () => {
  it('copies only the known fields of well-formed models and names the service', async () => {
    const notice = { text: 't', link: 'l', url: 'https://x' };
    const good = {
      id: 'm',
      name: 'Model',
      efforts: ['low', 1],
      contexts: [100, -1, 'x'],
      notice: { ...notice, extra: 1 },
    };
    const list = [
      { ...good, secret: 'x' },
      { id: 'bare', name: 'Bare', notice: { text: 1 } },
      { id: 1 },
      null,
    ];
    const wrapped = externalService(service({ models: () => Promise.resolve(list) }));
    expect(await wrapped.models()).toEqual([
      {
        id: 'm',
        name: 'Model (Chat)',
        efforts: ['low'],
        effortsExact: false,
        contexts: [100],
        notice,
      },
      { id: 'bare', name: 'Bare (Chat)', efforts: [], effortsExact: false, contexts: [] },
    ]);
    const odd = externalService(service({ models: () => Promise.resolve('no') }));
    expect(await odd.models()).toEqual([]);
  });

  it('passes the calls on', async () => {
    const own = account();
    const dispose = vi.fn();
    const onDidChange = vi.fn((listener: () => void) => {
      listener();
      return { dispose };
    });
    const given = service({ account: own, onDidChange });
    const wrapped = externalService(given);
    expect(wrapped.connect('m', { effort: null, context: null })).toBe(provider);
    expect(given.connect).toHaveBeenCalledWith('m', { effort: null, context: null });
    expect(wrapped.account?.label).toBe('Go on');
    expect(await wrapped.account?.connected()).toBe(true);
    await wrapped.account?.connect();
    await wrapped.account?.disconnect?.();
    expect(own.connect).toHaveBeenCalledTimes(1);
    expect(own.disconnect).toHaveBeenCalledTimes(1);
    const listener = vi.fn();
    wrapped.onDidChange?.(listener).dispose();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('gives up on a service that does not answer', async () => {
    vi.useFakeTimers();
    const wrapped = externalService(service({ models: () => new Promise(() => undefined) }));
    const answer = expect(wrapped.models()).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(LIST_TIMEOUT);
    await answer;
  });

  it.each([
    ['nothing', null],
    ['an id with other characters', service({ id: 'a/b' })],
    ['no name', service({ name: '' })],
    ['no models', service({ models: 1 })],
    ['no connect', service({ connect: undefined })],
    ['a wrong change event', service({ onDidChange: 1 })],
    ['an unknown account kind', service({ account: { ...account(), kind: 'x' } })],
    ['an account that cannot disconnect', service({ account: { ...account(), disconnect: 1 } })],
  ])('refuses %s', (_name, given) => {
    expect(() => externalService(given as AiService)).toThrow(TypeError);
  });
});
