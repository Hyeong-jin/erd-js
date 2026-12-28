// 시작하기: 설치 한 줄과 최소 코드. 옛 홈 아래에 있던 코드를 여기로 옮겼다.
import { docPage } from '../components/doc-page';
import { HOME_DEMO } from '../demos/home-demo';

export default docPage((lang) =>
  lang === 'ko'
    ? {
        path: '/start',
        title: '최소 구현',
        lead: '패키지 하나를 설치하고, 크기가 정해진 요소에 편집기를 띄웁니다.',
        sections: [
          {
            id: 'install',
            title: '1. 설치',
            paragraphs: [
              '패키지는 아직 npm에 올리지 않았습니다. 그때까지는 저장소를 내려받아 워크스페이스에서 쓸 수 있습니다.',
            ],
            install: '@erd-js/core',
          },
          {
            id: 'mount',
            title: '2. 편집기 띄우기',
            paragraphs: [
              '호스트 요소에는 크기와 부모 요소가 있어야 합니다. 내장 UI(툴바·속성 패널 등)는 부모 안에 자리를 잡습니다.',
              '다 쓴 뒤에는 release()를 호출해 UI를 지우고 WebGL 컨텍스트를 반환합니다.',
            ],
            code: { text: HOME_DEMO.snippet(lang), language: 'ts' },
          },
          {
            id: 'next',
            title: '다음',
            paragraphs: [
              'React·Markdown·CLI·VS Code에서 쓰려면 연동 도구를, 엔진 API는 문서를 보세요.',
            ],
            link: { href: '/integrations', text: '연동 도구' },
          },
        ],
      }
    : {
        path: '/start',
        title: 'Minimal setup',
        lead: 'Install one package and open the editor in an element that has a size.',
        sections: [
          {
            id: 'install',
            title: '1. Install',
            paragraphs: [
              'The packages are not on npm yet. Until then, clone the repository and use them from the workspace.',
            ],
            install: '@erd-js/core',
          },
          {
            id: 'mount',
            title: '2. Open the editor',
            paragraphs: [
              'The host element needs a size and a parent: the built-in UI (toolbar, inspector and so on) is placed in the parent.',
              'When you are done, call release() to remove the UI and give back the WebGL context.',
            ],
            code: { text: HOME_DEMO.snippet(lang), language: 'ts' },
          },
          {
            id: 'next',
            title: 'Next',
            paragraphs: [
              'For React, Markdown, the CLI or VS Code see Integrations; for the engine API see Docs.',
            ],
            link: { href: '/integrations', text: 'Integrations' },
          },
        ],
      },
);
