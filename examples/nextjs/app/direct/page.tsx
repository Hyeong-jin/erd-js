// 서버 컴포넌트가 ErdEditor를 직접 그리는 쪽(plan.md B-1 확인용). 이 파일과 이 폴더에는 "use client"가 없다.
// Next.js가 @erd-js/react 결과물 첫 줄의 "use client"를 클라이언트 경계로 알아봐야만 빌드되고(서버에서 useEffect·forwardRef를
// 부르지 않음) 브라우저에서 엔진이 붙는다. 속성은 직렬화할 수 있는 값(스키마 객체)만 넘긴다
import { parseErd } from '@erd-js/core/model';
import { ErdEditor } from '@erd-js/react';
import { ERD_SOURCE } from '../schema-source';

export default function DirectPage() {
  const { schema } = parseErd(ERD_SOURCE);
  return (
    <main style={{ padding: 16 }}>
      <h1 style={{ fontSize: 20 }}>ErdEditor rendered from a server component</h1>
      <div data-example="direct-editor">
        <ErdEditor defaultSchema={schema} width={960} height={560} />
      </div>
    </main>
  );
}
