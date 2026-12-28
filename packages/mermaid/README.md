# @erd-js/mermaid

Mermaid `erDiagram` 글을 erd-js 스키마로 읽고, 스키마를 Mermaid 글로 쓰는 형식 어댑터입니다(SPEC-MERMAID-001). VS Code 확장 erd-js-markdown이 마크다운 미리보기의 ` ```mermaid ` erDiagram 블록을 erd 블록으로 바꿀 때 씁니다.

아직 npm에 게시하지 않습니다(버전 0.0.0). 저장소에서 빌드해 씁니다. 게시는 후속 결정입니다(설계 F-4).

```sh
pnpm --filter @erd-js/mermaid build
```

`@erd-js/core`는 peer 의존성입니다. 런타임 import는 core 공개 진입점 `@erd-js/core/model` 하나이고, 런타임 의존성은 없습니다. `mermaid`·`@mermaid-js/parser`를 쓰지 않고 erDiagram 문법을 직접 읽습니다. 번들 크기 예산은 gzip 10 KB(`scripts/bundle-size.mjs`의 `mermaid` 행)입니다.

## 사용법

진입점은 값 하나 `mermaidAdapter`(형식 이름 `mermaid`)만 내보냅니다. core의 `FormatAdapter` 계약을 따르므로 형식 등록부에 등록해 씁니다.

```ts
import { createFormatRegistry } from '@erd-js/core/model';
import { mermaidAdapter } from '@erd-js/mermaid';

const registry = createFormatRegistry();
registry.register(mermaidAdapter);

