// SPEC-CLI-001 경계 사례 묶음과 코드 덮기 표 (design.md §7, REQ-CLI-007, AC-CLI-001~006).
//
// - `corpus`: research.md §4.3의 id 103개와 합성 사례 S1~S3. 입력은 조사 설명대로 다시 만들었다.
// - `coverageCases`: 묶음이 내지 않는 코드마다 입력 하나(id `K<코드>`, 사용자 결정 D10).
// 옛 계약(줄·열·메시지, 검사 결과 코드, 오류 없는 입력의 결과)은 이 파일이 아니라
// `erd-diagnostics.pinned.json`에 있다. 그 파일은 `pin-diagnostics.mjs`가 바꾸기 전 파서로 만든다.
// 이 파일은 Node가 타입만 지우고 바로 읽을 수 있어야 하므로(pin-diagnostics.mjs) 런타임 import를 두지 않는다.

/** 묶음 사례 하나 */
export interface DiagnosticCase {
  readonly id: string;
  readonly input: string;
  /** 사례의 뜻(조사 표의 설명) */
  readonly note?: string;
}

function lines(...rows: string[]): string {
  return `${rows.join('\n')}\n`;
}

const H = 'erd 1';
/** 테이블 a(id pk) — 끝 구역 사례의 바탕 */
const A = ['table a {', '  id INT [pk]', '}'];
/** 테이블 a(id pk)와 b(id pk, a_id) — 관계 사례의 바탕(관계 줄은 9행) */
const AB = ['table a {', '  id INT [pk]', '}', 'table b {', '  id INT [pk]', '  a_id INT', '}'];

