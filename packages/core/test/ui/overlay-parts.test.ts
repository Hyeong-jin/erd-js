// @vitest-environment happy-dom
// SPEC-UI-001 M3 인라인 편집기·가져오기·내보내기 메뉴·툴팁·확대 버튼·미니맵
// (REQ-UI-005·008·009·010·011·023, design.md §4.1·§4.3~§4.5·§4.7, 대응표 U-14~U-16·U-29~U-37, 결정 D1·D3·D5·O6).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImageError, captureImage } from '../../src/image/capture.js';
import { LABELS } from '../../src/ui/labels.js';
import { indicatorRect, worldAt } from '../../src/ui/minimap.js';
import { tooltipLines } from '../../src/ui/tooltip.js';
import { key, type Kit, modelOf, mountKit, preferFloating, s0Schema, typeInto } from './kit.js';

// 부품이 캔버스 위에 뜨는 배치의 시험이다(붙박이 배치는 docked.test.ts)
preferFloating();

// 그림은 WebGL2로 그리므로 여기서는 부르는 값과 메뉴의 말만 본다(진짜 PNG는 e2e/image-export.spec.ts)
vi.mock('../../src/image/capture.js', { spy: true });

let kits: Kit[] = [];
afterEach(() => {
  for (const k of kits) k.destroy();
  kits = [];
  vi.restoreAllMocks();
});
const kit = (...args: Parameters<typeof mountKit>): Kit => {
  const k = mountKit(...args);
  kits.push(k);
  return k;
};
const executes = (k: Kit) =>
  k.calls.filter((c) => c.name === 'execute').map((c) => c.args[0] as { type: string });
const dblclick = (k: Kit, x: number, y: number): void => {
  k.host.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
};
const editorInput = (k: Kit): HTMLInputElement | null =>
  k.part('inlineEditor').querySelector('input');

