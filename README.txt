NORAE PAINTBALL — 멀티플레이 서버 v3 (게임 번들 + 링크 서빙)
(c) 2026 Jeongyeon Entertainment Co., Ltd. - norae.ai

[이 버전의 핵심]
- 서버가 "난독화된 게임"을 직접 서빙(public/index.html) → 링크 = 서버 주소.
  이렇게 해야 게임과 WebSocket이 같은 출처라 멀티플레이가 막히지 않음.
  (claude.ai 같은 외부 호스팅은 WebSocket을 차단해서 멀티가 안 됨 — 그래서 서버가 직접 서빙함)
- 게임 넷코드 프로토콜(create/join/team/go/next + 인게임 중계)에 정확히 맞춤. 로그인 불필요.
- 검증: 2클라이언트 create→roster→join→go(seed+팀)→gameplay 중계 전부 정상.

[Render 무료 재배포 — 그록봇이]  ※ 이전 서버와 교체(이게 최신)
1) 이 폴더 전체(server.js, package.json, render.yaml, README.txt, public/) 를 깃허브에 올림
2) Render 자동 재배포 → 주소 유지:  https://norae-paintball.onrender.com
3) 플레이 링크(5명이 여기 접속):     https://norae-paintball.onrender.com/
4) ★ 데모 2~3분 전에 그 링크를 한 번 열어 서버를 깨울 것 (무료 플랜은 15분 유휴 시 잠듦)

[5명이 플레이하는 법]
- 5명이 모두 위 링크를 연다 → '온라인(한 팀 최대 15명)' 선택
- 한 명이 '방 만들기'(방장) → 4자리 방 코드가 나옴 → 나머지에게 알려줌
- 나머지는 그 코드로 '들어가기' → 팀(A/B) 고르기(안 고르면 자동 배정)
- 방장이 '경기 시작' → 같은 판에서 대전 (빈자리는 봇이 채움)

[로컬 테스트]  npm install && npm start  → http://localhost:8080/
[게임 교체]    난독화 게임을 바꾸려면 public/index.html 만 교체
