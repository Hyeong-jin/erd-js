// SPEC-CANVAS-001 K30: 선 모양 route('straight' | 'elbow' | 'curve', 없음 = 직선이 바른 꼴)가 .erd·JSON·YAML·클립보드를 그대로 오가고,
// .erd의 모르는 route 값은 진단(코드 80)을 남기고 직선으로 읽는다
import { describe, expect, it } from 'vitest';
import { parseErd, serializeErd } from '../../src/formats/erd/index.js';
import { parseJsonSchema, serializeJsonSchema } from '../../src/formats/json.js';
import { parseYamlSchema, serializeYamlSchema } from '../../src/yaml/index.js';
import type { CanvasObject, Schema } from '../../src/model/types.js';

const schemaOf = (objects: CanvasObject[]): Schema => ({
  version: 1,
  tables: [],
  relationships: [],
  groups: [],
  subjectAreas: [],
  canvasObjects: objects,
  view: { names: 'logical', notation: 'ie' },
});
const objects: CanvasObject[] = [
  { id: 'n1', kind: 'note', x: 0, y: 0, w: 160, h: 80 },
  { id: 'l_elbow', kind: 'line', from: { ref: 'n1' }, to: { x: 400, y: 300 }, route: 'elbow' },
  {
    id: 'l_curve',
    kind: 'line',
    from: { x: 10, y: 400 },
    to: { ref: 'n1' },
    route: 'curve',
    arrow: 'both',
    dashed: true,
  },
  { id: 'l_plain', kind: 'line', from: { x: 0, y: 500 }, to: { x: 200, y: 500 } },
];

describe('K30 route 왕복', () => {
  it('.erd: route는 꺾은선·곡선만 쓰고(직선 = 키 없음) 다시 읽어 같다', () => {
    const schema = schemaOf(objects);
    const text = serializeErd(schema);
    expect(text).toContain('line l_elbow [route: "elbow"]');
    expect(text).toMatch(/line l_curve \[[^\]]*route: "curve"/);
    expect(text).toContain('line l_plain\n');
    const back = parseErd(text);
    expect(back.errors).toEqual([]);
    expect(back.schema.canvasObjects).toEqual(schema.canvasObjects);
    expect(serializeErd(back.schema)).toBe(text);
  });

  it('JSON·YAML 왕복', () => {
    const schema = schemaOf(objects);
    expect(parseJsonSchema(serializeJsonSchema(schema)).canvasObjects).toEqual(objects);
    expect(parseYamlSchema(serializeYamlSchema(schema)).canvasObjects).toEqual(objects);
  });

  it('JSON: 모르는 route는 거부한다(열거형)', () => {
    const bad = JSON.parse(serializeJsonSchema(schemaOf(objects))) as Schema;
    (bad.canvasObjects?.[1] as unknown as Record<string, unknown>)['route'] = 'zigzag';
    expect(() => parseJsonSchema(JSON.stringify(bad))).toThrow();
  });

  it('.erd: 모르는 route 값은 코드 80 진단을 남기고 그 선은 직선으로 남는다', () => {
    const text = serializeErd(schemaOf(objects)).replace('route: "elbow"', 'route: "zigzag"');
    const back = parseErd(text);
    expect(back.errors.map((e) => e.code)).toEqual([80]);
    const l = back.schema.canvasObjects?.find((o) => o.id === 'l_elbow');
    expect(l).toBeDefined();
    expect(l && 'route' in l).toBe(false);
  });
});
