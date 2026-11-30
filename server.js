/* Norae Paintball - 멀티플레이 서버 v2 (게임 내장 넷코드 프로토콜에 정확히 맞춤)
 * (c) 2026 Jeongyeon Entertainment Co., Ltd. - norae.ai
 *
 * 게임(PAINT_HTML)의 NET 객체가 쓰는 op 프로토콜을 그대로 중계한다.
 *  - 제어 op: create / join / team / list / leave / go / next  → 서버가 처리
 *  - 그 외 인게임 op(st,bs,shot,hit,spawn,out,nade,spray,look,grab,take,drop,door,elev,trap,buy,civ,end)
 *    → 방의 "다른 모든" 클라이언트에게 그대로 중계 (방장 권한 기반)
 *
 * 핵심: 서버가 팀(0/1)·닉네임·공유 seed를 배정 → 모두가 같은 맵/봇/시작위치.
 * 로그인 티켓 불필요(Render 무료 데모용). 환경변수 PORT 자동 주입.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 8080;

// 난독화 게임 HTML을 메모리에 로드(같은 출처에서 서빙 → WebSocket 차단 없이 멀티 가능)
let GAME_HTML = '';
try { GAME_HTML = fs.readFileSync(path.join(__dirname, 'public', 'index.html')); } catch (e) {}

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (url === '/' || url === '/index.html' || url === '/play') {
    if (GAME_HTML && GAME_HTML.length) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
      return res.end(GAME_HTML);
    }
  }
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('OK\n'); }
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Norae Paintball server v2 OK\n');   // 헬스체크 / 깨우기
});
const wss = new WebSocketServer({ server });

const rooms = new Map();               // code -> room
const sockets = new Set();              // 모든 접속 소켓(로비 푸시용)
const CONTROL = new Set(['create', 'join', 'team', 'list', 'leave', 'go', 'next']);

// 방 목록 → 시작된 방도 계속 보이게(늦게 와도 입장 가능), playing 표시
function openRooms() {
  return [...rooms.values()].map(r => ({ code: r.code, n: r.order.length, playing: !!r.started }));
}
// 진행 중 경기에 늦게 온 사람 합류 → 전원 같은 roster/seed로 재동기화
function resync(room) {
  if (!room.started || !room.go) return;
  assignTeams(room);
  const players = room.order.map(w => room.players.get(w)).filter(Boolean)
    .sort((a, b) => a.slot - b.slot).map(q => ({ slot: q.slot, team: q.team, nick: q.nick }));
  const msg = { op: 'go', mins: room.go.mins, lv: room.go.lv, fill: room.go.fill, bots: room.go.bots, map: room.go.map, seed: room.seed, players };
  for (const w of room.order) send(w, msg);
}
function pushLobby() {
  const msg = JSON.stringify({ op: 'rooms', rooms: openRooms() });
  for (const ws of sockets) if (!ws.room && ws.readyState === 1) ws.send(msg);
}

function code4() { let c; do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(c)); return c; }  // 게임 입력칸이 4자리 숫자
function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function nickOf(slot) { return slot === 0 ? 'Host' : 'Player ' + (slot + 1); }

function assignTeams(room) {
  // slot 순서대로: 명시 팀(0/1)은 존중, 'r'/미정은 작은 팀으로 밸런스
  const list = room.order.map(ws => room.players.get(ws)).filter(Boolean).sort((a, b) => a.slot - b.slot);
  const cnt = [0, 0];
  for (const p of list) if (p.want === 0 || p.want === 1) { p.team = p.want; cnt[p.team]++; }
  for (const p of list) if (p.team !== 0 && p.team !== 1) { const t = cnt[0] <= cnt[1] ? 0 : 1; p.team = t; cnt[t]++; }
}
function rosterArr(room) {
  return room.order.map(ws => room.players.get(ws)).filter(Boolean)
    .sort((a, b) => a.slot - b.slot)
    .map(p => ({ slot: p.slot, team: p.team, nick: p.nick, want: p.want }));
}
function sendRoster(room) {
  assignTeams(room);
  const arr = rosterArr(room);
  for (const ws of room.order) {
    const me = room.players.get(ws); if (!me) continue;
    send(ws, { op: 'roster', code: room.code, you: me.slot, players: arr });
  }
  pushLobby();
}

wss.on('connection', (ws) => {
  ws.room = null;
  sockets.add(ws);
  send(ws, { op: 'rooms', rooms: openRooms() });   // 접속 즉시 방 목록
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || !m.op) return;
    switch (m.op) {
      case 'create': return onCreate(ws, m);
      case 'join':   return onJoin(ws, m);
      case 'team':   return onTeam(ws, m);
      case 'list':   return onList(ws, m);
      case 'leave':  return onLeave(ws);
      case 'go':     return onGo(ws, m, false);
      case 'next':   return onGo(ws, m, true);
      default:       return onRelay(ws, m);
    }
  });
  ws.on('close', () => { sockets.delete(ws); onLeave(ws); });
});

function addPlayer(ws, room, want) {
  const slot = room.order.length;
  const p = { ws, slot, want: want === 'r' ? 'r' : (want === 0 || want === 1 ? want : 'r'), team: -1, nick: nickOf(slot) };
  room.players.set(ws, p); room.order.push(ws); ws.room = room;
  return p;
}
function onCreate(ws, m) {
  if (ws.room) onLeave(ws);
  const room = { code: code4(), started: false, players: new Map(), order: [] };
  rooms.set(room.code, room);
  addPlayer(ws, room, m.want);
  sendRoster(room);
}
function onJoin(ws, m) {
  const room = rooms.get(String(m.code || '').toUpperCase());
  if (!room) return send(ws, { op: 'joinfail', msg: 'Room not found' });
  if (ws.room) onLeave(ws);
  addPlayer(ws, room, m.want);
  sendRoster(room);
  if (room.started) resync(room);   // 진행 중이면 늦게 온 사람 포함해 전원 합류
}
function onTeam(ws, m) {
  const room = ws.room; if (!room || room.started) return;
  const p = room.players.get(ws); if (!p) return;
  p.want = m.team === 'r' ? 'r' : (m.team === 0 || m.team === 1 ? m.team : 'r');
  sendRoster(room);
}
function onList(ws) {
  send(ws, { op: 'rooms', rooms: openRooms() });   // 열린 방 목록 응답
}
function onGo(ws, m, isNext) {
  const room = ws.room; if (!room) return;
  const p = room.players.get(ws); if (!p || p.slot !== 0) return;   // 방장만 시작
  assignTeams(room);
  room.started = true;
  room.go = { mins: m.mins, lv: m.lv, fill: m.fill, bots: m.bots, map: m.map };   // 재동기화용 저장
  room.seed = (Math.random() * 2147483647) | 0;
  const players = room.order.map(w => room.players.get(w)).filter(Boolean)
    .sort((a, b) => a.slot - b.slot).map(q => ({ slot: q.slot, team: q.team, nick: q.nick }));
  const msg = { op: isNext ? 'next' : 'go', mins: m.mins, lv: m.lv, fill: m.fill, bots: m.bots, map: m.map, seed: room.seed, players };
  for (const w of room.order) send(w, msg);
  pushLobby();   // 방은 목록에 계속 보임(playing 표시)
}
function onRelay(ws, m) {
  const room = ws.room; if (!room) return;
  const data = JSON.stringify(m);
  for (const w of room.order) if (w !== ws && w.readyState === 1) w.send(data);
}
function onLeave(ws) {
  const room = ws.room; if (!room) return;
  const p = room.players.get(ws); const slot = p ? p.slot : -1;
  room.players.delete(ws);
  const idx = room.order.indexOf(ws); if (idx >= 0) room.order.splice(idx, 1);
  ws.room = null;
  if (room.order.length === 0) { rooms.delete(room.code); return; }
  for (const w of room.order) send(w, { op: 'left', slot });
  if (!room.started) sendRoster(room);
}

server.listen(PORT, () => console.log('Norae Paintball server v2 on :' + PORT));
