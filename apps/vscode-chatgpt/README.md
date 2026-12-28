# erd-js ChatGPT 연결 (실험)

ERD 편집기 확장(`erd-js.erd-js-vscode`)의 AI 명령창을 **내 ChatGPT 요금제**로 씁니다. API 키가 필요 없습니다. 아직 배포하지 않습니다.

## 쓰는 법

1. `.erd` 파일을 열고 `Cmd+K`(Ctrl+K)를 누른 뒤 명령창 왼쪽 아래의 모델 단추를 누릅니다. 단추에는 지금 쓰는 모델 이름이, 고른 모델이 없으면 "모델 고르기"가 적혀 있습니다.
2. "ChatGPT로 계속하기"를 누르면 브라우저가 열립니다. ChatGPT에 로그인하고 요금제 사용을 허락합니다.
3. VS Code로 돌아와 이름 뒤에 `(ChatGPT)`가 붙은 모델을 고릅니다.

고른 동안 명령창에 "ChatGPT 요금제로 쓰는 중"과 "사용량 관리" 링크가 보입니다. 사용량을 보거나 이 앱의 한도를 정하는 일은 ChatGPT 설정에서 합니다. 같은 창의 "ChatGPT 로그아웃"으로 끊습니다.

## 알아둘 것

- **보내는 내용**: ChatGPT 모델을 고르고 요청하면 요청과 다이어그램 내용이 OpenAI로 가고, 요금제의 사용량이나 크레딧을 씁니다. OpenAI에 응답을 저장하지 않도록(`store: false`) 보냅니다.
- **로그인 정보**: VS Code 비밀 저장소에만 둡니다. 파일, 대화 기록, 로그에 남기지 않고 다른 확장에 넘기지 않습니다. 로그에는 거절된 요청의 상태와 요청 번호만 남습니다(출력 창의 "erd-js ChatGPT").
- **쓸 수 있는 요금제**는 OpenAI가 정합니다. 계정, 작업 공간, 지역에 따라 안 될 수 있습니다.
- **원격 창**(SSH, 컨테이너)에서는 아직 쓸 수 없습니다.
- VS Code 1.95 이상이 필요합니다.

## 개발

```sh
pnpm --filter erd-js-chatgpt test   # 가짜 로그인 서버(test/fake-server.ts)로 시험
pnpm --filter erd-js-vscode --filter erd-js-chatgpt build
code --new-window \
  --extensionDevelopmentPath="$PWD/apps/vscode-extension" \
  --extensionDevelopmentPath="$PWD/apps/vscode-chatgpt"
```

개발 모드에서만 `ERD_JS_CHATGPT_URL`로 가짜 서버를 가리킬 수 있습니다.
