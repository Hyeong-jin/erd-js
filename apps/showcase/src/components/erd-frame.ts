// 엔진을 담는 틀. 바깥 요소(root)는 크기를 정하고 내장 UI 부품 자리를 받는 에디터 루트이고,
// 안쪽 요소(host)는 createErd에 넘기는 캔버스 호스트다(내장 UI는 캔버스 호스트의 부모에 자리를 만든다).

export interface ErdFrame {
  /** 크기가 정해진 에디터 루트 */
  readonly root: HTMLElement;
  /** createErd에 넘길 캔버스 호스트(root를 가득 채움) */
  readonly host: HTMLElement;
}

export interface ErdFrameOptions {
  /** 보조 기술에 알릴 이름 */
  readonly label: string;
  /** hero: 홈의 큰 편집기, panel: 기능 페이지의 편집기 */
  readonly size: 'hero' | 'panel';
}

export function createErdFrame({ label, size }: ErdFrameOptions): ErdFrame {
  const root = document.createElement('div');
  root.className = `erd-frame erd-frame--${size}`;
  root.setAttribute('role', 'region');
  root.setAttribute('aria-label', label);
  const host = document.createElement('div');
  host.className = 'erd-canvas';
  root.append(host);
  return { root, host };
}
