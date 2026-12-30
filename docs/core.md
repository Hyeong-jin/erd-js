# 코어 `@erd-js/core`

데이터 모델, 파일 형식, 편집 명령, 자동 배치입니다. 브라우저 없이 Node.js에서도 동작합니다.

## `@erd-js/core` 진입점

| 진입점                  | 내보내는 것                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@erd-js/core/model`    | 모델 타입, 파생 색인, 정규화, 저장소(`createStore`), 불러오기 검사(`loadSchema`, `validateSchema`), 형식 어댑터 등록부(`createFormatRegistry`), JSON·`erd` 어댑터(`jsonAdapter`, `parseErd`, `serializeErd` 등), 클립보드(`createClipboardFragment`, `pasteClipboard` 등), `ErdError`                                                                                               |
| `@erd-js/core/yaml`     | YAML 어댑터(`yamlAdapter`, `parseYamlSchema`, `serializeYamlSchema`). 기본 등록부에 들어 있지 않으므로 쓰려면 직접 등록합니다                                                                                                                                                                                                                                                       |
| `@erd-js/core/layout`   | 자동 배치(`layoutSchema`, `layoutTables`, `layoutSelection`, `layoutPending`, `applyAutoLayout`, `relayoutCommand`, `buildLayoutInput`, `DEFAULT_LAYOUT_BUDGETS`, 파일 단위 `layoutDocument`·`patchErdPositions`, 겹침 풀기 `resolveOverlaps`·`arrangeSelection` 등)                                                                                                                |
| `@erd-js/core`          | `/model`과 `/layout`을 다시 내보내고, 렌더링 엔진 `createErd`를 더합니다. YAML 어댑터는 포함하지 않습니다                                                                                                                                                                                                                                                                           |
| `@erd-js/core/dialects` | 논리 타입 → 다섯 DB 물리 타입 기본 대응표와 글자 유도(`physicalTypeText`, `DATABASE_NAMES`, `TYPE_LIMITS`), DB별 참조 동작 표(`STANDARD_ACTIONS`, `REFERENTIAL_ACTIONS`, `normalizeAction`, `actionSupported`), 식별자 길이 한도(`NAME_LIMITS`, `nameLength`). 논리 타입 어휘와 해석(`LOGICAL_TYPES`, `DATABASES`, `interpretColumnType`, `sameColumnType`)은 `/model`이 내보냅니다 |
| `@erd-js/core/ui`       | 내장 UI(`erdUi`, `mountUi`, `UI_PART_NAMES`, 기본 문구 `UI_LABELS`). 엔진 진입점은 이 진입점을 import하지 않으므로, 쓰지 않으면 번들에 들어가지 않습니다                                                                                                                                                                                                                            |

`@erd-js/core/image`는 다이어그램을 PNG로 만듭니다. `await captureImage({ text: editor.serialize('erd'), theme: editor.getTheme(), subjectAreaId: null })`가 `{ blob, reduced }`를 돌려주고, 못 만들면 `ImageError`를 던집니다. 브라우저(WebGL2)에서만 돌고, 내장 UI의 파일 메뉴는 누를 때만 싣습니다.

`@erd-js/core/plugins`는 플러그인 런타임(`createPluginRuntime`), 선언 검사(`validateManifest`), `PLUGIN_API_VERSION`, 문서 데이터 도우미(`pluginDataCommands`, `missingPlugins`), 브라우저 폴더 싣기 도우미 `createBlobFolderHost`, web context 타입(`WebPluginContext`, `PluginUi` 등)을 내보냅니다. 루트·`/model`·`/ui`는 이 진입점을 import하지 않습니다(`plugins-separation` 검사).

`@erd-js/core/dialects`는 DB별 기본값 바꾸기 표(`DEFAULT_CONVERSIONS`, `convertDefault`)도 내보냅니다. DDL 내보내기가 이 표로 `now()` 같은 기본값을 대상 DB의 표기로 바꿉니다.

모든 진입점은 ESM 전용이며, 어느 진입점을 import해도 `window`, `document`, `navigator`에 접근하지 않습니다. `createErd`도 호출된 뒤에만 브라우저 API를 씁니다. `@erd-js/react`, `@erd-js/markdown`도 같은 규칙을 지킵니다.

## 사용 예

```ts
import {
  applyAutoLayout,
  createClipboardFragment,
  createFormatRegistry,
  createStore,
  erdAdapter,
  loadSchema,
  pasteClipboard,
  serializeErd,
} from '@erd-js/core';
import { yamlAdapter } from '@erd-js/core/yaml';

