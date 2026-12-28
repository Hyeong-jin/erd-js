# 마크다운 `@erd-js/markdown`

문서 안의 `erd` 코드 블록을 다이어그램으로 보여 줍니다.

## 마크다운 `@erd-js/markdown`

`renderErdBlocks(root, options)`는 `root` 아래의 자리표시 요소(`[data-erd-js]`, 어댑터 출력)와 일반 코드 블록(`pre > code.language-erd`)을 찾아 에디터로 바꿉니다. 화면 가까운 블록에만 엔진을 붙이고(기본 상한 6개), 뗀 블록에는 떼기 직전의 정지 이미지를 보입니다.

```ts
import { erdUi } from '@erd-js/core/ui';
import { renderErdBlocks } from '@erd-js/markdown';

const handle = renderErdBlocks(document.body, {
  maxEngines: 6, // 동시에 붙는 엔진 수 상한(WebGL 컨텍스트 수 제한 대비)
  editor: { ui: erdUi({ minimap: false }) }, // 블록마다 createErd에 넘길 엔진 옵션
  onChange(block, text, { line }) {
    // 편집(명령·실행 취소·다시 실행)마다 표준 모양 erd 텍스트가 옵니다.
    // line은 어댑터가 남긴 여는 펜스 줄 번호(일반 코드 블록이면 undefined)이고, 원본 파일에 쓰는 일은 호스트가 합니다.
    console.log(line, text);
  },
});

// 실시간 미리보기: 편집기에서 바뀐 원문을 블록에 넘깁니다(화면 위치와 남은 선택 유지).
const [first] = handle.blocks;
if (first) handle.updateBlock(first, 'erd 1\n\ntable a {\n  id INT [pk]\n}\n');

handle.release(); // 엔진을 모두 해제하고 원문 코드 블록을 되돌립니다
```

그 밖의 옵션은 `restoreTimeoutMs`(컨텍스트 손실 뒤 복원을 기다리는 상한, 기본 5,000 ms), `height`(자리 높이 px, 기본은 원문 높이와 240 중 큰 값), `rootMargin`(기본 `'100% 0px'`), `createEditor`입니다. 손잡이는 `stateOf(block)`·`editorOf(block)`로 블록 상태와 붙어 있는 엔진을 알려 줍니다. WebGL2를 쓸 수 없는 블록은 원문을 그대로 둡니다.

서버에서 마크다운을 HTML로 바꿀 때는 어댑터가 `erd` 펜스를 자리표시 요소로만 바꿉니다(그림은 브라우저에서 `renderErdBlocks`가 그립니다). 원문은 이스케이프되고 `data-erd-line`에 여는 펜스 줄 번호가 남습니다.

```ts
import MarkdownIt from 'markdown-it';
import { markdownItErd } from '@erd-js/markdown/markdown-it';

const md = new MarkdownIt();
md.use(markdownItErd);
const html = md.render(markdownText);
```

```ts
import rehypeStringify from 'rehype-stringify';
import remarkParse from 'remark-parse';
import remarkRehype from 'remark-rehype';
import { unified } from 'unified';
import { remarkErd } from '@erd-js/markdown/remark';

const html = String(
  await unified()
    .use(remarkParse)
    .use(remarkErd)
    .use(remarkRehype)
    .use(rehypeStringify)
    .process(markdownText),
);
```

어댑터는 런타임 import가 없고, `markdown-it`(`^14 || ^15`)·`unified`(`^11`)·`@types/markdown-it`·`@types/mdast`는 optional peer입니다. remark 어댑터는 HTML로 바꾸는 흐름 전용입니다(뒤에 remark-stringify로 마크다운을 다시 쓰는 흐름은 바뀐 노드를 모릅니다).

### 클릭해서 보기와 이미지 캐시

