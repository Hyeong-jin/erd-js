# 엔진 `createErd`

캔버스에 ERD를 그리고 편집하는 엔진의 옵션과 API입니다.

## 렌더링 엔진 `createErd`

`createErd(container, options)`는 컨테이너 요소 안에 캔버스를 넣고 WebGL2로 ERD를 그린 뒤 에디터 객체(`ErdEditor`)를 돌려줍니다. 모델은 headless 코어의 저장소가 가지며, 마우스·키보드 편집과 공개 API 호출은 모두 같은 명령 경로를 지나므로 실행 취소와 변경 알림이 한 가지 규칙을 따릅니다.

- **그리기**: 종류별 인스턴싱으로 그리기 호출 수를 데이터 크기와 무관하게 유지하고(프레임당 최대 9회, 그림자를 켜면 10회), 화면이 바뀔 때만 다시 그립니다. 확대 정도에 따라 세 단계로 그리는 내용을 줄이며(배율 50% 이상은 컬럼 글자까지 그대로, 40~50%는 테이블 이름과 행 막대, 40% 미만은 테이블 이름만), 글자는 화면에 처음 나온 글자만 SDF 글리프 아틀라스에 만들어 한글을 포함한 임의의 유니코드를 그립니다.
- **표기**: PK 컬럼을 위쪽 PK 영역에 모으고, 컬럼 행에 붙는 직교 관계선을 같은 부모 키끼리 줄기로 묶습니다. IE와 IDEF1X 표기를 지원합니다. 다른 테이블에 가려진 관계선은 꺾임 4번 안에서 돌아갑니다(끄는 동안은 제외. 큰 도면은 계산을 여러 프레임에 나눠 하고, 도면을 가로지르는 아주 긴 선은 돌아가지 않습니다). 관계선과 끝 기호는 모든 테이블 아래에 그리고, 선택하거나 끌기 시작한 테이블이 맨 위로 올라옵니다.
- **편집**: 클릭·Shift·영역 선택, 여러 테이블 드래그와 정렬 보조선, 그룹째 이동, 연결 손잡이로 관계 만들기, 컬럼 순서 바꾸기, 단축키(삭제, 실행 취소·다시 실행, 전체 선택, 방향키 이동, Tab·Enter·Escape 키보드 초점), 시스템 클립보드 복사·붙여넣기, 읽기 전용(`readOnly`)을 지원합니다.
- **관계 편집**: 테이블 좌우 가운데의 연결 손잡이(까마귀발 상자, 28×28 CSS px. 3분의 1이 테이블에 겹치고, 포인터를 올린 테이블에만 보이며, 멀리 단계에는 없음)를 3 CSS px 넘게 끌어 다른 테이블에 놓으면 관계를 만듭니다. 내장 UI에서는 손잡이에 잠깐 머물면 관계 종류 일곱이 부채꼴로 펼쳐지고, 그중 하나를 끌면 그 종류로 만듭니다. 원본 테이블을 벗어났다가 돌아와 놓으면 자기 참조입니다. 다대다(`0..N : 0..N`)이거나 부모에 PK가 없으면 컬럼 없이 관계선만 만듭니다. 그 밖에는 헤더에 놓으면 관계 만들기 규칙이 FK 컬럼을 정하고, 컬럼 행에 놓으면(부모 키가 한 컬럼일 때) 그 컬럼에 연결합니다. 그 컬럼을 FK로 쓸 수 없으면(타입이 다름 등) 헤더에 놓은 것과 같습니다. 끄는 동안 놓을 행을 표시하고, 화면 가장자리에서는 자동으로 이동합니다. 관계를 하나 고르면 강조와 함께 양 끝 재연결 손잡이와 세로 선분의 통로 손잡이가 나타납니다. 재연결 손잡이를 끌어 끝을 다른 테이블로 옮기고, 통로 손잡이를 끌어 세로 통로 거리를 고정하며(두 번 누르면 고정을 지움), 같은 자리를 다시 누르면 줄기를 함께 쓰는 관계를 차례로 고릅니다. 관계를 고르면 계보 강조도 그 관계와 양 끝 행에 걸립니다. 오른쪽 클릭·Shift+F10·ContextMenu 키(macOS는 Ctrl+클릭)는 `contextmenu` 알림을, 테이블에 초점이 있을 때 R 키는 `connectrequest` 알림을 내며 내장 UI의 캔버스 메뉴 부품이 이를 받습니다. 읽기 전용에서는 손잡이가 없고 R 키 알림도 나오지 않습니다.
- **보기 옵션**: 이름(`logical` · `physical` · `both`), 표기법(`ie` · `idef1x`), 보이는 항목(`type`, `pk`, `nn`, `default`, `comment`), 주제 영역 필터, 테이블 그림자, 관계선을 네 변에 나눠 붙이기(`relationshipSides`: 컬럼 행 대신 테이블의 위·아래·왼쪽·오른쪽 변에 선마다 자리를 따로 준다. 고른 선의 구간과 끝을 끌어 옮길 수 있고 옮긴 자리는 `route.sides`에 저장한다, 기본 켬. `false`면 컬럼 행에 붙인다), 관계 라벨(`relationshipLabels`: 가까이 단계에서 선 가운데에 부모 쪽 동사구 또는 관계 이름, 기본 켬. 한 줄기로 합쳐 그린 선에는 그리지 않는다)을 `setView`로 바꿉니다. 밝은 테마와 어두운 테마가 있고 `themeTokens`로 색을 덮어쓸 수 있습니다.
- **자동 배치**: 위치가 없는 테이블은 임시 격자로 먼저 그린 뒤 Web Worker에서 계산한 위치로 바꿉니다. `relayout('all' | 'selection' | 'overlaps')`는 실행 취소할 수 있는 명령 하나입니다. `'all'`로 배치한 그대로 다시 부르면 테이블이 20개 이하일 때 몇 개만 옮겨 엇갈리거나 겹친 선을 줄입니다. `'selection'`은 고른 테이블을 옛 선택 상자 가운데에 맞춰 다시 놓고, 그 자리를 덮는 주변 테이블을 밀어냅니다(같은 선택에 다시 눌러도 자리가 그대로입니다). `'overlaps'`는 선택이 없으면 지금 탭에서 겹친 테이블만 조금 옮기고, 선택이 있으면 겹친 선택 테이블만 빼냅니다(`erd layout --fix-overlaps`와 같은 규칙). 기본 단축키는 전체 자동 배치 Shift+L(`layoutAll`), 선택 자동 배치 Shift+Alt+L(`layoutSelection`), 겹침 풀기 Shift+O(`fixOverlaps`)이고, 캔버스에 초점이 있고 글을 입력하는 중이 아닐 때만 듣습니다. 읽기 전용에서는 동작하지 않습니다.