describe('인라인 편집기 (REQ-UI-008·009, design.md §4.3)', () => {
  it('U-32 이름을 두 번 누르면 getNameRect 사각형을 사방 pad(높이 13 → 3px)와 오른쪽 여유만큼 넓게 덮는 입력칸을 연다', async () => {
    const k = kit();
    k.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
    k.select(['member']);
    dblclick(k, 50, 45);
    const input = editorInput(k);
    expect(input?.value).toBe('회원');
    expect(input?.style.left).toBe('27px');
    expect(input?.style.top).toBe('37px');
    // 너비 = 50 + 3 × 2 + 오른쪽 여유 round(13 × 0.5) = 7(웹 글꼴 글자가 조금 넓어도 첫 글자가 잘리지 않게)
    expect(input?.style.width).toBe('63px');
    expect(input?.style.height).toBe('19px');
    expect(k.calls.some((c) => c.name === 'getNameRect' && c.args[0] === 'member')).toBe(true);
  });

  it('이름 밖을 두 번 누르거나, 읽기 전용이거나, 사각형이 없으면(D3) 열지 않는다', () => {
    const k = kit();
    k.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
    k.select(['member']);
    dblclick(k, 300, 300);
    expect(editorInput(k)).toBeNull();
    k.select(['orders']);
    dblclick(k, 50, 45);
    expect(editorInput(k)).toBeNull();
    const ro = kit({ readOnly: true });
    ro.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
    ro.select(['member']);
    dblclick(ro, 50, 45);
    expect(editorInput(ro)).toBeNull();
  });

  it('U-33 Enter는 updateTable 하나로 확정하고 연 직전 초점으로 돌아간다. 입력 중에는 명령이 없다', () => {
    const k = kit();
    k.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
    k.select(['member']);
    k.host.tabIndex = 0;
    k.host.focus();
    dblclick(k, 50, 45);
    const input = editorInput(k) as HTMLInputElement;
    typeInto(input, '회원2');
    expect(executes(k)).toHaveLength(0);
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      { type: 'updateTable', tableId: 'member', set: { logicalName: '회원2' } },
    ]);
    expect(editorInput(k)).toBeNull();
    expect(document.activeElement).toBe(k.host);
  });

  it('그룹 제목을 두 번 누르면 이름 입력칸을 열고, Enter는 updateGroup 하나, 빈 이름은 확정하지 않는다', () => {
    const base = s0Schema();
    const k = kit({ schema: { ...base, groups: [{ id: 'g1', name: '주문 영역' }] } });
    k.nameRects.set('g1', { x: 20, y: 10, width: 60, height: 14 });
    k.select(['g1']);
    dblclick(k, 40, 16);
    const input = editorInput(k) as HTMLInputElement;
    expect(input.value).toBe('주문 영역');
    typeInto(input, '결제 영역');
    key(input, 'Enter');
    expect(executes(k)).toEqual([
      { type: 'updateGroup', groupId: 'g1', set: { name: '결제 영역' } },
    ]);
    dblclick(k, 40, 16);
    const again = editorInput(k) as HTMLInputElement;
    typeInto(again, '  ');
    key(again, 'Enter');
    expect(executes(k)).toHaveLength(1);
  });

  it('Escape는 취소하고, 조합 중 Enter는 확정하지 않는다(REQ-UI-009)', () => {
    const k = kit();
    k.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
    k.select(['member']);
    dblclick(k, 50, 45);
    const input = editorInput(k) as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    typeInto(input, '회원이');
    key(input, 'Enter', { isComposing: true });
    expect(editorInput(k)).toBe(input);
    input.dispatchEvent(new CompositionEvent('compositionend'));
    key(input, 'Escape');
    expect(editorInput(k)).toBeNull();
    expect(executes(k)).toHaveLength(0);
  });

  it('U-34·D5 Tab은 확정하고 표시 순서(PK 먼저)의 다음 컬럼으로, 컬럼은 이름이 보이는 칸을 고친다', () => {
    const k = kit();
    k.nameRects.set('orders', { x: 400, y: 40, width: 50, height: 13 });
    k.nameRects.set('orders.order_id', { x: 410, y: 70, width: 50, height: 12 });
    k.nameRects.set('orders.memo', { x: 410, y: 94, width: 40, height: 12 });
    // SPEC-UI-003 개정 A1(§D.2 준비): 컬럼 칸의 Tab은 다음 칸으로 간다. 이름이 보이는 칸이 물리명이 되도록 물리 보기로 둔다
    k.cellRects.set('orders.order_id|type', {
      x: 470,
      y: 64,
      width: 40,
      height: 24,
      virtual: false,
    });
    k.editor.setView({ names: 'physical' });
    k.select(['orders']);
    dblclick(k, 420, 45);
    key(editorInput(k) as HTMLInputElement, 'Tab');
    expect(editorInput(k)?.value).toBe('order_id');
    key(editorInput(k) as HTMLInputElement, 'Tab');
    // 다음 컬럼 편집기가 아니라 다음 칸(order_id 타입 칸)에 엔진 칸 초점, 편집기 닫힘
    expect(editorInput(k)).toBeNull();
    expect(k.calls.filter((c) => c.name === 'setFocus').map((c) => c.args[0])).toEqual([
      { kind: 'column', id: 'orders.order_id', level: 'cell', tableId: 'orders', field: 'type' },
    ]);
    // 컬럼 편집기는 엔진 editrequest로 연다(DOM 두 번 누름 아님, SPEC-UI-003 design.md §6.1)
    k.emit('editrequest', {
      type: 'cell',
      tableId: 'orders',
      columnId: 'orders.memo',
      field: 'name',
      seed: null,
      source: 'pointer',
    });
    const memo = editorInput(k) as HTMLInputElement;
    expect(memo.value).toBe('memo');
    typeInto(memo, 'note');
    key(memo, 'Tab');
    // 다음 칸은 사각형이 없으므로 닫는다(D3)
    expect(editorInput(k)).toBeNull();
    expect(executes(k)).toEqual([
      {
        type: 'updateColumn',
        tableId: 'orders',
        columnId: 'orders.memo',
        set: { physicalName: 'note' },
      },
    ]);
  });

  it('초점 이탈은 확정하고 닫는다. 화면이 바뀌면 위치를 다시 맞춘다', async () => {
    const k = kit();
    k.nameRects.set('member', { x: 30, y: 40, width: 50, height: 13 });
    k.select(['member']);
    dblclick(k, 50, 45);
    const input = editorInput(k) as HTMLInputElement;
    k.nameRects.set('member', { x: 60, y: 80, width: 100, height: 26 });
    k.emit('viewportchange', { x: 0, y: 0, zoom: 2 });
    await k.frame();
    // 높이 26 → pad 5
    expect(input.style.left).toBe('55px');
    expect(input.style.height).toBe('36px');
    typeInto(input, 'M');
    input.dispatchEvent(new FocusEvent('blur'));
    expect(modelOf(k.editor).tables[0]?.logicalName).toBe('M');
    expect(editorInput(k)).toBeNull();
  });
});