const { schema, errors } = mermaidAdapter.read(text); // 던지지 않고 이슈 목록과 함께
const strict = mermaidAdapter.parse(text); // 오류 등급 이슈가 있으면 던짐
const out = mermaidAdapter.serialize(schema); // 같은 스키마는 늘 같은 글
```

| 함수        | 하는 일                                                                                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `read`      | erDiagram이 아니면 `ErdError('INVALID_SCHEMA')`를 던집니다. erDiagram이면 어떤 글이 와도 던지지 않고, 읽은 스키마와 이슈 목록(`line`·`column`은 1부터, `detail[0]` = 종류 이름)을 돌려줍니다 |
| `parse`     | 오류 등급 이슈가 하나라도 있으면 `ErdError('INVALID_SCHEMA')`를 던지고 `cause`에 이슈 목록을 답니다. 경고만 있으면 `read`와 같은 스키마를 돌려줍니다                                         |
| `serialize` | 스키마를 표준 모양의 Mermaid 글로 씁니다(들여쓰기 4칸, 속성 8칸, 줄 끝 `\n`)                                                                                                                 |

erDiagram 판별: 맨 앞 BOM, front matter(`---` … `---`), `%%{…}%%` 지시문, 빈 줄, `%%` 주석 줄을 건너뛴 첫 줄이 `erDiagram`으로 시작하고 그 뒤가 줄 끝이나 공백이어야 합니다(대소문자를 가립니다. `erDiagramX`는 아닙니다).

### 이슈 종류

| 종류(`detail[0]`)                 | 등급 | 언제                                                                                           |
| --------------------------------- | ---- | ---------------------------------------------------------------------------------------------- |
| `mermaid.syntax`                  | 오류 | 읽을 수 없는 문장(라벨 없는 관계 포함)                                                         |
| `mermaid.unclosed-block`          | 오류 | `{`를 닫지 않고 글이 끝남                                                                      |
| `mermaid.unsupported-cardinality` | 오류 | 지원하지 않는 카디널리티 기호(`u` 등)                                                          |
| `mermaid.skipped-statement`       | 경고 | `direction`, `style`, `classDef`, `class`, `accTitle`, `accDescr`                              |
| `mermaid.skipped-subgraph`        | 경고 | `subgraph … end` 껍데기(안의 문장은 읽음)                                                      |
| `mermaid.class-suffix`            | 경고 | 엔티티의 `:::클래스`                                                                           |
| `mermaid.duplicate-attribute`     | 경고 | 같은 엔티티의 같은 속성 이름                                                                   |
| `mermaid.synthesized-column`      | 경고 | 관계를 잇느라 컬럼을 지음                                                                      |
| `mermaid.meta-version`            | 경고 | `%% erd-js:meta` 버전이 1이 아님(모든 `erd-js:` 줄을 무시)                                     |
| `mermaid.meta-syntax`             | 경고 | `erd-js:` 줄 모양이 틀림                                                                       |
| `mermaid.meta-mismatch`           | 경고 | 메타데이터가 글과 맞지 않음(없는 엔티티·컬럼, 순번 어긋남, 두 번째 줄, 지은 컬럼 이름 겹침 등) |

## 읽기 규칙 요약

- **엔티티**: 이름은 `Table.physicalName`, 별칭 `[Alias]`·`["Alias"]`는 `logicalName`입니다. 관계에만 나온 이름은 컬럼 없는 테이블이 됩니다.
- **속성**: `type name [PK, FK, UK] ["설명"]`, 한 줄에 하나입니다. 타입 끝의 `?`는 NULL 허용, 이름 앞의 `*`는 PK입니다. NULL 표시가 없으면 PK는 NOT NULL, 나머지는 NULL 허용입니다.
- **관계 방향**: 다수 쪽이 자식입니다. 양쪽 모두 다수가 아니면 왼쪽이 부모입니다. 양쪽 모두 다수(다대다)이면 연결 테이블 `<왼쪽>_<오른쪽>`(식별 관계 둘, 합성 PK)을 만듭니다.
- **식별 여부**: relType `--`·`to`는 식별, `..`·`.-`·`-.`·`optionally to`는 비식별입니다. 식별 관계에서는 자식 FK 컬럼이 자식 PK가 됩니다.
- **FK 컬럼 대응**: 맞는 `%% erd-js:rel` 줄이 있으면 그 짝을 그대로 되살립니다. 없으면 자식의 `FK` 표시 속성 가운데 이름(부모 키 이름 또는 `<부모>_<부모 키>`, 대소문자 무시)과 타입이 맞는 것을 고릅니다. 부모 키, 자식의 `FK` 표시 속성, 그 자식으로 가는 관계(`rel` 줄로 되살린 것 제외)가 모두 하나뿐이면 이름이 달라도 타입만 맞으면 그 속성을 고릅니다. 하나도 고르지 못하면 core 관계 만들기 규칙(`applyCreateRelationshipRule`)을 그대로 따라, 지을 이름과 똑같은 이름·같은 타입의 속성이 있으면 표시가 없어도 그 속성에 잇고, 없으면 컬럼을 짓습니다(일부만 고르면 고르지 못한 자리는 늘 새 컬럼입니다). 지을 이름은 `<부모>_<부모 키>`이되, 부모가 다른 관계에서 받은 키와 이미 `<부모>_`로 시작하는 키(대소문자 무시)는 이름 그대로이고, 같은 이름의 속성을 쓰지 않으면 `_2`, `_3`…을 붙입니다. 부모에 PK가 없으면 맨 앞에 `id`(`int`, PK) 컬럼을 짓습니다. 지은 컬럼에는 `extra["erd-js:mermaid"] = { "synthetic": true }` 표시가 붙습니다. 다만 연결 테이블의 컬럼에는 이 표시가 붙지 않고, 연결 테이블 자체(`Table.extra`)에 `{ "junction": … }` 표시가 붙습니다.

## 메타데이터 문법 (v1)

Mermaid가 그림에 쓰지 않는 `%%` 주석 줄에 erd-js만 아는 정보를 담습니다. 내장 Mermaid 그림에는 영향이 없습니다.

```text
%% erd-js:meta 1
%% erd-js:pos "<테이블>" <x> <y>
%% erd-js:rel <n> "<부모>"(<컬럼>[, <컬럼>…]) "<자식>"(<컬럼>[, <컬럼>…])
%% erd-js:junction <n> "<연결 테이블>"
```

- `meta 1`: 머리 줄입니다. 이 줄이 나온 뒤의 `erd-js:` 줄만 메타데이터로 읽습니다. 머리 줄이 없으면 모든 `%%` 줄은 그냥 주석입니다.
- `pos`: 테이블 위치입니다. 숫자는 JavaScript `String(n)` 표기 그대로라 위치가 정확히 돌아옵니다(`-0`만 `0`이 됩니다).
- `rel`: `<n>`번째 관계 문장(다대다 줄 포함, 1부터)의 컬럼 짝입니다. `"이름"`은 글에 속성으로 적힌 컬럼, `+"이름"`은 어댑터가 지은 컬럼입니다. 예: `%% erd-js:rel 1 "CUSTOMER"(+"id") "ORDER"(+"CUSTOMER_id")`.
- `junction`: `<n>`번째 다대다 줄이 만드는 연결 테이블의 이름입니다.
- 이름은 늘 큰따옴표로 감쌉니다. 줄은 본문 어디에 있어도 됩니다.

쓸 때는 본문 문장 뒤에 메타데이터 덩어리를 붙입니다. 위치가 있는 모든 테이블의 `pos`, 컬럼이 모두 있는 모든 관계의 `rel`(접은 다대다 줄 제외), 접은 다대다 줄마다 `junction` 순서입니다. **위치가 있는 테이블이나 컬럼 ID가 모두 있는 관계가 하나라도 있으면 쓸 때 끝에 메타데이터 덩어리가 붙습니다**(다시 읽을 때 위치와 컬럼 짝을 못 박기 위해서입니다).

## 쓰기 규칙 요약

- 엔티티(테이블 순서, 접은 연결 테이블 제외) → 관계(관계 순서, 접은 다대다는 한 줄) → 메타데이터 덩어리 순서로 씁니다. 빈 줄은 쓰지 않습니다.
- 속성은 `타입 이름[ PK, FK, UK][ "설명"]`입니다. `FK`는 그 컬럼이 어느 관계의 자식 컬럼일 때 붙습니다. 지은 표시가 있는 컬럼은 쓰지 않습니다.
- 관계는 `부모 <부모 끝><rel><자식 끝> 자식 : "라벨"`이고, 식별은 `--`, 비식별은 `..`입니다. 라벨은 `name` → `phrase.parent` → `phrase.child` 가운데 처음 값입니다.
- 연결 테이블 표시가 있는 테이블은, 다시 읽었을 때 테이블·두 관계가 값 하나 다르지 않게 돌아올 때만 다대다 한 줄로 접습니다. 아니면 보통 엔티티와 보통 관계로 씁니다.
- **글자 바꾸기**: Mermaid와 이 어댑터가 같은 뜻으로 읽도록 이름을 바꿉니다. 바꾼 결과를 다시 읽어 다시 쓰면 한 글자도 바뀌지 않습니다.
  - 엔티티 이름: `"`·`%`·`\`·제어 글자·유니코드 줄바꿈은 `_`, 빈 이름은 `_`, 겹치면 `_2`, `_3`…. 맨 이름 꼴(영문자·숫자·`_`·U+0080 이상·가운데 `-`, 유니코드 공백 없음)이 아니거나 예약어이면 큰따옴표로 감쌉니다(예: `class` → `"class"`, `a.b` → `"a.b"`, `회원` → `회원`).
  - 별칭: `"`·`%`·`\`·`[`·`]`·제어 글자는 `_`로 바꾸고 늘 `["…"]`로 씁니다. 빈 별칭은 쓰지 않습니다.
  - 속성 이름: 허용 글자(영문자, 숫자, `_`, `-`, `[`, `]`, `(`, `)`, `.`, `,`, U+00C0 이상) 밖은 `_`, 첫 글자가 영문자·`_`·U+00C0 이상이 아니거나 예약어이면 앞에 `_`, 같은 테이블에서 겹치면 `_2`…(예: `a b` → `a_b`, `PK` → `_PK`, `50%` → `_50_`).
  - 타입: `length`·`precision`·`scale`은 `varchar(40)`·`numeric(10,2)`처럼 타입 글자 안에 넣고, 허용 글자(속성 이름과 같고 `~` 포함) 밖은 `_`, 빈 타입은 `unknown`입니다(예: `double precision` → `double_precision`).
  - 설명·라벨: `"`는 `'`, 제어 글자는 빈칸 하나입니다.
  - 예약어(대소문자 무시): `erdiagram`, `direction`, `style`, `classdef`, `class`, `subgraph`, `end`, `acctitle`, `accdescr`, `title`, `default`, `tb`, `bt`, `rl`, `lr`, `to`, `optionally`, `one`, `only`, `zero`, `or`, `many`, `more`, `pk`, `fk`, `uk`, `u`.

## 잃는 것 (손실 목록)

Mermaid 글에는 담을 곳이 없어, `read(serialize(S))`에서 아래 필드는 늘 없어지거나 빈 값이 됩니다. 이 어댑터에만 걸리는 예외이고, JSON·YAML·`erd` 어댑터의 무손실 왕복 보장은 그대로입니다.

| 경로                                                                                        | 돌아오는 값                             |
| ------------------------------------------------------------------------------------------- | --------------------------------------- |
| `Schema.target`, `Schema.view`, `Schema.meta`, `Schema.extra`                               | 키 없음                                 |
| `Schema.groups`, `Schema.subjectAreas`                                                      | `[]`                                    |
| `Table.comment`, `Table.indexes`, `Table.color`, `Table.collapsed`, `Table.groupId`         | 키 없음                                 |
| `Position.extra`                                                                            | 키 없음                                 |
| `Column.logicalName`, `Column.physicalTypes`, `Column.autoIncrement`, `Column.defaultValue` | 키 없음                                 |
| `Column.length`, `Column.precision`, `Column.scale`                                         | 키 없음(값은 `dataType` 글자 안에 남음) |
| `Relationship.onDelete`, `.onUpdate`, `.constraintName`, `.route`, `.extra`                 | 키 없음                                 |
| `Relationship.phrase`                                                                       | 키 없음(글은 `name`으로 쓰였을 수 있음) |
| `Index.*`, `RelationshipPhrase.*`, `RelationshipRoute.*`                                    | 부모 필드가 없음                        |
| `Group.*`, `SubjectArea.*`, `ViewSettings.*`, `Viewport.*`                                  | 부모 필드가 없거나 비어 있음            |

이름·타입·설명은 위 글자 바꾸기로 바뀐 값으로, 위치는 유한한 값만, `Column.unique`는 `true`일 때만 돌아옵니다.

읽을 때 버리는 Mermaid 쪽 정보: front matter, `%%{…}%%` 지시문, `erd-js:`가 아닌 `%%` 주석, `direction`, `style`·`classDef`·`class`·`:::`, `subgraph` 껍데기와 제목, `accTitle`·`accDescr`, 어느 관계에도 쓰이지 않는 속성의 `FK` 표시.
