// 사이트에서 내려받는 VS Code 확장 파일. Marketplace에 올리기 전까지 임시로 쓴다.
// 파일은 저장소에 두지 않는다: scripts/deploy.sh가 배포 때마다 새로 만들어 dist/downloads/에 넣는다(개발 서버에는 없다).
// 확장 모음(erd-js-pack)은 Marketplace에서 두 확장을 받아 오므로 게시 전에는 파일로 설치할 수 없어 넣지 않는다.

export const VSIX_DOWNLOADS = [
  { label: 'vscode.install.editor', file: 'erd-js-vscode.vsix' },
  { label: 'vscode.install.markdown', file: 'erd-js-markdown.vsix' },
] as const;

export const vsixPath = (file: string): string => `/downloads/${file}`;
