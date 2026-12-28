// 제3자 소프트웨어 고지문. 확장 번들은 작업 공간 패키지(@erd-js/*, MIT)와 함께 node_modules의 오픈 소스 코드(예: @erd-js/core가
// 쓰는 js-yaml)를 묶어 싣는다. MIT 등은 사본에 저작권·허락 고지를 함께 넣으라고 하므로, 빌드가 esbuild metafile 입력에서
// node_modules 패키지를 찾아 그 라이선스 전문을 dist/ThirdPartyNotices.txt로 쓴다(src/build.ts writeThirdPartyNotices).
// 이 모듈은 판단만 한다(파일을 읽지 않는다). vscode를 import하지 않는다.

/** 고지문에 싣는 패키지 하나 */
export interface ThirdPartyPackage {
  readonly name: string;
  readonly version: string;
  /** package.json license 값(SPDX 식) */
  readonly license: string;
  /** 라이선스 파일 전문 */
  readonly text: string;
}

const NODE_MODULES = 'node_modules/';

/**
 * 번들 입력 경로들(esbuild metafile inputs 키)에서 node_modules 패키지 폴더를 찾는다. 겹치지 않게 정렬해 돌려준다.
 * pnpm 경로(node_modules/.pnpm/js-yaml@5.5.0/node_modules/js-yaml/dist/x.mjs)는 마지막 node_modules/ 뒤를 패키지 이름으로 본다.
 * 범위 이름(@scope/name)은 두 마디다. node_modules 밖 입력(저장소 소스, esbuild 가상 입력)은 뺀다
 */
export function thirdPartyPackageDirs(inputs: readonly string[]): string[] {
  const dirs = new Set<string>();
  for (const input of inputs) {
    const path = input.replace(/\\/g, '/');
    const at = path.lastIndexOf(NODE_MODULES);
    if (at < 0 || (at > 0 && path[at - 1] !== '/')) continue;
    const parts = path.slice(at + NODE_MODULES.length).split('/');
    const first = parts[0] ?? '';
    const name = first.startsWith('@') ? `${first}/${parts[1] ?? ''}` : first;
    if (first === '' || first.startsWith('.') || name.endsWith('/')) continue;
    dirs.add(path.slice(0, at + NODE_MODULES.length) + name);
  }
  return [...dirs].sort();
}

/** 패키지 폴더의 파일 이름들 중 라이선스 파일(LICENSE, LICENSE.md, LICENCE.txt, LICENSE-MIT, COPYING 등). 없으면 null */
export function licenseFileName(files: readonly string[]): string | null {
  const candidates = files.filter((f) => /^(licen[cs]e|copying)([.-][\w.-]*)?$/i.test(f)).sort();
  return candidates[0] ?? null;
}

const RULE = '='.repeat(80);
const THIN = '-'.repeat(80);

/** 고지문 전체. 패키지는 이름순으로 싣는다 */
export function noticesText(product: string, packages: readonly ThirdPartyPackage[]): string {
  const sorted = [...packages].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const title = (p: ThirdPartyPackage): string => `${p.name} ${p.version} (${p.license})`;
  const lines = [
    `${product} - 제3자 소프트웨어 고지 / Third-party software notices`,
    '',
    '이 확장의 번들(dist/)에는 아래 오픈 소스 소프트웨어가 들어 있습니다. 각 라이선스 전문을 그대로 싣습니다.',
    'This extension bundles the following open source software. Each license is reproduced below.',
    'erd-js 자체의 라이선스는 LICENSE.txt(MIT)를 보세요. / For erd-js itself, see LICENSE.txt (MIT).',
    '',
    ...sorted.map((p) => `- ${title(p)}`),
  ];
  for (const p of sorted) lines.push('', RULE, title(p), THIN, p.text.trim());
  return `${lines.join('\n')}\n`;
}
