// 가져오기·내보내기 호스트 부품 (SPEC-VSCODE-001 REQ-VSC-016, design.md §4.7).
// erdUi({ importExportMenu: createHostPart(...) })로 내장 메뉴를 바꾼다. 내장 메뉴의 a[download] 내려받기와 붙여 넣는 가져오기 대신
// 확장 명령(erdJs.import·erdJs.export, M4)을 실행하게 한다. 읽기 전용(오류 상태)이면 "가져오기…"를 만들지 않는다(UiPartContext.readOnly).
// 엔진 공개 API와 구독은 쓰지 않는다. 요소는 자리의 ownerDocument로 만든다(웹뷰 전역에 기대지 않음, REQ-VSC-024).
// 자리 요소의 직계 자식만 포인터를 받는다(내장 UI 스타일 [data-erd-slot]>*): 버튼을 감싼 요소 하나를 자리에 넣는다.
// SPEC-UI-003 M5(개정 V1·V2): 내장 UI가 이 메뉴 자리를 툴바 "파일" 단추의 팝업으로 열고 닫는다. 단추 둘은 팝업 안에서 세로로 놓는다.
import type { UiPartFactory } from '@erd-js/core/ui';

/** 호스트 부품이 실행을 요청하는 명령 */
export type HostPartCommand = 'erdJs.import' | 'erdJs.export';

export const IMPORT_LABEL = '가져오기…';
export const EXPORT_LABEL = '내보내기…';

/** 버튼을 누르면 run(명령)을 부르는 부품 생성 함수를 만든다 */
export function createHostPart(run: (command: HostPartCommand) => void): UiPartFactory {
  return (slot, _editor, _subscribe, context) => {
    const doc = slot.ownerDocument;
    const wrapper = doc.createElement('div');
    wrapper.setAttribute('data-erd-host-part', 'importExportMenu');
    wrapper.style.cssText = 'display:flex;flex-direction:column;gap:4px';
    let disposed = false;
    const listeners: [HTMLButtonElement, () => void][] = [];
    const add = (label: string, command: HostPartCommand): void => {
      const button = doc.createElement('button');
      button.type = 'button';
      button.textContent = label;
      const onClick = (): void => run(command);
      button.addEventListener('click', onClick);
      listeners.push([button, onClick]);
      wrapper.append(button);
    };
    if (!context.readOnly) add(IMPORT_LABEL, 'erdJs.import');
    add(EXPORT_LABEL, 'erdJs.export');
    slot.append(wrapper);
    return () => {
      if (disposed) return;
      disposed = true;
      for (const [button, onClick] of listeners) button.removeEventListener('click', onClick);
      listeners.length = 0;
      slot.replaceChildren();
    };
  };
}