const text = `erd 1

table customer "고객" {
  id BIGINT [pk]
  name VARCHAR [nn]
}
table orders "주문" {
  id BIGINT [pk]
  customer_id BIGINT [nn]
}

rel customer(id) ||..o{ orders(customer_id)
`;

// 텍스트를 읽고 일관성을 검사합니다. 문제가 있어도 스키마는 돌려줍니다.
const { schema, errors, findings } = loadSchema(text, erdAdapter);

// 모든 편집은 저장소의 명령으로 실행하며, 명령마다 변경 이벤트가 하나 나옵니다.
const store = createStore(schema);
const unsubscribe = store.subscribe((event) => console.log(event.cause, event.columns.added));

store.execute({
  type: 'addColumn',
  tableId: 'orders',
  column: {
    id: 'orders.ordered_at',
    physicalName: 'ordered_at',
    dataType: 'TIMESTAMP',
    nullable: false,
    primaryKey: false,
  },
});
store.undo();

// 위치가 없는 테이블을 배치합니다. 변경 이벤트와 실행 취소 기록을 남기지 않습니다.
applyAutoLayout(store);

// 선택한 테이블을 복사해 붙입니다. 실패해도 예외를 던지지 않고 이유를 돌려줍니다.
const fragment = createClipboardFragment(store.getSchema(), ['customer']);
const pasted = pasteClipboard(store, { text: fragment.text, json: fragment.json });
if (!pasted.ok) console.warn(pasted.reason.code);

// 같은 모델은 항상 같은 텍스트가 됩니다.
console.log(serializeErd(store.getSchema()));

// YAML은 등록부에 직접 넣어 씁니다.
const registry = createFormatRegistry(); // 기본: json, erd
registry.register(yamlAdapter);
const yaml = registry.get('yaml').serialize(store.getSchema());

unsubscribe();
```

`.erd` 텍스트 문법은 `npx @erd-js/cli syntax`(npm 게시 전에는 `node packages/cli/dist/cli.js syntax`)가 출력하는 요약 한 장에 있습니다. 검사 방법, 코드 표, DDL과 `.erd` 사이 바꾸기, 엔진 API로 읽고 고치고 쓰는 예는 [CLI 문서](../packages/cli/README.md)에 있습니다.

### 관계 편집

이미 만든 관계를 지우지 않고 고치는 명령 세 개가 있습니다. 셋 다 관계 ID와 배열 위치를 그대로 두고, 실행 취소 한 번으로 되돌아가며, 관계 삭제 연쇄를 쓰지 않습니다. 더 쓰지 않게 된 FK 컬럼은 그 관계가 만든(소유한) 컬럼이고 다른 관계도 쓰지 않을 때만 지웁니다.

```ts
// 아래 관계 ID(r1, r2)와 테이블 orders_archive는 예시입니다.
// 자식 끝을 다른 테이블로 옮깁니다. 부모 끝을 옮기면(end: 'parent') 새 부모의 PK로 FK를 다시 맞춥니다.
store.execute({ type: 'reconnectRelationship', id: 'r1', end: 'child', tableId: 'orders_archive' });

// 컬럼 쌍을 바꿉니다. childColumnId: null은 새 소유 컬럼을 만든다는 뜻입니다.
store.execute({
  type: 'remapRelationship',
  id: 'r1',
  pairs: [{ parentColumnId: 'customer.id', childColumnId: null }],
});

// 부모와 자식을 맞바꿉니다(비식별 관계만).
store.execute({ type: 'reverseRelationship', id: 'r1' });

