// 번들 크기 검사 (AC-CORE-025, plan.md §D.1). CI 필수 검사다.
//
// 측정 방법(plan.md §D.1, M6·M7과 같은 방법): core 빌드 결과물의 진입점 하나를 esbuild로 단독 번들
// (트리 셰이킹, minify, ESM) → gzip(zlib 기본 수준 6). 1 KB = 1,024 B.
//
// 판정:
//   1. 예산: /model ≤ 30 KB(2026-11-17 SPEC-REL-001 M1a에서 25 KB에서 올림, 사용자 확인), /yaml ≤ 22 KB, /layout(배치 워커 청크) ≤ 20 KB.
//      SPEC-ENGINE-001 M7b(T-060): 루트(., createErd 포함) ≤ 90 KB, 엔진 배치 워커 청크(layout-worker.js) ≤ 20 KB도 판정한다
//      (사용자 결정 2026-11-06: createErd ≤ 90 KB 예산은 SPEC-ENGINE-001 몫. M7a까지는 루트를 보고만 했다).
//      2026-11-21 사용자 결정으로 루트 예산을 90 KB에서 96 KB로 올렸다(그림자 기본값·휠 이동·미니맵·단축키·전체 보기·PK 아이콘·
//      둥근 모서리·멀리 단계 이름·그룹 제목과 바탕색이 쌓여 92,965 B).
//      2026-11-24 사용자 결정(SPEC-UI-003 M1, plan.md §D.1 예외 B1)으로 루트 예산을 96 KB에서 97 KB로 올렸다(칸 초점·칸 명령 키·
//      칸 누름·줄과 칸 강조가 더해져 Node 22.20.0에서 98,690 B로 96 KB를 넘음). 예산 판정은 GitHub CI 기본 실행과 같은 Node 22로 잰 값으로 한다
//      (gzip 크기는 Node 버전마다 다르다).
//      2026-11-27 SPEC-STYLE-001 결정 3(M2)으로 루트 예산을 97 KB에서 99 KB로 올렸다(컬럼 꾸밈 그리기 — 팔레트, 줄 바탕, 굵게·기울임·밑줄·
//      취소선, 글자색 대비, 단축키 넷과 꾸밈 팝업 요청이 더해져 Node 22.20.0에서 100,547 B로 97 KB를 넘음). 99 KB는 결정 3의 상한이다.
//      2026-12-05 SPEC-VIEW-001 M2(design.md §8)로 루트 예산을 99 KB에서 102,728 B로 올렸다(선 규칙 — 장치 px 정수 굵기, 그려진 중심,
//      끝 기호·노치·연결점 원 화면 격자 맞춤, 축 나란한 선분 끝 정렬, 점선 위상이 더해져 Node 22.20.0에서 102,728 B). 예산 = max(99 KB, 잰 값),
//      상한 103 KB(105,472 B). Node 26에서는 같은 빌드가 더 작게 나온다. 그 뒤 VIEW-001 M3~M6에서 103,355 B가 되었다.
//      2026-12-07 SPEC-EDIT-001 M1(design.md §5, 결정 D1)로 루트 예산을 103,355 B에서 103,670 B로 올렸다(공개 beginTransaction 손잡이와
//      바깥 모델 변경의 자동 확정이 더해져 Node 22.20.0에서 +315 B). 예산 = 잰 값, 상한 105 KB(107,520 B).
//      2026-12-07 SPEC-EDIT-001 M2로 103,670 B에서 103,975 B로 올렸다(놓아 넣기 대상 찾기·놓기 강조 비트와 그룹 상자 셰이더의
//      dropTarget 테두리·채움이 더해져 Node 22.20.0에서 +305 B). 예산 = 잰 값, 상한 그대로 107,520 B.
//      2026-12-07 SPEC-EDIT-001 M3로 103,975 B에서 105,878 B로 올렸다(접힌 그룹 제목 상자·끝 요소 사상과 합친 관계선, 삼각형 누름,
//      그룹 상자 셰이더의 둥근 모서리·삼각형이 더해져 Node 22.20.0에서 +1,903 B). 예산 = 잰 값, 상한 그대로 107,520 B.
//      2026-12-07 SPEC-EDIT-001 M4로 105,878 B에서 106,342 B로 올렸다(그룹 Tab 정지점·그룹 초점 값, 그룹 상자 셰이더의 포커스 고리,
//      focusElement의 그룹·숨은 소속 처리, 검색의 그룹 결과가 더해져 Node 22.20.0에서 +464 B). 예산 = 잰 값, 상한 그대로 107,520 B.
//      SPEC-EDIT-001 M5(좁은 배치는 /ui 쪽)와 M6(문서·표 게이트)은 루트 예산 줄을 바꾸지 않았다. EDIT-001 끝 값(Node 22.20.0):
//      루트 106,342 B(VIEW-001 끝 103,355 B에서 +2,987 B, 상한 107,520 B까지 1,178 B), /ui 42,706 B(≤ 45 KB), /model 30,598 B(≤ 30 KB).
//      기준선 파일(scripts/bundle-size.baseline.json)은 갱신하지 않았다: 루트 증가 +2,987 B가 증가 상한 3,101 B(3%) 안이라 규칙 2가
//      갱신을 요구하지 않는다(SPEC-EDIT-001 design.md §8). 남은 증가 여유는 114 B이므로 다음 SPEC이 루트를 키우면 그 커밋에서 갱신한다.
//      2026-12-08 SPEC-AREA-001 M1(plan.md B3, 결정 A8)로 /model 예산을 30 KB에서 31,480 B로, 루트 예산을 106,342 B에서 107,438 B로
//      올렸다(주제 영역 탭 자리 positions 코덱·명령, `.erd` @apos 줄 쓰기·읽기·오류 63·64·65, 기록 밖 활성 영역과 'view' 알림이 더해져
//      Node 22.20.0에서 /model 30,598 → 31,480 B(+882), 루트 106,342 → 107,438 B(+1,096)). 예산 = 잰 값, 상한 /model 32,768 B·루트 109,568 B.
//      같은 커밋에서 기준선 파일을 --update-baseline으로 갱신했다(루트 기준선 103,355 B 대비 +4,083 B가 증가 상한 3,101 B를 넘음).
//      2026-12-08 SPEC-AREA-001 M2(design.md §3.2·§3.3)로 /model 예산을 31,480 B에서 31,799 B로, 루트 예산을 107,438 B에서
//      108,337 B로 올렸다(탭 자리 읽기 규칙 visiblePosition, 넣기 규칙 insertIntoAreaCommand, 붙여넣기·복사의 탭 자리, 탭 끌기·그룹 끌기·
//      다시 배치의 탭 자리 쓰기, 탭 안 지우기가 더해져 Node 22.20.0에서 /model +319 B, 루트 +899 B). /ui는 42,706 → 42,911 B(+205)로
//      45 KB 안이라 예산을 그대로 둔다. 예산 = 잰 값, 상한 /model 32,768 B·루트 109,568 B. 같은 커밋에서 기준선 파일을 갱신했다.
//      2026-12-08 SPEC-AREA-001 M2 후속(design.md §7.3)으로 /model 예산을 31,799 B에서 31,810 B(+11)로, 루트 예산을 108,337 B에서
//      108,361 B(+24)로 올렸다(속성 패널 체크 넣기가 넣기 규칙 insertIntoAreaCommand를 함께 써서 그 모듈이 /ui와 나눠 쓰는 조각으로
//      갈라진 import 몫, Node 22.20.0). /ui는 42,911 → 43,123 B(+212)로 45 KB 안. 상한 그대로. 같은 커밋에서 기준선 파일을 갱신했다.
//      2026-12-08 SPEC-AREA-001 M3(design.md §5.1·§7.2)로 루트 예산을 108,361 B에서 108,664 B(+303)로 올렸다(영역 탭의 바깥 관계 수와
//      "바깥 관계 N" 표시 글자·내용 범위, 관계를 바꿀 때 부모 쪽 글자 다시 만들기가 더해져 Node 22.20.0). /ui는 메뉴 "바깥 관계 테이블
//      넣기 (M)"로 43,123 → 43,260 B(+137)라 45 KB 안이고, /model은 그대로 31,810 B. 상한 그대로 109,568 B(남은 여유 904 B).
//      같은 커밋에서 기준선 파일을 갱신했다.
//      2026-12-08 SPEC-AREA-001 M4(design.md §4·§6·§8, 결정 A10)로 /ui 예산을 45 KB(46,080 B)에서 46,999 B로 올렸다(아래 탭 띠·
//      탭 키보드·끌어 순서 바꾸기·이름 바꾸기, 탭 메뉴, 영역 테이블 목록, 표 메뉴 "주제 영역에 추가" 하위 메뉴가 /ui에 더해져
//      Node 22.20.0에서 43,260 → 46,999 B(+3,739). 툴바의 영역 선택 상자·만들기 단추는 빠짐). 예산 = 잰 값, 상한 48 KB(49,152 B).
//      띠는 /ui 진입점에만 있어 루트(108,664 B)와 /model(31,810 B)은 그대로다. 같은 커밋에서 기준선 파일을 갱신했다.
//      2026-12-08 SPEC-AREA-001 감사 F1·F2 고침으로 /model 31,810 → 31,884 B(+74), 루트 108,664 → 108,731 B(+67), /ui 46,999 →
//      47,040 B(+41)로 잰 만큼만 올렸다(탭 자리 맵을 자기 키로만 읽고 쓰는 getOwn·setOwn, `@apos` 읽기를 Map에 모아 한 번에 붙이기,
//      Node 22.20.0). 상한 그대로 /model 32,768 B·루트 109,568 B·/ui 49,152 B. 같은 커밋에서 기준선 파일을 갱신했다.
//      2026-12-08 미니맵 끊김 고침(SPEC 없이, fix/minimap-smooth-center)으로 /ui 47,040 → 47,301 B(+261)로 잰 만큼만 올렸다(내용 가운데
//      고정 지도 범위, 짧은 따라가기 easeBounds·prefers-reduced-motion 질의, Node 22.20.0). 루트·/model 그대로, 상한 그대로.
//      같은 날 층 차례·툴바 줄 피하기·탭 글자 가운데·미니맵 색으로 /ui 47,301 → 47,519 B(+218)로 잰 만큼만 올렸다(상한 그대로)
//      2026-12-10 SPEC-CANVAS-001(메모·도형·글자·선, 아래 편집 도구 막대) 사용자 결정 K34(K18을 대신함)로 예산과 상한을 함께 올렸다.
//      상한 = 예산: /model 39,936 B(39 KiB), 루트 133,120 B(130 KiB), /ui 59,392 B(58 KiB). Node 22.20.0에서 잰 값은
//      /model 31,884 → 38,854 B(+6,970: 캔버스 객체 모델·명령 3개·검사 코드·.erd/JSON 읽고 쓰기·클립보드 조각), 루트 108,731 → 131,991 B
//      (+23,260: 캔버스 객체 그리기·고르기·끌기·크기 바꾸기·선 끝 끌기·도구 상태 setTool/getTool·toolchange 알림), /ui 47,519 →
//      59,021 B(+11,502: 편집 도구 막대 부품, 메모·도형·글자·선 속성 카드, 캔버스 메뉴, 영역 지우기 확인, 카드를 막대 위로 K36).
//      /yaml 20,180 → 21,616 B(+1,436, 예산 22 KB 안, K34에서 허용)도 같은 커밋에서 기준선을 갱신했다
//      2026-12-16 SPEC-LAYOUT-001 M10 사용자 결정 L29(0.2.5 L27의 133,632 B를 대신함)로 루트 예산을 133,120 B(130 KiB)에서
//      134,144 B(131 KiB)로 올렸다. Node 22.20.0에서 잰 루트는 133,626 B(M4 뒤 132,773 B 대비 +853 B: 배치 방향·덩어리, 공유 크기
//      모듈, 편집기 겹침 풀기 연결)이고 518 B 여유를 둔다. 같은 커밋에서 기준선 파일의 네 키(layout 17,248, layout-worker 11,448,
//      index 133,626, 새 지연 청크 layout-runner 11,479)를 손으로 고쳤다(--update-baseline 쓰지 않음). 다른 행은 그대로
//   2. 증가 상한: 기록된 기준선보다 max(1 KB, 3%) 넘게 커지면 실패. 의도한 증가는 같은 커밋에서
//      `--update-baseline`으로 기준선을 갱신하고 이유를 남긴다(plan.md §D.1 규칙 2).
//   3. 0바이트 증가: 이후 단계 어댑터 패키지(1단계에서는 packages/dummy-adapter)가 저장소에 있어도
//      core 진입점들의 크기와 내용 해시가 그 패키지가 없을 때와 같다. 또 어댑터를 등록하는 소비자 번들에서
//      core 몫의 바이트가 등록하지 않을 때와 같다.
//   4. js-yaml은 /yaml 번들에만 들어간다(plan.md P5, NC-08).
//   5. UI 분리(SPEC-UI-001 M1, REQ-UI-002·AC-UI-001): /ui ≤ 45 KB이고, /ui를 import하지 않는 앱 번들(엔진 진입점 전체)의
//      모듈 목록에 /ui 모듈(dist/ui.js, 소스 맵 원본이 src/ui/인 결과물)이 0개이며 UI 표시 문자열(UI_MARKER)도 없다.
//   6. React 래퍼(SPEC-UI-001 M5, REQ-UI-019): @erd-js/react ≤ 3 KB. packages/react/dist/index.js를 peer(react·react-dom·@erd-js/core)를
//      외부로 둔 채 잰다. 증가 상한 판정은 다른 행과 같다.
//   7. 마크다운(SPEC-UI-001 M2, REQ-UI-019): @erd-js/markdown ≤ 8 KB, markdown-it·remark 어댑터 각 ≤ 1.5 KB.
//      packages/markdown/dist의 index.js·markdown-it.js·remark.js를 peer(@erd-js/core, 마크다운 도구)를 외부로 둔 채 잰다.
//
//   8. 시험 변경(SPEC-UI-001 M6, AC-UI-020): --grow <진입점>은 그 진입점을 증가 상한 넘게 키운 것으로 치고 판정한다. 실패(종료 코드 1)해야 맞다.
//   9. 대응표(SPEC-DB-001 M1, REQ-DB-025): @erd-js/core/dialects ≤ 6 KB(결정 14 시작 예산). core dist의 dialects.js를 다른 core 행과 같이 잰다.
//  10. DDL 어댑터(SPEC-DB-001 M4, REQ-DB-024·025): @erd-js/ddl ≤ 16 KB(결정 14 시작 예산). packages/ddl/dist/index.js를 peer @erd-js/core를
//      외부로 둔 채 잰다(--ddl-dist). 0바이트 증가 검사는 `--adapter packages/ddl`로도 돈다(design.md §9.2): (가)·(나)는 어댑터 패키지 안에서
//      재는 행을 빼고, (다)는 어댑터가 import하는 core 공개 진입점을 두 소비자 번들 모두에 이름공간 import로 넣고 비교한다.
//  11. Mermaid 어댑터(SPEC-MERMAID-001 M4, REQ-MMD-021·022): @erd-js/mermaid ≤ 11 KB(2026-12-31 사용자 결정, 처음 10 KB). packages/mermaid/dist/index.js를
//      peer @erd-js/core를 외부로 둔 채 잰다(--mermaid-dist). 0바이트 증가 검사는 `--adapter packages/mermaid`로도 돌고, 규칙 10과 같이
//      (가)·(나)는 어댑터 패키지 안에서 재는 행(mermaid 행)을 뺀다(design.md §12.2).
//  12. 플러그인 런타임(SPEC-PLUGIN-001 M1, design.md §10·S-12): @erd-js/core/plugins ≤ 10 KB(D-11 시작 예산). core dist의 plugins.js를
//      다른 core 행과 같이 잰다. plugins-separation: `export * from '@erd-js/core'`와 /model, /ui 번들에 dist/plugins.js나 원본이
//      src/plugins/인 모듈이 0개다(ui-separation과 같은 방식, 소스 맵으로 판정).
//  13. DDL 확장(SPEC-PLUGIN-001 M5, design.md §8·§10): @erd-js/ddl/extend ≤ 11,818 B(시작 예산 14 KB 안 측정 값).
//      packages/ddl/dist/extend.js를 규칙 10과 같은 --ddl-dist에서 peer @erd-js/core를 외부로 둔 채 잰다. 0바이트 증가 검사는
//      exports['.']만 등록하므로 이 진입점을 보지 않고, 루트 `ddl` 행 규칙은 그대로다.
//  14. 도메인 플러그인(SPEC-PLUGIN-001 M6, design.md §10): plugin-domain ≤ 2,330 B(시작 예산 8 KB 안 첫 측정 값). packages/plugin-domain/dist/core.mjs를
//      --plugin-domain-dist에서 잰다. 이 부분 파일은 자기 완결(import 0)이라 external이 없다. 0바이트 증가 검사는 규칙 10과 같이
//      어댑터 패키지 안에서 재는 행이면 (가)·(나)에서 뺀다.
//
// 사용: pnpm build && pnpm bundle-size [--update-baseline] [--grow <entry>]
//       node scripts/bundle-size.mjs [--dist <dir>] [--react-dist <dir>] [--markdown-dist <dir>] [--ddl-dist <dir>] [--mermaid-dist <dir>] [--plugin-domain-dist <dir>] [--baseline <file>] [--adapter <dir>] [--update-baseline] [--grow <entry>]
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { build } from 'esbuild';

