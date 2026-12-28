// DB 하나의 형식 어댑터 만들기(SPEC-DB-001 REQ-DB-019, design.md §7.1). 루트 진입점(index.ts)의 다섯 어댑터와
// `@erd-js/ddl/extend`의 createDdlAdapter(SPEC-PLUGIN-001 design.md §8)가 함께 쓴다. 이름·읽기는 같고 쓰기만 다를 수 있다.
import type { DatabaseId, FormatAdapter, Schema } from '@erd-js/core/model';
import { generateDdl } from './generate.js';
import { readDdl } from './parse.js';

// @MX:NOTE: [AUTO] read는 건너뛴 문을 줄 번호가 든 오류 목록으로 돌려주고, parse는 read의 스키마를 돌려준다(design.md §7.1, M5).
// CREATE TABLE을 하나도 인식하지 못하면 둘 다 ErdError를 던진다: 메뉴 가져오기(loadSchema)는 read만 부르므로 read가 던져야
// 다이어그램이 빈 스키마로 바뀌지 않는다(plan-audit D5). loadIntoStore가 try 안에서 불러 { ok: false }가 된다
/** 이름은 `<db>.sql`. `serialize`를 주지 않으면 지금 생성기 그대로 쓴다 */
export function ddlAdapter(
  db: DatabaseId,
  serialize: (schema: Schema) => string = (s) => generateDdl(s, db),
): FormatAdapter {
  return {
    name: `${db}.sql`,
    parse: (text) => readDdl(text, db).schema,
    read: (text) => readDdl(text, db),
    serialize,
  };
}