```ts
import { createErd } from '@erd-js/core';
import { yamlAdapter } from '@erd-js/core/yaml';

const container = document.getElementById('erd'); // 크기가 정해진 요소
if (!container) throw new Error('#erd가 없습니다');

const editor = createErd(container, {
  theme: 'light',
  formats: [yamlAdapter], // 기본 형식은 json, erd
});

// 텍스트를 불러옵니다. 실패해도 예외를 던지지 않고 이유를 돌려줍니다.
const loaded = editor.load({
  format: 'erd',
  text: `erd 1

table customer "고객" {
  id BIGINT [pk]
}
table orders "주문" {
  id BIGINT [pk]
  customer_id BIGINT [nn]
}

rel customer(id) ||..o{ orders(customer_id)
`,
});
if (!loaded.ok) console.warn(loaded.reason.code);

editor.setView({ names: 'both', notation: 'idef1x', tableShadow: true });
editor.fitAll(); // 보기 여백(setViewInsets)을 뺀 남은 칸에 맞춥니다(아래 화면 맞춤 절)

// 알림 구독은 끊는 함수를 돌려줍니다.
const off = editor.on('selectionchange', (ids) => console.log('선택', ids));

// 편집 결과를 텍스트로 꺼냅니다.
console.log(editor.serialize('erd'));

off();
editor.release(); // 이벤트 연결을 끊고 WebGL 컨텍스트를 내놓습니다
```

공개 API의 전체 목록은 `ErdEditor` 타입(`packages/core/src/editor/types.ts`)에 설명과 함께 있습니다.

### 화면 맞춤과 보기 여백

- `getContentBounds()`: 보이는 테이블 상자와 보이는 그룹 상자(제목 띠·안쪽 여백 포함)를 감싸는 가장 작은 월드 사각형 `WorldRect` `{ x, y, width, height }`의 사본입니다. 주제 영역 필터로 숨은 테이블과 소속 테이블이 모두 숨은 그룹은 빠집니다. 보이는 테이블이 없거나, 해제 뒤이거나, WebGL2를 만들 수 없는 에디터면 `null`입니다.
- `setViewInsets(insets)`·`getViewInsets()`: 보기 여백은 캔버스 네 변에서 안쪽으로 가려진 띠의 두께(CSS px)입니다(`ViewInsets` `{ top, right, bottom, left }`, 처음 값 모두 0). `setViewInsets`는 준 키만 바꾸고 주지 않은 키는 그대로 둡니다. 유한한 0 이상 숫자가 아닌 값은 0으로 보고, 다른 키와 객체가 아닌 인자는 무시하며, 해제 뒤에는 바꾸지 않습니다. `getViewInsets()`는 네 키의 사본입니다.
- **화면 맞춤이 여백을 피함**: `fitAll()`·`fitSelection()`은 여백을 뺀 남은 칸 안에 맞춤 여백 24 CSS px를 두고 맞추며 남은 칸 가운데에 둡니다. 남은 칸에서 맞춤 여백을 빼면 폭이나 높이가 남지 않을 때는 여백을 무시하고 캔버스 전체에 맞춥니다. 내장 UI는 아래 탭 띠의 높이를 아래 여백으로, 열린 오른쪽 패널을 오른쪽 여백으로, 편집 도구 막대를 그 막대가 있는 변의 여백으로 알리고, 보기 카드(손잡이 막대 포함)는 옆 여백과 아래 여백 가운데 맞춤 배율이 더 큰 쪽에 넣어 맞춘 내용이 카드·패널 밑에 들지 않게 합니다.
- **처음 한 번 다시 맞춤**: 여백을 바꿔도 화면은 옮기지 않습니다. 다만 저장된 여백을 실제로 바꾼 첫 호출이, 처음 맞춤 뒤 화면이 아직 움직이지 않았을 때 오면 애니메이션 없이 그때의 `fitAll` 화면으로 곧바로 옮깁니다(화면이 바뀌면 `viewportchange` 한 번). `setViewport`·`zoomBy`·`fitAll`·선택이 있는 `fitSelection`, 사용자 이동·확대, 키보드 초점 이동, `focusElement`·`setFocus`, 가장자리 자동 이동은 화면을 움직인 것이고, 컨테이너 크기·픽셀 비율 맞춤은 아닙니다. 그 뒤의 여백 변경은 다음 맞춤에만 쓰입니다. 내장 UI가 툴바 높이를 알리는 것도 이 규칙을 따르므로, 처음 화면 위치를 정하지 않은 페이지는 툴바 아래에서 열립니다. WebGL2를 만들 수 없는 에디터는 자동으로 다시 맞추지 않습니다.
- **자동 배치를 기다릴 때**: 위치 없는 테이블은 임시 격자에 먼저 그리고, 자동 배치 결과가 오면 옮깁니다. 처음 맞춤이나 `fitAll()`을 그 사이에 했고 화면이 그 뒤로 움직이지 않았으면, 결과가 왔을 때 새 자리에 한 번 다시 맞춥니다. 그래서 `load()` 바로 뒤에 `fitAll()`을 불러도 됩니다.
- 다른 화면 이동(`focusElement`, 키보드 초점의 화면 안 옮김, 가장자리 자동 이동)과 미니맵은 여백을 피하지 않습니다.
- 타입 `ViewInsets`·`WorldRect`는 루트 `@erd-js/core`에서도 가져올 수 있습니다.

처음 화면을 직접 정하려면 내장 UI를 붙인 뒤(`ui` 옵션이면 `createErd`가 돌아온 뒤) 두 읽기로 계산합니다. 아래는 배율 1로 내용 왼쪽 위를 왼쪽 여백(편집 도구 막대)과 위쪽 여백(툴바)에서 24px 안쪽에 두는 예입니다. `setViewport`를 부르면 화면을 움직인 것이므로 그 뒤 자동 다시 맞춤은 없습니다.

```ts
const bounds = editor.getContentBounds(); // 그룹 제목 띠까지 넣은 월드 범위, 내용이 없으면 null
if (bounds) {
  const { left, top } = editor.getViewInsets();
  editor.setViewport({ x: bounds.x - left - 24, y: bounds.y - top - 24, zoom: 1 });
}
```

### 칸 단위 키보드 편집

테이블 안 키보드 초점은 세 수준입니다. 테이블 수준에서는 방향키가 고른 테이블을 1px(Shift와 함께 10px) 옮기고, Enter를 누르면 첫 컬럼 줄(줄 수준)로, 다시 Enter나 ←·→를 누르면 그 줄의 이름 칸(칸 수준)으로 들어갑니다. Escape는 한 수준씩 나옵니다. 포인터로 칸을 누르면 바로 칸 수준이 됩니다. 칸 수준은 가까이 단계(배율 0.5 이상)에서만 쓸 수 있고, 더 줄이면 줄 수준으로 내려갑니다.

| 키                 | 칸 수준에서 하는 일                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------ |
| ↑ / ↓              | 위·아래 줄의 같은 칸(그 줄에 그 칸이 없으면 이름 칸). 마지막 컬럼에서 ↓는 "컬럼 추가" 자리 |
| ← / →              | 이전·다음 칸. 끝에서는 그대로                                                              |
| Enter · F2         | 이름·물리명·타입·기본값·설명 칸은 편집 요청, 키·NN 칸은 켜고 끄기                          |
| 글자 입력          | 그 글자로 시작하는 편집 요청(이름·물리명·타입·기본값·설명 칸)                              |
| Space(누르고 떼기) | 키·NN 칸 켜고 끄기. 누른 채 끌면 화면 이동                                                 |
| Delete · Backspace | 기본값·설명 칸의 값 지우기                                                                 |
| Mod+Enter          | 초점 컬럼 바로 아래에 컬럼 추가 요청(줄 수준에서도 같음)                                   |
| Alt+↑ / Alt+↓      | 같은 영역(키 영역 / 나머지) 안에서 컬럼을 한 칸 위·아래로(줄 수준에서도 같음)              |
| Tab · Shift+Tab    | 줄 수준처럼 다음·이전 항목으로 가고 결과는 줄 수준                                         |
| Escape             | 줄 수준으로                                                                                |

- 두 번 누름은 글자·타입 칸이면 편집 요청, 키·NN 칸이면 켜고 끄기입니다. "컬럼 추가" 자리에서 Enter는 테이블 맨 끝에 컬럼 추가 요청입니다.
- 키 칸에서 기본 키를 켜면 같은 명령에 NOT NULL도 넣어, 실행 취소 한 번에 둘 다 되돌아갑니다. 끌 때는 NOT NULL을 그대로 둡니다.
- **가상 칸**: 기본값·설명 칸은 그 테이블의 어떤 컬럼에 값이 있을 때만 자리가 생깁니다. 보기 설정으로 켜져 있지만 자리가 없는 칸은 테이블 크기를 바꾸지 않고 "가상 칸"으로 이동 대상 끝(기본값 → 설명)에 둡니다. 마지막 진짜 칸에서 →(또는 칸 편집기의 Tab)를 누르면 가상 칸으로 가고, 값을 넣으면 다음 배치에서 진짜 칸 자리가 생깁니다. 엔진은 가상 칸을 그리지 않으며, 내장 UI가 행 오른쪽에 떠 있는 칸을 보입니다(아래 내장 UI 절).
- 고른 컬럼은 줄 바탕색(칸 위치 줄, 고른 줄)과 칸 테두리로, 그 테이블은 선택 테두리로 보입니다. 테이블 크기와 관계선 자리는 바뀌지 않습니다.
- **초점 표시**: 포커스는 선택과 다른 모양·색으로 표시합니다(아래 "포커스 표시" 절). 키보드로 옮긴 초점은 그 요소를 고르므로 선택 표시와 포커스 표시가 함께 보입니다. 툴바·속성 패널 같은 DOM 컨트롤의 `:focus-visible` 외곽선은 그대로입니다.
- 컬럼 옆 도구(순서 손잡이·삭제 막대, 아래 내장 UI 절)는 포인터 전용입니다. 키보드로는 줄 수준 Delete로 지우고 Alt+↑/↓로 순서를 바꿉니다.
- 읽기 전용이면 칸 이동과 알림은 되고, 켜고 끄기·지우기·순서·편집 요청은 없으며 가상 칸도 없습니다.

### 칸 편집 공개 API

- `getCellRect(columnId, field)`: 칸 상자의 화면 사각형(캔버스 왼쪽 위 기준 CSS px)입니다. 반환값 `CellRect`는 `ScreenRect`에 `virtual` 하나를 더한 값이고, `field`는 `'key' | 'name' | 'physical' | 'type' | 'nn' | 'default' | 'comment'`입니다. 한 행의 진짜 칸들은 빈틈없이 행 띠를 나눕니다. 자리가 없는 기본값·설명 칸은 `virtual: true`이고 행 오른쪽 끝 + 16px, 폭 120px, 높이 max(행 높이 × 배율, 24px)인 사각형입니다. 모르는 ID, 보기 설정으로 숨긴 칸, 행을 그리지 않는 경우(멀리·중간 단계, 접힘, 주제 영역 필터)는 `null`입니다.
- `getElementRect(elementId)`: 테이블이면 머리를 포함한 테이블 상자, 컬럼이면 그 행 띠의 화면 사각형입니다. 관계·그룹·모르는 ID는 `null`입니다.
- `on('editrequest', listener)`: 엔진은 모델을 바꾸지 않고 요청만 냅니다. 칸 편집 요청은 `{ type: 'cell', tableId, columnId, field, seed, source }`(`seed`는 친 글자 하나 또는 `null`, `source`는 `'keyboard' | 'pointer'`), 컬럼 추가 요청은 `{ type: 'addColumn', tableId, index }`(`index`는 `addColumn` 명령의 위치), 꾸밈 팝업 요청은 `{ type: 'columnStyle', tableId, columnId, source: 'keyboard' }`(아래 컬럼 꾸밈 절)입니다. 읽기 전용에서는 나오지 않습니다. 내장 UI의 인라인 편집기가 이 알림을 받아 편집기를 엽니다.
- 초점 값(`FocusValue`, `getFocus`·`setFocus`·`focuschange`): `level`에 `'cell'`이 더해졌고 칸 수준이면 `field`가 있습니다. "컬럼 추가" 자리는 `{ kind: 'addRow', id: <테이블 ID>, level: 'inner', tableId }`입니다. `kind`·`level` 값이 늘었으므로 값을 나열해 분기하는 호스트 코드는 확인이 필요합니다.
- 키 지도 동작 넷(`keymap` 옵션): `editCell`(기본 `F2`), `insertColumn`(`Mod+Enter`), `moveColumnUp`(`Alt+ArrowUp`), `moveColumnDown`(`Alt+ArrowDown`). `null`이나 빈 배열을 주면 그 키를 끕니다.
- 테마 토큰 둘(`themeTokens` 옵션): `rowSelected`(고른 줄 바탕, 밝음 `#FFEDD5`·어두움 `#4E3C30`), `rowCursor`(칸 위치 줄 바탕, 밝음 `#FFF7ED`·어두움 `#38312E`).
- `startColumnReorder(columnId, event)`: 호스트 요소(자기 손잡이 등)의 `pointerdown` 처리기 안에서 그 이벤트(주 버튼, 눌린 포인터)를 넘겨 부르면 캔버스 안 순서 구역에서 시작한 것과 같은 컬럼 순서 끌기를 시작합니다. 엔진이 캔버스로 포인터를 잡고 에디터 컨테이너에 초점을 주며(Escape를 엔진이 받음) 선택·키보드 초점은 바꾸지 않습니다. 끄는 동안 표시선, 놓을 때 `moveColumn` 명령 하나(같은 자리면 없음), Escape·`pointercancel` 취소, 화면 위·아래 끝 띠의 세로 자동 이동(테이블 그쪽 끝이 보이면 멈춤)이 모두 엔진 동작입니다. 시작했으면 `true`, 읽기 전용·해제 뒤·모르는 컬럼·줄을 그리지 않음·주 버튼 아님·다른 끌기 중·캡처할 수 없는 포인터면 아무것도 하지 않고 `false`입니다.
- `on('themechange', listener)`: `setTheme`으로 테마가 실제로 바뀔 때 새 테마 이름(`'light' | 'dark'`)으로 한 번 나옵니다. 내장 UI는 이 알림으로 부품 테마를 다시 적습니다. WebGL2를 만들 수 없는 에디터는 내지 않습니다.
- 칸 편집 타입 셋 `CellRect`·`CellField`·`EditRequest`는 루트 `@erd-js/core`에서도 가져올 수 있습니다(`import type { CellRect, CellField, EditRequest } from '@erd-js/core'`).

```ts
// 내장 UI 없이 호스트가 칸 편집기를 직접 띄우는 예(openHostEditor는 호스트가 만든 함수)
const offEdit = editor.on('editrequest', (request) => {
  if (request.type !== 'cell') return;
  const rect = editor.getCellRect(request.columnId, request.field);
  if (rect) openHostEditor(rect, request.seed); // rect.virtual이면 테이블 오른쪽 밖의 가상 칸
});
```

### 컬럼 꾸밈

컬럼 줄 전체에 굵게·기울임·밑줄·취소선·글자색·줄 바탕색을 걸 수 있습니다. 값은 컬럼의 `style` 필드(`ColumnStyle`)에 둡니다.

```ts
interface ColumnStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  color?: string; // 글자색 팔레트 이름
  fill?: string; // 줄 바탕색 팔레트 이름
  extra?: UnknownFields; // 모르는 키 보관
}
```

- **정규형**: 모델은 정규형만 보관합니다. `false` 플래그, 빈 문자열 색, 빈 `extra`는 키를 두지 않고, 남는 값이 없으면 `style` 키도 없습니다. 그래서 꾸밈을 모두 끈 컬럼은 꾸밈이 없던 컬럼과 같은 텍스트로 저장됩니다. 같은 규칙의 함수 `canonicalColumnStyle`은 `@erd-js/core`와 `@erd-js/core/model`에서 가져올 수 있습니다.
- **팔레트**: 색은 값이 아니라 이름으로 저장합니다. 이름은 여덟 개(`COLUMN_STYLE_COLORS`: `red`, `yellow`, `green`, `teal`, `blue`, `purple`, `pink`, `gray`)이고, 이름마다 밝은 테마와 어두운 테마의 글자색·바탕색 값이 따로 있습니다(고대비 테마는 어두운 값). 팔레트는 `themeTokens`로 덮어쓸 수 없습니다. 목록에 없는 이름도 거부하지 않고 보관하지만 그리지는 않습니다.
- **그리기**: 꾸밈은 가까이 단계에서만 그립니다. 고른 줄과 칸 위치 줄은 꾸밈 바탕을 덮습니다. 꾸밈 글자색과 실제로 칠한 줄 바탕의 대비가 글자는 4.5:1, NN·UQ·키 아이콘은 3:1보다 낮으면 그 칸은 기본 색으로 그립니다.
- **형식**: `.erd`는 꾸밈을 컬럼 줄의 속성이 아니라 `@ext <테이블>.<컬럼>` 줄에 씁니다(예: `@ext orders.memo {"style":{"bold":true,"color":"blue","fill":"yellow"}}`). 꾸밈을 모르는 옛 빌드는 이 값을 모르는 필드(`extra`)로 보관하므로 그 빌드를 거쳐 저장해도 꾸밈이 남고, 새 빌드는 읽을 때 `style` 필드로 올립니다. JSON·YAML은 컬럼 객체의 `style` 필드입니다. 클립보드 복사·붙여넣기도 꾸밈을 나릅니다. Mermaid 쓰기와 DDL 생성은 꾸밈을 버립니다.

키 지도 동작 다섯(`keymap` 옵션)이 꾸밈을 바꿉니다.

| 동작              | 기본 키       | 하는 일                                                                        |
| ----------------- | ------------- | ------------------------------------------------------------------------------ |
| `toggleBold`      | `Mod+B`       | 굵게 켜고 끄기                                                                 |
| `toggleItalic`    | `Mod+I`       | 기울임 켜고 끄기                                                               |
| `toggleUnderline` | `Mod+U`       | 밑줄 켜고 끄기                                                                 |
| `toggleStrike`    | `Mod+Shift+X` | 취소선 켜고 끄기                                                               |
| `openColumnStyle` | (없음)        | `editrequest` `{ type: 'columnStyle', tableId, columnId, source: 'keyboard' }` |

- **대상 컬럼**: 컬럼에 키보드 초점(줄·칸 수준)이 있고 그 컬럼이 선택에 들어 있으면 고른 컬럼 모두, 선택에 없으면 초점 컬럼 하나입니다. 초점이 컬럼이 아니면 고른 컬럼 모두입니다. 고른 테이블·관계는 빼고, 대상이 없으면 키를 처리하지 않습니다(`preventDefault`도 하지 않음).
- **켜고 끄기**: 대상 가운데 하나라도 그 꾸밈이 없으면 모두 켜고, 모두 있으면 모두 끕니다. 바뀌는 컬럼이 하나면 `updateColumn`, 둘 이상이면 `batch` 명령 하나를 실행하므로 실행 취소 한 번에 되돌아갑니다.
- **팝업 요청**: `openColumnStyle`의 `columnId`는 기준 컬럼(초점 컬럼이 대상에 있으면 그것, 아니면 첫 대상)입니다. 기준 컬럼의 이름 칸이 그려지지 않으면(중간·멀리 단계 등) 요청을 내지 않습니다. 기본 키가 없으므로 쓰려면 `keymap`으로 키를 줍니다. 내장 UI는 이 요청으로 꾸밈 팝업을 엽니다.
- **읽기 전용**: 다섯 동작을 처리하지 않으며 모델도 알림도 그대로입니다. 저장된 꾸밈은 그대로 그립니다.
- **키 메모**: 한글 입력기 상태에서도 물리 키 위치로 맞습니다. 칸 편집기 같은 입력칸 안에서는 다섯 동작이 아무 일도 하지 않고 입력칸 동작을 그대로 둡니다. 엔진은 처리한 키의 기본 동작을 막지만(`preventDefault`), 브라우저나 호스트가 먼저 가져가는 키는 막지 못할 수 있습니다. 예를 들어 Windows·Linux의 일부 브라우저는 Ctrl+U로 페이지 소스를 엽니다(macOS Chromium에서는 네 키 모두 엔진이 처리하는 것을 확인했고, Windows·Linux 브라우저는 아직 확인하지 않았습니다). 이런 환경에서는 `keymap`으로 다른 키를 주거나(`toggleUnderline: ['Mod+Shift+U']` 등) `null`·빈 배열로 끄세요.

### 포커스 표시와 미니맵 그리기

- **언제 보이나**: 키보드(Tab·Enter·방향키 등), `setFocus`, `focusElement`로 포커스가 바뀌면 "키보드 방식"이 켜지고, 캔버스를 포인터로 누르면 꺼집니다. 포커스 표시는 키보드 방식이 켜져 있고 캔버스 호스트가 DOM 초점을 가질 때만 그립니다. 캔버스가 DOM 초점을 잃으면 표시만 숨고, 툴바에서 캔버스로 돌아오면 다시 보입니다.
- **모양**: 포커스는 파랑 `focus`(밝은 #1F5FBF, 어두운 #7DB2F0)로 요소 바깥이나 채움 없는 고리로 그리고, 선택은 주황으로 요소 위나 안쪽에 그립니다. 색을 구별하기 어려워도 자리와 모양으로 나뉩니다.
  - 테이블: 2px 띄운 바깥 고리 2px(둥근 모서리 8). 선택과 함께면 안쪽 주황 테두리와 바깥 파랑 고리 두 겹입니다.
  - 그룹: 테이블과 같은 고리가 제목 탭까지 포함한 윤곽을 따라갑니다.
  - 컬럼 줄(줄 수준): 줄 둘레 2px 고리. 칸 수준의 칸 고리도 주황에서 파랑으로 바뀌었고, 포인터로 누른 칸에도 보입니다.
  - 관계선: 양 끝에 12px 빈 네모(2px 선).
  - 내장 UI의 가상 칸·"컬럼 추가" 칸 고리 변수 `--erd-ui-cell-ring`도 같은 파랑입니다.
- **다른 색 바뀜**: 연결 끌기의 놓기 대상 막대는 초록(엔진 테마 값 `dropTarget`, #15803D / #4ADE80), 내장 미니맵 렌즈는 회색(내장 UI 토큰 `--erd-ui-minimap-lens`, #3B4856 / #D5DDE5)으로 바뀌어, 파랑은 캔버스에서 키보드 포커스만 뜻합니다. 엔진 값 `focus`·`dropTarget`은 `themeTokens`로 덮어쓸 수 있습니다.
- **선택과 포커스**: `focusElement(id)`는 선택·가운데 옮기기에 더해 포커스도 그 요소로 옮기고 `focuschange`를 한 번 냅니다. `setFocus`는 포커스만 바꿉니다. 내장 속성 패널의 컬럼 목록을 누르면 `focusElement`를 거치므로 그 컬럼이 줄 수준 포커스가 되어 그 테이블 아래 "컬럼 추가" 줄이 보입니다.
- **맞춤 단축키**: Shift+1은 화면 맞춤(`fitAll`), Shift+2는 선택 영역 맞춤(`fitSelection`)입니다. `keymap`의 `fitAll`·`fitSelection`으로 키를 바꿉니다.
- **`drawOverview(rect, bounds?)`**: 둘째 인자로 월드 사각형 `WorldRect`를 주면 엔진은 내용 범위 대신 그 범위를 영역에 맞춰 그리고, 같은 맞춤으로 영역 전체에 대응하는 월드 사각형을 돌려줍니다(종횡비는 영역을 따름). 주지 않으면 내용 범위를 씁니다. 내장 미니맵은 내용과 지금 화면을 함께 담는 범위를 넘겨, 화면이 내용 밖으로 멀리 나가도 렌즈가 지도 안에 남습니다.

공개 API는 함수 37개, 알림 11개 그대로입니다.

### 편집 묶음 `beginTransaction`

`beginTransaction()`은 여러 명령을 실행 취소 한 단계로 묶는 손잡이 `EditTransaction`을 돌려줍니다. 타입은 루트에서 가져옵니다(`import type { EditTransaction } from '@erd-js/core'`). 공개 API는 이 함수 하나가 늘어 함수 38개, 알림 11개입니다.

- `execute(command)`: `editor.execute`와 같은 결과를 돌려줍니다. 모델이 바로 바뀌고 `change`도 바로 나오지만 기록은 아직 남지 않습니다. 닫힌 손잡이면 실행하지 않고 `{ ok: false, reason: { code: 'INVALID_VALUE', … } }`입니다.
- `commit()`: 손잡이로 실행한 성공 명령 모두를 기록 한 단계로 남깁니다. `change`는 내지 않습니다. 기록했으면 `true`, 명령이 없었거나 닫혔으면 `false`입니다.
- `cancel()`: 손잡이로 실행한 명령을 뒤에서부터 되돌리고, 모델이 바뀌었으면 `change`를 한 번 냅니다. 기록은 남지 않습니다. 되돌린 것이 있으면 `true`입니다.
- `open`: 열린 동안 `true`, `commit`·`cancel`·`release` 뒤 `false`입니다. 닫힌 뒤 손잡이 호출은 아무것도 바꾸지 않습니다.
- **자동 확정**: 열린 동안 손잡이를 거치지 않은 모델 변경(`execute`·`undo`·`redo`·`paste`·`load`·`setView`, `relayout()` 결과 적용, 캔버스 입력)이나 새 `beginTransaction()`이 오면 열린 묶음을 먼저 `commit()`한 뒤 그 일을 합니다. 그래서 `undo()`는 방금 기록한 묶음 전체를 되돌립니다. 중첩은 없습니다. `setFocus`·`setViewport`·`setTheme`처럼 모델을 바꾸지 않는 호출은 묶음과 상관없습니다.
- 읽기 전용 에디터에서도 `execute`처럼 실행됩니다(호스트 호출).
- 내장 UI의 새 컬럼 편집기(`column_N`을 고른 채 열림, Enter로 다음 컬럼 이어 만들기, Escape로 그 컬럼 지우기)가 이 손잡이를 씁니다. 새 컬럼 하나와 그 이름은 실행 취소 한 단계입니다.

```ts
const column = {
  id: 'member.nickname',
  physicalName: 'nickname',
  dataType: 'VARCHAR',
  nullable: true,
  primaryKey: false,
};
const tx = editor.beginTransaction();
tx.execute({ type: 'addColumn', tableId: 'member', column });
tx.execute({
  type: 'updateColumn',
  tableId: 'member',
  columnId: column.id,
  set: { logicalName: '별명' },
});
if (keep) {
  tx.commit(); // 두 명령이 실행 취소 한 단계
} else {
  tx.cancel(); // 둘 다 되돌리고 기록 없음
}
```

### 주제 영역 탭

주제 영역(`SubjectArea`) 하나가 탭 하나입니다. 활성 탭은 보기 설정 `view.subjectAreaId`이고, 값이 없으면 "전체" 탭입니다. 공개 API는 늘지 않아 함수 38개, 알림 11개 그대로입니다.

- **탭 자리**: 영역마다 선택 필드 `positions?: Record<테이블 ID, Position>`가 있습니다. 소속 테이블만 키로 가지며, 명령 `updateSubjectArea`로 소속(`tableIds`)과 함께 바꿉니다. 영역 탭에서 테이블 자리는 `탭 자리 ?? Table.position ?? 자동 배치 칸` 순서로 정합니다. 영역 탭에서 끌기·다시 배치·화면 맞춤은 그 탭의 탭 자리만 바꾸고 바탕 자리(`Table.position`)는 건드리지 않습니다. 테이블을 지우면(`removeTable`) 영역의 `tableIds`와 `positions`에서도 같은 단계로 빠집니다.
- **탭마다 접기**: 접기·펴기도 탭마다 따로입니다. `Table.collapsed`·`Group.collapsed`는 "전체" 탭의 값이자 기본값이고, 영역은 기본값과 다른 것만 선택 필드 `collapsedTables?`·`collapsedGroups?`(ID → 참·거짓)에 적습니다. 화면에서 접으면(머리 단추, 그룹 삼각형, 메뉴, 속성 패널) 지금 탭만 바뀌고 다른 탭의 모습은 그대로입니다. "전체"에서 접을 때는 그 테이블이나 그룹이 든 영역에 지금 상태를 같은 실행 취소 단계로 적어 둡니다. 명령 `updateTable`·`updateGroup`으로 `collapsed`를 바로 바꾸면 따로 적지 않은 영역에도 기본값으로 보입니다. `.erd`에는 `@ext area <영역>` 줄로 쓰므로 이 기능 전의 빌드도 모르는 필드로 보존합니다.
- **`cause: 'view'`**: 탭 바꾸기는 실행 취소 기록에 오르지 않습니다. `setView({ subjectAreaId })`나 명령 `{ type: 'setView', view }`(`execute`·`batch` 안 모두)로 탭이 바뀌면 저장소가 기록 없이 적용하고 `change` 알림을 `cause: 'view'`로 한 번 냅니다. 다른 보기 키도 함께 바꾸면 알림은 `'command'` 하나 다음 `'view'` 하나입니다. 실행 취소·다시 실행은 탭을 바꾸지 않습니다. 단, 되돌린 결과 활성 영역이 없어지면(예: 영역 추가 취소) 탭을 "전체"로 돌리고 `'undo'`·`'redo'` 알림 다음에 `'view'` 알림을 냅니다. 읽기 전용 에디터에서도 탭은 바뀝니다.
- **`load`의 `subjectAreaId`**: `LoadInput`의 선택 필드입니다. 없으면 파일의 `@view area=` 값을 따릅니다. 있으면 그 값이 새 모델의 영역일 때 그 탭으로, 아니거나 `null`이면 "전체"로 엽니다. 알림은 `replace` 하나입니다. 호스트가 같은 문서를 다시 읽을 때(실행 취소, 바깥 편집) 탭을 지키는 데 씁니다.
- **`.erd` 줄 `@apos`**: 탭 자리는 꼬리 줄 `@apos <영역> <테이블> x y`로 씁니다. 차례는 `---` 뒤 `@pos` 다음, `@id` 앞이고, 영역 모델 차례와 그 안의 `tableIds` 차례를 따릅니다. 탭 자리가 없는 문서는 이 기능 전과 바이트까지 같게 씁니다. 영역에 없는 테이블을 가리키는 줄(오류 64)과 같은 영역·테이블의 둘째 줄(오류 65)은 버리고 진단을 냅니다. JSON·YAML은 영역 객체의 `positions` 키입니다.
- **옛 빌드와 함께 쓸 때**: 이 기능 전의 빌드는 `@apos`를 모르는 `@` 줄로 보고 오류 14로 그 줄만 버립니다. 나머지 모델은 그대로 읽지만, 그 문서를 옛 빌드에서 다시 저장하면 탭 자리만 사라집니다(소속과 바탕 자리는 남음).
- **저장되는 때**: 호스트가 `serialize`하면 지금 탭이 `@view area=`로 나갑니다. 탭만 바꾼 문서는 "고쳐짐"이 아니므로, 다른 편집 없이 닫으면 그 탭은 파일에 남지 않습니다.

```ts
editor.setView({ subjectAreaId: 'orders' }); // change { cause: 'view' } 한 번, 실행 취소 기록 없음
editor.load({ format: 'erd', text, subjectAreaId: editor.getView().subjectAreaId ?? null }); // 다시 읽어도 탭 유지
```

### 캔버스 물건과 편집 도구

테이블 말고도 메모(`note`)·도형(`shape`)·글자(`text`)·선(`line`)을 캔버스에 둡니다. 공개 API는 함수 둘과 알림 하나가 늘어 함수 40개, 알림 12개입니다.

- **모델**: 스키마의 선택 배열 `canvasObjects`에 담깁니다. 물건이 없으면 키를 두지 않으므로, 물건 없는 문서의 저장 바이트는 이 기능 전과 같습니다. 물건은 영역 탭(`area`, 없으면 "전체" 탭), 층(`layer: 'back' | 'front'`), 잠금(`locked`)을 가집니다. 도형 모양은 `rect`·`rounded`·`ellipse`·`diamond`·`cylinder`이고, 선 끝은 테이블·메모·도형 이름이나 자유 점입니다. 명령은 `addCanvasObject`·`updateCanvasObject`·`removeCanvasObject`이며, 주제 영역을 지우면 그 영역의 물건도 같은 단계로 지웁니다.
- **`.erd` 줄**: 마지막 `area` 줄 다음에 `note <id> "<글>" [속성]`, `shape <id> <모양> "<글>" [속성]`, `text <id> "<글>" [속성]`, `line <id> [속성]`을 쓰고, `---` 뒤 끝 구역에 자리 줄 `@box <id> <x> <y> <w> [<h>]`·`@line <id> <끝> <끝>`(끝은 이름이나 `(<x> <y>)`)을 씁니다. 색 속성 `fill`·`color`·`textcolor`는 팔레트 이름, `#RRGGBB`, `"none"`(칠하지 않음)을 받고, 선은 `arrow`(`none`·`start`·`end`·`both`)와 `route`(`elbow`·`curve`, 없으면 곧은 선)를 받습니다. 읽기 오류 코드는 66~69·78~80입니다([CLI 문서](../packages/cli/README.md)). Mermaid·DDL 내보내기는 물건을 쓰지 않습니다.
- **도구**: `getTool()`은 지금 도구(`'select' | 'hand' | 'table' | 'relationship' | 'note' | 'shape' | 'text' | 'line'`, 기본 `'select'`)를 돌려주고, `setTool(tool)`은 모르는 값이거나 읽기 전용이면 `false`(예외 없음)입니다. 도구가 실제로 바뀌면 `toolchange` 알림을 한 번 냅니다. 만들기 도구에서 캔버스를 누르면 그 자리에 기본 크기로, 끌면 끈 사각형으로 만들고, 손바닥 도구에서 끌면 화면을 옮깁니다.
- **도구 글자**: `KeyAction`에 수식 키 없는 글자 여덟이 더해졌습니다. V 고르기, H 손바닥, T 테이블, C 관계 잇기, N 메모, S 도형, X 글자, L 선입니다. 테이블 수준이나 초점이 없을 때만 듣습니다.
- **선택·검색·클립보드**: 선택 종류에 `canvasObject`가 생겼고, 영역 선택은 지금 탭에 보이고 잠기지 않은 물건도 고릅니다. `search`는 메모·도형·글자의 글도 찾아 `kind: 'note' | 'shape' | 'text'` 결과(이름은 글의 첫 줄)를 돌려줍니다. 복사·붙여넣기는 고른 물건도 함께 옮깁니다.
- **그리기 호출**: 프레임당 그리기 호출 상한이 12에서 16으로 바뀌었습니다(물건 파이프라인 몫 4).
- **옛 빌드와 함께 쓸 때**: 이 기능 전의 빌드는 물건 선언 줄을 오류 13으로, `@box`·`@line`을 오류 14로 그 줄만 버리고 테이블·관계·그룹·영역은 그대로 읽습니다. 옛 VS Code 확장은 읽기 오류가 있으면 편집기를 읽기 전용으로 열어 덮어쓰지 않습니다. 옛 웹 편집기나 CLI가 읽고 다시 저장하면 물건은 사라집니다.

```ts
editor.setTool('note'); // true, toolchange 'note' 한 번
editor.on('toolchange', (tool) => console.log(tool));
```

### 지원 환경

- WebGL2를 쓸 수 있는 최신 데스크톱 Chrome, Edge, Firefox, Safari가 대상입니다.
- WebGL2 컨텍스트를 만들 수 없거나 깊이 버퍼가 16비트보다 작으면 엔진은 컨테이너에 "이 브라우저에서는 표시할 수 없습니다" 안내를 넣고 상호작용 없이 대기합니다. 예외는 던지지 않으며, `load`·`serialize` 같은 headless 기능은 그대로 쓸 수 있습니다.
- WebGL 컨텍스트를 잃으면 그리기를 멈췄다가, 복원되면 렌더러를 다시 만들어 이어서 그립니다.