/** research.md §4.3 목록의 103개와 합성 사례 S1~S3 */
export const corpus: readonly DiagnosticCase[] = [
  // ── 머리줄 ──
  { id: 'H1', input: lines(...A), note: '머리줄 없음, 첫 줄은 맞는 table 줄' },
  { id: 'H2', input: lines('erd 2', ...A) },
  { id: 'H3', input: lines(String.fromCharCode(0xfeff) + H, ...A), note: 'BOM' },
  { id: 'H4', input: lines('', '', H, ...A), note: '앞쪽 빈 줄' },
  { id: 'H5', input: lines('erd', ...A) },
  { id: 'H6', input: lines('erd 1.0', ...A), note: '조용히 받음(신호 없음)' },
  { id: 'H7', input: lines(...A, H), note: '테이블 뒤 머리줄' },
  // ── 테이블 ──
  {
    id: 'T1',
    input: lines(H, 'table a {', '  id INT [pk]', 'table b {', '  id INT [pk]', '}'),
    note: '안 닫고 다음 table',
  },
  { id: 'T2', input: lines(H, 'table a', '  id INT [pk]', '}'), note: '{ 없는 table 줄' },
  {
    id: 'T3',
    input: lines(H, ...A, ...A, 'rel a ||..o{ a'),
    note: '같은 이름 테이블 둘, 검사 결과로만 드러남',
  },
  { id: 'T4', input: lines(H, 'table a {', '}'), note: '빈 블록' },
  {
    id: 'T5',
    input: lines(H, 'table a {', '  id INT [pk]', '  table b {', '  x INT', '}', '  y INT', '}'),
    note: '본문 안 table 줄',
  },
  { id: 'T7', input: lines(H, 'table a { id INT [pk] }'), note: '한 줄 테이블' },
  { id: 'T8', input: lines(H, 'table a {', '  id INT [pk]', '} // end'), note: '} 뒤 주석' },
  {
    id: 'T9',
    input: lines(H, 'table 회원 {', '  id INT [pk]', '  name VARCHAR(20)', '}'),
    note: '비ASCII 테이블 이름, 본문 2줄을 건너뜀',
  },
  { id: 'T10', input: lines(H, 'TABLE a {', '  id INT [pk]', '}') },
  // ── 컬럼 (3행) ──
  { id: 'C1', input: lines(H, 'table a {', '  id [pk]', '}') },
  { id: 'C2', input: lines(H, 'table a {', '  name VARCHAR()', '}') },
  { id: 'C3', input: lines(H, 'table a {', '  amt DECIMAL(10,)', '}') },
  { id: 'C4', input: lines(H, 'table a {', '  id INT [pk, foo]', '}') },
  { id: 'C5', input: lines(H, 'table a {', '  id INT [pk', '}') },
  { id: 'C6', input: lines(H, 'table a {', '  id "ID INT [pk]', '}'), note: '닫히지 않은 논리명' },
  { id: 'C7', input: lines(H, 'table `회원` {', '  `이름` VARCHAR(10) [pk]', '}') },
  {
    id: 'C8a',
    input: lines(H, 'table a {', '  id INT [pk]', '  table INT', '  order INT', '  rel INT', '}'),
  },
  { id: 'C8b', input: lines(H, 'table a {', '  index INT', '}'), note: '이름이 index인 컬럼' },
  { id: 'C9', input: lines(H, 'table a {', '  이름 VARCHAR(10)', '}') },
  { id: 'C10', input: lines(H, 'table a {', '\tid INT [pk]   ', '}'), note: '탭과 뒤 공백' },
  { id: 'C11', input: lines(H, 'table a {', '  x DOUBLE PRECISION', '}') },
  { id: 'C12', input: lines(H, 'table a {', '  n VARCHAR(255) NOT NULL', '}') },
  { id: 'C13', input: lines(H, 'table a {', '  id INT [not null]', '}') },
  { id: 'C14', input: lines(H, 'table a {', '  id INT [pk, increment]', '}') },
  { id: 'C15', input: lines(H, 'table a {', '  a INT [null]', '}') },
  {
    id: 'C16',
    input: lines(
      H,
      'table b {',
      '  id INT [pk]',
      '}',
      'table a {',
      '  b_id INT [ref: > b.id]',
      '}',
    ),
  },
  { id: 'C17', input: lines(H, 'table a {', "  a INT [note: 'hello']", '}') },
  { id: 'C18', input: lines(H, 'table a {', '  id Int @id', '}') },
  { id: 'C19', input: lines(H, 'table a {', '  id INT [pk] // primary', '}') },
  { id: 'C20', input: lines(H, 'table a {', '  a INT [default: 0]', '}') },
  { id: 'C21', input: lines(H, 'table a {', '  at TIMESTAMP [default: now()]', '}') },
  { id: 'C22', input: lines(H, 'table a {', '  id INT [primary key]', '}') },
  { id: 'C23', input: lines(H, 'table a {', '  id INT "ID" [pk]', '}') },
  {
    id: 'C24',
    input: lines(H, 'table a {', '  id INT [pk]', '  id INT', '}'),
    note: '같은 이름 컬럼, 검사 결과로만',
  },
  {
    id: 'C25',
    input: lines(H, 'table a {', '  id INT [pk]', '  a VARCHAR(10) [default: NULL]', '}'),
    note: '기본값이 문자열 "NULL"(신호 없음)',
  },
  {
    id: 'C26',
    input: lines(H, 'table a {', '  id INT [pk]', '  a VARCHAR(1e3)', '}'),
    note: '길이 1000으로 정규화(신호 없음)',
  },
  { id: 'C27', input: lines(H, 'table a {', '  a INT [unique: yes]', '}') },
  { id: 'C28', input: lines(H, 'table a {', '  a INT [pk, nn: false]', '}') },
  // ── 인덱스 ──
  { id: 'I1', input: lines(H, 'table a {', '  id INT [pk]', '  index ix (nope)', '}') },
  {
    id: 'I2',
    input: lines(
      H,
      'table member {',
      '  id INT [pk]',
      '  a INT',
      '  b INT',
      '  unique index ux_member_ab (a, b)',
      '}',
    ),
    note: '블라인드 시험 실패 재현',
  },
  { id: 'I3', input: lines(H, 'table a {', '  id INT [pk]', '  index ix a, b', '}') },
  { id: 'I4', input: lines(H, 'table a {', '  id INT [pk]', '  index (a)', '}') },
  {
    id: 'I5',
    input: lines(
      H,
      'table a {',
      '  id INT [pk]',
      '  indexes {',
      '    (a) [unique]',
      '  }',
      '  b INT',
      '}',
    ),
    note: 'DBML indexes 블록',
  },
  { id: 'I6', input: lines(H, 'table a {', '  id INT [pk]', '  index ix (id) [unique]', '}') },
  {
    id: 'I7',
    input: lines(H, 'table a {', '  a INT [pk]', '  index ix (a) [unique, name: "y"]', '}'),
  },
  // ── 관계 ──
  { id: 'R1', input: lines(H, ...AB, 'rel a ||--< b') },
  { id: 'R2', input: lines(H, ...A, 'rel a ||..o{ c'), note: '모르는 자식 테이블' },
  {
    id: 'R3',
    input: lines(H, ...A, 'table b {', '  x INT', '}', 'rel a(id) ||..o{ b(a_id)'),
    note: '모르는 자식 컬럼',
  },
  {
    id: 'R4',
    input: lines(H, ...A, 'table b {', '  x INT', '}', 'rel a ||..o{ b'),
    note: '자식 컬럼 생략(규칙대로 FK 생성)',
  },
  {
    id: 'R4b',
    input: lines(
      H,
      'table member {',
      '  id BIGINT [pk]',
      '}',
      'table orders {',
      '  member_id VARCHAR(10)',
      '}',
      'rel member ||..o{ orders',
    ),
    note: '조용히 member_id_2 생성(신호 없음)',
  },
  { id: 'R4c', input: lines(H, ...A, 'table b {', '  x INT', '}', 'rel a ||--o{ b') },
  {
    id: 'R5',
    input: lines(
      H,
      'table a {',
      '  id INT [pk]',
      '  parent_id INT',
      '}',
      'rel a(id) ||..o{ a(parent_id)',
    ),
  },
  {
    id: 'R6',
    input: lines(
      H,
      'table p {',
      '  a INT [pk]',
      '  b INT [pk]',
      '}',
      'table c {',
      '  pa INT',
      '  pb INT',
      '}',
      'rel p(a, b) ||..o{ c(pa, pb)',
    ),
    note: '합성 키',
  },
  {
    id: 'R7',
    input: lines(
      H,
      'table p {',
      '  a INT [pk]',
      '  b INT [pk]',
      '}',
      'table c {',
      '  pa INT',
      '}',
      'rel p(a, b) ||..o{ c(pa)',
    ),
    note: '컬럼 수 어긋남(검사 결과로만, 관계 줄 8)',
  },
  {
    id: 'R8',
    input: lines(
      H,
      'table member {',
      '  id INT [pk]',
      '}',
      'table orders {',
      '  member_id INT',
      '}',
      'member ||--o{ orders : places',
    ),
  },
  { id: 'R9', input: lines(H, ...AB, 'Ref: b.a_id > a.id') },
  { id: 'R10', input: lines(H, ...AB, 'rel a.id ||..o{ b.a_id'), note: '점 표기' },
  { id: 'R11', input: lines(H, ...AB, 'rel a(id) || ..o{ b(a_id)') },
  {
    id: 'R12',
    input: lines(
      H,
      'table a {',
      '  id INT',
      '}',
      'table b {',
      '  id INT [pk]',
      '  a_id INT',
      '}',
      'rel a ||..o{ b',
    ),
    note: '자식 컬럼 생략, 부모에 PK 없음',
  },
  { id: 'R13', input: lines(H, ...AB, 'rel a(id) ||..o{ b(a_id) [on_delete: SET NULL]') },
  { id: 'R14', input: lines(H, ...AB, 'rel a(id) ||..o{ b(a_id) [on_delete: "SET NULL"]') },
  { id: 'R15', input: lines(H, ...AB, 'rel "owns" a(id) ||..o{ b(a_id)') },
  { id: 'R16', input: lines(H, ...AB, 'rel a(id) ||..|| b(a_id)') },
  {
    id: 'R17',
    input: lines(H, 'table a {', '  id INT [pk]', '  rel a ||..o{ b', '}'),
    note: '테이블 본문 안 rel 줄',
  },
  { id: 'R18', input: lines(H, ...AB, 'rel b(a_id) }o..|| a(id)') },
  // ── 그룹 ──
  { id: 'G1', input: lines(H, ...A, 'group g "G" { a, zz }') },
  { id: 'G3', input: lines(H, ...A, 'group g { a }') },
  // ── 끝 구역 (6행) ──
  { id: 'M1', input: lines(H, ...A, '---', '@pos zz 0 0') },
  { id: 'M2', input: lines(H, ...A, '---', '@pos a x 10') },
  { id: 'M4', input: lines(H, ...A, '---', '@pos a 10, 20') },
  { id: 'M5', input: lines(H, ...A, '---', '@id a') },
  { id: 'M6', input: lines(H, ...A, '---', '@id a t1 c1 c2') },
  { id: 'M7', input: lines(H, ...A, '---', '@dbtype a.nope postgresql TEXT') },
  { id: 'M8', input: lines(H, ...A, '---', '@view names=both notation=crow') },
  { id: 'M9', input: lines(H, ...A, '---', "@meta {author: 'x'}") },
  { id: 'M10', input: lines(H, ...A, '---', '@ext zz {"k": 1}') },
  { id: 'M11', input: lines(H, '@pos a 10 20', ...A), note: '--- 없이 테이블 앞 @pos' },
  {
    id: 'M12',
    input: lines(H, 'table members {', '  id INT [pk]', '}', '---', '@pos member 0 0'),
    note: 'members로 이름 바꾼 뒤 남은 @pos',
  },
  { id: 'M13', input: lines(H, ...A, '---', '@note a "x"') },
  // ── 다른 도구의 글 ──
  {
    id: 'D1',
    input: lines('Table users {', '  id integer [primary key]', '}'),
    note: 'DBML, 머리줄 없음',
  },
  { id: 'D2', input: lines(H, 'table users {', '  id INT [pk]', '  Note: "users"', '}') },
  { id: 'D3', input: lines(H, 'table a {', '  id INT [pk],', '  a INT,', '}'), note: '끝 쉼표' },
  { id: 'D4', input: lines(H, 'CREATE TABLE a (id INT);') },
  { id: 'D5', input: lines(H, '/* hello */', ...A) },
  { id: 'D6', input: lines(H, '# hello', ...A) },
  // ── 섞인 경우 ──
  {
    id: 'X2',
    input: lines(
      H,
      'table 회원 {',
      '  id INT [pk]',
      '}',
      'table orders {',
      '  member_id INT',
      '}',
      'rel `회원`(id) ||..o{ orders(member_id)',
      '---',
      '@pos `회원` 0 0',
    ),
    note: '실패한 table 줄과 뒤의 참조(백틱 판, 연쇄)',
  },
  { id: 'X4', input: lines(H, ...A, 'rel x ||..o{ y'), note: '부모·자식 테이블 모두 없음' },
  { id: 'X5', input: lines(H, ...A, 'group g "G" { zz, yy, a }'), note: '둘째 문제가 가려짐' },
  {
    id: 'X8',
    input: lines(H, 'table a [bogus] {', '  garbage line one', '  ??', '  x', '}'),
    note: '실패한 table 줄, 나쁜 본문 3줄은 보고되지 않음',
  },
  { id: 'X9', input: lines(H, ...AB, 'rel a(id) ||..o{ b(a_id) [cascade]') },
  {
    id: 'X10',
    input: lines(
      H,
      ...AB,
      'rel a(id) ||..o{ b(a_id)',
      '---',
      '@ext rel a(id)-b(a_id) {"route": {"laneOffset": "x"}}',
    ),
    note: '@ext 승격 필드 값 하나만 잃음',
  },
  { id: 'X15', input: lines(H, 'table a {', '  id INT [pk, pk]', '}') },
  {
    id: 'X21',
    input: lines(H, 'table a {', '  a INT [pk', '  bbb INT [nn] u (x)', '}'),
    note: '어댑터가 이슈 둘을 이어 던지는 사례',
  },
  // ── 줄 모양 ──
  { id: 'W1', input: `${H}\r\ntable a {\r\n  id INT [pk]\r\n}\r\n`, note: 'CRLF' },
  { id: 'W2', input: `${H}\ntable a {\n  id INT [pk]\n}`, note: '마지막 줄바꿈 없음' },
  { id: 'W3', input: lines(H, 'table a {', 'id INT [pk]', '}'), note: '들여 쓰지 않은 컬럼' },
  // ── 합성 사례 (design.md §7, AC-CLI-004) ──
  {
    id: 'S1',
    input: lines(
      H,
      'table 회원 {',
      '  id INT [pk]',
      '',
      '  // memo',
      '  name INT',
      'table b {',
      '  x INT',
      '}',
    ),
    note: '실패한 블록이 } 없이 다음 최상위 줄에서 끝남',
  },
  {
    id: 'S2',
    input: lines(H, 'table 회원 {', '  id INT [pk]'),
    note: '실패한 블록이 파일 끝에서 끝남',
  },
  {
    id: 'S3',
    input: lines('table 회원 {', '  id INT [pk]', '}'),
    note: '머리줄 없이 첫 줄이 실패한 table 줄',
  },
];

