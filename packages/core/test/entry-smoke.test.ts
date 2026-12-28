import { describe, expect, it } from 'vitest';

// 각 진입점 소스가 DOM 없는 Node 환경에서 오류 없이 불러와지는지 확인하는 연기 테스트.
// 실제 기능 검사는 각 기능의 테스트 파일에 있다(model: test/model, test/formats).
describe('@erd-js/core 진입점', () => {
  it('Node 환경에는 DOM 전역 객체가 없다', () => {
    expect(typeof globalThis).toBe('object');
    expect('window' in globalThis).toBe(false);
    expect('document' in globalThis).toBe(false);
  });

  it('model 진입점을 불러오면 형식 어댑터 등록부와 JSON 어댑터를 내보낸다', async () => {
    const mod: Record<string, unknown> = await import('../src/model/index.js');
    expect(typeof mod['createFormatRegistry']).toBe('function');
    expect(typeof mod['buildDerivedIndex']).toBe('function');
    expect((mod['jsonAdapter'] as { name: string }).name).toBe('json');
    expect((mod['erdAdapter'] as { name: string }).name).toBe('erd');
    // M8a 자리표시 상수는 실제 공개 API로 바뀌었다.
    expect(mod['MODEL_ENTRY']).toBeUndefined();
  });

  it('model 진입점은 클립보드 조각 함수와 붙여넣기 함수를 내보낸다', async () => {
    const mod: Record<string, unknown> = await import('../src/model/index.js');
    for (const name of [
      'createClipboardFragment',
      'readClipboardFragment',
      'planPaste',
      'pasteClipboard',
    ]) {
      expect(typeof mod[name], name).toBe('function');
    }
  });

  it('yaml 진입점을 불러오면 YAML 어댑터를 내보내고, 직렬화·읽기를 DOM 없이 실행한다', async () => {
    const mod: Record<string, unknown> = await import('../src/yaml/index.js');
    // M8a 자리표시 상수는 실제 어댑터로 바뀌었다.
    expect(mod['YAML_ENTRY']).toBeUndefined();
    const adapter = mod['yamlAdapter'] as {
      name: string;
      parse(text: string): unknown;
      serialize(schema: unknown): string;
    };
    expect(adapter.name).toBe('yaml');
    const empty = { version: 1, tables: [], relationships: [], groups: [], subjectAreas: [] };
    expect(adapter.parse(adapter.serialize(empty))).toEqual(empty);
  });

  it('layout 진입점을 불러오면 배치 함수를 내보내고, DOM 없이 자동 배치를 실행한다', async () => {
    const mod: Record<string, unknown> = await import('../src/layout/index.js');
    // M8a 자리표시 상수는 실제 배치 API로 바뀌었다.
    expect(mod['LAYOUT_ENTRY']).toBeUndefined();
    for (const name of [
      'layoutSchema',
      'layoutTables',
      'layoutSelection',
      'buildLayoutInput',
      'baselineGridLayout',
      'applyAutoLayout',
    ]) {
      expect(typeof mod[name], name).toBe('function');
    }
    const layoutSchema = mod['layoutSchema'] as (schema: unknown) => { positions: Float32Array };
    const schema = {
      version: 1,
      tables: [{ id: 't', physicalName: 't', columns: [] }],
      relationships: [],
      groups: [],
      subjectAreas: [],
    };
    expect(Array.from(layoutSchema(schema).positions)).toEqual([0, 0]);
  });

  it('루트 진입점은 model과 layout을 다시 내보내고 yaml은 내보내지 않는다', async () => {
    const mod: Record<string, unknown> = await import('../src/index.js');
    expect(typeof mod['createFormatRegistry']).toBe('function');
    expect(typeof mod['layoutSchema']).toBe('function');
    // YAML 어댑터는 호스트가 등록해야 하는 서브패스다 (plan.md P5, NC-08).
    expect(mod['YAML_ENTRY']).toBeUndefined();
    expect(mod['yamlAdapter']).toBeUndefined();
    expect(mod['parseYamlSchema']).toBeUndefined();
  });
});
