import { describe, expect, it } from 'vitest';
import { matchNames } from '../../src/ui/name-match.js';

const find = (query: string, names: string[]): readonly string[] =>
  matchNames(names, query, (n) => n.split('|'));

describe('matchNames', () => {
  it('글자가 차례대로 있으면 사이에 다른 글자가 있어도 찾는다', () => {
    expect(find('abc xyz', ['aabbc_xyz', 'cba_xyz', 'abc', 'xyz'])).toEqual(['aabbc_xyz']);
    expect(find('ordit', ['order_item', 'item_order'])).toEqual(['order_item']);
    expect(find('ABC', ['a_b_c'])).toEqual(['a_b_c']);
  });

  it('오타가 있어도 찾는다: 뒤바뀜·바뀜·더함·빠짐', () => {
    for (const q of ['memebr', 'membar', 'membber', 'membr']) {
      expect(find(q, ['orders', 'member_profile']), q).toEqual(['member_profile']);
    }
    expect(find('subscrpitoin', ['subscription'])).toEqual(['subscription']);
    // 짧은 말은 오타를 봐주지 않는다(아무 이름이나 걸린다)
    expect(find('abd', ['abc'])).toEqual([]);
  });

  it('한글 초성으로 찾는다', () => {
    const names = ['member|회원', 'member_grade|회원 등급', 'order|주문', 'review|후기'];
    expect(find('ㅎㅇ', names)).toEqual(['member|회원', 'member_grade|회원 등급']);
    expect(find('ㅎㄱ', names)).toEqual(['review|후기', 'member_grade|회원 등급']);
    expect(find('ㅎㅇㄷㄱ', names)).toEqual(['member_grade|회원 등급']);
    expect(find('회ㅇ', names)).toEqual(['member|회원', 'member_grade|회원 등급']);
    // 겹받침으로 합쳐진 초성(ㄱㅅ → ㄳ)
    expect(find('ㄳ', ['post|게시글', 'x|댓글'])).toEqual(['post|게시글']);
  });

  it('받침을 치는 중에도 찾고, 논리명과 물리명을 섞어 쓸 수 있다', () => {
    expect(find('주무', ['order|주문'])).toEqual(['order|주문']);
    expect(find('mem 등급', ['member|회원', 'member_grade|회원 등급'])).toEqual([
      'member_grade|회원 등급',
    ]);
  });

  it('한 글자씩 치는 동안 찾던 이름이 목록에서 사라지지 않는다', () => {
    const steps: Record<string, string[]> = {
      직원: ['ㅈ', '지', '직', '직ㅇ', '직우', '직워', '직원'],
      회사: ['ㅎ', '호', '회', '횟', '회사'],
      일기: ['ㅇ', '이', '일', '읽', '일기'],
      과목: ['ㄱ', '고', '과', '괌', '과모', '과목'],
    };
    for (const [name, typed] of Object.entries(steps))
      for (const q of typed) expect(find(q, [name, '주문']), q).toContain(name);
    // 다 친 받침은 그대로 견준다
    expect(find('회삭', ['회사'])).toEqual([]);
  });

  it('그대로 든 이름이 없으면 친 글자를 앞에서부터 길게 이어 가진 이름이 먼저다', () => {
    const names = ['a_setting_84_3', 'a_setting_104_3', 'a_setting_4_7', 'a_setting_4_7_3'];
    expect(find('setting_43', names)).toEqual([
      'a_setting_4_7_3',
      'a_setting_4_7',
      'a_setting_84_3',
      'a_setting_104_3',
    ]);
    expect(find('setting_43', [...names, 'a_setting_43_9'])[0]).toBe('a_setting_43_9');
  });

  it('잘 맞는 것부터: 이름 처음, 낱말 처음, 가운데, 앞에서부터 이어진 것, 흩어짐', () => {
    expect(
      find('post', ['pxost', 'p_o_s_t', 'compost', 'blog_post', 'post_tag', 'post', 'pots']),
    ).toEqual(['post', 'post_tag', 'blog_post', 'compost', 'pots', 'pxost', 'p_o_s_t']);
  });

  it('글자가 이름 전체에 흩어진 것은 오타로 맞는 것보다 뒤다', () => {
    expect(find('creatde', ['crm_department_detail', 'created_by'])).toEqual([
      'created_by',
      'crm_department_detail',
    ]);
  });

  it('빈 말은 원래 차례 그대로다', () => {
    expect(find('  ', ['b', 'a'])).toEqual(['b', 'a']);
  });
});
