// Next.js 설정 (SPEC-UI-001 M6 예제). @erd-js/core·@erd-js/react는 pnpm 작업 공간 링크라 예제 폴더 밖(packages/)에 있다.
// 그래서 Turbopack 루트와 결과물 추적 루트를 저장소 루트로 둔다(두 값은 같아야 한다).
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingRoot: repoRoot,
  turbopack: { root: repoRoot },
};

export default nextConfig;