const KB = 1024;
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** 측정 대상. budget = gzip 바이트 상한, gated = 예산·증가 상한 판정 대상 */
export const ENTRIES = [
  // 2026-12-23 우회한 선의 구간 끌기(route 새 필드 둘): 잰 값 39,594(+51). 남은 몫 2,390
  // 2026-12-25 주제 영역 차례 옮기기 명령: 잰 값 39,836(+21). 남은 몫 2,148
  // 2026-12-25 스키마 바꾸기 명령(replaceSchema): 잰 값 39,914(+78). 남은 몫 2,070
  // 2026-12-28 관계선 네 변에 나눠 붙이기(relationshipSides·route.sides): 잰 값 40,025(+111). 남은 몫 1,959
  // 2026-12-31 다대다 관계(컬럼 쌍 없는 관계): 잰 값 40,794(+367). 남은 몫 1,190
  { name: 'model', file: 'model.js', budget: 40_794, gated: true, label: '@erd-js/core/model' },
  { name: 'yaml', file: 'yaml.js', budget: 22 * KB, gated: true, label: '@erd-js/core/yaml' },
  {
    name: 'layout',
    file: 'layout.js',
    budget: 20 * KB,
    gated: true,
    label: '@erd-js/core/layout (worker chunk)',
  },
  {
    name: 'layout-worker',
    file: 'layout-worker.js',
    budget: 20 * KB,
    gated: true,
    label: 'layout-worker.js (engine worker chunk)',
  },
  // @MX:NOTE: [AUTO] 루트 행은 동적 import()(배치 실행기 지연 청크)를 바깥 처리하고 잰다(SPEC-LAYOUT-001 design.md §14.2).
  // 지연 청크는 아래 'layout-runner' 행이 따로 잰다
  {
    name: 'index',
    file: 'index.js',
    // SPEC-PLUGIN-002 M2: 잰 값 133,939(+87 — 엔진 키 지도 모듈을 plugins도 가져가 공유 청크로 나뉜 글루). 공유 상한 141,312, 남은 몫 7,373
    // SPEC-PLUGIN-002 M3: 잰 값 134,540(+601 — 장식 지도·강조 팔레트 번호·배지 글리프와 글자 한계, notes·선택 설명). 남은 몫 6,772
    // 2026-12-22 VS Code UI 다듬기: 잰 값 134,845(+305 — 강조선을 표 위에, 컬럼에 놓아 관계 만들기, 도구 키 되풀이, 칸 고리 치수). 남은 몫 6,467
    // 2026-12-23 테이블 옆 연결 손잡이: 잰 값 135,075(+230). 남은 몫 6,237
    // 2026-12-23 관계 종류 부채꼴: 잰 값 135,717(+642). 남은 몫 5,595
    // 2026-12-23 연결 손잡이 자리·진하기: 잰 값 135,701(-16). 남은 몫 5,611
    // 2026-12-23 관계선 우회 1단계: 잰 값 137,293(+1,592). 남은 몫 4,019
    // 2026-12-23 관계선 우회 2단계: 잰 값 137,882(+589). 남은 몫 3,430
    // 2026-12-23 관계선 우회 3단계: 잰 값 138,713(+831). 남은 몫 2,599
    // 2026-12-23 자동 배치 되풀이 정리(Shift+L): 잰 값 139,135(+422). 남은 몫 2,177
    // 2026-12-23 끄는 동안 관계선 우회: 잰 값 139,161(+26). 남은 몫 2,151
    // 2026-12-23 우회한 선의 구간 끌기: 잰 값 139,738(+577). 남은 몫 1,574
    // 2026-12-24 PNG 만들기 진입점(@erd-js/core/image): 잰 값 139,883(+145 — createErd가 공유 청크로 나뉜 글루, 글꼴 옵션 기록). 남은 몫 1,429
    // 2026-12-24 바뀐 테이블만 다시 쓰는 .erd 직렬화기: 잰 값 140,111(+228). 남은 몫 1,201
    // 2026-12-25 주제 영역 차례 옮기기 명령: 잰 값 140,153(+42). 남은 몫 1,159
    // 2026-12-25 스키마 바꾸기 명령(replaceSchema): 잰 값 140,212(+59). 남은 몫 1,100
    // 2026-12-25 초점을 위아래 막대에 가리지 않게 옮김: 잰 값 140,386(+174). 남은 몫 926
    // 2026-12-28 관계선 네 변에 나눠 붙이기(자리·우회·교차 줄이기·끌기): 잰 값 148,270(+7,884). 사용자 결정(코드가 느는 것은 감수)으로
    // 공유 상한 141,312 → 148,480(145 KB), 남은 몫 210
    // 2026-12-28 그룹 제목 크기 고정·폴더 탭·테이블 접기 단추(+797), 셰이더의 빈칸·주석을 빌드할 때 뺌(-2,879): 잰 값 146,188(-2,082). 남은 몫 2,292
    // 2026-12-28 관계 툴팁의 부모·자식 이름: 잰 값 146,234(+46). 남은 몫 2,246
    // 2026-12-30 관계의 논리명·설명 복사, 배치 뒤 다시 맞춤, 접힘을 주제 영역마다: 잰 값 147,183(+949). 남은 몫 1,297
    // 2026-12-30 상자 모서리를 픽셀 격자에 맞춰 부드럽게, 그룹 네 모서리 둥글게: 잰 값 147,384(+201). 남은 몫 1,096
    // 2026-12-31 다대다 관계를 한 선으로 그리기, 네 변에 나눠 붙이기 기본 켬: 잰 값 147,990(+606). 남은 몫 490
    // 2026-12-31 관계 이름을 선 가운데에 그리기(자리 고르기, 바뀐 이름만 다시 쓰기), 기본 켬: 잰 값 148,444(+454). 남은 몫 36
    // 2027-01-01 붙박이 배치(메뉴에서 캔버스 키 부르기, 탭마다 그룹 펼치기): 잰 값 148,462(+18). 남은 몫 18
    budget: 148_462,
    gated: true,
    label: '@erd-js/core (createErd)',
    lazyExternal: true,
  },
  // @MX:NOTE: [AUTO] 배치 실행기 지연 청크(SPEC-LAYOUT-001 M7, design.md §14.1): 메인 스레드 대체가 import('./layout-runner.js')로 싣는다.
  // L29: 보고만 함(예산 없음, gated: false). 첫 기준선 11,479 B는 기준선 파일에 적었다
  {
    name: 'layout-runner',
    file: 'layout-runner.js',
    budget: null,
    gated: false,
    label: '@erd-js/core (layout runner, lazy)',
  },
  // @MX:NOTE: [AUTO] 내장 UI 예산 45 KB(gzip) — SPEC-CORE-001 plan.md §D.1, SPEC-UI-001 REQ-UI-019. M1 기준선은 부품 껍데기만이라 작다.
  // CI(Node 22·24)의 gzip 크기는 로컬(Node 26)보다 약 286 B 크게 나온 적이 있다(SPEC-ENGINE-001). 예산 판정은 그만큼 여유를 두고 본다
  {
    name: 'ui',
    file: 'ui.js',
    // SPEC-PLUGIN-002 M1: 잰 값 60,264(플러그인 섹션·패널 모음). 공유 상한 65,536, 남은 몫 5,272
    // SPEC-PLUGIN-002 M2: 잰 값 61,734(대화상자 층·알림 영역·토스트, 툴바·캔버스 메뉴·파일 메뉴의 플러그인 명령). 남은 몫 3,802
    // SPEC-PLUGIN-002 M3: 잰 값 61,847(+113 — 툴팁 장식 글, 장식한 테이블 초점 툴팁). 남은 몫 3,689
    // SPEC-PLUGIN-002 M4: 잰 값 61,911(+64 — 파일 메뉴의 빠진 플러그인 안내, 조용한 알림). 남은 몫 3,625
    // 2026-12-22 VS Code UI 다듬기: 잰 값 64,337(+2,426 — 단축키 표시, 막대 툴팁, 종류 순회, 관계 아이콘, 부모·자식으로 가기). 남은 몫 1,199
    // 2026-12-23 테이블 옆 연결 손잡이 그림: 잰 값 64,874(+537). 남은 몫 662
    // 2026-12-23 관계 종류 부채꼴 그림: 잰 값 65,342(+468). 남은 몫 194
    // 2026-12-23 연결 손잡이 자리·진하기: 잰 값 65,344(+2). 남은 몫 192
    // 2026-12-23 자동 배치 되풀이 정리(Shift+L): 잰 값 65,354(+10). 남은 몫 182
    // 2026-12-23 우회한 선의 구간 끌기: 잰 값 65,407(+53). 남은 몫 129
    // 2026-12-24 검색 결과 차례로 보기: 잰 값 65,519(+112, 목록 키·수정 키·구분선 도우미를 합쳐 줄인 뒤). 남은 몫 17
    // 2026-12-24 사용자 결정: 공유 상한 65,536 → 73,728(72 KB). 예산은 잰 값 그대로, 남은 몫 8,209
    // 2026-12-24 파일 메뉴의 PNG 줄: 잰 값 66,261(+742, 그리는 코드는 지연 청크). 남은 몫 7,467
    // 2026-12-24 모델을 복사 없이 읽기: 잰 값 66,294(+33). 남은 몫 7,434
    // 2026-12-24 주제 영역 테이블 목록을 떠 있는 패널로: 잰 값 67,027(+733). 남은 몫 6,701
    // 2026-12-24 테이블 목록의 느슨한 찾기(초성·오타)와 키보드: 잰 값 68,209(+1,182). 남은 몫 5,519
    // 2026-12-24 툴바 검색도 느슨하게: 잰 값 68,696(+487). 남은 몫 5,032
    // 2026-12-25 미니맵을 끄는 동안 지도 다시 그림: 잰 값 68,735(+39). 남은 몫 4,993
    // 2026-12-25 주제 영역 탭을 끄는 동안 자리 보이기: 잰 값 68,823(+88). 남은 몫 4,905
    // 2026-12-25 비슷한 이름은 앞에서부터 맞는 것 먼저: 잰 값 68,869(+46). 남은 몫 4,859
    // 2026-12-25 초점을 위아래 막대에 가리지 않게 옮김: 잰 값 68,947(+78). 남은 몫 4,781
    // 2026-12-28 관계선 네 변에 나눠 붙이기 단추와 방식별 경로 초기화: 잰 값 69,146(+199). 남은 몫 4,582
    // 2026-12-28 테이블 접기 단추 그림: 잰 값 69,294(+148). 남은 몫 4,434
    // 2026-12-28 관계 툴팁의 부모·자식 줄: 잰 값 69,334(+40). 남은 몫 4,394
    // 2026-12-31 다대다 관계 만들기와 매개 테이블로 풀기: 잰 값 70,915(+1,200). 남은 몫 2,813
    // 2026-12-31 관계 이름 켜기·끄기 단추: 잰 값 70,983(+68). 남은 몫 2,745
    // 2027-01-01 사용자 결정: 공유 상한 73,728 → 88,064(86 KB). 붙박이 배치(오른쪽 패널의 속성·테이블 목록·호스트 탭, 메뉴 정리,
    // 도구 막대 자리, 속성 패널 새 모습, 주제 영역에 끌어 넣기): 잰 값 84,038(+13,055). 남은 몫 4,026
    budget: 84_038,
    gated: true,
    label: '@erd-js/core/ui (built-in UI)',
    lazyExternal: true,
  },
  // PNG 만들기(2026-12-24): 내장 UI의 파일 메뉴가 누를 때 import('./image.js')로 싣는다. 엔진 몫(공유 청크)은 이미 실려 있으므로
  // 바깥에 두고 자기 코드만 센다. 배치 실행기처럼 보고만 한다
  {
    name: 'image',
    file: 'image.js',
    budget: null,
    gated: false,
    external: ['./chunk-*'],
    label: '@erd-js/core/image (own code, lazy)',
  },
  // @MX:NOTE: [AUTO] 대응표 진입점 시작 예산 6 KB(gzip) — SPEC-DB-001 결정 14(Decision Point 1 승인), design.md §9.1. 첫 측정 뒤 한 번 다시 맞추며,
  // 예산을 올리는 재조정은 사용자 확인을 다시 받는다. 다섯 DB 대응표와 물리 타입 글자 유도를 /model과 따로 잰다(design.md D-7)
  {
    name: 'dialects',
    file: 'dialects.js',
    budget: 6 * KB,
    gated: true,
    label: '@erd-js/core/dialects',
  },
  // @MX:NOTE: [AUTO] 플러그인 런타임 진입점 예산 — 시작 예산 10 KB(SPEC-PLUGIN-001 D-11, design.md §10) 안에서는 마일스톤마다
  // 잰 값으로 맞춘다(사용자 결정 2026-12-17). M1 2,281 B → M2 3,441 B(데이터 규약·빠진 플러그인 목록) → M4 7,031 B(런타임:
  // 싣기·붙이기·오류 가두기·안전 모드, context·복사 훅·점검 연결). 시작 예산을 넘으면 멈추고 묻는다.
  // SPEC-PLUGIN-002 M1 9,022 B(web 단계·web context·화면 등록부·플러그인 스타일). 공유 상한 24,576(D-25), 남은 몫 15,554.
  // SPEC-PLUGIN-002 M2 10,388 B(단축키 층 — 엔진 키 지도·키 문법 재사용, command-key 경고, 등록부 hosts). 남은 몫 14,188.
  // SPEC-PLUGIN-002 M3 10,634 B(ui.decorate 항목 검사·버린 개수 경고·곁길 저장과 떼기 기록). 남은 몫 13,942.
  // SPEC-PLUGIN-002 M4 12,109 B(점검 패널·상태 줄·문구 ko/en, 빠진 플러그인 연결, 폴더 싣기 도우미). 남은 몫 12,467.
  // 루트·/model·/ui에는 들지 않는다(plugins-separation 검사)
  {
    name: 'plugins',
    file: 'plugins.js',
    budget: 12_113,
    gated: true,
    label: '@erd-js/core/plugins',
  },
  // @MX:NOTE: [AUTO] React 래퍼 예산 3 KB(gzip, peer 제외) — SPEC-CORE-001 plan.md §D.1, SPEC-UI-001 REQ-UI-019. 이 행만 packages/react/dist에서 잰다(pkg).
  // peer(react·react-dom·@erd-js/core, NC-12)는 external로 두어 래퍼 자기 코드만 센다
  {
    name: 'react',
    pkg: 'react',
    file: 'index.js',
    budget: 3 * KB,
    gated: true,
    label: '@erd-js/react (ErdEditor)',
    external: ['react', 'react/*', 'react-dom', 'react-dom/*', '@erd-js/core', '@erd-js/core/*'],
  },
  // @MX:NOTE: [AUTO] 마크다운 예산 8 KB, 어댑터 각 1.5 KB(gzip, peer 제외) — SPEC-CORE-001 plan.md §D.1, SPEC-UI-001 REQ-UI-019. 세 행은 packages/markdown/dist에서 잰다(pkg).
  // peer(@erd-js/core, NC-12)와 선택 peer(마크다운 도구)는 external로 둔다. 어댑터는 런타임 import가 없어 external이 비어도 같은 크기다
  ...[
    ['markdown', 'index.js', 8 * KB, '@erd-js/markdown (renderErdBlocks)'],
    ['markdown-it', 'markdown-it.js', 1.5 * KB, '@erd-js/markdown/markdown-it'],
    ['remark', 'remark.js', 1.5 * KB, '@erd-js/markdown/remark'],
  ].map(([name, file, budget, label]) => ({
    name,
    pkg: 'markdown',
    file,
    budget,
    gated: true,
    label,
    external: ['@erd-js/core', '@erd-js/core/*', 'markdown-it', 'unified', 'mdast', 'remark-*'],
  })),
  // @MX:NOTE: [AUTO] DDL 어댑터 패키지 시작 예산 16 KB(gzip, peer 제외) — SPEC-DB-001 결정 14(Decision Point 1 승인), design.md §9.1.
  // 생성기 다섯 방언과 역대응(M4), 이후 토큰 분리기·문 해석기(M5)를 담는다. peer @erd-js/core(/model, /dialects)는 external로 둔다
  {
    name: 'ddl',
    pkg: 'ddl',
    file: 'index.js',
    budget: 16 * KB,
    gated: true,
    label: '@erd-js/ddl (DDL adapters)',
    external: ['@erd-js/core', '@erd-js/core/*'],
  },
  // @MX:NOTE: [AUTO] DDL 확장 하위 경로 예산 — 시작 예산 14 KB(SPEC-PLUGIN-001 design.md §10, plan.md §D.3 5번) 안에서 첫 측정 값
  // 11,608 B(M5, Node 22.20.0)로 맞췄다. 그 뒤 올리려면 사용자 승인이다.
  // 2026-12-24 사용자 승인으로 11,687 B(DDL 주석에 논리명, +79 B)로 올렸다. extend.js는 생성기 공유 청크를 import하므로 이 행은
  // 생성기 전체를 함께 잰다. 2026-12-31 사용자 승인으로 11,818 B(다대다 관계를 빼고 경고, +131 B)로 올렸다. 루트 `ddl` 행과 0바이트 증가 검사(exports['.']만 등록)는 이 진입점을 보지 않는다
  {
    name: 'ddl-extend',
    pkg: 'ddl',
    file: 'extend.js',
    budget: 11_818,
    gated: true,
    label: '@erd-js/ddl/extend (createDdlAdapter)',
    external: ['@erd-js/core', '@erd-js/core/*'],
  },
  // @MX:NOTE: [AUTO] Mermaid 어댑터 패키지 예산 11 KB(gzip, peer 제외) — SPEC-MERMAID-001 REQ-MMD-021, design.md §12.2. M2 끝에 잰 9,056 B를 보고
  // 사용자가 8 KB에서 10 KB로 올렸다(spec 0.1.5). 2026-12-31 원문을 지키며 다시 쓰기(잰 값 11,130 B)로 사용자가 11 KB로 올렸다. peer @erd-js/core(/model)는 external로 둔다. 예산을 넘으면 사용자 결정이다
  {
    name: 'mermaid',
    pkg: 'mermaid',
    file: 'index.js',
    budget: 11 * KB,
    gated: true,
    label: '@erd-js/mermaid (Mermaid adapter)',
    external: ['@erd-js/core', '@erd-js/core/*'],
  },
  // @MX:NOTE: [AUTO] 도메인 플러그인 부분 파일 예산 — 시작 예산 8 KB(SPEC-PLUGIN-001 design.md §10, plan.md §D.3) 안에서 첫 측정 값
  // 2,330 B(M6, Node 22.20.0)로 맞췄다. 그 뒤 올리려면 사용자 승인이다. core.mjs는 아무것도 import하지 않으므로(AC-PLG-003) external이 없다
  {
    name: 'plugin-domain',
    pkg: 'plugin-domain',
    file: 'core.mjs',
    budget: 2_330,
    gated: true,
    label: '@erd-js/plugin-domain (core part)',
  },
  // @MX:NOTE: [AUTO] 도메인 플러그인 web 부분 예산 — 시작 예산 12 KB(SPEC-PLUGIN-002 design.md §11, plan.md §D.3 6번) 안에서 첫 측정 값
  // 3,286 B로 맞춘다(M5, core 행 plugin-domain과 같은 방식). web.mjs도 아무것도 import하지 않고(AC-PLG2-021) core 코드를 묶지 않는다. 올리려면 사용자 승인이다
  {
    name: 'plugin-domain-web',
    pkg: 'plugin-domain',
    file: 'web.mjs',
    budget: 3_286,
    gated: true,
    label: '@erd-js/plugin-domain (web part)',
  },
];