describe('가져오기·내보내기 메뉴 (REQ-UI-005, U-14~U-16, O6)', () => {
  const openMenu = (k: Kit): HTMLElement => {
    k.part('toolbar')
      .querySelector<HTMLButtonElement>(`[aria-label="${LABELS.filePanel}"]`)
      ?.click();
    return k.part('importExportMenu');
  };

  it('열 때마다 listFormats로 항목을 만든다(data-format = 반환 순서)', () => {
    const k = kit();
    const menu = openMenu(k);
    expect(menu.hidden).toBe(false);
    expect(
      [...menu.querySelectorAll<HTMLElement>('[data-format]')].map((e) => e.dataset.format),
    ).toEqual(['json', 'erd']);
    key(menu, 'Escape');
    expect(menu.hidden).toBe(true);
    k.editor.listFormats = () => ['json', 'erd', 'yaml', 'dummy'];
    openMenu(k);
    expect(
      [...menu.querySelectorAll<HTMLElement>('[data-format]')].map((e) => e.dataset.format),
    ).toEqual(['json', 'erd', 'yaml', 'dummy']);
  });

  it('U-16 내보내기는 serialize 결과를 파일로 내려받게 하고 URL을 해제한다(O6)', async () => {
    const k = kit();
    const blobs: Blob[] = [];
    const created = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blobs.push(b as Blob);
      return 'blob:x';
    });
    const revoked = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push(this.download);
    });
    const menu = openMenu(k);
    menu.querySelector<HTMLButtonElement>('[data-format="erd"] [data-action="export"]')?.click();
    expect(created).toHaveBeenCalledTimes(1);
    expect(clicks).toEqual(['diagram.erd']);
    expect(await blobs[0]?.text()).toBe(k.editor.serialize('erd'));
    await new Promise((r) => setTimeout(r, 10));
    expect(revoked).toHaveBeenCalledWith('blob:x');
  });

  describe('PNG 줄', () => {
    const setup = (areas: { id: string; name: string; tableIds: string[] }[]) => {
      const k = kit({ schema: { ...s0Schema(), subjectAreas: areas } });
      vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
      vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
      const saved: string[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement,
      ) {
        saved.push(this.download);
      });
      const menu = openMenu(k);
      const range = menu.querySelector<HTMLSelectElement>('[data-image] select');
      const run = (): void =>
        menu.querySelector<HTMLButtonElement>('[data-image] [data-action="export"]')?.click();
      const status = (): string =>
        menu.querySelector('[data-image] [role="status"]')?.textContent ?? '';
      return { k, menu, range, run, saved, status };
    };
    const image = { blob: new Blob(['x'], { type: 'image/png' }), reduced: false };
    const AREAS = [
      { id: 'a', name: '주문', tableIds: ['member'] },
      { id: 'b', name: '회원', tableIds: [] },
    ];

    it('주제 영역이 없으면 고르기 칸 없이 전체를 지금 문서와 테마로 만들고 메뉴를 닫는다', async () => {
      const capture = vi.mocked(captureImage).mockResolvedValue(image);
      const { k, menu, range, run, saved, status } = setup([]);
      expect(range).toBeNull();
      run();
      expect(status()).toBe(LABELS.imageWorking);
      run(); // 만드는 동안 다시 눌러도 하나만 만든다
      await vi.waitFor(() => expect(menu.hidden).toBe(true));
      expect(capture).toHaveBeenCalledTimes(1);
      expect(capture.mock.calls[0]?.[0]).toMatchObject({
        text: k.editor.serialize('erd'),
        theme: k.editor.getTheme(),
        subjectAreaId: null,
      });
      expect(saved).toEqual(['diagram.png']);
    });

    it('범위: 전체, 영역마다, 모든 영역. 모든 영역은 파일을 하나씩 만들고 못 만든 이름을 알린다', async () => {
      vi.mocked(captureImage).mockImplementation(({ subjectAreaId }) =>
        subjectAreaId === 'b'
          ? Promise.reject(new ImageError('empty', ''))
          : Promise.resolve(image),
      );
      const { menu, range, run, saved, status } = setup(AREAS);
      if (!range) throw new Error('no range');
      expect([...range.options].map((o) => o.text)).toEqual([
        LABELS.allTables,
        '주문',
        '회원',
        LABELS.imageAllAreas,
      ]);
      expect(range.value).toBe('all');
      range.value = 'each';
      run();
      await vi.waitFor(() => expect(status()).toBe(`${LABELS.imageFailed} diagram.회원.png`));
      expect(saved).toEqual(['diagram.주문.png']);
      expect(menu.hidden).toBe(false);
      range.value = '1';
      run();
      await vi.waitFor(() => expect(status()).toBe(LABELS.imageEmpty));
    });

    it('도면이 커서 배율을 낮췄으면 저장하고 알린다', async () => {
      vi.mocked(captureImage).mockResolvedValue({ ...image, reduced: true });
      const { menu, run, saved, status } = setup([]);
      run();
      await vi.waitFor(() => expect(status()).toBe(LABELS.imageReduced));
      expect(saved).toEqual(['diagram.png']);
      expect(menu.hidden).toBe(false);
    });
  });

  it('U-15 가져오기: 텍스트를 넣고 확인하면 load({ format, text }) 하나, 읽지 못하면 이유를 보인다', () => {
    const k = kit();
    const text = k.editor.serialize('erd').replace('member', 'member2');
    const menu = openMenu(k);
    /** 가져오기 칸을 열고 형식을 고른다 */
    const openForm = (format: string): void => {
      menu.querySelector<HTMLButtonElement>('[data-action="import"]')?.click();
      (menu.querySelector('[data-erd-import] select') as HTMLSelectElement).value = format;
    };
    openForm('erd');
    // 빈 글자는 불러오지 않는다
    typeInto(menu.querySelector('textarea') as HTMLTextAreaElement, '   ');
    menu.querySelector<HTMLButtonElement>(`button[aria-label="${LABELS.importConfirm}"]`)?.click();
    expect(k.calls.filter((c) => c.name === 'load')).toHaveLength(0);
    menu.querySelector<HTMLButtonElement>(`button[aria-label="${LABELS.importCancel}"]`)?.click();
    openMenu(k);
    openMenu(k);
    openForm('json');
    typeInto(menu.querySelector('textarea') as HTMLTextAreaElement, '{ not json');
    menu.querySelector<HTMLButtonElement>(`button[aria-label="${LABELS.importConfirm}"]`)?.click();
    expect(menu.querySelector('[data-erd-error]')?.textContent?.length).toBeGreaterThan(0);
    openForm('erd');
    typeInto(menu.querySelector('textarea') as HTMLTextAreaElement, text);
    menu.querySelector<HTMLButtonElement>(`button[aria-label="${LABELS.importConfirm}"]`)?.click();
    expect(k.calls.filter((c) => c.name === 'load').map((c) => c.args[0])).toEqual([
      { format: 'json', text: '{ not json' },
      { format: 'erd', text },
    ]);
    expect(modelOf(k.editor).tables[0]?.physicalName).toBe('member2');
    expect(menu.hidden).toBe(true);
  });

  it('D2 읽기 전용이면 가져오기 항목이 없다', () => {
    const k = kit({ readOnly: true });
    const menu = openMenu(k);
    expect(menu.querySelectorAll('[data-action="import"]')).toHaveLength(0);
    // 형식 둘과 PNG
    expect(menu.querySelectorAll('[data-action="export"]')).toHaveLength(3);
  });
});