/** 테이블 b(id pk, aid)와 관계 a→b가 들어갈 바탕 */
const AB2 = [...A, 'table b {', '  id INT [pk]', '  aid INT', '}'];

/**
 * 묶음이 내지 않는 코드마다 입력 하나(id `K<코드>`, 사용자 결정 D10). 어떤 코드가 필요한지는 바꾸지 않은 파서로
 * 묶음을 돌려 정했다(29개). 입력마다 첫 이슈의 메시지가 그 코드의 틀 하나에만 맞는다(시험이 확인).
 */
export const coverageCases: readonly DiagnosticCase[] = [
  { id: 'K24', input: lines(H, 'table a {', '  id VARCHAR(1e400)', '}') },
  { id: 'K26', input: lines(H, 'table a "\\uZZZZ" {', '}') },
  { id: 'K27', input: lines(H, 'table a "\\q" {', '}') },
  { id: 'K29', input: lines(H, ...A, 'group g "G" { a }', '@ext group g#x {"k": 1}') },
  { id: 'K30', input: lines(H, 'table a [,] {', '}') },
  { id: 'K35', input: lines(H, 'table a [indexes: 1] {', '}') },
  { id: 'K36', input: lines(H, 'table a {', '  id DECIMAL(1,2,3)', '}') },
  { id: 'K37', input: lines(H, 'table a {', '  id DECIMAL(10,2) [precision: 5]', '}') },
  { id: 'K39', input: lines(H, ...AB2, 'rel a ||..o{ b [linked: aid]') },
  { id: 'K44', input: lines(H, ...AB2, '@id rel a(id)-b(aid) r1') },
  { id: 'K45', input: lines(H, ...A, '@id ix a.zz i1') },
  { id: 'K48', input: lines(H, ...AB2, 'rel a(id) ||..o{ b(aid) [linked: zz]') },
  { id: 'K50', input: lines(H, ...A, '@target mysql', '@target postgresql') },
  { id: 'K51', input: lines(H, ...A, '@pos a 1 2', '@pos a 3 4') },
  {
    id: 'K52',
    input: lines(H, ...A, '@view names=logical notation=ie', '@view names=logical notation=ie'),
  },
  { id: 'K53', input: lines(H, ...A, '@meta {}', '@meta {}') },
  { id: 'K54', input: lines(H, ...A, '@ext a {"columns": 1}') },
  { id: 'K55', input: lines(H, ...A, '@ext a {"k": 1}', '@ext a {"j": 1}') },
  {
    id: 'K56',
    input: lines(H, ...A, '@dbtype a.id mysql INT', '@dbtype a.id mysql BIGINT'),
  },
  { id: 'K57', input: lines(H, ...A, '@id a t1', '@id a t2') },
  {
    id: 'K59',
    input: lines(
      H,
      ...AB2,
      'rel a(id) ||..o{ b(aid)',
      '@id rel a(id)-b(aid) r1',
      '@id rel a(id)-b(aid) r2',
    ),
  },
  {
    id: 'K60',
    input: lines(
      H,
      'table a {',
      '  id INT [pk]',
      '  index ix (id)',
      '}',
      '@id ix a.ix i1',
      '@id ix a.ix i2',
    ),
  },
  { id: 'K61', input: lines(H, ...A, 'group g "G" { a }', 'group h "H" { a }') },
  { id: 'K62', input: lines(H, ...A, '@view names=logical names=logical notation=ie') },
  { id: 'K70', input: lines(H, ...A, '@dbtype a.id mysql ``') },
  { id: 'K72', input: lines(H, ...A, '@view names=logical notation=ie ,') },
  { id: 'K73', input: lines(H, ...A, '@view zz=1') },
  { id: 'K74', input: lines(H, ...A, '@view notation=ie') },
  { id: 'K77', input: lines(H, ...A, '@meta [1]') },
  // SPEC-AREA-001 §2.2 AC-AREA-003: @apos 오류 넷(없는 영역 63, 없는 테이블 40, 소속 아님 64, 같은 짝 둘째 줄 65)
  { id: 'K40', input: lines(H, ...AB, 'area r "R" { a }', '@apos r nope 1 1') },
  { id: 'K63', input: lines(H, ...AB, 'area r "R" { a }', '@apos zz a 1 1') },
  { id: 'K64', input: lines(H, ...AB, 'area r "R" { a }', '@apos r b 1 1') },
  { id: 'K65', input: lines(H, ...AB, 'area r "R" { a }', '@apos r a 1 1', '@apos r a 2 2') },
  // SPEC-CANVAS-001 design.md §2.5: 캔버스 물건 오류(없는 물건 66, 자리 줄 둘 67, 같은 끝 68, 자리 없음 69, 겹친 ID 78, 범위 밖 79, 모르는 선 모양 80)
  { id: 'K66', input: lines(H, ...A, '@box zz 0 0 100 60') },
  { id: 'K67', input: lines(H, ...A, 'note n "N"', '@box n 0 0 100 60', '@box n 1 1 100 60') },
  { id: 'K68', input: lines(H, ...A, 'line l', '@line l a a') },
  { id: 'K69', input: lines(H, ...A, 'note n "N"') },
  { id: 'K78', input: lines(H, ...A, 'note a "N"') },
  { id: 'K79', input: lines(H, ...A, 'note n "N" [size: 15]', '@box n 0 0 100 60') },
  { id: 'K80', input: lines(H, ...A, 'line l [route: "zig"]', '@line l a (10 20)') },
];

