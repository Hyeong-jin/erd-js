// core가 던지는 오류. 호출자가 메시지 대신 `code`로 종류를 가릴 수 있게 한다.

export type ErdErrorCode =
  | 'ADAPTER_NOT_REGISTERED'
  | 'ADAPTER_ALREADY_REGISTERED'
  | 'INVALID_ADAPTER'
  | 'INVALID_JSON'
  | 'INVALID_ERD'
  | 'INVALID_YAML'
  | 'INVALID_SCHEMA';

export class ErdError extends Error {
  readonly code: ErdErrorCode;

  constructor(code: ErdErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'ErdError';
    this.code = code;
  }
}