// 관계를 만들 때 자식 컬럼을 직접 고를 수도 있습니다. 문자열은 그 컬럼에 연결, null은 새 컬럼입니다.
store.execute({
  type: 'addRelationship',
  relationship: {
    id: 'r2',
    parentTableId: 'customer',
    childTableId: 'orders',
    childColumnIds: ['orders.customer_id'], // 부모 키(기본은 부모 PK) 컬럼마다 하나
    identifying: false,
    parentCardinality: 'one',
    childCardinality: 'zeroOrMany',
  },
});
```

- **새 관계 필드**: `constraintName`(FK 제약 이름), `phrase`(`{ parent, child }` 동사구), `route`(`{ parentSide, childSide, laneOffset, crossOffset, childLaneOffset }` 경로 고정값. 뒤의 둘은 꺾임이 넷인 선에만 씁니다). 보기 설정에는 `relationshipLabels`가 생겼습니다. JSON·YAML은 같은 이름의 필드이고, `erd` 텍스트는 `rel` 줄을 바꾸지 않고 끝 구역의 `@ext rel <관계 키> {…}`·`@ext view {…}` 줄에 씁니다. 그래서 이 필드를 모르는 옛 빌드도 같은 파일을 읽고 값을 `extra`로 보존합니다.
- **관계 만들기 규칙**: 새 FK 컬럼 이름은 부모 고유 키면 `<부모 테이블>_<부모 컬럼>`(`member.id` → `orders.member_id`)이고, 부모 컬럼 이름이 이미 `<부모 테이블>_`로 시작하면(대소문자 무시) 그대로(`member.member_id` → `orders.member_id`), 부모가 다른 테이블에서 받은 키면 이름 그대로, 자기 참조는 `parent_<컬럼>`입니다. 논리명도 같은 방식으로 `<부모 테이블 논리명> <부모 컬럼 논리명>`(회원의 번호 → 회원 번호)이고, 컬럼 논리명이 이미 부모 테이블 논리명으로 시작하거나 부모 테이블에 논리명이 없거나 받은 키거나 자기 참조면 부모 컬럼 논리명 그대로입니다. 설명(`comment`)은 부모 컬럼의 것을 복사합니다. 부모 컬럼의 물리명·논리명·설명이나 부모 테이블의 물리명·논리명을 바꾸면, 관계가 만든 FK 가운데 아직 규칙이 지은 그대로인 값이 따라 바뀝니다(손자에게 넘어간 키 포함, 실행 취소 한 번). 자식 테이블에 그 이름·같은 타입의 컬럼이 있으면 연결하되, 비식별 관계는 자식 PK에 잇지 않고, 같은 부모의 다른 관계가 쓰는 컬럼에도 잇지 않습니다(같은 부모를 두 번 참조하면 `member_id_2`가 새로 생깁니다). 그 컬럼을 다른 부모의 관계가 이미 자식 컬럼으로 쓰고 있으면 두 부모 컬럼의 뿌리 키(관계를 따라 올라간 원래 PK)가 같을 때만 연결하고, 아니면 `<이름>_N`을 새로 만듭니다. 같은 관계가 이미 쓰는 자식 컬럼에는 다시 잇지 않습니다. 불러온 식별 고리에서도 PK 추가 연쇄가 끝납니다. 자동으로 더하는 FK 컬럼만 이 규칙으로 이름 짓고, 손으로 고른 자식 컬럼과 사용자가 바꾼 컬럼 이름은 부모 이름을 바꿔도 바꾸지 않습니다.
- **NULL 규칙**: 관계의 NULL 규칙(필수 관계 = NOT NULL)은 관계가 만든 FK 컬럼에만 적용합니다. 이미 있던 컬럼에 연결했으면 그 컬럼의 NULL 여부는 그대로 두고, 규칙과 어긋나면 불러오기 검사가 `FK_LINKED_NULL_MISMATCH` 경고를 냅니다.
- **새 검사 경고**: `REL_DUPLICATE`(두 끝 테이블과 컬럼 쌍이 모두 같은 관계가 둘 이상), `REL_SET_NULL_NOT_NULL`(`SET NULL` 동작인데 NOT NULL FK 컬럼이 있음), `REL_CONSTRAINT_DUPLICATE`·`REL_CONSTRAINT_LENGTH`(제약 이름 겹침, 대상 DB의 이름 길이 한도 초과), `REL_ACTION_UNSUPPORTED`(대상 DB가 받지 않는 참조 동작), `REL_ROUTE_INVALID`(잘못된 경로 고정값), `FK_LINKED_NULL_MISMATCH`. 불러오기 검사는 모두 19종입니다. DB별 이름 한도와 겹침 범위는 공급사 문서를 따랐고 실제 DB에서는 확인하지 않았습니다.
- **붙여넣기**: 붙인 관계의 제약 이름이 대상 문서에서 겹치면 `_2`, `_3`…을 붙입니다(PostgreSQL·SQLite는 같은 자식 테이블 안에서만 겹침을 봅니다).