`activation: 'click'`이면 블록은 평소에 그림 이미지로 보이고, 읽는 사람이 누른(또는 초점을 두고 Enter·Space를 누른) 블록 하나에만 엔진이 붙습니다. 첫 이미지는 엔진 하나가 화면 가운데에 가까운 블록부터 하나씩 찍으므로, 이 방식에서 동시에 살아 있는 엔진은 활성 하나와 캡처 하나를 넘지 않습니다. 기본값 `'visible'`의 동작은 위와 같습니다.

```ts
import { erdUi } from '@erd-js/core/ui';
import { renderErdBlocks, type ErdImageStore } from '@erd-js/markdown';

const images = new Map<string, Blob>();
const store: ErdImageStore = {
  get: async (key) => images.get(key) ?? null,
  set: async (key, image) => {
    images.set(key, image);
  },
};

const handle = renderErdBlocks(document.body, {
  activation: 'click',
  active: {
    // 활성 엔진에만 합치는 옵션. 첫 이미지를 찍는 엔진에는 들어가지 않아 이미지에 UI가 찍히지 않습니다.
    editor: { readOnly: true, ui: erdUi({ toolbar: false }) },
    hideInline: ['inspector', 'minimap'], // 줄 안에서만 숨기고 크게 보기에서는 보입니다
  },
  labels: { image: 'ERD 블록 {n} — 눌러서 열기' }, // 주지 않은 문구는 한국어 기본값
  cache: { store, version: 'my-app-1' }, // 그림을 바꾸는 엔진·옵션이 바뀌면 version도 바꿉니다
});

const [first] = handle.blocks;
if (first) handle.activate(first, { expanded: true, focus: false }); // 크게 보기까지 열고 초점은 그대로
handle.activeBlock(); // 지금 활성 블록 요소 또는 null
handle.isExpanded(); // 크게 보기 중인가
handle.deactivate(); // 활성 블록을 이미지로 되돌림
```

- 활성 블록에서는 테이블·관계 고르기, 컬럼 툴팁, 확대 단추를 쓸 수 있고, `expandable`(기본 `true`)이면 "크게 보기" 단추가 블록을 화면 위 대화 상자로 키웁니다. Esc는 안쪽부터 선택 해제 → 크게 보기 닫기 → 비활성화 순서로 처리하고, 블록 밖을 눌러도 비활성화됩니다.
- 손잡이 `activate(block, { expanded?, focus? })`는 이미지를 누른 것과 같은 경로이며, 화면 위치를 되살린 뒤 엔진 컨테이너에 초점을 줍니다(`focus: false`면 주지 않음). 클릭 방식이 아니면 `activate`는 `false`, `activeBlock()`은 `null`을 돌려주고 `deactivate()`는 아무 일도 하지 않습니다.
- `hideInline`은 줄 안 보기일 때 활성 블록 틀에 core 숨김 속성 `data-erd-ui-hide`를 달고, 크게 보기·비활성화 때 뗍니다(내장 UI 절). 패키지는 스타일 요소를 넣지 않으므로 이 속성을 아는 `@erd-js/core`와 함께 씁니다.
- `labels`는 `image`(`{n}`은 문서 안 블록 순서), `expand`, `close`, `dialog` 네 이름입니다.
- `cache`는 캡처 엔진을 만들기 전에 키(블록 원문, `editor` 테마, 자리 CSS 폭·높이, `devicePixelRatio`, `version`의 해시)로 저장소를 찾고, 적중하면 엔진 없이 그립니다. 저장하는 것은 캡처 엔진이 찍은 첫 이미지(PNG)뿐이며, 비활성화할 때 활성 엔진에서 읽은 이미지와 위치 없는 테이블이 든 블록의 이미지는 쓰지 않습니다. 저장소의 거부·예외는 "항목 없음"으로 다룹니다.
- 새 공개 타입: `ErdBlocksActiveOptions`, `ErdBlocksLabels`, `ErdBlocksActivateOptions`, `ErdBlocksCache`, `ErdImageStore`.
- 위치 없는 테이블이 든 블록의 첫 이미지는 자동 배치가 끝나기 전의 임시 격자 모습일 수 있습니다(저장하지 않으며, 누르면 배치를 마친 모양으로 그립니다).