/**
 * 내장 UI 코드 표시 문자열(SPEC-UI-001 M1). UI 부품 자리 속성 이름이라 src/ui 밖에서는 쓰지 않는다.
 * 엔진 진입점 번들에 이 문자열이 있으면 UI 코드가 섞인 것이다(소스 맵이 없거나 틀려도 잡는다)
 */
export const UI_MARKER = 'data-erd-slot';

/** 기준선 대비 허용 증가량(바이트): 1 KB와 3% 중 큰 값 */
export function growthLimit(baseline) {
  return Math.max(KB, baseline * 0.03);
}

/** esbuild는 심볼릭 링크를 풀어 실제 경로로 보고한다(macOS 임시 디렉터리 /var → /private/var, pnpm 링크). 비교 전에 맞춘다 */
const real = (path) => (existsSync(path) ? realpathSync(path) : resolve(path));

const isInside = (path, dir) => {
  const rel = relative(dir, path);
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep) && !/^[a-zA-Z]:/.test(rel);
};

/** 어댑터 패키지 디렉터리 안의 파일을 읽으려 하면 빌드를 실패시킨다("저장소에 그 패키지가 없는" 상태를 흉내 낸다) */
function hidePackage(dir) {
  return {
    name: 'hide-package',
    setup(pluginBuild) {
      pluginBuild.onLoad({ filter: /.*/ }, (args) =>
        isInside(args.path, dir)
          ? { errors: [{ text: `adapter package is absent in this run: ${args.path}` }] }
          : undefined,
      );
    },
  };
}

