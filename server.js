/* Norae Paintball - 멀티플레이 중계 서버 (relay)
 * (c) 2026 Jeongyeon Entertainment Co., Ltd. - norae.ai
 *
 * 역할: 방 생성/입장, 방장이 맵·최대인원 설정, 팀 선택(수동/랜덤),
 *       10초 미선택 시 랜덤 자동배정, 빈자리 봇 충원 신호, 실시간 상태 중계.
 * 게임 자체(3D·사격)는 각 브라우저가 돌리고, 서버는 "누가 어디서 무엇을 했나"만 주고받습니다.
 * 봇은 '방장' 브라우저가 돌리고(기존 봇 AI 재사용), 서버는 그 상태를 그대로 전달합니다.
 *
 * 환경변수 PORT (호스팅이 자동 주입). 로컬 기본 8080.
 */
'use strict';
const http = require('http');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 8080;
const TICK_MS = 50;          // 상태 브로드캐스트 20Hz (묶어 보내기)
const PICK_TIMEOUT_MS = 10000; // 팀 10초 미선택 시 랜덤
const MAPS = ['forest', 'cabins', 'ruins']; // 방장이 고르는 맵(게임과 맞춰 조정)

const server = http.createServer((req, res) => {
  // 헬스체크 / 깨우기용
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Norae Paintball server OK\n');
});
const wss = new WebSocketServer({ server });

/** rooms: code -> room */
const rooms = new Map();

function roomCode() {
  let c;
  do { c = Math.random().toString(36).slice(2, 6).toUpperCase(); } while (rooms.has(c));
  return c;
}
function send(ws, type, data) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: type, d: data || {} }));
}
function roster(room) {
  return [...room.players.values()].map(p => ({
    id: p.id, name: p.name, team: p.team, host: p.id === room.hostId, bot: false
  }));
}
function counts(room) {
  let a = 0, b = 0;
  for (const p of room.players.values()) { if (p.team === 'A') a++; else if (p.team === 'B') b++; }
  return { A: a, B: b };
}
function autoTeam(room) {
  const c = counts(room);
  if (c.A < c.B) return 'A';
  if (c.B < c.A) return 'B';
  return Math.random() < 0.5 ? 'A' : 'B';
}
function broadcastLobby(room) {
  const payload = {
    code: room.code, map: room.map, max: room.max,
    hostId: room.hostId, started: room.started, roster: roster(room)
  };
  for (const p of room.players.values()) send(p.ws, 'lobby', payload);
}

wss.on('connection', (ws) => {
  ws.id = Math.random().toString(36).slice(2, 10);
  ws.room = null;
  ws.pickTimer = null;

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    const { t, d } = m || {};
    if (t === 'create') return onCreate(ws, d);
    if (t === 'join')   return onJoin(ws, d);
    if (t === 'config') return onConfig(ws, d);   // 방장: 맵·최대인원
    if (t === 'team')   return onTeam(ws, d);      // 팀 선택(A/B/random)
    if (t === 'start')  return onStart(ws, d);     // 방장: 경기 시작
    if (t === 'state')  return onState(ws, d);     // 인게임 상태(본인/봇)
    if (t === 'event')  return onEvent(ws, d);     // 발사·피격 등 즉시 이벤트
  });

  ws.on('close', () => onLeave(ws));
});

