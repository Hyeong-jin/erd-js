// 다른 확장이 AI 서비스를 더하는 창구. 대화 전체는 단위 시험이 보고, 여기서는 진짜 확장 호스트에서 창구가 열려 있는지만 본다
import * as assert from 'node:assert';
import { testApi } from './helpers';

suite('AI service registration', () => {
  test('registers, refuses the same id twice, and frees it when disposed', async () => {
    const { experimental } = await testApi();
    const service = {
      id: 'smoke',
      name: 'Smoke',
      models: () => Promise.resolve([]),
      connect: () => {
        throw new Error('not used');
      },
    };
    const registered = experimental.registerAiService(service);
    assert.throws(() => experimental.registerAiService(service), /already registered/);
    registered.dispose();
    experimental.registerAiService(service).dispose();
    assert.throws(() => experimental.registerAiService({ ...service, id: 'openai' }), /already/);
  });
});