/**
 * 동적 import()를 바깥으로 둔다(SPEC-LAYOUT-001 design.md §14.2). esbuild는 쪼개기 없이 묶으면 동적 import() 대상을
 * 그 진입 안에 넣으므로, 지연 청크를 루트 행에서 빼고 따로 재려면 이 플러그인이 필요하다
 */
export function externalDynamicImports() {
  return {
    name: 'external-dynamic-imports',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /.*/ }, (args) =>
        args.kind === 'dynamic-import' ? { path: args.path, external: true } : undefined,
      );
    },
  };
}

async function bundle(options) {
  const result = await build({
    bundle: true,
    minify: true,
    treeShaking: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    write: false,
    metafile: true,
    logLevel: 'silent',
    ...options,
  });
  const code = result.outputFiles[0].contents;
  const output = Object.values(result.metafile.outputs)[0];
  return {
    text: result.outputFiles[0].text,
    bytes: code.length,
    gzip: gzipSync(code).length,
    sha256: createHash('sha256').update(code).digest('hex'),
    inputs: Object.keys(result.metafile.inputs).map((p) => resolve(p)),
    bytesByInput: Object.entries(output.inputs).map(([p, v]) => [resolve(p), v.bytesInOutput]),
  };
}

/**
 * dist의 진입점마다 단독 번들 크기를 잰다. core 행은 distDir, React 래퍼 행(pkg 'react')은 reactDistDir,
 * 마크다운 행(pkg 'markdown')은 markdownDistDir, DDL 행(pkg 'ddl')은 ddlDistDir, Mermaid 행(pkg 'mermaid')은 mermaidDistDir,
 * 도메인 플러그인 행(pkg 'plugin-domain')은 pluginDomainDistDir에서 읽는다.
 * 패키지 결과물 경로를 주지 않으면 그 패키지 행은 재지 않는다(core 결과물만 다루는 시험·검사용). CLI는 늘 준다. 결과의 dir은 그 행을 잰 결과물 디렉터리(실제 경로)다
 */
