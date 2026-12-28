// Playwright 전역 준비: 시험 페이지를 빌드하고 정적 서버를 띄운다. 돌려준 함수가 전역 정리 단계에서 서버를 닫는다.
// 작업자 프로세스는 이 프로세스의 환경 변수를 물려받으므로 ERD_E2E_BASE_URL로 주소를 넘긴다.
import { fileURLToPath } from 'node:url';
import { buildSite, serveStatic } from './site.js';

export default async function globalSetup(): Promise<() => Promise<void>> {
  const outDir = fileURLToPath(new URL('../out/site/', import.meta.url));
  await buildSite(outDir);
  const { server, url } = await serveStatic(outDir);
  process.env.ERD_E2E_BASE_URL = url;
  return () =>
    new Promise<void>((resolve) => {
      // 지연 중인 글꼴 응답(AC-ENG-006 (b))이 남아 있어도 기다리지 않고 닫는다
      server.closeAllConnections();
      server.close(() => resolve());
    });
}
