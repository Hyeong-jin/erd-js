# 시험용 글꼴

엔진 브라우저 시험(`acceptance.md` §0.1 "저장소에 둔 시험용 글꼴 파일")과 기준 기기 측정 키트가 쓰는 글꼴이다. `design-direction.md` §4 기본 글꼴인 Pretendard의 공식 배포 파일을 고치지 않고 그대로 둔다.

| 파일                              | 출처                                                                              | SHA-256                                                            |
| --------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `Pretendard-Regular.subset.woff2` | Pretendard 1.3.9 배포본 `web/static/woff2-subset/Pretendard-Regular.subset.woff2` | `01dd73155fdfab7ce9b25224523e85a96927e21aef97f21957d41f1bfa7e3878` |
| `OFL.txt`                         | 같은 배포본의 `LICENSE.txt`                                                       | `b04538c9abec39a3db75108cf0af0fd9c77032fe8aa2cf38345b4d250e98e38e` |

- 라이선스: SIL Open Font License 1.1, Reserved Font Name "Pretendard" (Copyright (c) 2021, Kil Hyung-jin). 원본 파일을 그대로 함께 배포하므로 OFL 조건(라이선스 동봉, 단독 판매 금지)을 지킨다. 부분집합을 새로 만들거나 고치지 않는다(고치면 OFL상 다른 이름을 써야 한다).
- 글자 범위: 라틴, KS X 1001 한글 2,350자를 포함한 한글 2,780자 등 3,728개 코드 포인트. 스크린숏 기준 이미지 데이터(벤치마크 `mixed` 1,000·5,000·10,000개, `test/support/edge-schema.ts`)의 글자는 모두 이 범위 안에 있다(M4 확인, fontTools cmap 대조). 범위 밖 글자는 대체 글꼴로 그려지므로 스크린숏 데이터에 넣지 않는다.
- CSS family 이름은 시험마다 따로 붙인다(`ErdTestFont<n>`, 측정 키트는 `Pretendard`). 파일 내용은 같다.