export async function measureAll({
  distDir,
  reactDistDir = null,
  markdownDistDir = null,
  ddlDistDir = null,
  mermaidDistDir = null,
  pluginDomainDistDir = null,
  plugins = [],
}) {
  const pkgDirs = {
    react: reactDistDir,
    markdown: markdownDistDir,
    ddl: ddlDistDir,
    mermaid: mermaidDistDir,
    'plugin-domain': pluginDomainDistDir,
  };
  const results = [];
  for (const entry of ENTRIES) {
    const dir = entry.pkg === undefined ? distDir : pkgDirs[entry.pkg];
    if (dir === null) continue;
    const file = join(real(dir), entry.file);
    if (!existsSync(file)) throw new Error(`missing build output ${file} (run pnpm build first)`);
    results.push({
      ...entry,
      dir: real(dir),
      ...(await bundle({
        entryPoints: [file],
        plugins: entry.lazyExternal ? [externalDynamicImports(), ...plugins] : plugins,
        external: entry.external ?? [],
      })),
    });
  }
  return results;
}

// @MX:NOTE: [AUTO] 시험 변경(SPEC-UI-001 M6, AC-UI-020): 진입점 번들 끝에 압축되지 않는 문자열(무작위 바이트의 base64)을 붙인 것으로 치고
// gzip 크기를 다시 잰다. 붙이는 양은 증가 상한의 두 배라 gzip 증가가 상한을 넘는다. 파일은 바꾸지 않는다(CI가 실제 결과물로 "실패함"을 본다)
/** 측정값 하나를 그 진입점의 증가 상한 넘게 키운 것으로 바꾼다. 기준선이 없으면 1 KB 기준으로 키운다 */
export function growMeasurement(measurement, baseline) {
  const limit = growthLimit(baseline ?? 0);
  const padding = randomBytes(Math.ceil(limit * 2)).toString('base64');
  const code = Buffer.from(`${measurement.text}\nexport const __m6Growth = "${padding}";\n`);
  return {
    ...measurement,
    bytes: code.length,
    gzip: gzipSync(code).length,
    sha256: createHash('sha256').update(code).digest('hex'),
  };
}

