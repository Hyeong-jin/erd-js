import { fileURLToPath } from 'node:url';
import { reactTestConfig } from './vitest.config.js';

// React 18 실행(REQ-UI-013 "React 18 and React 19"). 같은 시험 파일을 test-react18 설치의 react·react-dom 18.3.1로 돌린다
export default reactTestConfig({
  dir: fileURLToPath(new URL('test-react18/node_modules', import.meta.url)),
  label: 'react-18',
});
