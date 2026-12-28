// 시험 플러그인 test.cmd (SPEC-PLUGIN-002 M2: 대응표 U-114~U-116, [F-69]~[F-74]). 명령 셋을 등록한다.
//  - rename: 툴바·캔버스 메뉴(테이블)·가져오기·내보내기 메뉴, 키 Mod+Shift+D. 대상 테이블 물리 이름 끝에 `_x`를 붙인다(updateTable 하나)
//  - ask: 툴바. 모달 대화상자(입력칸 하나, 동작 "확인")를 열고 결과를 적는다
//  - note: 툴바. 토스트 "적용함"
// 부른 횟수와 대화상자 결과는 globalThis.__erdCmd에 남긴다(시험 페이지가 읽기만 한다)
export function attach(context) {
  const log = (globalThis.__erdCmd ??= { rename: 0, results: [] });
  context.ui.command({
    name: 'rename',
    label: '이름 끝에 _x',
    placements: ['toolbar', 'contextMenu', 'importExportMenu'],
    targets: ['table'],
    edits: true,
    key: 'Mod+Shift+D',
    run(target) {
      log.rename++;
      const table = target && context.schema().tables.find((t) => t.id === target.id);
      if (!table) return;
      context.execute({
        type: 'updateTable',
        tableId: table.id,
        set: { physicalName: `${table.physicalName}_x` },
      });
    },
  });
  context.ui.command({
    name: 'ask',
    label: '이름 묻기',
    placements: ['toolbar'],
    run() {
      void context.ui
        .dialog({
          title: '이름 묻기',
          modal: true,
          body(el) {
            const input = el.ownerDocument.createElement('input');
            input.setAttribute('aria-label', '새 이름');
            el.appendChild(input);
          },
          actions: [{ id: 'ok', label: '확인' }],
        })
        .then((result) => log.results.push(result));
    },
  });
  context.ui.command({
    name: 'note',
    label: '알림 보내기',
    placements: ['toolbar'],
    run() {
      context.ui.toast('적용함');
    },
  });
}