// ── 새 필드 기대값 (design.md §2.1·§2.3·§2.4) ─────────────────────────────────
// 사례 id마다 이슈 순서대로 [코드, 잃은 범위, 그 밖의 필드]. 줄·열·메시지는 고정 파일에 있다.
// 그 밖의 필드에 없는 키(skipped, suppressed, detail)는 이슈에도 없어야 한다. 이슈가 없는 사례는 적지 않는다.

/** 잃은 범위 값 (design.md §2.3) */
export type Drop = 'none' | 'key' | 'element' | 'block' | 'member' | 'tail' | 'line';
/** 이슈 하나의 새 필드 기대값 */
export type Want = readonly [
  code: number,
  drop: Drop,
  more?: { readonly skipped?: number; readonly suppressed?: number; readonly detail?: string[] },
];

/** 속성 표의 받는 키(parse.ts 속성 표 순서, 공백 구분) */
const TABLE_KEYS = 'name color collapsed note indexes';
const COLUMN_KEYS = 'pk nn unique auto default precision scale note';
const REL_KEYS = 'linked on_delete on_update';

const d = (...detail: string[]): { detail: string[] } => ({ detail });
const LINE: Want = [13, 'line'];

export const expected: Readonly<Record<string, readonly Want[]>> = {
  H1: [[10, 'none']],
  H2: [[11, 'none']],
  H3: [[25, 'none']],
  H5: [[25, 'none']],
  H7: [[10, 'none'], LINE],
  T1: [[12, 'none']],
  T2: [[21, 'element', d('{')], LINE, LINE],
  T5: [[20, 'element'], LINE, LINE],
  T7: [[20, 'element']],
  T8: [
    [12, 'none'],
    [22, 'element', d('column name')],
  ],
  T9: [[22, 'block', { skipped: 2, detail: ['table name'] }]],
  T10: [LINE, LINE, LINE],
  C1: [[22, 'element', d('column type')]],
  C2: [[25, 'element']],
  C3: [[25, 'element']],
  C4: [[33, 'element', d('foo', COLUMN_KEYS)]],
  C5: [[21, 'element', d(']')]],
  C6: [[28, 'element', d('string')]],
  C8b: [[21, 'element', d('(')]],
  C9: [[22, 'element', d('column name')]],
  C11: [[20, 'element']],
  C12: [[20, 'element']],
  C13: [[21, 'element', d(']')]],
  C14: [[33, 'element', d('increment', COLUMN_KEYS)]],
  C15: [[33, 'element', d('null', COLUMN_KEYS)]],
  C16: [[32, 'element']],
  C17: [[32, 'element']],
  C18: [[20, 'element']],
  C19: [[20, 'element']],
  C20: [[34, 'element', d('default', 'string')]],
  C21: [[21, 'element', d(']')]],
  C22: [[21, 'element', d(']')]],
  C23: [[20, 'element']],
  C27: [[34, 'element', d('unique', 'bool')]],
  I1: [[43, 'element', d('nope', 'a')]],
  I2: [[20, 'element']],
  I3: [[21, 'element', d('(')]],
  I4: [[22, 'element', d('index name')]],
  I5: [[22, 'element', d('column type')], [22, 'element', d('column name')], LINE, LINE],
  I7: [[33, 'element', d('name', 'unique')]],
  R1: [[38, 'element']],
  R2: [[40, 'element', d('c')]],
  R3: [[41, 'element', d('a_id', 'b')]],
  R8: [LINE],
  R9: [LINE],
  R10: [[38, 'element']],
  R11: [[38, 'element']],
  R12: [[47, 'element', d('a')]],
  R13: [[21, 'element', d(']')]],
  R15: [[22, 'element', d('parent table')]],
  R17: [[20, 'element']],
  R18: [[81, 'element']],
  G1: [[40, 'member', d('zz')]],
  G3: [[23, 'element']],
  M1: [[40, 'tail', d('zz')]],
  M2: [[25, 'tail']],
  M4: [[25, 'tail']],
  M5: [[22, 'tail', d('id')]],
  M6: [[58, 'tail']],
  M7: [[42, 'tail', d('nope', 'a')]],
  M8: [[75, 'tail', d('ie idef1x')]],
  M9: [[76, 'tail']],
  M10: [[46, 'tail']],
  M12: [[40, 'tail', d('member')]],
  M13: [[14, 'tail', d('note')]],
  D1: [[10, 'none', { suppressed: 1 }], LINE, LINE],
  D2: [[22, 'element', d('column type')]],
  D3: [
    [20, 'element'],
    [20, 'element'],
  ],
  D4: [LINE],
  D5: [LINE],
  D6: [LINE],
  X2: [
    [22, 'block', { skipped: 1, detail: ['table name'] }],
    [40, 'element', d('회원')],
    [40, 'tail', d('회원')],
  ],
  X4: [[40, 'element', d('x')]],
  X5: [[40, 'member', { suppressed: 1, detail: ['zz'] }]],
  X8: [[33, 'block', { skipped: 3, detail: ['bogus', TABLE_KEYS] }]],
  X9: [[33, 'element', d('cascade', REL_KEYS)]],
  X10: [[71, 'key', d('route')]],
  X15: [[31, 'element', d('pk')]],
  X21: [
    [21, 'element', d(']')],
    [20, 'element'],
  ],
  S1: [[22, 'block', { skipped: 2, detail: ['table name'] }]],
  S2: [[22, 'block', { skipped: 1, detail: ['table name'] }]],
  S3: [[10, 'none', { suppressed: 1 }]],
  // 코드 덮기 표
  K24: [[24, 'element']],
  K26: [[26, 'block']],
  K27: [[27, 'block']],
  K29: [[29, 'tail']],
  K30: [[30, 'block']],
  K35: [[35, 'block']],
  K36: [[36, 'element']],
  K37: [[37, 'element']],
  K39: [[39, 'element']],
  K44: [[44, 'tail']],
  K45: [[45, 'tail']],
  K48: [[48, 'element', d('zz')]],
  K50: [[50, 'tail']],
  K51: [[51, 'tail']],
  K52: [[52, 'tail']],
  K53: [[53, 'tail']],
  K54: [[54, 'tail', d('columns')]],
  K55: [[55, 'tail']],
  K56: [[56, 'tail']],
  K57: [[57, 'tail']],
  K59: [[59, 'tail']],
  K60: [[60, 'tail']],
  K61: [[61, 'member', d('a')]],
  K62: [[62, 'tail', d('names')]],
  K70: [[70, 'tail']],
  K72: [[72, 'tail']],
  K73: [[73, 'tail', d('zz')]],
  K74: [[74, 'tail']],
  K77: [[77, 'tail']],
  // SPEC-AREA-001 §2.2: @apos 오류는 모두 그 줄만 버린다
  K40: [[40, 'tail', d('nope')]],
  K63: [[63, 'tail', d('zz')]],
  K64: [[64, 'tail', d('b', 'r')]],
  K65: [[65, 'tail']],
  // SPEC-CANVAS-001 §2.5: 자리 줄 오류는 그 줄만, 선언 줄 오류는 그 물건을 버린다. 79로 버린 물건의 @box 줄은 66을 따로 낸다(§2.5 뒤따르는 진단)
  K66: [[66, 'tail', d('zz')]],
  K67: [[67, 'tail', d('n')]],
  K68: [[68, 'element', d('l')]],
  K69: [[69, 'element', d('n')]],
  K78: [[78, 'element', d('a')]],
  K79: [
    [79, 'element', d('size')],
    [66, 'tail', d('n')],
  ],
  K80: [[80, 'key', d('route', 'zig')]],
};