/** 예산·증가 상한 판정. baseline은 { [진입점 이름]: gzip 바이트 } */
export function evaluate(measurements, baseline) {
  const rows = [];
  const failures = [];
  for (const m of measurements) {
    const base = baseline[m.name];
    const growth = base === undefined ? null : m.gzip - base;
    const limit = base === undefined ? null : growthLimit(base);
    let status = 'report';
    if (m.gated) {
      status = 'ok';
      if (m.budget !== null && m.gzip > m.budget) {
        failures.push(`${m.name}: ${m.gzip} B exceeds budget ${m.budget} B`);
        status = 'FAIL';
      }
      if (base === undefined) {
        failures.push(`${m.name}: no recorded baseline (run with --update-baseline)`);
        status = 'FAIL';
      } else if (growth > limit) {
        failures.push(
          `${m.name}: grew ${growth} B over baseline ${base} B (limit ${Math.round(limit)} B)`,
        );
        status = 'FAIL';
      }
    }
    rows.push({ ...m, baseline: base ?? null, growth, limit, status });
  }
  return { rows, failures };
}

/** 어댑터 패키지의 진입 파일 (package.json exports["."]) */
function adapterEntry(adapterDir) {
  const pkg = JSON.parse(readFileSync(join(adapterDir, 'package.json'), 'utf8'));
  const target = typeof pkg.exports === 'string' ? pkg.exports : pkg.exports['.'];
  return join(adapterDir, typeof target === 'string' ? target : target.default);
}

// @MX:NOTE: [AUTO] 0바이트 증가 판정(plan.md §D.1 규칙 1)을 세 갈래로 본다 — (가) 어댑터 패키지를 숨긴 실행과 그대로 둔 실행의 core 진입점 크기·해시가 같다,
// (나) core 진입점 번들의 입력에 어댑터 패키지 파일이 없다, (다) 어댑터를 등록하는 소비자 번들에서 core 몫 바이트가 등록하지 않을 때와 같다.
/** 0바이트 증가 검사. 실패 이유 목록을 돌려준다 */
export async function checkZeroGrowth({
  distDir: distPath,
  adapterDir: adapterPath,
  present,
  reactDistDir = null,
  markdownDistDir = null,
  ddlDistDir = null,
  mermaidDistDir = null,
  pluginDomainDistDir = null,
}) {
  const distDir = real(distPath);
  const adapterDir = real(adapterPath);
  const failures = [];
  if (!existsSync(join(adapterDir, 'package.json'))) {
    return {
      failures: [`zero-growth: adapter package not found at ${adapterDir}`],
      consumer: null,
    };
  }
  // 어댑터 패키지 안에서 재는 행(--adapter packages/ddl일 때의 ddl 행, --adapter packages/mermaid일 때의 mermaid 행)은 core 진입점이 아니고, 패키지를 숨기면 당연히 빌드되지 않는다.
  // 그래서 (가) 숨긴 실행에서 재지 않고 (나) 입력 검사에서도 뺀다(design.md §9.2). core 진입점 행의 비교는 그대로다
  const outside = (dir) => (dir !== null && isInside(real(dir), adapterDir) ? null : dir);
  let absent;
  try {
    absent = await measureAll({
      distDir,
      reactDistDir: outside(reactDistDir),
      markdownDistDir: outside(markdownDistDir),
      ddlDistDir: outside(ddlDistDir),
      mermaidDistDir: outside(mermaidDistDir),
      pluginDomainDistDir: outside(pluginDomainDistDir),
      plugins: [hidePackage(adapterDir)],
    });
  } catch (error) {
    absent = null;
    failures.push(
      `zero-growth: core entries cannot build without the adapter package (${error.message.split('\n')[0]})`,
    );
  }
  for (const m of present) {
    if (m.dir !== undefined && isInside(m.dir, adapterDir)) continue;
    if (m.inputs.some((p) => isInside(p, adapterDir))) {
      failures.push(`${m.name}: bundle contains code from the adapter package`);
    }
    const other = absent?.find((a) => a.name === m.name);
    if (other && (other.gzip !== m.gzip || other.sha256 !== m.sha256)) {
      failures.push(`${m.name}: size or hash changes when the adapter package is present`);
    }
  }

  // 소비자 번들: core model 진입점으로 등록부를 만들고 어댑터 패키지가 내보내는 어댑터를 등록한다.
  const entry = adapterEntry(adapterDir);
  const core = await adapterCoreImports(entry, distDir);
  failures.push(...core.failures);
  const { withAdapter, without } = consumerSource(distDir, core.files, entry);
  // 이름 줄이기(minifyIdentifiers)는 끈다. esbuild는 번들 전체의 기호 사용 빈도로 짧은 이름을 나눠 주므로,
  // 어댑터 코드가 더해지면 core 코드가 그대로여도 core 몫 바이트가 몇 바이트 흔들린다(M8b 측정: 34,121 → 34,127 B,
  // 이름 줄이기를 끄면 45,844 = 45,844 B). 여기서는 "어떤 core 코드가 들어오는가"를 비교한다.
  const coreBytes = async (contents) => {
    const r = await bundle({
      stdin: { contents, resolveDir: REPO, loader: 'js' },
      plugins: [coreToDist(core.map)],
      minify: false,
      minifyWhitespace: true,
      minifySyntax: true,
    });
    return r.bytesByInput.filter(([p]) => isInside(p, distDir)).reduce((sum, [, b]) => sum + b, 0);
  };
  const [registered, unregistered] = [await coreBytes(withAdapter), await coreBytes(without)];
  // 판정은 core 모듈 글자로 한다. 이름 줄이기를 꺼도 esbuild는 한 번들 안의 이름 충돌을 피하려고 core 안쪽 이름에 숫자를 붙인다
  // (어댑터의 최상위 이름 columnName → core 매개변수 columnName2, SPEC-DB-001 M4 측정 111,386 → 111,393 B). 그런 숫자 꼬리를 지운
  // 모듈별 글자가 두 번들에서 같으면 core 코드가 하나도 더해지지 않은 것이다. 어댑터가 core 파일을 더 끌어오면 모듈 집합이나 글자가 달라진다
  const plugins = [coreToDist(core.map)];
  const [withModules, withoutModules] = [
    await coreModules(withAdapter, distDir, plugins),
    await coreModules(without, distDir, plugins),
  ];
  const sameCore =
    withModules.size === withoutModules.size &&
    [...withModules].every(([path, text]) => withoutModules.get(path) === text);
  if (!sameCore) {
    failures.push(
      `zero-growth: registering the adapter changes core bytes in a consumer bundle (${unregistered} B → ${registered} B)`,
    );
  }
  return {
    failures,
    consumer: {
      registered,
      unregistered,
      renamingOnly: sameCore && registered !== unregistered,
      coreImports: core.specifiers,
    },
  };
}

/**
 * 소비자 번들 안 core 모듈(distDir 안 파일)마다의 글자. 공백을 줄이지 않은 출력의 `// <경로>` 모듈 구분 주석으로 나누고,
 * 이름 충돌 회피가 붙인 숫자 꼬리(`name2`)를 지워 두 번들을 같은 기준으로 맞춘다
 */
async function coreModules(contents, distDir, plugins) {
  const result = await build({
    stdin: { contents, resolveDir: REPO, loader: 'js' },
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    minifySyntax: true,
    logLevel: 'silent',
    absWorkingDir: distDir,
    plugins,
  });
  const modules = new Map();
  let current = null;
  for (const line of result.outputFiles[0].text.split('\n')) {
    const header = /^\/\/ (\S.*)$/.exec(line);
    if (header !== null) {
      const path = resolve(distDir, header[1]);
      // `// <stdin>`(소비자 번들 자기 소스)처럼 파일이 아닌 구분 주석은 core 모듈이 아니다
      current = isInside(path, distDir) && existsSync(path) ? path : null;
      if (current !== null && !modules.has(current)) modules.set(current, '');
    } else if (current !== null) {
      modules.set(current, `${modules.get(current)}${line}\n`);
    }
  }
  for (const [path, text] of modules) {
    modules.set(path, text.replace(/\b([A-Za-z_$][\w$]*?)\d+\b/g, '$1'));
  }
  return modules;
}

