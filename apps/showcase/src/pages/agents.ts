// AI 에이전트 안내: 코딩 에이전트가 .erd를 쓰는 차례 — 문법 요약 → 검사 → 배치.
import { docPage } from '../components/doc-page';

export default docPage((lang) =>
  lang === 'ko'
    ? {
        path: '/start/agents',
        title: 'AI 에이전트 안내',
        lead: '코딩 에이전트가 .erd 스키마를 쓰고 고칠 때의 순서입니다. 사람은 편집기로, 에이전트는 텍스트와 CLI로 같은 파일을 다룹니다.',
        sections: [
          {
            id: 'syntax',
            title: '1. 문법 요약 읽기: erd syntax',
            paragraphs: [
              '.erd를 처음 보는 에이전트가 DBML·Mermaid 문법으로 짐작해 쓰지 않도록, 문법 요약 한 장(영어)을 표준 출력에 씁니다.',
              '예시, 줄 종류별 규칙, 속성 목록, 배치 규칙, 흔한 실수와 바른 예가 들어 있습니다.',
            ],
            code: { text: 'erd syntax', language: 'shell' },
          },
          {
            id: 'check',
            title: '2. 검사: erd check',
            paragraphs: [
              '쓴 파일을 검사해 오류와 경고를 줄 번호와 함께 돌려줍니다. --json이면 기계가 읽기 쉬운 결과를 냅니다.',
            ],
            code: { text: 'erd check --json schema.erd', language: 'shell' },
          },
          {
            id: 'layout',
            title: '3. 자리 배치: erd layout',
            paragraphs: [
              '테이블 자리(@pos)를 채우거나 겹친 테이블을 옮깁니다. 편집기와 같은 배치 계산을 쓰며, 같은 파일이면 결과도 늘 같습니다.',
            ],
            code: {
              text: 'erd layout --write schema.erd\nerd layout --fix-overlaps --write schema.erd',
              language: 'shell',
            },
          },
          {
            id: 'more',
            title: '더 보기',
            paragraphs: ['CLI 전체 사용법과 출력 예는 연동 도구의 CLI 페이지에 있습니다.'],
            link: { href: '/integrations/cli', text: 'CLI' },
          },
        ],
      }
    : {
        path: '/start/agents',
        title: 'For AI agents',
        lead: 'The order a coding agent follows to write and fix an .erd schema. People use the editor; agents use text and the CLI on the same file.',
        sections: [
          {
            id: 'syntax',
            title: '1. Read the syntax summary: erd syntax',
            paragraphs: [
              'Prints a one-page .erd summary so an agent new to the format does not guess from DBML or Mermaid.',
              'It has examples, rules per line kind, attributes, layout rules, and common mistakes with the right form.',
            ],
            code: { text: 'erd syntax', language: 'shell' },
          },
          {
            id: 'check',
            title: '2. Check: erd check',
            paragraphs: [
              'Checks the file and reports errors and warnings with line numbers. --json gives machine-readable output.',
            ],
            code: { text: 'erd check --json schema.erd', language: 'shell' },
          },
          {
            id: 'layout',
            title: '3. Place tables: erd layout',
            paragraphs: [
              'Fills table positions (@pos) or moves overlapping tables, with the same layout code as the editor. The same file always gives the same result.',
            ],
            code: {
              text: 'erd layout --write schema.erd\nerd layout --fix-overlaps --write schema.erd',
              language: 'shell',
            },
          },
          {
            id: 'more',
            title: 'More',
            paragraphs: [
              'Full CLI usage and output examples are on the CLI page under Integrations.',
            ],
            link: { href: '/integrations/cli', text: 'CLI' },
          },
        ],
      },
);
