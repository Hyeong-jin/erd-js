// 문서의 실행 취소 기록 추적: VS Code는 되돌릴 것이 있는지 알려 주는 API가 없어, 문서 변경 알림의 이유(편집·실행 취소·다시 실행)를 세어 안다.
// 툴바 단추의 켜짐에만 쓴다(단축키는 늘 VS Code로 간다). VS Code가 여러 변경을 한 단계로 묶으면 실제보다 크게 셀 수 있으므로,
// 실행 취소를 시켰는데 문서가 그대로면 exhausted로 0에 맞춘다. vscode를 import하지 않는다(REQ-VSC-024).

export class UndoTracker {
  private undo: number;
  private redo = 0;
  private readonly listeners = new Set<() => void>();

  /** dirty: 추적을 시작할 때 문서가 이미 고쳐져 있는가 */
  constructor(dirty: boolean) {
    this.undo = dirty ? 1 : 0;
  }

  get canUndo(): boolean {
    return this.undo > 0;
  }

  get canRedo(): boolean {
    return this.redo > 0;
  }

  /** 문서 내용이 바뀌었다 */
  changed(reason: 'edit' | 'undo' | 'redo'): void {
    if (reason === 'edit') {
      this.undo += 1;
      this.redo = 0;
    } else if (reason === 'undo') {
      this.undo = Math.max(0, this.undo - 1);
      this.redo += 1;
    } else {
      this.redo = Math.max(0, this.redo - 1);
      this.undo += 1;
    }
    this.notify();
  }

  /** 실행 취소·다시 실행을 시켰지만 문서가 그대로다 */
  exhausted(kind: 'undo' | 'redo'): void {
    this[kind] = 0;
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
