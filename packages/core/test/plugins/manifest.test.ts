// AC-PLG-001(REQ-PLG-001): 선언 파일을 코드 실행 없이 데이터로 검사하고, 틀린 곳을 모두 돌려준다.
import { describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION, validateManifest } from '../../src/plugins/index.js';
import { loadPluginFolder, type PluginFolderHost } from '../../src/plugins/loader.js';

/** design.md §2.1의 바른 선언 파일 */
function validManifest(): Record<string, unknown> {
  return {
    manifestVersion: 1,
    id: '@erd-js/plugin-domain',
    version: '0.1.0',
    name: 'Domains',
    api: '^0.1.0',
    parts: { core: 'core.mjs' },
    contributes: [
      { slot: 'data', scope: ['editor', 'headless'] },
      { slot: 'checks', scope: ['editor', 'headless'] },
      { slot: 'ddl', scope: ['headless'] },
      { slot: 'clipboard', scope: ['editor'] },
    ],
    permissions: {},
    data: { version: 1 },
    requires: [],
  };
}

const reasons = (result: ReturnType<typeof validateManifest>) =>
  result.violations.map((v) => [v.path, v.reason]);

describe('validateManifest — AC-PLG-001', () => {
  it('플러그인 API 버전은 0.1.0이다', () => {
    expect(PLUGIN_API_VERSION).toBe('0.1.0');
  });

  it('바른 선언 파일은 위반 0개이고 검사한 선언 파일을 돌려준다', () => {
    const result = validateManifest(validManifest());
    expect(result.violations).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.manifest?.id).toBe('@erd-js/plugin-domain');
  });

  it('JSON 글로도 받는다', () => {
    const result = validateManifest(JSON.stringify(validManifest()));
    expect(result.ok).toBe(true);
  });

  it('필드 셋이 틀리면 위반 셋을 필드 경로와 이유 코드로 모두 돌려주고, 부분 불러오기는 0회다', async () => {
    const wrong = {
      ...validManifest(),
      id: 'Bad-Id',
      version: '',
      contributes: [{ slot: 'sidebar', scope: ['editor'] }],
    };
    const result = validateManifest(wrong);
    expect(result.ok).toBe(false);
    expect(result.manifest).toBeUndefined();
    expect(reasons(result)).toEqual([
      ['id', 'id-invalid'],
      ['version', 'manifest-field'],
      ['contributes[0].slot', 'slot-unknown'],
    ]);
    for (const v of result.violations) expect(v.message.length).toBeGreaterThan(0);

    // 폴더 싣기를 거쳐도 선언 파일이 틀리면 부분 파일을 불러오지 않는다
    const importModule = vi.fn(async () => ({}));
    const readText = vi.fn(async (path: string) => {
      if (path === 'p/erd-plugin.json') return JSON.stringify(wrong);
      return '';
    });
    const host: PluginFolderHost = { readText, importModule };
    const loaded = await loadPluginFolder('p', host);
    expect(loaded.ok).toBe(false);
    expect(loaded.ok ? [] : loaded.violations.map((v) => v.reason)).toEqual([
      'id-invalid',
      'manifest-field',
      'slot-unknown',
    ]);
    expect(importModule).toHaveBeenCalledTimes(0);
    expect(readText).toHaveBeenCalledTimes(1);
  });

  it('JSON이 아니면 manifest-json 하나만 낸다', () => {
    const result = validateManifest('{ not json');
    expect(reasons(result)).toEqual([['', 'manifest-json']]);
  });

  it('객체가 아닌 값은 최상위 manifest-field', () => {
    expect(reasons(validateManifest([]))).toEqual([['', 'manifest-field']]);
    expect(reasons(validateManifest(null))).toEqual([['', 'manifest-field']]);
    expect(reasons(validateManifest('3'))).toEqual([['', 'manifest-field']]);
  });

  it('필수 필드가 빠지면 필드마다 manifest-field', () => {
    const result = validateManifest({});
    expect(reasons(result)).toEqual([
      ['manifestVersion', 'manifest-field'],
      ['id', 'manifest-field'],
      ['version', 'manifest-field'],
      ['api', 'manifest-field'],
      ['parts', 'manifest-field'],
      ['contributes', 'manifest-field'],
    ]);
  });

  it('모르는 최상위 필드와 틀린 manifestVersion·name', () => {
    const result = validateManifest({
      ...validManifest(),
      manifestVersion: 2,
      name: '',
      extra: true,
    });
    expect(reasons(result)).toEqual([
      ['manifestVersion', 'manifest-field'],
      ['name', 'manifest-field'],
      ['extra', 'manifest-field'],
    ]);
    expect(reasons(validateManifest({ ...validManifest(), name: 'x'.repeat(101) }))).toEqual([
      ['name', 'manifest-field'],
    ]);
  });

  it('id 규칙: npm 이름 꼴, 214자 이하', () => {
    for (const id of ['a', 'a-b.c_d~e', '@scope/x', '@a~b/c.d']) {
      expect(validateManifest({ ...validManifest(), id }).ok, id).toBe(true);
    }
    for (const id of [
      '',
      'A',
      '@scope',
      '@Scope/x',
      'a/b',
      '.a',
      '_a',
      'a b',
      7,
      'a'.repeat(215),
    ]) {
      expect(reasons(validateManifest({ ...validManifest(), id })), String(id)).toEqual([
        ['id', 'id-invalid'],
      ]);
    }
  });

  it('version 규칙: 앞 0 없는 X.Y.Z, 뒤 -태그 허용', () => {
    for (const version of ['0.0.0', '1.2.3', '10.20.30', '1.0.0-beta.1']) {
      expect(validateManifest({ ...validManifest(), version }).ok, version).toBe(true);
    }
    for (const version of ['1.2', '01.2.3', '1.2.3-', 'v1.2.3', 1]) {
      expect(reasons(validateManifest({ ...validManifest(), version })), String(version)).toEqual([
        ['version', 'manifest-field'],
      ]);
    }
  });

  it('api가 글자가 아니면 api-range-invalid', () => {
    expect(reasons(validateManifest({ ...validManifest(), api: 1 }))).toEqual([
      ['api', 'api-range-invalid'],
    ]);
  });

  it('parts 규칙: 객체, 하나 이상, 아는 부분 이름, 폴더 안 .mjs', () => {
    expect(reasons(validateManifest({ ...validManifest(), parts: [] }))).toEqual([
      ['parts', 'manifest-field'],
    ]);
    expect(reasons(validateManifest({ ...validManifest(), parts: {} }))).toEqual([
      ['parts', 'manifest-field'],
    ]);
    expect(
      reasons(validateManifest({ ...validManifest(), parts: { core: 'core.mjs', node: 'n.mjs' } })),
    ).toEqual([['parts.node', 'manifest-field']]);
    expect(
      reasons(
        validateManifest({
          ...validManifest(),
          parts: { core: 'core.js', web: 3, host: '/h.mjs' },
        }),
      ),
    ).toEqual([
      ['parts.core', 'part-name'],
      ['parts.web', 'part-name'],
      ['parts.host', 'part-name'],
    ]);
  });

  it('contributes 규칙: 배열, 항목 모양, scope 부분집합', () => {
    expect(reasons(validateManifest({ ...validManifest(), contributes: {} }))).toEqual([
      ['contributes', 'manifest-field'],
    ]);
    const noData = { ...validManifest(), contributes: [] } as Record<string, unknown>;
    delete noData.data;
    expect(validateManifest(noData).ok).toBe(true);
    const result = validateManifest({
      ...validManifest(),
      contributes: [
        'data',
        { slot: 'checks' },
        { slot: 'checks', scope: [] },
        { slot: 'checks', scope: ['editor', 'editor'] },
        { slot: 'checks', scope: ['browser'] },
        { slot: 'checks', scope: 'editor' },
        { slot: 3, scope: ['editor'] },
        { slot: 'checks', scope: ['editor'], extra: 1 },
      ],
    });
    expect(reasons(result)).toEqual([
      ['contributes[0]', 'manifest-field'],
      ['contributes[1].scope', 'manifest-field'],
      ['contributes[2].scope', 'manifest-field'],
      ['contributes[3].scope', 'manifest-field'],
      ['contributes[4].scope[0]', 'manifest-field'],
      ['contributes[5].scope', 'manifest-field'],
      ['contributes[6].slot', 'slot-unknown'],
      ['contributes[7].extra', 'manifest-field'],
    ]);
  });

  it('화면 자리는 이름만 받고 web 부분이 있어야 한다', () => {
    const ui = {
      ...validManifest(),
      contributes: [
        { slot: 'inspector', scope: ['editor'] },
        { slot: 'export', scope: ['headless'] },
      ],
    } as Record<string, unknown>;
    delete ui.data;
    expect(reasons(validateManifest(ui))).toEqual([['parts.web', 'manifest-field']]);
    expect(validateManifest({ ...ui, parts: { core: 'core.mjs', web: 'web.mjs' } }).ok).toBe(true);
  });

  it('data·clipboard 자리가 있으면 data.version(1 이상 정수)이 있어야 한다', () => {
    const base = validManifest();
    delete base.data;
    expect(reasons(validateManifest(base))).toEqual([['data', 'manifest-field']]);
    for (const data of [
      { version: 0 },
      { version: 1.5 },
      { version: '1' },
      [],
      { version: 1, x: 1 },
    ]) {
      expect(validateManifest({ ...validManifest(), data }).ok, JSON.stringify(data)).toBe(false);
    }
  });

  it('permissions 모양: files·network 글자 배열, node 참거짓', () => {
    const ok = validateManifest({
      ...validManifest(),
      permissions: { files: ['a'], network: ['https://x'], node: true },
    });
    expect(ok.ok).toBe(true);
    expect(
      reasons(
        validateManifest({
          ...validManifest(),
          permissions: { files: 'a', network: [1], node: 'yes', disk: true },
        }),
      ),
    ).toEqual([
      ['permissions.files', 'manifest-field'],
      ['permissions.network', 'manifest-field'],
      ['permissions.node', 'manifest-field'],
      ['permissions.disk', 'manifest-field'],
    ]);
    expect(reasons(validateManifest({ ...validManifest(), permissions: [] }))).toEqual([
      ['permissions', 'manifest-field'],
    ]);
  });

  it('requires 모양: id, 범위 version, optional', () => {
    const ok = validateManifest({
      ...validManifest(),
      requires: [{ id: 'a' }, { id: '@s/b', version: '^1.0.0', optional: true }],
    });
    expect(ok.ok).toBe(true);
    expect(
      reasons(
        validateManifest({
          ...validManifest(),
          requires: [
            'a',
            { id: 'A' },
            { id: 'b', version: '>=1.0.0' },
            { id: 'c', optional: 'yes' },
            { id: 'd', x: 1 },
          ],
        }),
      ),
    ).toEqual([
      ['requires[0]', 'manifest-field'],
      ['requires[1].id', 'id-invalid'],
      ['requires[2].version', 'api-range-invalid'],
      ['requires[3].optional', 'manifest-field'],
      ['requires[4].x', 'manifest-field'],
    ]);
    expect(reasons(validateManifest({ ...validManifest(), requires: {} }))).toEqual([
      ['requires', 'manifest-field'],
    ]);
  });
});
