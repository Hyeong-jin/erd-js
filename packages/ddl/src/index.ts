// @erd-js/ddl — DB마다 형식 어댑터 하나(SPEC-DB-001 REQ-DB-019, design.md §7.1). 이름은 `<db>.sql`이라 가져오기·내보내기 메뉴의
// 내려받기 이름이 `diagram.<db>.sql`이 된다(core 수정 없음). 호스트는 쓰는 DB의 어댑터만 골라 `createErd({ formats })`로 등록한다.
// 이 진입점은 어댑터 객체 다섯 개만 내보낸다: 0바이트 증가 검사 (다)가 모든 export를 등록부에 넘긴다(design.md §9.2).
// 확장(createDdlAdapter)은 하위 경로 `@erd-js/ddl/extend`에 둔다(SPEC-PLUGIN-001 design.md §8, plan.md §B R4).
// 모듈 최상위에는 상수와 함수 정의만 둔다. window, document, navigator를 참조하지 않는다 (REQ-CORE-024).
import type { FormatAdapter } from '@erd-js/core/model';
import { ddlAdapter } from './adapter.js';

export const oracleDdl: FormatAdapter = /* @__PURE__ */ ddlAdapter('oracle');
export const mssqlDdl: FormatAdapter = /* @__PURE__ */ ddlAdapter('mssql');
export const postgresqlDdl: FormatAdapter = /* @__PURE__ */ ddlAdapter('postgresql');
export const mysqlDdl: FormatAdapter = /* @__PURE__ */ ddlAdapter('mysql');
export const sqliteDdl: FormatAdapter = /* @__PURE__ */ ddlAdapter('sqlite');