// @MX:NOTE: [AUTO] 0바이트 증가 검사 (다)의 core 공개 진입점 포함 규칙(SPEC-DB-001 design.md §9.2, plan.md B-9·plan-audit D7).
// 기준 번들에 넣는 진입점은 어댑터가 실제로 import하는 `@erd-js/core[/서브패스]`뿐이며, 런타임 import가 없는 dummy 어댑터는 목록이 비어
// 기준 번들이 예전과 같다. 이름공간 전체를 두 번들에 똑같이 넣으므로 공개 진입점 코드는 차이에서 빠지고, 어댑터가 공개 진입점 밖의
// core 파일(dist 안 청크를 직접 가리키는 경로 등)을 끌어오거나 core 코드를 복사해 넣으면 여전히 차이가 난다
/**
 * 소비자 번들 두 개의 소스. coreFiles는 어댑터가 import하는 core 공개 진입점의 dist 파일(사전 순)이며 두 번들 모두에 이름공간 import로 넣는다.
 * coreFiles가 비면 예전 기준 번들(createFormatRegistry 하나만 import)과 글자 하나까지 같다
 */
export function consumerSource(distPath, coreFiles, adapterFile = null) {
  const distDir = real(distPath);
  const model = JSON.stringify(join(distDir, 'model.js'));
  const namespaces = coreFiles
    .map(
      (file, i) => `import * as __core${i} from ${JSON.stringify(file)};\nexport { __core${i} };\n`,
    )
    .join('');
  const base = `import { createFormatRegistry } from ${model};\nconst registry = createFormatRegistry();\n${namespaces}`;
  const adapter = adapterFile === null ? '""' : JSON.stringify(adapterFile);
  return {
    withAdapter: `${base}import * as adapterModule from ${adapter};\nfor (const value of Object.values(adapterModule)) registry.register(value);\nexport { registry };\n`,
    without: `${base}export { registry };\n`,
  };
}

/** core package.json(distDir의 부모)의 exports로 `@erd-js/core[/서브패스]` → dist 파일 대응표를 만든다 */
function coreExports(distDir) {
  const pkgFile = join(dirname(distDir), 'package.json');
  const map = new Map();
  if (!existsSync(pkgFile)) return map;
  const { exports = {} } = JSON.parse(readFileSync(pkgFile, 'utf8'));
  for (const [sub, target] of Object.entries(exports)) {
    const file = typeof target === 'string' ? target : (target.default ?? target.import);
    if (typeof file !== 'string' || !file.endsWith('.js')) continue;
    map.set(
      sub === '.' ? '@erd-js/core' : `@erd-js/core/${sub.slice(2)}`,
      real(join(dirname(distDir), file)),
    );
  }
  return map;
}

/**
 * 어댑터 진입 파일을 `@erd-js/core`·`@erd-js/core/*` external로 한 번 묶어 metafile에서 어댑터가 쓰는 core 서브패스를 모은다.
 * 공개 exports에 없는 서브패스면 실패 이유를 남긴다
 */
async function adapterCoreImports(entry, distDir) {
  const map = coreExports(distDir);
  const result = await build({
    entryPoints: [entry],
    bundle: true,
    write: false,
    metafile: true,
    format: 'esm',
    platform: 'neutral',
    mainFields: ['module', 'main'],
    logLevel: 'silent',
    external: ['@erd-js/core', '@erd-js/core/*'],
  });
  const specifiers = [
    ...new Set(
      Object.values(result.metafile.inputs).flatMap((input) =>
        input.imports
          .filter((i) => i.external && /^@erd-js\/core(\/|$)/.test(i.path))
          .map((i) => i.path),
      ),
    ),
  ].sort();
  const failures = specifiers
    .filter((s) => !map.has(s))
    .map((s) => `zero-growth: adapter imports ${s}, which is not a public @erd-js/core entry`);
  const files = specifiers.filter((s) => map.has(s)).map((s) => map.get(s));
  return { specifiers, files, map, failures };
}

/** 소비자 번들 안의 `@erd-js/core[/서브패스]` import를 재는 core dist 파일로 돌린다(어댑터가 쓰는 core가 곧 비교 대상 core다) */
function coreToDist(map) {
  return {
    name: 'core-to-dist',
    setup(pluginBuild) {
      pluginBuild.onResolve({ filter: /^@erd-js\/core(\/.*)?$/ }, (args) =>
        map.has(args.path) ? { path: map.get(args.path) } : undefined,
      );
    },
  };
}

/** 빌드 결과물 파일의 소스 맵이 가리키는 원본 소스(절대 경로). 소스 맵이 없거나 읽을 수 없으면 빈 목록 */
function mapSources(file) {
  const map = `${file}.map`;
  if (!existsSync(map)) return [];
  try {
    const { sources = [] } = JSON.parse(readFileSync(map, 'utf8'));
    return sources.map((s) => resolve(dirname(map), s));
  } catch {
    return [];
  }
}

/** 루트 행에 들면 안 되는 원본 소스(SPEC-LAYOUT-001 design.md §14.2): 겹침 풀이 엔진, Pretendard 폭 표, 배치 실행기 */
export const LAZY_ONLY_SOURCES = [
  'src/layout/overlap.ts',
  'src/layout/text-advance.ts',
  'src/render/layout-runner.ts',
];

/** 루트와 내장 UI 행에 들면 안 되는 원본 소스: PNG 만들기(@erd-js/core/image) */
export const IMAGE_SOURCES = ['src/image/capture.ts', 'src/image/plan.ts'];

/** 측정값 하나가 묶은 dist 파일들의 소스 맵 원본(절대 경로, 차례대로, 겹침 없음) */
export function sourceModules(measurement) {
  return [...new Set(measurement.inputs.flatMap((p) => mapSources(p)))].sort();
}

/** 원본 목록에 금지 소스가 있으면 실패 문구(design.md §14.2 판정) */
export function checkLazySources(name, sources, forbidden = LAZY_ONLY_SOURCES) {
  const slash = sources.map((s) => s.split(sep).join('/'));
  return forbidden
    .filter((f) => slash.some((s) => s.endsWith(`/${f}`)))
    .map((f) => `${name}: bundle contains lazy-only source ${f}`);
}

/** 원본 소스 경로가 core의 `src/<dir>/` 아래인가(경로 구분자를 `/`로 맞춰 본다) */
const isSourceUnder = (dir) => (path) => path.split(sep).join('/').includes(`/src/${dir}/`);
const isUiSource = isSourceUnder('ui');
const isPluginsSource = isSourceUnder('plugins');

/** plugins-separation 검사가 보는 번들: 엔진 진입점 전체를 다시 내보내는 앱, /model, /ui */
export const PLUGIN_FREE_ENTRIES = ['index.js', 'model.js', 'ui.js'];

/**
 * 플러그인 분리 검사(SPEC-PLUGIN-001 design.md §10, S-12): `export * from '@erd-js/core'`와 /model, /ui 번들의 입력 가운데
 * dist/plugins.js이거나 소스 맵 원본이 src/plugins/인 모듈이 0개여야 한다. 검사가 눈먼 검사가 되지 않게 plugins.js 번들 자체에는
 * src/plugins/ 원본이 있어야 한다(소스 맵이 없는 시험 결과물은 이 확인을 건너뛴다)
 */
export async function checkPluginsSeparation({ distDir: distPath }) {
  const distDir = real(distPath);
  const pluginsEntry = join(distDir, 'plugins.js');
  const failures = [];
  const checked = [];
  for (const file of PLUGIN_FREE_ENTRIES) {
    const entry = join(distDir, file);
    if (!existsSync(entry)) continue;
    const app = await bundle({
      stdin: {
        contents: `export * from ${JSON.stringify(entry)};\n`,
        resolveDir: REPO,
        loader: 'js',
      },
    });
    const modules = app.inputs.filter((p) => p.startsWith(distDir));
    const leaked = modules.filter((p) => p === pluginsEntry || mapSources(p).some(isPluginsSource));
    checked.push({ file, modules: modules.length, leaked: leaked.length });
    for (const p of leaked) {
      failures.push(
        `plugins-separation: ${file} bundle contains @erd-js/core/plugins module ${relative(distDir, p)}`,
      );
    }
  }
  if (existsSync(`${pluginsEntry}.map`) && !mapSources(pluginsEntry).some(isPluginsSource)) {
    failures.push('plugins-separation: plugins.js source map has no src/plugins/ source');
  }
  return { failures, checked };
}

/**
 * 내장 UI 분리 검사(SPEC-UI-001 AC-UI-001, REQ-UI-002): `@erd-js/core/ui`를 import하지 않는 시험 앱
 * (엔진 진입점 전체를 다시 내보내는 앱 — createErd만 쓰는 앱보다 엄격하다)을 번들해 모듈 목록을 읽는다.
 * UI 모듈 = dist/ui.js 또는 소스 맵 원본에 src/ui/가 있는 빌드 결과물. 그런 모듈이 0개이고 UI 표시 문자열도 없어야 한다
 */
