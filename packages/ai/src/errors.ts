/** 키, 잔액, 권한처럼 서비스를 연결한 사람만 고칠 수 있는 오류. 웹 서버는 방문자에게 이 문구를 보이지 않는다 */
export class OwnerError extends Error {}
