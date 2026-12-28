// 루트 레이아웃(서버 컴포넌트). 예제 화면은 에디터 하나라 꾸밈은 최소로 둔다
import type { ReactNode } from 'react';

export const metadata = {
  title: 'erd-js Next.js example',
};

export default function RootLayout({ children }: { readonly children: ReactNode }) {
  return (
    <html lang="ko">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif' }}>{children}</body>
    </html>
  );
}
