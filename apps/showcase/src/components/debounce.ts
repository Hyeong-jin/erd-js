// 입력을 멈춘 뒤 한 번만 처리한다(데이터 형식 페이지의 칸 동기화). 페이지 정리 함수가 cancel을 불러 남은 처리를 버린다.

export interface Debouncer {
  /** 앞서 예약한 일을 버리고 delay 뒤에 task를 실행한다 */
  schedule(task: () => void): void;
  /** 예약한 일을 버린다 */
  cancel(): void;
}

export function createDebouncer(delay: number): Debouncer {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    schedule(task) {
      cancel();
      timer = setTimeout(() => {
        timer = undefined;
        task();
      }, delay);
    },
    cancel,
  };
}
