노래 페인트볼 멀티플레이 서버 (무료 배포용)

[무엇]
- 방 생성/입장, 방장이 맵·최대인원 설정, 팀 선택(A/B/랜덤, 10초 미선택시 자동),
  빈자리 봇 충원 신호, 실시간 상태 중계(20Hz 묶어 보내기).
- 게임 3D·사격은 각 브라우저가 돌리고, 서버는 위치·발사·피격만 전달.

[Render 무료 배포 - 클릭 몇 번]
1) github에 이 폴더(server.js, package.json, render.yaml) 올리기
2) render.com 가입(카드 불필요) → New + → Web Service → 그 깃허브 저장소 선택
3) 자동으로 Node 감지(또는 render.yaml 사용) → Create Web Service
4) 몇 분 뒤 https://(이름).onrender.com 주소가 나옴
   → 게임이 바라볼 주소는  wss://(이름).onrender.com
5) 주의: 무료 플랜은 15분 놀면 잠듦 → 데모 2~3분 전에 그 https 주소를 브라우저로 한 번 열어 깨워두기

[로컬 테스트]
  npm install && npm start   (ws://localhost:8080)

[프로토콜 요약]  (게임 클라이언트가 보낼/받을 메시지)
 보냄: create{name,map,max} join{code,name} config{map,max} team{team:A|B|random}
       start  state{entId:{x,y,z,ry,anim}}  event{...발사/피격...}
 받음: created{code} lobby{code,map,max,hostId,started,roster}
       start{map,you,roster} bots{bots:[{id,team}]}  states{entId:{...}}  event{...} left{id,hostId} error{msg}
