// 캔버스 물건은 Mermaid로 내보내지 않는다 (SPEC-CANVAS-001 REQ-CAN-025, design.md §10, AC-CAN-025 (3)).
import { describe, expect, it } from 'vitest';
import { canvasFixture } from '../../core/test/support/canvas-fixture.js';
import { write } from './support.js';

describe('AC-CAN-025 (3) Mermaid 내보내기', () => {
  it('AC-CAN-025 (3) C0는 오류 없이 내보내고 출력이 물건 없는 C0와 같다', () => {
    const c0 = canvasFixture();
    expect(c0.canvasObjects).toHaveLength(4);
    const bare = { ...c0 };
    delete bare.canvasObjects;
    expect(write(c0)).toBe(write(bare));
  });
});