describe('툴팁 (REQ-UI-011, design.md §4.5)', () => {
  it('문구 규칙: 컬럼은 설명·타입·NULL 여부, 관계는 이름·부모·자식·카디널리티·식별 여부. 값이 없는 줄은 뺀다', () => {
    expect(
      tooltipLines({
        kind: 'column',
        id: 'c',
        tableId: 't',
        physicalName: 'c',
        comment: '메모',
        dataType: 'VARCHAR',
        nullable: true,
      }),
    ).toEqual(['메모', 'VARCHAR', LABELS.tooltipNull]);
    expect(
      tooltipLines({
        kind: 'column',
        id: 'c',
        tableId: 't',
        physicalName: 'c',
        dataType: 'INT',
        nullable: false,
      }),
    ).toEqual(['INT', LABELS.tooltipNotNull]);
    expect(
      tooltipLines({
        kind: 'relationship',
        id: 'r',
        name: '주문자',
        parentTableId: 'a',
        childTableId: 'b',
        parentName: '회원',
        childName: '주문',
        parentCardinality: 'one',
        childCardinality: 'zeroOrMany',
        identifying: false,
      }),
    ).toEqual([
      '주문자',
      '부모: 회원',
      '자식: 주문',
      'one : zeroOrMany',
      LABELS.tooltipNonIdentifying,
    ]);
  });

  it('마우스 올림 알림 300 ms 뒤 보이고, 떠나면 닫는다(U-35)', async () => {
    const k = kit();
    const tip = k.part('tooltip');
    k.emit('hover', { kind: 'column', id: 'orders.memo', tableId: 'orders' });
    expect(tip.hidden).toBe(true);
    await new Promise((r) => setTimeout(r, 350));
    expect(tip.hidden).toBe(false);
    expect([...tip.children].map((e) => e.textContent)).toEqual([
      '메모',
      'VARCHAR',
      LABELS.tooltipNull,
    ]);
    k.emit('hover', null);
    expect(tip.hidden).toBe(true);
  });

  it('SPEC-REL-001 개정 A14: 관계 초점 툴팁은 라벨 사각형(getNameRect(관계))이 있으면 그 옆, 없으면 초점 테이블 이름 옆', async () => {
    const k = kit();
    const tip = k.part('tooltip');
    k.nameRects.set('orders', { x: 400, y: 40, width: 40, height: 13 });
    k.emit('focuschange', { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' });
    await new Promise((r) => setTimeout(r, 350));
    expect([tip.style.left, tip.style.top]).toEqual(['448px', '40px']);
    k.nameRects.set('r1', { x: 100, y: 200, width: 30, height: 11 });
    k.emit('focuschange', { kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    k.emit('focuschange', { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' });
    await new Promise((r) => setTimeout(r, 350));
    expect([tip.style.left, tip.style.top]).toEqual(['138px', '200px']);
  });

  it('키보드 초점(테이블 안 수준)에서도 보이고, 이름 사각형이 없으면 보이지 않는다(D3)', async () => {
    const k = kit();
    const tip = k.part('tooltip');
    k.nameRects.set('orders.memo', { x: 400, y: 90, width: 40, height: 12 });
    k.nameRects.set('orders', { x: 400, y: 40, width: 40, height: 13 });
    k.emit('focuschange', { kind: 'column', id: 'orders.memo', level: 'inner', tableId: 'orders' });
    await new Promise((r) => setTimeout(r, 350));
    expect(tip.hidden).toBe(false);
    k.emit('focuschange', { kind: 'relationship', id: 'r1', level: 'inner', tableId: 'orders' });
    await new Promise((r) => setTimeout(r, 350));
    expect(tip.textContent).toContain('one : zeroOrMany');
    k.emit('focuschange', { kind: 'table', id: 'orders', level: 'table', tableId: null });
    expect(tip.hidden).toBe(true);
    k.emit('focuschange', {
      kind: 'column',
      id: 'member.email',
      level: 'inner',
      tableId: 'member',
    });
    await new Promise((r) => setTimeout(r, 350));
    expect(tip.hidden).toBe(true);
  });
});

describe('확대 버튼 (REQ-UI-023, U-29~U-31)', () => {
  it('확대 zoomBy(1.25), 축소 zoomBy(0.8). 줄 차례는 접기·축소·확대(SPEC-VIEW-001 design.md §3.2)', async () => {
    const k = kit();
    const part = k.part('zoomButtons');
    const [toggle, zout, zin] = [...part.querySelectorAll('button')];
    expect([toggle, zout, zin].map((b) => b?.getAttribute('aria-label'))).toEqual([
      LABELS.minimapToggle,
      LABELS.zoomOut,
      LABELS.zoomIn,
    ]);
    await k.frame();
    zin?.click();
    zout?.click();
    expect(k.calls.filter((c) => ['zoomBy', 'fitSelection'].includes(c.name))).toEqual([
      { name: 'zoomBy', args: [1.25] },
      { name: 'zoomBy', args: [0.8] },
    ]);
  });
});

describe('미니맵 (REQ-UI-010, D1, U-36·U-37)', () => {
  const fit = { x: -100, y: -50, width: 400, height: 280 };
  const region = { x: 0, y: 0, width: 200, height: 140 };

  it('누른 점의 월드 좌표와 화면 표시 사각형은 drawOverview가 돌려준 범위로 계산한다', () => {
    expect(worldAt(fit, region, 100, 70)).toEqual({ x: 100, y: 90 });
    // 화면 1000×700, 배율 2, 왼쪽 위 (0, 0) → 월드 500×350 → 미니맵 250×175 중 영역 밖은 그대로(잘라 내는 것은 틀)
    expect(indicatorRect(fit, region, { x: 0, y: 0, zoom: 2 }, 1000, 700)).toEqual({
      left: 50,
      top: 25,
      width: 250,
      height: 175,
    });
  });

  it('U-37 틀을 누르면 그 점이 화면 가운데로 오고, 끌면 끈 거리만큼 따라 움직인다. 표시 사각형은 화면을 따라간다', async () => {
    // 틀(캔버스 기준 790, 550, 200×140)의 배치를 정해 둔다(happy-dom은 배치를 계산하지 않는다)
    const rect = (x: number, y: number, w: number, h: number) =>
      ({
        left: x,
        top: y,
        right: x + w,
        bottom: y + h,
        width: w,
        height: h,
        x,
        y,
        toJSON: () => ({}),
      }) as DOMRect;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.erdPart === 'minimap' ? rect(790, 550, 200, 140) : rect(0, 0, 1000, 700);
    });
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.erdPart === 'minimap' ? 200 : 1000;
    });
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.erdPart === 'minimap' ? 140 : 700;
    });
    const k = kit();
    const draws = k.calls.filter((c) => c.name === 'drawOverview');
    // SPEC-VIEW-001 M3: 둘째 인자 = 지도 범위(내용 없음 → 처음 화면 (−200, −250)–(800, 450)의 가운데 (300, 100) 기준으로
    // 사방 100 넓힘, 2026-12-08 고침으로 500 격자 없음)
    expect(draws.at(-1)?.args).toEqual([
      { x: 790, y: 550, width: 200, height: 140 },
      { x: -300, y: -350, width: 1200, height: 900 },
    ]);
    // kit의 drawOverview 흉내: 범위 (-100, -100, 400, 280)
    const frame = k.part('minimap');
    const send = (type: string, x: number, y: number, target: Element = frame) =>
      target.dispatchEvent(
        new PointerEvent(type, { bubbles: true, button: 0, pointerId: 1, clientX: x, clientY: y }),
      );
    send('pointerdown', 790 + 100, 550 + 70);
    // 누른 점 = 월드 (100, 40) → 배율 1, 화면 1000×700이면 왼쪽 위 (−400, −310)
    expect(k.editor.getViewport()).toEqual({ x: -400, y: -310, zoom: 1 });
    send('pointermove', 790 + 110, 550 + 70);
    expect(k.editor.getViewport()).toEqual({ x: -380, y: -310, zoom: 1 });
    send('pointerup', 790 + 110, 550 + 70);
    send('pointermove', 790 + 150, 550 + 70);
    expect(k.editor.getViewport().x).toBe(-380);
    await k.frame();
    const indicator = frame.querySelector<HTMLElement>('[data-erd-indicator]');
    // SPEC-VIEW-001 M3: 렌즈는 그림 영역(사방 4 안쪽, 4~196 × 4~136) 안으로 자른다. 표시 사각형 왼쪽 (−380 + 100) / 2 = −140, 폭 500
    expect(indicator?.style.left).toBe('4px');
    expect(indicator?.style.width).toBe('192px');
    // SPEC-VIEW-001 M3: 렌즈 위를 눌러도 누른 점(월드 (−80, −80))이 화면 가운데로, 끌면 포인터 지도 점을 계속 가운데로
    send('pointerdown', 790 + 10, 550 + 10, indicator as Element);
    expect(k.editor.getViewport()).toEqual({ x: -580, y: -430, zoom: 1 });
    send('pointermove', 790 + 12, 550 + 10, indicator as Element);
    expect(k.editor.getViewport()).toEqual({ x: -576, y: -430, zoom: 1 });
  });

  it('붙일 때 영역을 등록하고 뗄 때 drawOverview(null)', () => {
    const k = kit();
    expect(k.calls.filter((c) => c.name === 'drawOverview')).toHaveLength(1);
    k.ui.destroy();
    expect(k.calls.filter((c) => c.name === 'drawOverview').at(-1)?.args).toEqual([null]);
  });
});
