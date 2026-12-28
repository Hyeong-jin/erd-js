# React `@erd-js/react`

React 18과 19에서 쓰는 방법입니다.

## React `@erd-js/react`

`ErdEditor`는 `"use client"` 컴포넌트입니다. 서버와 첫 클라이언트 렌더는 `width`·`height`·`style`·`className`만 준 빈 `div` 하나이고, 엔진은 브라우저에서 붙습니다. 나머지 속성(`readOnly`, `theme`, `formats`, `ui` …)은 `createErd` 옵션으로 그대로 넘기며 마운트할 때 한 번만 읽습니다. `ref`는 엔진 공개 API(`ErdEditor` 타입)입니다.

```tsx
'use client';
import type { ChangeEvent, ErdEditor as Editor, Schema } from '@erd-js/core';
import { erdUi } from '@erd-js/core/ui';
import { ErdEditor } from '@erd-js/react';
import { useMemo, useRef } from 'react';

export function SchemaEditor({ initial }: { readonly initial: Schema }) {
  const editorRef = useRef<Editor>(null);
  const ui = useMemo(() => erdUi(), []); // 함수 값이라 서버 컴포넌트에서 넘길 수 없습니다
  const onChange = (event: ChangeEvent) => {
    // 새 모델이 필요하면 ref로 직렬화합니다
    if (event.cause !== 'replace') console.log(editorRef.current?.serialize('erd'));
  };
  return (
    <ErdEditor
      ref={editorRef}
      defaultSchema={initial}
      ui={ui}
      onChange={onChange}
      width="100%"
      height={600}
    />
  );
}
```

- `defaultSchema`는 처음 모델이고 그 뒤에 바꿔도 반영하지 않습니다.
- `schema`(제어)는 참조가 바뀔 때만 외부 교체 경로로 넘깁니다. 변경 원인은 `replace`이고 실행 취소 기록이 빕니다. 내용이 같은 새 객체면 아무 일도 일어나지 않으므로 `onChange`에서 `schema`를 다시 넘겨도 되먹임이 끝납니다. 둘 다 주면 `schema`가 이깁니다.
- StrictMode의 마운트 → 정리 → 마운트에서도 살아 있는 엔진과 WebGL 컨텍스트는 하나입니다.
- Next.js App Router에서는 서버 컴포넌트가 `@erd-js/core/model`로 스키마를 읽고 클라이언트 컴포넌트가 `ErdEditor`를 그립니다. 예제는 `examples/nextjs`에 있습니다.
