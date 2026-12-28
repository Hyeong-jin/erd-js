# DB 타입과 DDL `@erd-js/ddl`

Oracle, SQL Server, PostgreSQL, MySQL, SQLite의 타입과 DDL을 다룹니다.

## DB 방언별 컬럼 타입과 DDL `@erd-js/ddl`

컬럼의 타입은 `dataType`(`BIGINT`, `VARCHAR(40)` 등)과 길이·정밀도·소수 자릿수로 저장합니다. 여기에 스키마 단위의 **대상 DB**(`Schema.target`: `oracle`, `mssql`, `postgresql`, `mysql`, `sqlite`)와 컬럼 단위의 **DB별 물리 타입 재정의**(`Column.physicalTypes`, 예: `{ oracle: 'VARCHAR2(100 CHAR)' }`)를 더했습니다. 이름 보기가 물리일 때 타입 칸은 대상 DB 기준 글자로 그려지고, 논리 보기와 대상 지정 안 함은 저장된 글자 그대로입니다. 물리 글자는 재정의 → 논리 타입의 기본 대응 → 원문 타입(대응표에 없는 이름) 순으로 계산하며 모델에 쓰지 않습니다. 기본 대응은 `@erd-js/core/dialects`의 `physicalTypeText(column, db)`로 얻습니다.

- 내장 UI에서는 툴바의 대상 DB 선택기와 속성 패널의 논리 타입 선택기·DB별 물리 타입 입력칸으로 바꿉니다. 대상 변경은 실행 취소할 수 있습니다.
- `erd` 텍스트에서는 머리줄 다음 `@target <db>` 줄과 끝 구역의 `@dbtype <테이블>.<컬럼> <db> <글자>` 줄(줄 하나가 컬럼·DB 하나)로 씁니다. JSON·YAML은 `target`, `physicalTypes` 필드입니다. 대상과 재정의가 없는 문서는 이전과 바이트 단위로 같은 텍스트가 됩니다.
- 다섯 DB 밖의 값(예: `@target mariadb`)은 오류 없이 읽고 그대로 보존하며, 표시와 내보내기에서는 지정 안 함으로 봅니다.

`@erd-js/ddl`은 DB마다 형식 어댑터 하나(`oracleDdl`, `mssqlDdl`, `postgresqlDdl`, `mysqlDdl`, `sqliteDdl`, 형식 이름은 `oracle.sql` 등)를 내보냅니다. 쓰는 DB의 어댑터만 등록하면 가져오기·내보내기 메뉴가 항목을 만들고, core 번들은 커지지 않습니다.

```ts
import { createErd } from '@erd-js/core';
import { loadSchema } from '@erd-js/core/model';
import { oracleDdl, postgresqlDdl } from '@erd-js/ddl';

const container = document.getElementById('erd'); // 크기가 정해진 요소
if (!container) throw new Error('#erd가 없습니다');

// 쓰는 DB의 어댑터만 등록합니다(기본 형식 json, erd는 그대로 남습니다).
const editor = createErd(container, { formats: [postgresqlDdl, oracleDdl] });
editor.load({
  format: 'erd',
  text: `erd 1

table orders "주문" {
  id BIGINT [pk]
  customer_id BIGINT [nn]
}
`,
});

// 대상 DB를 정하고 물리 이름으로 보면 그 DB의 타입 글자가 보입니다.
editor.execute({ type: 'updateSchema', set: { target: 'postgresql' } });
editor.setView({ names: 'physical' });

// 한 컬럼만 Oracle에서 다른 글자를 쓰게 합니다.
editor.execute({
  type: 'updateColumn',
  tableId: 'orders',
  columnId: 'orders.customer_id',
  set: { physicalTypes: { oracle: 'NUMBER(12)' } },
});

const ddl = editor.serialize('postgresql.sql'); // CREATE TABLE ... 텍스트

// headless로 DDL을 읽을 수도 있습니다. 건너뛴 문과 깨진 문은 줄·열이 든 errors로 옵니다.
const { schema, errors } = loadSchema(ddl, postgresqlDdl);
for (const e of errors) console.warn(`${e.line}:${e.column} ${e.message}`);
console.log(schema.target); // 'postgresql'
const oracleText = oracleDdl.serialize(schema); // 같은 모델을 Oracle DDL로
```

