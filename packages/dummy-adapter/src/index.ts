// 시험용 제3자 형식 어댑터 패키지 (AC-CORE-007, AC-CORE-025 0바이트 증가 검사).
// core 저장소 밖의 이후 단계 어댑터 패키지(예: @erd-js/mermaid)를 흉내 낸다. core의 공개 진입점 타입만 가져온다.
// core는 이 패키지에 의존하지 않으므로, 이 패키지가 저장소에 있어도 core 진입점 번들은 1바이트도 바뀌지 않아야 한다.
// 형식: 첫 줄 "dummy 1", 다음 줄부터 스키마 객체의 JSON. core의 JSON 어댑터 코드는 쓰지 않는다.
import type { FormatAdapter, Schema } from '@erd-js/core/model';

const HEADER = 'dummy 1\n';

export const dummyAdapter: FormatAdapter = {
  name: 'dummy',
  parse(text: string): Schema {
    if (!text.startsWith(HEADER)) throw new Error('not a dummy document');
    return JSON.parse(text.slice(HEADER.length)) as Schema;
  },
  serialize(schema: Schema): string {
    return HEADER + JSON.stringify(schema);
  },
};