function onCreate(ws, d) {
  const code = roomCode();
  const room = {
    code, hostId: ws.id, map: (d && d.map) || MAPS[0],
    max: Math.min(Math.max((d && d.max) || 10, 2), 30),
    started: false, players: new Map(), tick: null
  };
  rooms.set(code, room);
  joinRoom(ws, room, (d && d.name) || '방장');
  send(ws, 'created', { code });
}
function onJoin(ws, d) {
  const room = rooms.get((d && d.code || '').toUpperCase());
  if (!room) return send(ws, 'error', { msg: '방을 찾을 수 없어요' });
  if (room.started) return send(ws, 'error', { msg: '이미 시작된 방이에요' });
  if (room.players.size >= room.max) return send(ws, 'error', { msg: '방이 가득 찼어요' });
  joinRoom(ws, room, (d && d.name) || '플레이어');
}
function joinRoom(ws, room, name) {
  const p = { id: ws.id, name: String(name).slice(0, 16), team: null, ws };
  room.players.set(ws.id, p);
  ws.room = room;
  // 10초 내 팀 미선택 → 랜덤 자동배정
  ws.pickTimer = setTimeout(() => {
    if (p.team == null) { p.team = autoTeam(room); broadcastLobby(room); }
  }, PICK_TIMEOUT_MS);
  broadcastLobby(room);
}
function onConfig(ws, d) {
  const room = ws.room; if (!room || room.hostId !== ws.id || room.started) return;
  if (d && d.map && MAPS.includes(d.map)) room.map = d.map;
  if (d && d.max) room.max = Math.min(Math.max(d.max, 2), 30);
  broadcastLobby(room);
}
function onTeam(ws, d) {
  const room = ws.room; if (!room || room.started) return;
  const p = room.players.get(ws.id); if (!p) return;
  let team = d && d.team;
  if (team === 'random' || (team !== 'A' && team !== 'B')) team = autoTeam(room);
  p.team = team;
  if (ws.pickTimer) { clearTimeout(ws.pickTimer); ws.pickTimer = null; }
  broadcastLobby(room);
}
function onStart(ws) {
  const room = ws.room; if (!room || room.hostId !== ws.id || room.started) return;
  // 남은 미선택자 랜덤 배정
  for (const p of room.players.values()) if (p.team == null) p.team = autoTeam(room);
  // 빈자리 봇 충원 (양팀 밸런스 맞춰 max까지)
  const bots = [];
  let need = room.max - room.players.size;
  while (need-- > 0) {
    const c = counts(room);
    const team = c.A <= c.B ? 'A' : 'B';
    const id = 'bot_' + Math.random().toString(36).slice(2, 8);
    bots.push({ id, team });
    // 봇은 방장이 소유(돌림). 카운트만 맞추려 임시 반영.
    room.players.set(id, { id, name: 'BOT', team, ws: null, bot: true });
  }
  room.started = true;
  const full = roster(room).map(r => ({ ...r })); // 사람
  const roleList = [...room.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, bot: !!p.bot, host: p.id === room.hostId }));
  // 방장에게: 네가 돌릴 봇 목록
  send(room.players.get(room.hostId).ws, 'bots', { bots });
  for (const p of room.players.values()) if (p.ws) send(p.ws, 'start', { map: room.map, you: p.id, roster: roleList });
  startTick(room);
}
function startTick(room) {
  if (room.tick) return;
  room.tick = setInterval(() => {
    // 모아둔 상태를 한 번에 전송 (묶어 보내기)
    const states = room._states || {};
    room._states = {};
    if (Object.keys(states).length) {
      const msg = JSON.stringify({ t: 'states', d: states });
      for (const p of room.players.values()) if (p.ws && p.ws.readyState === 1) p.ws.send(msg);
    }
  }, TICK_MS);
}
function onState(ws, d) {
  const room = ws.room; if (!room || !room.started) return;
  // d: { [entityId]: {x,y,z,ry,anim,...} }  (본인 + 방장이면 봇들)
  room._states = room._states || {};
  if (d && typeof d === 'object') Object.assign(room._states, d);
}
function onEvent(ws, d) {
  const room = ws.room; if (!room || !room.started) return;
  // 발사·피격 등은 즉시 중계(지연 민감)
  const msg = JSON.stringify({ t: 'event', d });
  for (const p of room.players.values()) if (p.ws && p.ws !== ws && p.ws.readyState === 1) p.ws.send(msg);
}
function onLeave(ws) {
  if (ws.pickTimer) clearTimeout(ws.pickTimer);
  const room = ws.room; if (!room) return;
  room.players.delete(ws.id);
  // 방장이 나가면 다음 사람에게 위임, 아무도 없으면 방 제거
  if (ws.id === room.hostId) {
    const next = [...room.players.values()].find(p => p.ws);
    if (next) { room.hostId = next.id; }
  }
  const humans = [...room.players.values()].filter(p => p.ws);
  if (humans.length === 0) {
    if (room.tick) clearInterval(room.tick);
    rooms.delete(room.code);
    return;
  }
  // 퇴장 알림
  for (const p of room.players.values()) if (p.ws) send(p.ws, 'left', { id: ws.id, hostId: room.hostId });
  broadcastLobby(room);
}

server.listen(PORT, () => console.log('Norae Paintball server on :' + PORT));