- **내보내기**: `CREATE TABLE`(컬럼, PK, UNIQUE, 자동 증가, 기본값), `CREATE INDEX`, 외래 키, 테이블·컬럼 주석을 DB 문법대로 씁니다. 주석은 논리명이고, 설명이 있으면 `논리명: 설명`으로 잇습니다. 그 DB가 표현하지 못하는 항목(예: Oracle의 `ON UPDATE`, SQLite의 테이블 주석)은 지어내지 않고 해당 문 앞에 `-- erd-js: <요소> — <이유>` 주석을 붙입니다. 대상 DB가 받지 않는 `ON DELETE`·`ON UPDATE` 값도 지어내지 않고 빼고 경고합니다. 기본값을 대상 DB 꼴로 바꿀 때도(예: Oracle에서 `now()` → `SYSTIMESTAMP`) 경고(W15)합니다. 어떤 DB가 어떤 참조 동작을 받는지는 core `@erd-js/core/dialects`의 표 하나(`REFERENTIAL_ACTIONS`)를 검사 경고, 속성 패널, DDL 생성기가 함께 읽습니다.
- **FK 제약 이름**: 관계의 `constraintName`을 `CONSTRAINT <이름>`으로 쓰고, 가져올 때 테이블 수준·`ALTER TABLE`·컬럼 수준 `CONSTRAINT <이름>`을 `constraintName`으로 읽습니다.
- **1:1 관계의 UNIQUE**: 자식 쪽이 `one`·`zeroOrOne`인 관계는, FK 컬럼이 이미 자식 PK나 고유 인덱스·UNIQUE 컬럼으로 묶여 있지 않으면 FK 컬럼에 이름 붙은 UNIQUE를 FK 문 바로 앞에 씁니다. 이름은 `uq_<자식 테이블>_<FK 컬럼 이름을 코드 포인트 순으로 정렬해 _로 이음>`이고, DB 이름 길이 한도를 넘거나 스키마 안의 다른 이름과 겹치면 잘라서 `_` + 8자리 해시(FNV-1a)를 붙입니다. SQL Server에서 FK 컬럼이 NULL을 받으면 `CREATE UNIQUE INDEX … WHERE … IS NOT NULL` 필터 인덱스로 씁니다. 같은 자식 테이블·같은 FK 컬럼 집합의 관계는 UNIQUE 하나를 함께 씁니다.
- **가져오기**: `CREATE TABLE`, `ALTER TABLE` 제약, `CREATE INDEX`, 주석 문을 읽습니다. 타입 글자가 그 DB의 기본 대응과 다르면 원문을 `physicalTypes`로 보존하고 `target`을 그 DB로 정합니다. 위 규칙으로 만든 이름의 UNIQUE·고유 인덱스가 FK 컬럼과 맞으면 인덱스로 남기지 않고 그 관계를 `zeroOrOne`으로 되돌리며, FK 컬럼 집합이 자식 PK 컬럼 집합과 같은 FK도 `zeroOrOne`으로 읽습니다. 모르는 문(`SET`, `CREATE VIEW`, `GRANT` 등)은 `errors`로 알리고 건너뜁니다. `CREATE TABLE`을 하나도 찾지 못하면 `ErdError`를 던지므로 메뉴 가져오기가 열려 있는 다이어그램을 비우지 않습니다.
- **번들**: 어댑터를 등록해도 core 진입점은 0바이트 늘어납니다(core 모듈별 글자를 esbuild가 붙이는 식별자 숫자 꼬리를 지우고 비교하므로, 원본 바이트 111,386 → 111,395 B의 차이는 이름 바꾸기일 뿐입니다. `node scripts/bundle-size.mjs --adapter packages/ddl`로 검사). `@erd-js/ddl` 자체는 gzip 약 10.7 KB입니다(10,729 B, 예산 16 KB).
- **플러그인 DDL 확장**: 하위 경로 `@erd-js/ddl/extend`의 `createDdlAdapter(db, { extensions, loadedPluginIds })`가 플러그인 확장(첫 테이블 앞·마지막 문장 뒤 문장, 컬럼 타입, 컬럼 끝 제약)을 받는 어댑터를 만듭니다. 옵션이 없으면 루트 어댑터와 바이트까지 같습니다. 루트 `@erd-js/ddl`은 어댑터 다섯 개 그대로이고 증가 0 검사도 그대로입니다. [플러그인](plugins.md)을 참고하세요.
- **알려진 한계**: 골든 출력 41개는 사람이 검토하지 않았고, SQLite 밖의 네 DB 출력은 실제 엔진에서 실행하지 않았으며, ERwin식 가져오기 표본은 직접 만든 합성 파일입니다. 직접 만든 고유 인덱스의 이름이 우연히 합성 UNIQUE 이름 꼴과 같으면 가져오기가 그 인덱스를 관계로 흡수합니다.
