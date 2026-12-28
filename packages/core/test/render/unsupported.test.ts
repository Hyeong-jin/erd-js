import { describe, expect, it } from 'vitest';
import { createErd } from '../../src/editor/create-erd.js';
import type { ChangeEvent } from '../../src/model/commands/types.js';
import {
  UNSUPPORTED_TEXT,
  createWebGL2ContextSafe,
  mountUnsupportedNotice,
} from '../../src/render/unsupported.js';
import { createFakeDomHost } from '../support/fake-dom-host.js';
import { keyboardSchema } from '../support/keyboard-schema.js';

// M7a T-057 WebGL2 미지원 안내 (design.md §8, REQ-ENG-010, AC-ENG-010).
// WebGL2 컨텍스트를 만들 수 없으면(null이든 예외든) 컨테이너에 안내 문구를 넣고 호스트로 예외를 내지 않는다.
// headless 기능(명령·실행 취소·직렬화·외부 교체·변경 알림)은 계속 쓸 수 있다.

describe('WebGL2 컨텍스트 만들기(예외 없음)', () => {
  it('getContext가 컨텍스트를 돌려주면 그대로 돌려준다', () => {
    const ctx = {};
    const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
    expect(createWebGL2ContextSafe(canvas)).toBe(ctx);
  });

  it('getContext가 null이면 null', () => {
    const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(createWebGL2ContextSafe(canvas)).toBeNull();
  });

  it('getContext가 예외를 던져도 예외 없이 null', () => {
    const canvas = {
      getContext: () => {
        throw new Error('boom');
      },
    } as unknown as HTMLCanvasElement;
    expect(() => createWebGL2ContextSafe(canvas)).not.toThrow();
    expect(createWebGL2ContextSafe(canvas)).toBeNull();
  });
});

describe('안내 문구 요소', () => {
  it('컨테이너에 문구 요소 하나를 붙이고, remove는 한 번만 떼며 두 번 불러도 예외가 없다', () => {
    const host = createFakeDomHost({ webgl2: false });
    const notice = mountUnsupportedNotice(host.container);
    expect(host.children).toEqual([notice.element]);
    expect((notice.element as unknown as { textContent: string }).textContent).toBe(
      '이 브라우저에서는 표시할 수 없습니다',
    );
    expect(UNSUPPORTED_TEXT).toBe('이 브라우저에서는 표시할 수 없습니다');
    notice.remove();
    expect(host.children).toEqual([]);
    expect(() => notice.remove()).not.toThrow();
    expect(host.children).toEqual([]);
  });

  it('호스트가 먼저 문구 요소를 떼어 냈어도(removeChild가 예외) remove는 예외 없이 끝난다', () => {
    const host = createFakeDomHost({ webgl2: false });
    const notice = mountUnsupportedNotice(host.container);
    (host.container as unknown as { removeChild: () => void }).removeChild = () => {
      throw new Error('NotFoundError');
    };
    expect(() => notice.remove()).not.toThrow();
  });
});

describe('M9 깊이 버퍼 비트 수가 16 미만이면 미지원 안내 경로 (design.md §3.7, REQ-ENG-010)', () => {
  for (const bits of [8, 0]) {
    it(`DEPTH_BITS ${bits}: 예외 없이 안내 문구만 둔다`, () => {
      const host = createFakeDomHost({ depthBits: bits });
      expect(() => createErd(host.container, { schema: keyboardSchema() })).not.toThrow();
      expect(host.elements().map((el) => el.textContent)).toEqual([UNSUPPORTED_TEXT]);
      expect(host.pendingFrames()).toBe(0);
    });
  }

  it('DEPTH_BITS 16·24·32는 그린다', () => {
    for (const bits of [16, 24, 32]) {
      const host = createFakeDomHost({ depthBits: bits });
      const editor = createErd(host.container, { schema: keyboardSchema() });
      expect(host.elements().map((el) => el.textContent)).not.toContain(UNSUPPORTED_TEXT);
      editor.release();
    }
  });
});

describe('AC-ENG-010 createErd: WebGL2를 만들 수 없을 때', () => {
  for (const mode of [false, 'throw'] as const) {
    const label = mode === false ? 'null' : '예외';
    it(`getContext ${label}: 예외 없이 안내 문구만 두고 headless 기능은 쓸 수 있다`, () => {
      const host = createFakeDomHost({ webgl2: mode });
      let editor: ReturnType<typeof createErd> | undefined;
      expect(() => {
        editor = createErd(host.container, { schema: keyboardSchema() });
      }).not.toThrow();
      const e = editor as ReturnType<typeof createErd>;
      // 캔버스는 떼고 안내 문구 요소 하나만 남는다. 프레임을 걸지 않는다
      expect(host.elements().map((el) => el.textContent)).toEqual([UNSUPPORTED_TEXT]);
      expect(host.children).toHaveLength(1);
      expect(host.pendingFrames()).toBe(0);
      // headless: 명령·변경 알림·직렬화·실행 취소
      const changes: ChangeEvent[] = [];
      e.on('change', (c) => changes.push(c));
      const before = e.serialize('erd');
      const tableId = keyboardSchema().tables[0]?.id as string;
      const r = e.execute({ type: 'updateTable', tableId, set: { comment: '미지원 경로' } });
      expect(r.ok).toBe(true);
      expect(changes).toHaveLength(1);
      expect(e.serialize('erd')).toContain('미지원 경로');
      expect(e.undo()).toBe(true);
      expect(e.serialize('erd')).toBe(before);
      expect(JSON.parse(e.serialize('json'))).toBeTruthy();
      // 수명 주기 항목도 예외 없이: 프레임 읽기는 null, 손실·복원 알림은 연결만 되고 나오지 않는다
      expect(e.readFrame()).toBeNull();
      const off = e.on('contextlost', () => {
        throw new Error('no contextlost on unsupported path');
      });
      expect(typeof off).toBe('function');
      expect(() => e.release()).not.toThrow();
      expect(() => e.release()).not.toThrow();
      expect(host.children).toHaveLength(0);
    });
  }
});