// ── 메시지 틀 (design.md §2.1) ─────────────────────────────────────────────
// 코드마다 앵커가 있는 정규식 하나. 묶음과 코드 덮기 표의 모든 메시지는 정확히 한 틀에만 맞아야 한다(시험이 확인).
// 이름 자리는 따옴표를 담지 않는 이름을 가정한다(묶음 입력이 그렇다).

const NAME_LABELS = [
  'table name',
  'index name',
  'column name',
  'column type',
  'parent table',
  'child table',
  'group id',
  'subject area id',
  'area id',
  'relationship id',
  'index id',
  'id',
  'target database',
  'database key',
  'physical type',
  'name',
];
const Q = '"[^"]*"';
const KEY = '"[A-Za-z0-9_]+"';

/** 코드 → 메시지 틀 */
export const CODE_TEMPLATES: ReadonlyMap<number, RegExp> = new Map([
  [10, /^expected the header line "erd 1"$/],
  [11, /^unsupported erd version [\s\S]+$/],
  [12, /^table block is not closed with "\}"$/],
  [13, /^unknown line "[^@][\s\S]{0,19}"$/],
  [14, /^unknown line "@[A-Za-z0-9_]*"$/],
  [20, /^unexpected "[\s\S]{1,10}"$/],
  [21, /^expected "[\s\S]"$/],
  [22, new RegExp(`^expected (?:${NAME_LABELS.join('|')})$`)],
  [23, /^expected a quoted string$/],
  [24, /^number out of range$/],
  [25, /^expected a number$/],
  [26, /^invalid \\u escape$/],
  [27, /^invalid escape$/],
  [28, /^unterminated (?:string|name)$/],
  [29, /^expected an occurrence number after "#"$/],
  [30, /^expected an attribute name$/],
  [31, new RegExp(`^duplicate attribute ${KEY}$`)],
  [32, /^expected an attribute value$/],
  [33, new RegExp(`^unknown attribute ${KEY}$`)],
  [34, new RegExp(`^invalid value for ${KEY}$`)],
  [35, /^"indexes" only accepts 0$/],
  [36, /^a type takes at most two numbers$/],
  [37, /^precision and scale are given twice$/],
  [38, /^unknown relationship symbol$/],
  [39, /^"linked" needs explicit child columns$/],
  [40, new RegExp(`^unknown table ${Q}$`)],
  [41, new RegExp(`^unknown column ${Q} in table ${Q}$`)],
  [42, new RegExp(`^unknown column ${Q}$`)],
  [43, new RegExp(`^unknown column ${Q} in index$`)],
  [44, /^unknown relationship$/],
  [45, /^unknown index$/],
  [46, /^unknown @ext target$/],
  [47, new RegExp(`^table ${Q} has no primary key column$`)],
  [48, new RegExp(`^linked column ${Q} is not a child column$`)],
  [50, /^duplicate @target$/],
  [51, /^duplicate @pos$/],
  [52, /^duplicate @view$/],
  [53, /^duplicate @meta$/],
  [54, new RegExp(`^unknown field ${Q} collides with a known field$`)],
  [55, /^duplicate @ext target$/],
  [56, /^duplicate @dbtype for the column and database$/],
  [57, /^duplicate @id line for the table$/],
  [58, /^more column IDs than columns$/],
  [59, /^duplicate @id line for the relationship$/],
  [60, /^duplicate @id line for the index$/],
  [61, new RegExp(`^table ${Q} is already in another group$`)],
  [62, new RegExp(`^duplicate view setting ${KEY}$`)],
  // SPEC-AREA-001 §2.2 @apos 오류 틀 셋
  [63, new RegExp(`^unknown subject area ${Q}$`)],
  [64, new RegExp(`^table ${Q} is not in subject area ${Q}$`)],
  [65, /^duplicate @apos for the subject area and table$/],
  // SPEC-CANVAS-001 §2.5 캔버스 물건 오류 틀(코드 차례대로)
  [66, new RegExp(`^(?:unknown canvas object ${Q}|canvas object ${Q} is (?:not )?a line)$`)],
  [67, new RegExp(`^duplicate geometry line for canvas object ${Q}$`)],
  [
    68,
    new RegExp(`^(?:line end ${Q} is not a visible table, note, or shape|line ends are the same)$`),
  ],
  [69, new RegExp(`^canvas object ${Q} has no geometry line$`)],
  [70, /^empty physical type$/],
  [71, new RegExp(`^invalid value for ${KEY}: [\\s\\S]+$`)],
  [72, /^expected a view setting$/],
  [73, new RegExp(`^unknown view setting ${KEY}$`)],
  [74, /^@view needs names= and notation=$/],
  [75, /^expected one of [\s\S]+$/],
  [76, /^invalid JSON$/],
  [77, /^expected a JSON object$/],
  [78, new RegExp(`^id ${Q} is already used$`)],
  // 키 자리에는 `@box`(숫자 개수)도 온다
  [79, /^canvas object value out of range for "[@A-Za-z0-9_]+"$/],
  [80, new RegExp(`^unknown line route ${Q}$`)],
  [81, /^a relationship with a many parent end takes no columns$/],
]);

/** 메시지에 맞는 틀의 코드 목록(정상이면 하나) */
export function templateCodes(message: string): number[] {
  return [...CODE_TEMPLATES].filter(([, re]) => re.test(message)).map(([code]) => code);
}