export async function checkUiSeparation({ distDir: distPath }) {
  const distDir = real(distPath);
  const uiEntry = join(distDir, 'ui.js');
  const app = await bundle({
    stdin: {
      contents: `export * from ${JSON.stringify(join(distDir, 'index.js'))};\n`,
      resolveDir: REPO,
      loader: 'js',
    },
  });
  const modules = app.inputs.filter((p) => p.startsWith(distDir));
  const uiModules = modules.filter((p) => p === uiEntry || mapSources(p).some(isUiSource));
  const failures = uiModules.map(
    (p) =>
      `ui-separation: engine-only app bundle contains @erd-js/core/ui module ${relative(distDir, p)}`,
  );
  if (app.text.includes(UI_MARKER)) {
    failures.push(`ui-separation: engine-only app bundle contains the UI marker "${UI_MARKER}"`);
  }
  return { failures, modules, uiModules };
}

function formatRow(r) {
  const kb = (b) => (b / KB).toFixed(2);
  return [
    r.label.padEnd(36),
    `${String(r.gzip).padStart(6)} B`,
    `${kb(r.gzip).padStart(6)} KB`,
    r.budget === null ? '     — ' : `${kb(r.budget).padStart(6)} KB`,
    r.baseline === null ? '      —' : `${String(r.baseline).padStart(7)}`,
    r.growth === null ? '     —' : `${r.growth >= 0 ? '+' : ''}${r.growth}`.padStart(6),
    r.limit === null ? '    —' : String(Math.round(r.limit)).padStart(5),
    r.status.padEnd(6),
    r.sha256.slice(0, 12),
  ].join('  ');
}

async function main() {
  const { values } = parseArgs({
    options: {
      dist: { type: 'string', default: join(REPO, 'packages/core/dist') },
      'react-dist': { type: 'string', default: join(REPO, 'packages/react/dist') },
      'markdown-dist': { type: 'string', default: join(REPO, 'packages/markdown/dist') },
      'ddl-dist': { type: 'string', default: join(REPO, 'packages/ddl/dist') },
      'mermaid-dist': { type: 'string', default: join(REPO, 'packages/mermaid/dist') },
      'plugin-domain-dist': { type: 'string', default: join(REPO, 'packages/plugin-domain/dist') },
      baseline: { type: 'string', default: join(REPO, 'scripts/bundle-size.baseline.json') },
      adapter: { type: 'string', default: join(REPO, 'packages/dummy-adapter') },
      'update-baseline': { type: 'boolean', default: false },
      grow: { type: 'string' },
    },
  });
  const distDir = resolve(values.dist);
  const reactDistDir = resolve(values['react-dist']);
  const markdownDistDir = resolve(values['markdown-dist']);
  const ddlDistDir = resolve(values['ddl-dist']);
  const mermaidDistDir = resolve(values['mermaid-dist']);
  const pluginDomainDistDir = resolve(values['plugin-domain-dist']);
  const adapterDir = resolve(values.adapter);
  const present = await measureAll({
    distDir,
    reactDistDir,
    markdownDistDir,
    ddlDistDir,
    mermaidDistDir,
    pluginDomainDistDir,
  });

  if (values['update-baseline']) {
    const previous = existsSync(values.baseline)
      ? JSON.parse(readFileSync(values.baseline, 'utf8'))
      : {};
    const entries = Object.fromEntries(present.filter((m) => m.gated).map((m) => [m.name, m.gzip]));
    writeFileSync(values.baseline, `${JSON.stringify({ ...previous, entries }, null, 2)}\n`);
    console.log(`baseline updated: ${JSON.stringify(entries)}`);
    return 0;
  }

  const baseline = existsSync(values.baseline)
    ? (JSON.parse(readFileSync(values.baseline, 'utf8')).entries ?? {})
    : {};
  // 시험 변경(--grow <진입점>): 그 진입점만 상한 넘게 키운 측정값으로 판정한다(AC-UI-020 "시험 변경 실행에서는 검사가 실패한다")
  let judged = present;
  if (values.grow !== undefined) {
    const at = present.findIndex((m) => m.name === values.grow);
    if (at < 0) {
      console.error(
        `bundle-size: --grow: unknown entry "${values.grow}" (entries: ${present.map((m) => m.name).join(', ')})`,
      );
      return 1;
    }
    judged = [...present];
    judged[at] = growMeasurement(present[at], baseline[values.grow]);
    console.log(
      `test change: ${values.grow} grown by ${judged[at].gzip - present[at].gzip} B gzip ` +
        `(${present[at].gzip} → ${judged[at].gzip} B, simulated; no file was changed)`,
    );
  }
  const { rows, failures } = evaluate(judged, baseline);

  // js-yaml은 /yaml 서브패스에서만 import한다(plan.md P5, NC-08).
  const withYaml = present.filter((m) => m.inputs.some((p) => p.split(sep).includes('js-yaml')));
  for (const m of withYaml) {
    if (m.name !== 'yaml') failures.push(`${m.name}: js-yaml must not be in this bundle`);
  }

  const zero = await checkZeroGrowth({
    distDir,
    adapterDir,
    present,
    reactDistDir,
    markdownDistDir,
    ddlDistDir,
    mermaidDistDir,
    pluginDomainDistDir,
  });
  failures.push(...zero.failures);
  const separation = await checkUiSeparation({ distDir });
  failures.push(...separation.failures);
  // 플러그인 런타임은 루트·/model·/ui에 들지 않는다(SPEC-PLUGIN-001 design.md §10)
  const pluginsSeparation = await checkPluginsSeparation({ distDir });
  failures.push(...pluginsSeparation.failures);
  // 루트 행 원본 목록에 지연 전용 소스가 없어야 한다(SPEC-LAYOUT-001 design.md §14.2)
  const rootRow = present.find((m) => m.name === 'index');
  const rootSources = rootRow ? sourceModules(rootRow) : [];
  const lazyFailures = rootRow ? checkLazySources('index', rootSources) : [];
  // 표시 문자열 검사가 눈먼 검사가 되지 않게: UI 진입점 번들에는 표시 문자열이 있어야 한다
  const uiBundle = present.find((m) => m.name === 'ui');
  // PNG 만들기는 루트와 내장 UI에 들지 않는다(누를 때만 싣는다)
  for (const row of [rootRow, uiBundle])
    if (row) lazyFailures.push(...checkLazySources(row.name, sourceModules(row), IMAGE_SOURCES));
  failures.push(...lazyFailures);
  if (uiBundle && !uiBundle.text.includes(UI_MARKER)) {
    failures.push(`ui-separation: UI marker "${UI_MARKER}" not found in the ui bundle itself`);
  }

  console.log(
    'entry (esbuild bundle + minify + gzip)   gzip B   gzip KB  budget KB  baseline  growth  limit  status  sha256',
  );
  for (const row of rows) console.log(formatRow(row));
  console.log(`js-yaml: in [${withYaml.map((m) => m.name).join(', ')}] (allowed: yaml only)`);
  console.log(
    `zero-growth: ${zero.failures.length === 0 ? 'ok' : 'FAIL'} — adapter package ${relative(REPO, adapterDir)}` +
      (zero.consumer === null
        ? ''
        : `; core bytes in consumer bundle: without adapter ${zero.consumer.unregistered} B, with adapter registered ${zero.consumer.registered} B` +
          (zero.consumer.renamingOnly
            ? ' (same core modules; the byte difference is esbuild identifier renaming only)'
            : '') +
          `; public core entries imported by the adapter [${zero.consumer.coreImports.join(', ')}]`),
  );
  console.log(
    `ui-separation: ${separation.failures.length === 0 ? 'ok' : 'FAIL'} — engine-only app bundle (export * from @erd-js/core): ` +
      `${separation.modules.length} modules [${separation.modules.map((p) => relative(distDir, p)).join(', ')}], ` +
      `${separation.uiModules.length} from @erd-js/core/ui; marker "${UI_MARKER}" ${separation.failures.some((f) => f.includes(UI_MARKER)) ? 'FOUND' : 'absent'}`,
  );
  console.log(
    `plugins-separation: ${pluginsSeparation.failures.length === 0 ? 'ok' : 'FAIL'} — ` +
      pluginsSeparation.checked
        .map((c) => `${c.file} ${c.modules} modules, ${c.leaked} from src/plugins`)
        .join('; '),
  );
  console.log(
    `lazy-sources: ${lazyFailures.length === 0 ? 'ok' : 'FAIL'} — index row ${rootSources.length} source modules; ` +
      `lazy-only [${LAZY_ONLY_SOURCES.join(', ')}] ${lazyFailures.length === 0 ? 'absent' : 'FOUND'}`,
  );
  if (failures.length > 0) {
    for (const f of failures) console.error(`bundle-size: ${f}`);
    return 1;
  }
  console.log('bundle-size: all checks passed');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
