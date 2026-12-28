// AC-PLG-005(REQ-PLG-005) 예약 키: 엔진은 어떤 요소 종류에도 `plugins`라는 알려진 필드·승격 필드를 두지 않는다.
// 그래야 플러그인 데이터가 모르는 키(`@meta`·`@ext`)로 남고, 옛 빌드가 오류 54로 줄 전체를 잃지 않는다(design.md §4, S-4).
import { describe, expect, it } from 'vitest';
import { KNOWN_FIELDS, PROMOTED_FIELDS } from '../../src/formats/object-codec.js';

describe('AC-PLG-005 예약 키 plugins', () => {
  it('KNOWN_FIELDS의 어느 종류에도 plugins가 없다', () => {
    const kinds = Object.entries(KNOWN_FIELDS);
    expect(kinds.length).toBeGreaterThanOrEqual(12);
    expect(kinds.filter(([, known]) => known.has('plugins')).map(([kind]) => kind)).toEqual([]);
  });

  it('PROMOTED_FIELDS의 어느 종류에도 plugins가 없다', () => {
    const kinds = Object.entries(PROMOTED_FIELDS);
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds.filter(([, fields]) => fields?.includes('plugins')).map(([kind]) => kind)).toEqual(
      [],
    );
  });
});
