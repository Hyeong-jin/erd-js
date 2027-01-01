// @vitest-environment happy-dom
// SPEC-UI-001 M4 내장 부품 문구 (REQ-UI-012 "모든 버튼 한국어 aria-label", design.md §4.5 툴팁 낱말, 호스트 문구 바꾸기).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LABELS, resolveLabels, type UiLabels } from '../../src/ui/labels.js';
import { tooltipLines } from '../../src/ui/tooltip.js';
import { type Kit, mountKit, preferFloating } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const HANGUL = /[가-힣]/;

describe('기본 문구는 한국어다 (REQ-UI-012)', () => {
  it('모든 부품의 버튼·선택 상자·입력칸 aria-label에 한글이 있다(선택이 하나일 때의 속성 패널 포함)', async () => {
    const k = kit();
    k.select(['member']);
    await k.frame();
    k.root.querySelector<HTMLElement>('[aria-label="파일"]')?.click();
    const labelled = [...k.root.querySelectorAll<HTMLElement>('button, select, [role]')];
    expect(labelled.length).toBeGreaterThan(30);
    for (const node of labelled) {
      const label = node.getAttribute('aria-label');
      if (label === null) continue;
      expect(label, node.outerHTML.slice(0, 80)).toMatch(HANGUL);
    }
    for (const button of k.root.querySelectorAll('button')) {
      expect(button.getAttribute('aria-label'), button.textContent ?? '').not.toBeNull();
    }
  });

  it('툴팁 관계 줄은 식별·비식별 낱말을 쓴다(design.md §4.5)', () => {
    const rel = {
      kind: 'relationship' as const,
      id: 'r',
      parentTableId: 'a',
      childTableId: 'b',
      parentCardinality: 'one' as const,
      childCardinality: 'zeroOrMany' as const,
    };
    expect(tooltipLines({ ...rel, identifying: true }).at(-1)).toBe('식별');
    expect(tooltipLines({ ...rel, identifying: false }).at(-1)).toBe('비식별');
  });

  it('보기 도구 줄의 컨트롤은 차례로 접기·축소·확대 막대·확대·비율·전체 화면이고 선택 영역 확대는 없다(SPEC-VIEW-001 design.md §3.9)', () => {
    const k = kit();
    const labels = [...k.part('zoomButtons').querySelectorAll('button, input')].map(
      (b) => b.getAttribute('aria-label') ?? '',
    );
    expect(labels.slice(0, 4)).toEqual([
      LABELS.minimapToggle,
      LABELS.zoomOut,
      LABELS.zoomLevel,
      LABELS.zoomIn,
    ]);
    expect(labels[4]).toMatch(/^\d+% /);
    expect(labels[4]?.endsWith(LABELS.zoomReset)).toBe(true);
    // 전체 화면 단추는 happy-dom에서 hidden이어도 DOM에 있다
    expect(labels[5]).toBe(LABELS.fullscreenEnter);
    expect(labels).toHaveLength(6);
    expect(labels).not.toContain(LABELS.zoomSelection);
    // 키는 LABELS에 남는다: 부분 옵션으로 넘기던 호스트가 그대로 컴파일된다(typecheck가 판정)
    const p: Partial<UiLabels> = { zoomSelection: 'x', zoomIn: 'y' };
    expect(resolveLabels(p).zoomSelection).toBe('x');
  });
});

describe('ASCII가 아닌 리터럴은 labels.ts에만 있다 (2026-11-13 결정)', () => {
  it('src/ui의 다른 파일은 주석을 빼면 ASCII만 쓴다', () => {
    // happy-dom 환경의 URL은 file: 경로를 다루지 않아 이 파일 폴더에서 이어 붙인다
    const dir = join(import.meta.dirname, '../../src/ui');
    const offenders: string[] = [];
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.ts') || name === 'labels.ts') continue;
      const code = readFileSync(join(dir, name), 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '')
        .replace(/\s\/\/ .*$/gm, '');
      for (const [i, line] of code.split('\n').entries())
        if (/[\u0080-￿]/.test(line)) offenders.push(`${name}:${i + 1}: ${line.trim()}`);
    }
    expect(offenders).toEqual([]);
  });
});

describe('호스트 문구 바꾸기 (mountUi·erdUi 옵션 labels)', () => {
  it('준 키만 바뀌고 나머지는 기본 문구다. 툴바·속성 패널·확대 버튼이 같은 표를 쓴다', async () => {
    const k = kit({ ui: { labels: { addTable: 'Add table', zoomIn: 'Zoom in', table: 'Table' } } });
    k.select(['member']);
    await k.frame();
    // SPEC-CANVAS-001 M4: 테이블 추가는 아래 편집 도구 막대의 아이콘 단추다(이름만, 보이는 글자 없음)
    expect(k.part('editTools').querySelector('[aria-label="Add table"]')).not.toBeNull();
    const tool = k.part('toolbar');
    expect(tool.querySelector(`[aria-label="${LABELS.undo}"]`)).not.toBeNull();
    expect(k.part('zoomButtons').querySelector('[aria-label="Zoom in"]')).not.toBeNull();
    expect(k.part('inspector').querySelector('[data-erd-kind]')?.textContent).toBe('Table 회원');
  });

  it('모르는 키와 문자열이 아닌 값은 무시한다', () => {
    const resolved = resolveLabels({ undo: 'Undo', nope: 'x', redo: 3 } as never);
    expect(resolved.undo).toBe('Undo');
    expect(resolved.redo).toBe(LABELS.redo);
    expect('nope' in resolved).toBe(false);
    expect(resolveLabels()).toEqual(LABELS);
  });

  it('에디터마다 따로다: 한 에디터의 문구 바꾸기가 다른 에디터에 새지 않는다', () => {
    const a = kit({ ui: { labels: { undo: 'Undo' } } });
    const b = kit();
    expect(a.part('toolbar').querySelector('[aria-label="Undo"]')).not.toBeNull();
    expect(b.part('toolbar').querySelector('[aria-label="Undo"]')).toBeNull();
    expect(b.part('toolbar').querySelector(`[aria-label="${LABELS.undo}"]`)).not.toBeNull();
  });
});
