# AI 명령창을 붙인 웹사이트 예제

말로 다이어그램을 그리고 고치는 명령창을 웹사이트에 붙인 예제입니다. OpenAI 키는 서버(`server.mjs`)에만 있고, 페이지(`main.js`)는 같은 사이트의 `/api/ai`만 부릅니다.

## 실행

저장소 루트에서 한 번 준비합니다.

```sh
pnpm install
pnpm --filter @erd-js/core build
```

키 없이 켜면 정해진 답만 하는 가짜 AI가 답합니다. 요금이 나오지 않습니다.

```sh
pnpm --filter @erd-js/example-ai-web dev
```

터미널에 나온 주소를 열고 "쿠폰 기능 추가해줘", "고객에 전화번호 추가해줘", "배송 추가해줘"라고 말해 봅니다.

진짜 OpenAI로 쓰려면 서버를 켤 때만 키를 줍니다. 요청마다 키 주인에게 요금이 나옵니다. 키를 파일에 적어 저장소에 올리지 마세요.

```sh
OPENAI_API_KEY=… pnpm --filter @erd-js/example-ai-web dev
```

## 내 사이트에 옮길 때

- **누가 쓰는지 확인합니다.** `allow`에서 로그인을 확인하지 않으면 누구나 내 키로 요청할 수 있습니다.
- **한도를 정합니다.** 예제는 한 사람에게 10분에 60번, 모두 합쳐 하루 1,000번입니다. 요청 하나에 AI를 최대 8번 부릅니다. `createRateLimit`은 서버 한 대의 메모리에서만 세므로, 서버가 여러 대면 공용 저장소로 셉니다. OpenAI 쪽에도 사용 한도를 걸어 두세요.
- **프록시 뒤라면 주소를 따로 정합니다.** `nodeHandler(handler, { origin: 'https://내사이트' })`로 바깥 주소를 알려 주고, 방문자 주소는 프록시가 넣어 주는 머리글에서 읽습니다.
- **Node가 아니어도 됩니다.** `createAiHandler`가 돌려주는 것은 표준 `Request`를 받아 `Response`를 주는 함수입니다. Next.js Route Handler나 Cloudflare Workers에서는 `nodeHandler` 없이 그대로 씁니다.
- **방문자에게 알립니다.** 요청할 때 다이어그램 내용이 OpenAI로 갑니다. 대화 기록은 방문자의 브라우저에만 남습니다.

`@erd-js/ai`는 아직 npm에 올리지 않았습니다. 지금은 이 저장소 안에서만 돌아갑니다.
