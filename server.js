// 아르덴 온라인 서버 (Node.js + Express + Socket.IO)
// 실행: npm start  ->  http://localhost:3000
// 게임 규칙(비용, 생산량, 기술)은 shared/rules.js 에 있어요.

import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { readFileSync, writeFileSync, existsSync, mkdirSync, renameSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as R from './shared/rules.js';
import * as L from './shared/lands.js';
import * as WR from './shared/war.js';
import { createChronicle } from './game/chronicle.js';
import { createWonders } from './game/wonders.js';
import { createAchievements } from './game/achievements.js';
import { createWar } from './game/war.js';
import { createChat } from './game/chat.js';
import { createAccounts } from './game/accounts.js';
import { createAdmin } from './game/admin.js';
import { createNotices } from './game/notices.js';
import { WONDER } from './shared/wonders.js';

const ROOT = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const DATA_DIR = process.env.DATA_DIR || join(ROOT, 'data');
const STATE_FILE = join(DATA_DIR, 'state.json');
// 계정 (회원가입·로그인): data/accounts.json 에 따로 저장해요
const accounts = createAccounts(join(DATA_DIR, 'accounts.json'), {
  newToken: () => randomBytes(16).toString('hex'),
  signupPerHour: Number(process.env.SIGNUP_PER_HOUR) || 20, // 한 인터넷 주소에서 1시간에 만들 수 있는 계정 수
});
const chronicle = createChronicle(join(DATA_DIR, 'chronicle.json'));
// 관리자 비밀번호 (채팅 청소 /clear, 공지 쓰기·지우기): 서버를 켤 때 ADMIN_PASSWORD 로 바꿀 수 있어요
const admin = createAdmin(process.env.ADMIN_PASSWORD || '5959');
// 공지사항: data/notices.json 에 따로 저장해요 (업데이트 소식은 game/notices.js 의 SEED)
const notices = createNotices(join(DATA_DIR, 'notices.json'));

const world = JSON.parse(readFileSync(join(ROOT, 'shared', 'world.json'), 'utf8'));
const COUNTRY_COUNT = world.countries.length;
const WORLD_KEY = `${world.seed}:${COUNTRY_COUNT}`;
// 대륙을 뒤에 더한 지도는 예전 지도의 나라를 그대로 가지고 있어서, 예전 기록을 그대로 이어서 불러와요
const OLD_WORLD_KEYS = new Set(Array.isArray(world.extends) ? world.extends : []);

const TICK_MS = Number(process.env.TICK_MS) || 60_000; // 자원이 쌓이는 주기 (기본 1분, 생산 가속으로 나라마다 짧아져요)
const WAR_MS = Number(process.env.WAR_MS) || 120_000;  // 전투 턴 (기본 2분): 전투, 사기·보급 회복
const REQUEST_MS = 5 * 60_000;                          // 초대·무역 제안은 5분 동안 유효
// 국기: 가로 32칸 x 세로 20칸, 칸마다 색 번호(0~f) 한 글자 (public/app.js 의 FLAG_* 와 같아야 해요)
const FLAG_W = 32, FLAG_H = 20;
const FLAG_RE = new RegExp(`^[0-9a-f]{${FLAG_W * FLAG_H}}$`);

// 플레이어가 고를 수 있는 나라 색 (public/app.js 의 목록과 같아야 합니다)
export const COLORS = ['#ef4444', '#f97316', '#facc15', '#84cc16', '#14b8a6', '#38bdf8', '#6366f1', '#a855f7', '#ec4899', '#f5f5f4'];

// ======================================================================
// 상태
// players: 비밀 토큰 -> {
//   pid: 공개 아이디, nickname, color, flag,
//   country: 수도가 있는 땅 번호(군주일 때) 또는 null, countryName: 지은 나라 이름,
//   lands: 수도 말고 더 가진 땅(영지) 번호 목록 (영토 확장·전쟁으로 얻어요),
//   nation: 나라 살림 { stage, buildings, techs, res, starving, founded } (군주만),
//   citizenOf: 내가 주민인 나라의 군주 토큰 또는 null
// }
// 비밀 토큰은 서버와 그 플레이어 브라우저만 알아요. 다른 사람에게는 pid만 보내요.
// ======================================================================
const players = new Map();
const owners = new Map();   // 땅 번호 -> 군주 토큰 (수도와 영지 모두)
const sockets = new Map();  // 토큰 -> 접속 중인 소켓들
let routes = [];            // 무역 협정 [군주 토큰 A, 군주 토큰 B, 맺은 시각]
const requests = new Map(); // 초대·무역 제안 id -> { id, type: 'invite'|'trade', from, to, at }


const isOnline = (t) => (sockets.get(t)?.size || 0) > 0;
const P = (t) => players.get(t);
const tokenOfPid = (pid) => { for (const [t, p] of players) if (p.pid === pid) return t; return null; };
const isRuler = (t) => !!P(t) && P(t).country !== null && !!P(t).nation;
// 이 플레이어가 속한 나라의 군주 토큰 (군주면 자기 자신, 주민이면 군주, 아니면 null)
function rulerOf(t) {
  const p = P(t);
  if (!p) return null;
  if (isRuler(t)) return t;
  if (p.citizenOf && isRuler(p.citizenOf)) return p.citizenOf;
  return null;
}
const citizensOf = (rt) => [...players].filter(([, p]) => p.citizenOf === rt).map(([t]) => t);
const membersOf = (rt) => [rt, ...citizensOf(rt)];
const nationName = (rt) => P(rt).countryName || world.countries[P(rt).country].name;
const contOf = (rt) => world.countries[P(rt).country].c;
// 나라가 가진 모든 땅: [수도, ...영지]
const fiefsOf = (rt) => P(rt).lands || (P(rt).lands = []);
const landsOf = (rt) => [P(rt).country, ...fiefsOf(rt)];
const landInfo = (rt) => ({ n: P(rt).nation, lands: landsOf(rt), coastal: coastalOf(rt) });
const coastalOf = (rt) => !!world.countries[P(rt).country].coastal;
const routesOf = (rt) => routes.filter((r) => r[0] === rt || r[1] === rt).map((r) => (r[0] === rt ? r[1] : r[0]));

function ctxOf(rt) {
  const cont = contOf(rt);
  return {
    bonus: world.continents[cont].bonus || {},
    coastal: coastalOf(rt),
    citizens: citizensOf(rt).length,
    routes: routesOf(rt).map((o) => ({ sea: contOf(o) !== cont, partner: P(o).pid })),
    fief: L.fiefTotals(fiefsOf(rt).filter((cid) => !war.isHeld(cid)).map((cid) => world.countries[cid].c)), // 임시 점령된 영지는 생산하지 않아요
  };
}
const statsOf = (rt) => R.nationStats(P(rt).nation, ctxOf(rt));

// speed: 생산 가속 레벨, nextAt: 다음 생산 시각, peak: 종합 국력 최고 기록, workers/jobs: 일꾼과 맡은 일
function newNation() {
  return { stage: 0, buildings: {}, techs: [], res: { ...R.START_RES }, starving: false, founded: Date.now(), totals: { trade: 0 },
    speed: 0, nextAt: Date.now() + TICK_MS, peak: 0, workers: 0, jobs: { gold: 0, wood: 0, food: 0, ore: 0 } };
}

// ---------------- 한국어 조사 ----------------
// josa('솔레아', '을', '를') -> '솔레아를',  josa('민수 제국', '으로', '로') -> '민수 제국으로'
function josa(word, withFinal, withoutFinal) {
  const ch = word.charCodeAt(word.length - 1);
  if (ch < 0xac00 || ch > 0xd7a3) return `${word}${withFinal === '으로' ? '(으)로' : `${withFinal}(${withoutFinal})`}`;
  const fin = (ch - 0xac00) % 28;
  if (withFinal === '으로') return word + (fin === 0 || fin === 8 ? '로' : '으로');
  return word + (fin ? withFinal : withoutFinal);
}

// ======================================================================
// 저장과 불러오기
// ======================================================================
// 예전 버전(개인 자원)에서 쓰던 자원 이름 -> 새 자원
const OLD_RES = { '금화': 'gold', '황금': 'gold', '진주': 'gold', '곡물': 'food', '목재': 'wood', '철광석': 'ore', '얼음 수정': 'ore', '마나석': 'rp' };

function cleanNation(n, oldRes) {
  const out = newNation();
  if (n && typeof n === 'object') {
    if (Number.isInteger(n.stage) && n.stage >= 0 && n.stage < R.STAGES.length) out.stage = n.stage;
    for (const b of R.BUILDINGS) {
      const lv = n.buildings && n.buildings[b.id];
      if (Number.isInteger(lv) && lv > 0) out.buildings[b.id] = Math.min(lv, 30);
    }
    if (Array.isArray(n.techs)) out.techs = [...new Set(n.techs.filter((id) => R.TECH[id]))];
    if (n.res && typeof n.res === 'object') {
      for (const k of R.ALL_RES) out.res[k] = Number.isFinite(n.res[k]) && n.res[k] >= 0 ? n.res[k] : 0;
    }
    out.starving = !!n.starving;
    if (n.totals && typeof n.totals === 'object') for (const [k, v] of Object.entries(n.totals)) if (Number.isFinite(v) && v >= 0) out.totals[k] = v;
    if (Number.isFinite(n.founded)) out.founded = n.founded;
    if (Number.isInteger(n.speed) && n.speed >= 0) out.speed = Math.min(n.speed, R.SPEED.length - 1);
    if (Number.isFinite(n.nextAt)) out.nextAt = n.nextAt;
    else out.nextAt = NaN; // 불러온 뒤에 정해요 (예전 저장 파일)
    if (Number.isFinite(n.peak) && n.peak >= 0) out.peak = n.peak;
    if (Number.isInteger(n.workers) && n.workers >= 0) out.workers = Math.min(n.workers, 500);
    out.jobs = R.jobsOf(n);
    R.trimJobs(out);
    if (typeof n.desc === 'string') { const d = R.cleanDesc(n.desc); if (d.text) out.desc = d.text; } // 나라 소개
  }
  if (oldRes && typeof oldRes === 'object') {
    for (const [k, v] of Object.entries(oldRes)) if (OLD_RES[k] && Number.isFinite(v) && v > 0) out.res[OLD_RES[k]] += Math.floor(v);
  }
  return out;
}

function load() {
  if (!existsSync(STATE_FILE)) return;
  const lands = new Map(); // 토큰 -> 저장된 영지 목록 (수도를 모두 정한 뒤에 받아요)
  let grown = 0;           // 예전 지도의 땅 수 (새 대륙이 생겼을 때만)
  try {
    const saved = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    if (saved.worldKey !== WORLD_KEY && !OLD_WORLD_KEYS.has(saved.worldKey)) {
      console.log('지도가 바뀌어서 예전 나라 기록은 불러오지 않습니다.');
      return;
    }
    if (saved.worldKey !== WORLD_KEY) grown = Number(String(saved.worldKey).split(':')[1]) || 0; // 새 대륙이 생겼어요
    for (const [token, p] of Object.entries(saved.players || {})) {
      if (!TOKEN_RE.test(token)) continue;
      const country = Number.isInteger(p.country) && p.country >= 0 && p.country < COUNTRY_COUNT && !owners.has(p.country) ? p.country : null;
      players.set(token, {
        pid: p.pid, nickname: p.nickname, color: p.color,
        flag: typeof p.flag === 'string' && FLAG_RE.test(p.flag) ? p.flag : null,
        country,
        countryName: country !== null && typeof p.countryName === 'string' ? p.countryName : null,
        nation: country !== null ? cleanNation(p.nation, p.nation ? null : p.res) : null,
        citizenOf: typeof p.citizenOf === 'string' ? p.citizenOf : null,
        lands: [],
      });
      if (country !== null) owners.set(country, token);
      lands.set(token, p.lands);
    }
    // 영지: 수도를 먼저 모두 정한 다음, 겹치지 않는 땅만 받아요
    for (const [t, list] of lands) {
      if (!isRuler(t) || !Array.isArray(list)) continue;
      for (const cid of list) {
        if (!Number.isInteger(cid) || cid < 0 || cid >= COUNTRY_COUNT || owners.has(cid)) continue;
        P(t).lands.push(cid);
        owners.set(cid, t);
      }
    }
    // 주인이 사라진 주민 정리
    for (const p of players.values()) if (p.citizenOf && !isRuler(p.citizenOf)) p.citizenOf = null;
    // 아무것도 없는 손님 정리
    for (const [t, p] of [...players]) if (p.country === null && !p.citizenOf && !p.flag && !accounts.hasToken(t)) players.delete(t); // 계정이 있으면 닉네임을 남겨요
    routes = (saved.routes || []).filter((r) => Array.isArray(r) && isRuler(r[0]) && isRuler(r[1]) && r[0] !== r[1]);
    // 나라마다 다음 생산 시각 (예전 저장 파일은 모두가 함께 쓰던 nextTickAt 을 이어받아요)
    const now = Date.now();
    for (const [t, p] of players) {
      if (!isRuler(t)) continue;
      const n = p.nation, cycle = R.cycleMs(n, TICK_MS);
      if (!Number.isFinite(n.nextAt)) n.nextAt = typeof saved.nextTickAt === 'number' ? saved.nextTickAt : now + cycle;
      if (n.nextAt < now) n.nextAt = now + 1000;
      if (n.nextAt > now + cycle) n.nextAt = now + cycle;
    }
    for (const st of stores) { try { st.load(saved[st.key]); } catch (e) { console.error(`${st.key} 기록을 읽지 못했어요:`, e.message); } }
    console.log(`저장된 기록을 불러왔습니다: 나라 ${owners.size}개, 무역로 ${routes.length}개`);
  } catch (e) {
    console.error('state.json 을 읽지 못했습니다. 새로 시작합니다.', e.message);
    grown = 0;
  }
  // 예전 지도에 없던 대륙이 생겼으면 연대기에 남기고, 새 지도 열쇠로 저장해요 (한 번만)
  if (grown) {
    const fresh = world.continents.filter((k) => world.countries.some((c) => c.c === k.id && c.id >= grown));
    for (const k of fresh) {
      const n = world.countries.filter((c) => c.c === k.id).length;
      chronicle.add('world', `새 대륙 ${josa(k.name, '이', '가')} 바다 위로 떠올랐어요! ${k.provinces ? `${k.provinces.length}개 지방, ` : ''}${n}개 지역이 주인을 기다려요`, []);
      console.log(`새 대륙이 생겼어요: ${k.name} (땅 ${n}곳). 예전 나라 기록은 그대로 이어서 불러왔어요.`);
    }
    save();
  }
}

let saveTimer = null;
// 다른 모듈(불가사의, 업적 등)도 자기 데이터를 state.json 에 함께 저장할 수 있어요: { key, dump(), load(data) }
const stores = [];
function writeNow() {
  try {
    mkdirSync(DATA_DIR, { recursive: true });
    const out = { version: 4, worldKey: WORLD_KEY, savedAt: new Date().toISOString(), players: Object.fromEntries(players), routes };
    for (const st of stores) out[st.key] = st.dump();
    writeFileSync(STATE_FILE + '.tmp', JSON.stringify(out));
    renameSync(STATE_FILE + '.tmp', STATE_FILE);
  } catch (e) {
    console.error('저장 실패:', e.message);
  }
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(writeNow, 300);
}

// ======================================================================
// 모두에게 보내는 상태
// ======================================================================
function publicState() {
  const list = [];
  const nations = {};
  for (const [t, p] of players) {
    const rt = rulerOf(t);
    const role = isRuler(t) ? 'ruler' : rt ? 'citizen' : null;
    if (!isOnline(t) && !role) continue;
    list.push({
      pid: p.pid, nickname: p.nickname, color: p.color, flag: p.flag, online: isOnline(t),
      role, nation: rt ? P(rt).pid : null,
      country: p.country, countryName: p.countryName,
    });
    if (role === 'ruler') {
      const n = p.nation;
      const res = {};
      for (const k of R.ALL_RES) res[k] = Math.floor(n.res[k] || 0);
      nations[p.pid] = {
        country: p.country, lands: fiefsOf(t), name: nationName(t), stage: n.stage, buildings: n.buildings, techs: n.techs,
        res, starving: n.starving, founded: n.founded, totals: n.totals,
        citizens: citizensOf(t).map((c) => P(c).pid),
        routes: routesOf(t).map((o) => P(o).pid),
        speed: n.speed || 0, nextAt: n.nextAt, peak: n.peak || 0, workers: n.workers || 0, jobs: R.jobsOf(n),
        desc: n.desc || '',
      };
    }
  }
  const own = {};
  for (const [cid, t] of owners) own[cid] = P(t).pid;
  return { players: list, nations, owners: own, wonders: wonders.publicView(), achievements: achievements.publicView(), war: war.publicView(), online: list.filter((p) => p.online).length, tickMs: TICK_MS, now: Date.now() };
}

function meOf(t) {
  const p = P(t);
  if (!p) return null;
  const rt = rulerOf(t);
  return { pid: p.pid, nickname: p.nickname, color: p.color, flag: p.flag, country: p.country, countryName: p.countryName,
    role: isRuler(t) ? 'ruler' : rt ? 'citizen' : null, nation: rt ? P(rt).pid : null };
}

// ======================================================================
// 자원 생산: 나라마다 자기 주기(기본 TICK_MS, 생산 가속으로 짧아져요)가 돌아오면 생산해요
// ======================================================================
const publicRes = (n) => { const r = {}; for (const k of R.ALL_RES) r[k] = Math.floor(n.res[k] || 0); return r; };
// 일꾼이 늘지 않는 때 (전쟁 중 등): 다른 모듈이 채워 넣어요
const workerPauses = []; // (pid) => 이유 문자열 또는 ''
// 포기하거나 수도를 옮길 수 없는 땅 (전쟁으로 점령 중인 땅 등): 다른 모듈이 채워 넣어요
const landLocks = []; // (땅 번호) => 이유 문자열 또는 ''

function produce(t, now) {
  const p = P(t), n = p.nation;
  const s = statsOf(t);
  for (const k of R.ALL_RES) n.res[k] = (n.res[k] || 0) + s.net[k];
  n.totals.trade = (n.totals.trade || 0) + s.routeGold; // 누적 무역 실적
  const wasStarving = n.starving;
  n.starving = n.res.food < 0;
  if (n.res.food < 0) n.res.food = 0;
  if (n.res.gold < 0) n.res.gold = 0;

  // 종합 국력이 최고 기록을 넘으면 기록하고, 그만큼 일꾼이 늘어요
  if (s.score > (n.peak || 0)) n.peak = s.score;
  let grown = 0;
  if (!workerPauses.some((f) => f(p.pid))) {
    grown = R.workerGrowth(n);
    if (grown) { n.workers = (n.workers || 0) + grown; R.autoAssign(n, grown); }
  }

  const cycle = R.cycleMs(n, TICK_MS);
  n.nextAt = n.nextAt + cycle <= now ? now + cycle : n.nextAt + cycle;
  for (const m of membersOf(t)) emitTo(m, 'tick', { net: s.net, res: publicRes(n), nextAt: n.nextAt, cycle, grown, workers: n.workers || 0 });
  if (grown) notifyNation(t, `국력이 커져서 일꾼 ${grown}명이 새로 왔어요! 지금 일꾼 ${n.workers}명 (나라 관리 › 자원 및 경제에서 일을 맡길 수 있어요)`, 'good');
  if (n.starving && !wasStarving) {
    notifyNation(t, `${nationName(t)}에 식량이 떨어졌어요! 농장을 늘리거나 시장에서 식량을 사 주세요.`, 'bad');
    chronicle.add('famine', `${nationName(t)}에 기근이 들었어요`, [p.pid]);
  }
}

// 짧은 간격으로 살펴보고 생산할 때가 된 나라만 생산해요
const PROD_STEP = Math.max(50, Math.min(1000, Math.round(TICK_MS / 30)));
function productionLoop() {
  const now = Date.now();
  let any = false;
  for (const [t, p] of players) {
    if (!isRuler(t) || !(p.nation.nextAt <= now)) continue;
    produce(t, now);
    any = true;
  }
  if (any) {
    achievements.checkAll();
    save();
    broadcastLazy();
  }
}

// ======================================================================
// 검사 도우미
// ======================================================================
const TOKEN_RE = /^[A-Za-z0-9-]{16,64}$/;
const NICK_RE = /^[\p{L}\p{N}_. -]{2,12}$/u;

function cleanNick(raw) {
  if (typeof raw !== 'string') return { error: '닉네임을 입력해 주세요.' };
  const nick = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if ([...nick].length < 2) return { error: '닉네임은 2글자 이상이어야 해요.' };
  if ([...nick].length > 12) return { error: '닉네임은 12글자까지 쓸 수 있어요.' };
  if (!NICK_RE.test(nick)) return { error: '한글, 영어, 숫자, 공백, _ . - 만 쓸 수 있어요.' };
  return { nick };
}

function nickTaken(nick, exceptToken) {
  const key = nick.toLowerCase();
  for (const [t, p] of players) {
    if (t === exceptToken) continue;
    const active = isOnline(t) || p.country !== null || !!p.citizenOf || accounts.hasToken(t);
    if (active && p.nickname.toLowerCase() === key) return true;
  }
  return false;
}

function pickColor(wanted) {
  if (COLORS.includes(wanted)) return wanted;
  const used = new Map(COLORS.map((c) => [c, 0]));
  for (const p of players.values()) if (used.has(p.color)) used.set(p.color, used.get(p.color) + 1);
  return [...used.entries()].sort((a, b) => a[1] - b[1])[0][0];
}

function newPid() {
  let pid;
  do pid = randomBytes(4).toString('hex'); while ([...players.values()].some((p) => p.pid === pid));
  return pid;
}

// ======================================================================
// 나라 만들기·없애기·무역로
// ======================================================================
function leaveNation(t, why) {
  const p = P(t);
  const rt = p.citizenOf;
  p.citizenOf = null;
  if (rt && isRuler(rt)) {
    const msg = why === 'kick' ? `${p.nickname}님이 ${nationName(rt)}에서 추방되었어요` : `${p.nickname}님이 ${josa(nationName(rt), '을', '를')} 떠났어요`;
    news(msg);
  }
}

// 나라를 없애요: 땅은 빈 땅이 되고 주민은 무소속이 되고 무역로는 끊겨요
function dissolve(rt) {
  const p = P(rt);
  wonders.nationGone(p.pid);
  const spoils = war.nationGone(p.pid); // [[땅, 받을 나라]]: 전쟁에서 임시 점령당한 땅
  chat.nationGone(p.pid);
  for (const c of citizensOf(rt)) {
    P(c).citizenOf = null;
    notify(c, `${josa(nationName(rt), '이', '가')} 사라져서 무소속이 되었어요.`, 'bad');
  }
  for (const o of routesOf(rt)) notifyNation(o, `${josa(nationName(rt), '이', '가')} 사라져서 무역로가 끊겼어요.`, 'bad');
  routes = routes.filter((r) => r[0] !== rt && r[1] !== rt);
  for (const [id, r] of requests) if (r.from === rt || (r.type !== 'invite' && r.to === rt)) requests.delete(id);
  owners.delete(p.country);
  for (const cid of fiefsOf(rt)) owners.delete(cid);
  p.lands = [];
  p.country = null;
  p.countryName = null;
  p.nation = null;
  // 임시 점령당했던 땅은 점령한 나라가 가져가요
  for (const [cid, toPid] of spoils) {
    const to = tokenOfPid(toPid);
    if (!to || !isRuler(to) || owners.has(cid)) continue;
    owners.set(cid, to);
    fiefsOf(to).push(cid);
    record('land_change', `${josa(world.countries[cid].name, '이', '가')} ${josa(nationName(to), '의', '의')} 땅이 되었어요 (점령하고 있던 땅)`, [toPid], 'war');
  }
  refreshFx();
}

// ---------------- 전쟁이 쓰는 도우미 ----------------
// 땅 주인 바꾸기 (평화 협정): 수도를 잃으면 가장 넓은 영지가 새 수도, 마지막 땅을 잃으면 나라가 멸망해요
function transferLand(cid, toPid) {
  const to = tokenOfPid(toPid);
  if (!to || !isRuler(to)) return false;
  const from = owners.get(cid);
  if (from === to) return false;
  if (from) {
    const p = P(from);
    if (p.country === cid) {
      const rest = fiefsOf(from).filter((x) => x !== cid);
      if (!rest.length) {
        const name = nationName(from);
        const got = {};
        for (const k of R.ALL_RES) { got[k] = Math.floor((p.nation.res[k] || 0) * WR.WAR.spoils); P(to).nation.res[k] = (P(to).nation.res[k] || 0) + got[k]; }
        const fallen = p.pid;
        dissolve(from);
        record('fall', `${josa(name, '이', '가')} 마지막 땅을 잃고 멸망했어요. ${josa(nationName(to), '이', '가')} 남은 자원의 절반을 가져갔어요`, [fallen, toPid], 'bad');
      } else {
        const next = rest.slice().sort((a, b) => world.countries[b].area - world.countries[a].area)[0];
        const oldName = nationName(from);
        p.lands = rest.filter((x) => x !== next);
        p.country = next;
        owners.delete(cid);
        checkRoutes();
        record('move', `${josa(oldName, '이', '가')} 수도를 잃고 ${josa(world.countries[next].name, '으로', '로')} 수도를 옮겼어요`, [p.pid], 'bad');
      }
    } else {
      p.lands = fiefsOf(from).filter((x) => x !== cid);
      owners.delete(cid);
    }
  }
  owners.set(cid, to);
  fiefsOf(to).push(cid);
  return true;
}
// 두 나라의 무역로를 끊어요 (전쟁이 나면)
function cutTrade(aPid, bPid) {
  const a = tokenOfPid(aPid), b = tokenOfPid(bPid);
  const before = routes.length;
  routes = routes.filter((r) => !((r[0] === a && r[1] === b) || (r[0] === b && r[1] === a)));
  return before - routes.length;
}
// 전쟁으로 일꾼(인구)이 줄어요
function loseWorkers(pid, count) {
  const t = tokenOfPid(pid);
  if (!t || !isRuler(t)) return;
  const n = P(t).nation;
  n.workers = Math.max(0, (n.workers || 0) - count);
  R.trimJobs(n);
}

function routeValid(a, b) {
  if (!isRuler(a) || !isRuler(b)) return false;
  if (contOf(a) === contOf(b)) return true;
  const A = P(a).nation, B = P(b).nation;
  const sea = R.techFx(A.techs).sea || R.techFx(B.techs).sea;
  return !!sea && R.levelOf(A, 'port') > 0 && R.levelOf(B, 'port') > 0 && coastalOf(a) && coastalOf(b);
}
function checkRoutes() {
  const keep = [];
  for (const r of routes) {
    if (routeValid(r[0], r[1])) keep.push(r);
    else if (isRuler(r[0]) && isRuler(r[1])) {
      const text = `${josa(nationName(r[0]), '과', '와')} ${nationName(r[1])}의 무역로가 끊겼어요 (항구나 항해술 조건이 맞지 않아요).`;
      notifyNation(r[0], text, 'bad');
      chronicle.add('trade_off', `${josa(nationName(r[0]), '과', '와')} ${nationName(r[1])}의 무역로가 끊겼어요`, [P(r[0]).pid, P(r[1]).pid]);
      notifyNation(r[1], text, 'bad');
    }
  }
  routes = keep;
}

function tradeInfo(rt) {
  return { n: P(rt).nation, cont: contOf(rt), coastal: coastalOf(rt), routes: routesOf(rt).length };
}

// ======================================================================
// 초대와 무역 제안
// ======================================================================
function cleanRequests() {
  const now = Date.now();
  const touched = new Set();
  for (const [id, r] of requests) {
    if (now - r.at > REQUEST_MS || !P(r.from) || !P(r.to)) {
      requests.delete(id);
      touched.add(r.from); touched.add(r.to);
    }
  }
  for (const t of touched) sendRequests(t);
}

function sendRequests(t) {
  if (!P(t)) return;
  const pub = (r) => {
    const from = P(r.from), to = P(r.to);
    const rt = rulerOf(r.from);
    return {
      id: r.id, type: r.type, at: r.at, expiresAt: r.at + REQUEST_MS,
      from: from.pid, fromNick: from.nickname, to: to.pid, toNick: to.nickname,
      nation: rt ? P(rt).pid : null, nationName: rt ? nationName(rt) : '',
      war: r.war || null, warName: r.war && war.warById(r.war) ? war.warById(r.war).name : '',
    };
  };
  const incoming = [...requests.values()].filter((r) => r.to === t).map(pub);
  const outgoing = [...requests.values()].filter((r) => r.from === t).map(pub);
  emitTo(t, 'requests', { incoming, outgoing, now: Date.now() });
}

function addRequest(type, from, to, extra = {}) {
  for (const r of requests.values()) if (r.type === type && r.from === from && r.to === to && r.war === extra.war) return { error: '이미 보낸 요청이 기다리는 중이에요.' };
  const id = randomBytes(6).toString('hex');
  requests.set(id, { id, type, from, to, at: Date.now(), ...extra });
  sendRequests(from);
  sendRequests(to);
  return { id };
}

// ======================================================================
// 서버
// ======================================================================
const app = express();
app.disable('x-powered-by');
app.use(express.static(join(ROOT, 'public')));
app.use('/shared', express.static(join(ROOT, 'shared')));
app.use('/vendor/three/build', express.static(join(ROOT, 'node_modules', 'three', 'build')));
app.use('/vendor/three/addons', express.static(join(ROOT, 'node_modules', 'three', 'examples', 'jsm')));
app.get('/healthz', (_req, res) => res.send('ok'));

const http = createServer(app);
const io = new Server(http, { maxHttpBufferSize: 2e4 });

function emitTo(t, ev, data) { for (const s of sockets.get(t) || []) s.emit(ev, data); }
// 여러 일이 한꺼번에 일어나도 상태는 잠깐 모았다가 한 번만 보내요 (접속자가 많아도 가볍게)
// 생산은 나라마다 시각이 달라서 자주 일어나요. 생산 때문에 바뀐 상태는 조금 더 모았다가 보내요(broadcastLazy).
// (내 나라 자원은 'tick' 알림에 바로 실려 가요)
let broadcastTimer = null, broadcastAt = 0, lastBroadcast = 0;
const LAZY_GAP = Math.min(2000, Math.max(100, Math.round(TICK_MS / 30)));
function broadcastIn(delay) {
  const at = Date.now() + delay;
  if (broadcastTimer && broadcastAt <= at) return;
  clearTimeout(broadcastTimer);
  broadcastAt = at;
  broadcastTimer = setTimeout(() => { broadcastTimer = null; lastBroadcast = Date.now(); io.emit('state', publicState()); }, delay);
}
const broadcast = () => broadcastIn(50);
const broadcastLazy = () => broadcastIn(Math.max(50, lastBroadcast + LAZY_GAP - Date.now()));
// 연대기에 새 사건이 생기면 모두에게 바로 보내요
chronicle.onAdd((ev) => io.emit('chronicle:new', ev));
// 연대기에 남기면서 알림도 띄워요
const record = (type, text, nations, kind = '') => { chronicle.add(type, text, nations); news(text, kind); };

// ---------------- 바깥 효과(불가사의 등)를 나라에 붙이기 ----------------
// 저장 파일에 들어가지 않도록 숨은 속성(fxExtra)으로 붙여요. shared/rules.js 의 nationFx 가 읽어요.
const fxSources = []; // (pid) => { 효과 }
function refreshFx() {
  for (const [t, p] of players) {
    if (!isRuler(t)) continue;
    const fx = {};
    for (const src of fxSources) for (const [k, v] of Object.entries(src(p.pid))) fx[k] = (fx[k] || 0) + v;
    Object.defineProperty(p.nation, 'fxExtra', { value: fx, writable: true, configurable: true, enumerable: false });
  }
}

// ---------------- 세계 불가사의 ----------------
const wonders = createWonders({
  nationOf: (pid) => { const t = tokenOfPid(pid); return t && isRuler(t) ? P(t).nation : null; },
  nameOf: (pid) => { const t = tokenOfPid(pid); return t && isRuler(t) ? nationName(t) : null; },
  josa,
  record,
  notifyNation: (pid, text, kind) => { const t = tokenOfPid(pid); if (t && isRuler(t)) notifyNation(t, text, kind); },
  changed: () => refreshFx(),
});
stores.push({ key: 'wonders', dump: () => wonders.dump(), load: (d) => wonders.load(d) });
fxSources.push((pid) => wonders.fxFor(pid));

// ---------------- 국가 업적 ----------------
const achievements = createAchievements({
  nations: () => [...players].filter(([t]) => isRuler(t)).map(([t, p]) => {
    const owned = wonders.ownedBy(p.pid);
    return { pid: p.pid, name: nationName(t), n: { ...p.nation, routes: routesOf(t), lands: landsOf(t).length, area: L.totalArea(world, landsOf(t)) }, s: statsOf(t), wonders: owned.length, joint: owned.filter((w) => WONDER[w.id].kind === 'joint').length, war: war.statsFor(p.pid), geo: L.geoOf(world, landsOf(t)) };
  }),
  record,
  josa,
});
stores.push({ key: 'achievements', dump: () => achievements.dump(), load: (d) => achievements.load(d) });

// ---------------- 군사·동맹·전쟁 ----------------
const rulerToken = (pid) => { const t = tokenOfPid(pid); return t && isRuler(t) ? t : null; };
const war = createWar({
  world,
  nations: () => [...players].filter(([t]) => isRuler(t)).map(([t, p]) => ({ pid: p.pid, n: p.nation, s: statsOf(t), name: nationName(t) })),
  nationOf: (pid) => { const t = rulerToken(pid); return t ? P(t).nation : null; },
  nameOf: (pid) => { const t = rulerToken(pid); return t ? nationName(t) : null; },
  statsOf: (pid) => statsOf(rulerToken(pid)),
  landsOf: (pid) => landsOf(rulerToken(pid)),
  ownerOf: (cid) => { const t = owners.get(cid); return t ? P(t).pid : null; },
  hasPort: (pid) => { const t = rulerToken(pid); return !!t && coastalOf(t) && R.levelOf(P(t).nation, 'port') > 0; },
  record: (...a) => record(...a),
  chron: (type, text, pids) => chronicle.add(type, text, pids),
  notifyNation: (pid, text, kind) => { const t = rulerToken(pid); if (t) notifyNation(t, text, kind); },
  emitNation: (pid, ev, data) => { const t = rulerToken(pid); if (t) for (const m of membersOf(t)) emitTo(m, ev, data); },
  transferLand: (cid, toPid) => transferLand(cid, toPid),
  cutTrade: (a, b) => cutTrade(a, b),
  loseWorkers: (pid, n) => loseWorkers(pid, n),
  josa,
  turnMs: WAR_MS,
});
workerPauses.push((pid) => (war.atWar(pid) ? '전쟁 중에는 일꾼이 늘지 않아요.' : ''));
landLocks.push((cid) => war.landLock(cid));
stores.push({ key: 'war', dump: () => war.dump(), load: (d) => war.load(d) });
fxSources.push((pid) => war.fxFor(pid));
function warTurn() {
  if (Date.now() < war.nextTurnAt()) return;
  war.turn();
  checkRoutes();
  refreshFx();
  achievements.checkAll();
  save();
  broadcast();
}
// ---------------- 채팅 (전체 / 우리 나라) ----------------
const chat = createChat(join(DATA_DIR, 'chat.json'), {
  senderOf: (t) => {
    const p = P(t);
    if (!p) return null;
    const rt = rulerOf(t);
    return { pid: p.pid, nick: p.nickname, color: p.color, role: isRuler(t) ? 'ruler' : rt ? 'citizen' : null, nation: rt ? P(rt).pid : null, nationName: rt ? nationName(rt) : '' };
  },
});
const news = (text, kind = '') => io.emit('news', { text, kind, at: Date.now() });
const notify = (t, text, kind = '') => emitTo(t, 'news', { text, kind, at: Date.now() });
const notifyNation = (rt, text, kind = 'nation') => { for (const m of membersOf(rt)) notify(m, text, kind); };

io.on('connection', (socket) => {
  let token = null; // 이 소켓에 연결된 플레이어
  let bucket = 15, last = Date.now();

  // 너무 빠른 연타 막기 (초당 약 4번)
  const allow = () => {
    const now = Date.now();
    bucket = Math.min(15, bucket + ((now - last) / 1000) * 4);
    last = now;
    if (bucket < 1) return false;
    bucket -= 1;
    return true;
  };
  const reply = (ack, data) => { if (typeof ack === 'function') ack(data); };
  const SLOW = { error: '조금 천천히 눌러 주세요.' };
  const NEED_NICK = { error: '먼저 닉네임을 정해 주세요.' };

  const attach = (t) => {
    if (token === t) return;
    if (token) detach();
    token = t;
    if (!sockets.has(t)) sockets.set(t, new Set());
    sockets.get(t).add(socket);
    sendRequests(t);
  };
  const detach = () => {
    if (!token) return;
    const set = sockets.get(token);
    if (set) { set.delete(socket); if (!set.size) sockets.delete(token); }
    if (!isOnline(token)) {
      const p = P(token);
      if (p && p.country === null && !p.citizenOf && !p.flag && !accounts.hasToken(token)) {
        for (const [id, r] of requests) if (r.from === token || r.to === token) requests.delete(id);
        players.delete(token); // 아무것도 없는 손님은 정리
      }
    }
    token = null;
  };

  // 군주나 주민만 할 수 있는 일: { rt, n } 또는 { error }
  const myNation = () => {
    if (!token) return NEED_NICK;
    const rt = rulerOf(token);
    if (!rt) return { error: '먼저 나라를 세우거나 다른 나라의 주민이 되어야 해요.' };
    return { rt, n: P(rt).nation };
  };
  // 군주만 할 수 있는 일
  const myRule = () => {
    if (!token) return NEED_NICK;
    if (!isRuler(token)) return { error: '군주만 할 수 있어요.' };
    return { rt: token, n: P(token).nation };
  };
  const done = (ack, extra = {}) => { achievements.checkAll(); save(); reply(ack, { me: meOf(token), ...extra }); broadcast(); };

  // ---------------- 접속과 닉네임 ----------------
  // ---------------- 계정: 로그인해야 닉네임을 정하고 플레이할 수 있어요 ----------------
  let authToken = null;  // 로그인한 계정의 플레이어 열쇠
  let account = null;    // 로그인한 아이디
  let authBusy = false;  // 비밀번호 확인 중 (한 번에 하나만)
  const signedIn = (res) => {
    account = res.id;
    authToken = res.token;
    if (players.has(authToken)) attach(authToken);
  };
  // 예전 버전에서 이 브라우저가 쓰던 플레이어 (회원가입할 때 이어 붙일 수 있어요)
  const legacyOf = (t) => {
    if (typeof t !== 'string' || !TOKEN_RE.test(t) || !players.has(t) || accounts.hasToken(t)) return null;
    const p = P(t);
    const rt = rulerOf(t);
    return { nickname: p.nickname, nation: rt ? nationName(rt) : null };
  };
  const authReply = (ack, res, extra = {}) => {
    reply(ack, { account, session: res.session, me: token ? meOf(token) : null, state: publicState(), ...extra });
    if (token) broadcast();
  };

  // 처음 접속: 저장된 세션으로 자동 로그인
  socket.on('hello', (msg, ack) => {
    const res = account ? null : accounts.resolve(msg && msg.session);
    if (account) return reply(ack, { account, me: token ? meOf(token) : null, state: publicState() }); // 이미 로그인한 연결
    if (res) {
      signedIn(res);
      reply(ack, { account, me: token ? meOf(token) : null, state: publicState() });
      if (token) broadcast();
      return;
    }
    reply(ack, { account: null, me: null, state: publicState(), legacy: legacyOf(msg && msg.legacy) });
  });
  // 회원가입: { id, password, legacy } (legacy: 예전 플레이어 열쇠 - 아직 계정이 없으면 그 기록을 이어 받아요)
  socket.on('auth:signup', async (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    if (account) return reply(ack, { error: '이미 로그인했어요.' });
    if (authBusy) return reply(ack, SLOW);
    authBusy = true;
    const res = await accounts.signup(msg && msg.id, msg && msg.password, {
      ip: socket.handshake.address || '', link: msg && msg.legacy, canLink: (t) => !!legacyOf(t),
    }).finally(() => { authBusy = false; });
    if (res.error) return reply(ack, res);
    if (!socket.connected) return; // 기다리는 동안 접속이 끊겼어요 (다음에 로그인하면 돼요)
    save();
    signedIn(res);
    authReply(ack, res, { linked: res.linked });
  });
  // 로그인: { id, password }
  socket.on('auth:login', async (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    if (account) return reply(ack, { error: '이미 로그인했어요.' });
    if (authBusy) return reply(ack, SLOW);
    authBusy = true;
    const res = await accounts.login(msg && msg.id, msg && msg.password).finally(() => { authBusy = false; });
    if (res.error) return reply(ack, res);
    if (!socket.connected) return;
    signedIn(res);
    authReply(ack, res);
  });
  // 로그아웃: { session } (이 기기의 세션만 끝나요)
  socket.on('auth:logout', (msg, ack) => {
    accounts.logout(msg && msg.session);
    account = null; authToken = null;
    if (token) { detach(); broadcast(); }
    reply(ack, { ok: true });
  });

  // 닉네임 정하기·바꾸기: 로그인한 계정의 플레이어만
  socket.on('join', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    if (!authToken) return reply(ack, { error: '먼저 로그인해 주세요.' });
    const t = authToken;
    const { nick, error } = cleanNick(msg.nickname);
    if (error) return reply(ack, { error });
    if (nickTaken(nick, t)) return reply(ack, { error: `'${nick}' 닉네임은 이미 누가 쓰고 있어요. 다른 닉네임을 골라 주세요.` });

    const existing = P(t);
    const color = pickColor(msg.color);
    if (existing) {
      const old = existing.nickname;
      existing.nickname = nick;
      existing.color = color;
      if (old !== nick && token === t) news(`${old}님이 ${josa(nick, '으로', '로')} 이름을 바꿨어요`);
    } else {
      players.set(t, { pid: newPid(), nickname: nick, color, flag: null, country: null, countryName: null, nation: null, citizenOf: null, lands: [] });
    }
    const wasNew = token !== t;
    attach(t);
    if (wasNew) news(`${nick}님이 들어왔어요`);
    done(ack);
  });

  // ---------------- 나라 세우기·옮기기·포기 ----------------
  socket.on('claim', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    const cid = msg && msg.country;
    if (!Number.isInteger(cid) || cid < 0 || cid >= COUNTRY_COUNT) return reply(ack, { error: '없는 나라예요.' });
    const p = P(token);
    const holder = owners.get(cid);
    if (holder === token) return reply(ack, { me: meOf(token) });
    if (holder) return reply(ack, { error: `이미 ${P(holder).nickname}님의 나라예요.` });
    const c = world.countries[cid];

    if (isRuler(token)) {
      // 천도: 나라 살림(건물·기술·자원·주민)을 모두 가지고 새 땅으로 옮겨요
      if (war.leadingWar(p.pid)) return reply(ack, { error: '전쟁을 치르는 동안에는 수도를 옮길 수 없어요.' });
      const cost = R.moveCost(p.nation);
      if (!R.canAfford(p.nation.res, cost)) return reply(ack, { error: `나라를 옮기려면 금화 ${cost.gold}개가 필요해요.` });
      R.pay(p.nation.res, cost);
      const oldName = nationName(token);
      owners.delete(p.country);
      p.country = cid;
      owners.set(cid, token);
      checkRoutes();
      record('move', `${josa(oldName, '이', '가')} ${world.continents[c.c].name}의 ${josa(c.name, '으로', '로')} 수도를 옮겼어요`, [p.pid]);
      return done(ack);
    }
    if (p.citizenOf) leaveNation(token);
    p.country = cid;
    p.countryName = null;
    p.nation = newNation();
    owners.set(cid, token);
    war.nationNew(p.pid);
    refreshFx();
    record('found', `${p.nickname}님이 ${world.continents[c.c].name}의 ${c.name}에 나라를 세웠어요`, [p.pid], 'good');
    done(ack);
  });

  // ---------------- 영토: 넓히기·포기하기·영지로 수도 옮기기 (군주만) ----------------
  const landId = (msg) => { const cid = msg && msg.country; return Number.isInteger(cid) && cid >= 0 && cid < COUNTRY_COUNT ? cid : null; };
  socket.on('expand', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const cid = landId(msg);
    if (cid === null) return reply(ack, { error: '없는 땅이에요.' });
    const check = L.expandCheck(world, landInfo(token), cid, (x) => owners.get(x) || null);
    if (!check.ok) return reply(ack, { error: check.reason });
    R.pay(r.n.res, check.cost);
    fiefsOf(token).push(cid);
    owners.set(cid, token);
    const c = world.countries[cid];
    const how = check.via === 'overseas' ? ' (먼 바다 건너)' : check.via === 'sea' ? ' (바다 건너)' : '';
    record('expand', `${josa(nationName(token), '이', '가')} ${world.continents[c.c].name}의 ${c.name}까지 영토를 넓혔어요${how}`, [P(token).pid], 'good');
    done(ack, { country: cid });
  });
  socket.on('abandonLand', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const cid = landId(msg);
    if (cid === null || !fiefsOf(token).includes(cid)) return reply(ack, { error: '우리 나라의 영지가 아니에요.' });
    const block = landLocks.map((f) => f(cid)).find(Boolean);
    if (block) return reply(ack, { error: block });
    P(token).lands = fiefsOf(token).filter((x) => x !== cid);
    owners.delete(cid);
    record('land_off', `${josa(nationName(token), '이', '가')} 영지 ${josa(world.countries[cid].name, '을', '를')} 포기했어요`, [P(token).pid]);
    done(ack);
  });
  socket.on('moveCapital', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const cid = landId(msg);
    if (cid === null || !fiefsOf(token).includes(cid)) return reply(ack, { error: '우리 나라의 영지로만 수도를 옮길 수 있어요.' });
    const block = landLocks.map((f) => f(cid) || f(P(token).country)).find(Boolean);
    if (block) return reply(ack, { error: block });
    if (war.leadingWar(P(token).pid)) return reply(ack, { error: '전쟁을 치르는 동안에는 수도를 옮길 수 없어요.' });
    const cost = R.moveCost(r.n);
    if (!R.canAfford(r.n.res, cost)) return reply(ack, { error: `수도를 옮기려면 금화 ${cost.gold}개가 필요해요.` });
    R.pay(r.n.res, cost);
    const p = P(token);
    const oldName = nationName(token);
    p.lands = fiefsOf(token).map((x) => (x === cid ? p.country : x));
    p.country = cid;
    checkRoutes();
    const c = world.countries[cid];
    record('move', `${josa(oldName, '이', '가')} 영지였던 ${world.continents[c.c].name}의 ${josa(c.name, '으로', '로')} 수도를 옮겼어요`, [p.pid]);
    done(ack);
  });

  socket.on('release', (_msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    if (isRuler(token)) {
      const name = nationName(token);
      dissolve(token);
      record('fall', `${josa(name, '이', '가')} 무너졌어요 (${P(token).nickname}님이 나라를 포기)`, [P(token).pid]);
    }
    done(ack);
  });

  socket.on('setName', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const p = P(token);
    const raw = typeof msg?.name === 'string' ? msg.name.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
    const orig = world.countries[p.country].name;
    if (raw === '' || raw === orig) {
      p.countryName = null;
    } else {
      const len = [...raw].length;
      if (len < 2 || len > 12) return reply(ack, { error: '나라 이름은 2~12글자로 지어 주세요.' });
      if (!NICK_RE.test(raw)) return reply(ack, { error: '한글, 영어, 숫자, 공백, _ . - 만 쓸 수 있어요.' });
      const key = raw.toLowerCase();
      const taken = [...players.entries()].some(([t, o]) => t !== token && isRuler(t) && nationName(t).toLowerCase() === key);
      if (taken || world.countries.some((c, i) => i !== p.country && c.name.toLowerCase() === key)) return reply(ack, { error: '이미 있는 나라 이름이에요.' });
      const before = nationName(token);
      p.countryName = raw;
      record('rename', `${before}의 이름이 '${raw}'${josa(raw, '으로', '로').slice(raw.length)} 바뀌었어요`, [p.pid]);
    }
    done(ack);
  });

  // 나라 소개 쓰기 (군주만): { text } - 비우면 소개가 지워져요
  socket.on('setDesc', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = R.cleanDesc(msg && msg.text);
    if (res.error) return reply(ack, res);
    const before = r.n.desc || '';
    if (res.text === before) return reply(ack, { me: meOf(token) });
    if (res.text) r.n.desc = res.text; else delete r.n.desc;
    notifyNation(token, res.text ? `${P(token).nickname}님이 ${nationName(token)}의 소개를 ${before ? '고쳐 썼어요' : '썼어요'}` : `${P(token).nickname}님이 나라 소개를 지웠어요`);
    done(ack);
  });

  socket.on('setFlag', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    if (typeof msg?.flag !== 'string' || !FLAG_RE.test(msg.flag)) return reply(ack, { error: '국기 그림이 올바르지 않아요.' });
    const p = P(token);
    const first = !p.flag;
    p.flag = msg.flag;
    if (isRuler(token)) {
      const name = nationName(token);
      if (first) record('flag', `${name}에 처음으로 국기가 올라갔어요`, [p.pid]);
      else news(`${p.nickname}님이 ${name}의 국기를 새로 그렸어요`);
    }
    done(ack);
  });

  // ---------------- 건설·도시 발전·연구·시장 (군주와 주민 모두) ----------------
  socket.on('build', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const id = msg && msg.id;
    const check = R.buildCheck(r.n, id, ctxOf(r.rt));
    if (!check.ok) return reply(ack, { error: check.reason });
    R.pay(r.n.res, check.cost);
    r.n.buildings[id] = R.levelOf(r.n, id) + 1;
    const lv = r.n.buildings[id];
    notifyNation(r.rt, `${P(token).nickname}님이 ${josa(R.BUILDING[id].name, '을', '를')} ${lv === 1 ? '지었어요' : `${lv}레벨로 올렸어요`}`);
    done(ack);
  });

  socket.on('upgradeCity', (_msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const check = R.cityCheck(r.n, ctxOf(r.rt));
    if (!check.ok) return reply(ack, { error: check.reason || '아직 발전할 수 없어요.' });
    R.pay(r.n.res, check.cost);
    r.n.stage += 1;
    record('stage', `${josa(nationName(r.rt), '이', '가')} ${josa(R.STAGES[r.n.stage].name, '으로', '로')} 발전했어요`, [P(r.rt).pid], 'good');
    done(ack);
  });

  socket.on('research', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const id = msg && msg.id;
    const check = R.techCheck(r.n, id);
    if (!check.ok) return reply(ack, { error: check.reason });
    R.pay(r.n.res, check.cost);
    r.n.techs.push(id);
    const t = R.TECH[id];
    if (t.tier >= 3) record('tech', `${josa(nationName(r.rt), '이', '가')} ${josa(t.name, '을', '를')} 연구했어요`, [P(r.rt).pid]);
    else notifyNation(r.rt, `${P(token).nickname}님이 ${josa(t.name, '을', '를')} 연구했어요`);
    checkRoutes();
    done(ack);
  });

  // 국가 능력: 생산 가속 (군주와 주민 모두)
  socket.on('speedUp', (_msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const check = R.speedCheck(r.n);
    if (!check.ok) return reply(ack, { error: check.reason });
    const now = Date.now();
    const oldCycle = R.cycleMs(r.n, TICK_MS);
    R.pay(r.n.res, check.cost);
    r.n.speed = R.speedOf(r.n) + 1;
    const cycle = R.cycleMs(r.n, TICK_MS);
    // 지금 기다리는 시간도 새 주기에 맞춰 줄어들어요
    r.n.nextAt = now + Math.max(0, r.n.nextAt - now) * (cycle / oldCycle);
    const text = `${P(token).nickname}님이 생산 가속을 ${r.n.speed}레벨로 올렸어요 (이제 ${Math.round(cycle / 1000)}초마다 생산)`;
    if (r.n.speed === R.SPEED.length - 1) record('ability', `${josa(nationName(r.rt), '이', '가')} 생산 가속을 최고 레벨까지 올렸어요`, [P(r.rt).pid]);
    else notifyNation(r.rt, text);
    done(ack, { cycle });
  });

  // 일꾼에게 일 맡기기 (군주와 주민 모두): jobs = { gold, wood, food, ore }
  socket.on('jobs', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const check = R.jobsCheck(r.n, msg && msg.jobs);
    if (!check.ok) return reply(ack, { error: check.reason });
    r.n.jobs = check.jobs;
    done(ack);
  });

  socket.on('market', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const { res, side, amount } = msg || {};
    const check = R.marketCheck(r.n, res, side, amount);
    if (!check.ok) return reply(ack, { error: check.reason });
    if (side === 'sell') { r.n.res[res] -= amount; r.n.res.gold += check.gold; }
    else { r.n.res.gold -= check.gold; r.n.res[res] += amount; }
    done(ack, { gold: check.gold });
  });

  // ---------------- 주민 ----------------
  socket.on('invite', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const to = tokenOfPid(msg && msg.pid);
    if (!to || to === token) return reply(ack, { error: '초대할 수 없는 사람이에요.' });
    if (!isOnline(to)) return reply(ack, { error: '지금 접속 중인 사람만 초대할 수 있어요.' });
    if (P(to).citizenOf === token) return reply(ack, { error: '이미 우리 나라 주민이에요.' });
    const cap = R.citizenCap(r.n);
    if (citizensOf(token).length >= cap) return reply(ack, { error: `${R.STAGES[r.n.stage].name}는 주민을 ${cap}명까지 받을 수 있어요. 도시를 발전시켜 보세요.` });
    const res = addRequest('invite', token, to);
    if (res.error) return reply(ack, res);
    reply(ack, { ok: true });
  });

  socket.on('respond', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    const req = requests.get(msg && msg.id);
    if (!req || req.to !== token) return reply(ack, { error: '이미 끝난 요청이에요.' });
    requests.delete(req.id);
    sendRequests(req.from);
    sendRequests(token);
    const me = P(token);
    if (!msg.accept) {
      const what = { invite: '초대', trade: '무역 제안', ally: '동맹 제안', call: '참전 요청' }[req.type] || '요청';
      notify(req.from, `${me.nickname}님이 ${josa(what, '을', '를')} 거절했어요.`);
      return reply(ack, { me: meOf(token) });
    }

    if (req.type === 'invite') {
      const rt = req.from;
      if (!isRuler(rt)) return reply(ack, { error: '그 나라는 이제 없어요.' });
      const n = P(rt).nation;
      if (citizensOf(rt).length >= R.citizenCap(n)) return reply(ack, { error: '그 나라의 주민 자리가 가득 찼어요.' });
      if (isRuler(token)) {
        // 내 나라를 없애고, 모아 둔 자원은 새 나라 국고로 가져가요
        const mine = me.nation;
        for (const k of R.ALL_RES) n.res[k] = (n.res[k] || 0) + Math.floor(mine.res[k] || 0);
        const old = nationName(token);
        dissolve(token);
        record('merge', `${josa(old, '이', '가')} ${nationName(rt)}에 합쳐졌어요`, [me.pid, P(rt).pid]);
      } else if (me.citizenOf) {
        leaveNation(token);
      }
      me.citizenOf = rt;
      for (const [id, r2] of requests) if (r2.to === token && r2.type === 'invite' && r2.from === rt) requests.delete(id);
      record('citizen', `${me.nickname}님이 ${nationName(rt)}의 주민이 되었어요`, [P(rt).pid], 'good');
      return done(ack);
    }

    if (req.type === 'trade') {
      const a = req.from;
      if (!isRuler(a) || !isRuler(token)) return reply(ack, { error: '협정을 맺을 수 없어요. 나라가 사라졌어요.' });
      if (routesOf(a).includes(token)) return reply(ack, { error: '이미 무역 중이에요.' });
      if (war.enemies(P(a).pid, me.pid)) return reply(ack, { error: '전쟁 중인 나라와는 무역할 수 없어요.' });
      const check = R.tradeCheck(tradeInfo(a), tradeInfo(token));
      if (!check.ok) return reply(ack, { error: check.reason });
      routes.push([a, token, Date.now()]);
      record('trade_on', `${josa(nationName(a), '과', '와')} ${josa(nationName(token), '이', '가')} 무역 협정을 맺었어요`, [P(a).pid, me.pid], 'good');
      return done(ack);
    }
    if (req.type === 'ally') {
      const a = req.from;
      if (!isRuler(a) || !isRuler(token)) return reply(ack, { error: '동맹을 맺을 수 없어요. 나라가 사라졌어요.' });
      const res = war.ally(P(a).pid, me.pid);
      if (res.error) return reply(ack, res);
      return done(ack);
    }
    if (req.type === 'call') {
      if (!isRuler(req.from) || !isRuler(token)) return reply(ack, { error: '참전할 수 없어요. 나라가 사라졌어요.' });
      const res = war.join(req.war, P(req.from).pid, me.pid);
      if (res.error) return reply(ack, res);
      refreshFx();
      return done(ack);
    }
    reply(ack, { error: '알 수 없는 요청이에요.' });
  });

  socket.on('leave', (_msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    if (!P(token).citizenOf) return reply(ack, { error: '어느 나라의 주민도 아니에요.' });
    leaveNation(token);
    done(ack);
  });

  socket.on('kick', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const t = tokenOfPid(msg && msg.pid);
    if (!t || P(t).citizenOf !== token) return reply(ack, { error: '우리 나라 주민이 아니에요.' });
    notify(t, `${nationName(token)}에서 추방되었어요.`, 'bad');
    leaveNation(t, 'kick');
    done(ack);
  });

  // ---------------- 무역 협정 ----------------
  socket.on('proposeTrade', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const to = tokenOfPid(msg && msg.pid);
    if (!to || to === token || !isRuler(to)) return reply(ack, { error: '상대 나라의 군주를 찾을 수 없어요.' });
    if (!isOnline(to)) return reply(ack, { error: '상대 군주가 접속 중일 때만 제안할 수 있어요.' });
    if (routesOf(token).includes(to)) return reply(ack, { error: '이미 무역 중이에요.' });
    if (war.enemies(P(token).pid, P(to).pid)) return reply(ack, { error: '전쟁 중인 나라와는 무역할 수 없어요.' });
    const check = R.tradeCheck(tradeInfo(token), tradeInfo(to));
    if (!check.ok) return reply(ack, { error: check.reason });
    const res = addRequest('trade', token, to);
    if (res.error) return reply(ack, res);
    reply(ack, { ok: true });
  });

  socket.on('cancelTrade', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const other = tokenOfPid(msg && msg.pid);
    const before = routes.length;
    routes = routes.filter((x) => !((x[0] === token && x[1] === other) || (x[1] === token && x[0] === other)));
    if (routes.length === before) return reply(ack, { error: '무역 중인 나라가 아니에요.' });
    record('trade_off', `${josa(nationName(token), '과', '와')} ${nationName(other)}의 무역 협정이 끝났어요`, [P(token).pid, P(other).pid]);
    done(ack);
  });

  // ---------------- 동맹 (군주만) ----------------
  socket.on('proposeAlliance', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const to = tokenOfPid(msg && msg.pid);
    if (!to || to === token || !isRuler(to)) return reply(ack, { error: '상대 나라의 군주를 찾을 수 없어요.' });
    if (!isOnline(to)) return reply(ack, { error: '상대 군주가 접속 중일 때만 제안할 수 있어요.' });
    const check = war.allyCheck(P(token).pid, P(to).pid);
    if (check.error) return reply(ack, check);
    const res = addRequest('ally', token, to);
    if (res.error) return reply(ack, res);
    reply(ack, { ok: true });
  });
  socket.on('breakAlliance', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = war.unally(P(token).pid, msg && msg.pid);
    if (res.error) return reply(ack, res);
    done(ack);
  });

  // ---------------- 전쟁 (군주만) ----------------
  // 선포: { pid: 상대 나라, cb: 전쟁 명분 }
  socket.on('declareWar', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const to = rulerToken(msg && msg.pid);
    if (!to || to === token) return reply(ack, { error: '전쟁을 선포할 나라를 찾을 수 없어요.' });
    const res = war.declare(P(token).pid, P(to).pid, msg && msg.cb);
    if (res.error) return reply(ack, res);
    refreshFx();
    done(ack, { war: res.war });
  });
  // 공격 목표 정하기: { war, country }
  socket.on('warAim', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = war.setAim(msg && msg.war, P(token).pid, msg && msg.country);
    if (res.error) return reply(ack, res);
    done(ack);
  });
  // 동맹국에 참전 요청: { war, pid }
  socket.on('warCall', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const to = rulerToken(msg && msg.pid);
    if (!to) return reply(ack, { error: '동맹국을 찾을 수 없어요.' });
    const check = war.callCheck(msg && msg.war, P(token).pid, P(to).pid);
    if (check.error) return reply(ack, check);
    if (!isOnline(to)) return reply(ack, { error: '동맹국 군주가 접속 중일 때만 요청할 수 있어요.' });
    const res = addRequest('call', token, to, { war: msg.war });
    if (res.error) return reply(ack, res);
    reply(ack, { ok: true });
  });
  // 동맹국으로 참전했던 전쟁에서 빠지기: { war }
  socket.on('warLeave', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = war.leave(msg && msg.war, P(token).pid);
    if (res.error) return reply(ack, res);
    refreshFx();
    done(ack);
  });
  // 평화 협정 제안: { war, kind, terms }
  socket.on('peaceOffer', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = war.offer(msg && msg.war, P(token).pid, msg && msg.kind, msg && msg.terms);
    if (res.error) return reply(ack, res);
    done(ack, { offer: res.offer });
  });
  // 평화 협정에 답하기: { war, offer, accept }
  socket.on('peaceAnswer', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = war.answer(msg && msg.war, P(token).pid, msg && msg.offer, !!(msg && msg.accept));
    if (res.error) return reply(ack, res);
    checkRoutes();
    refreshFx();
    done(ack);
  });

  // ---------------- 세계 불가사의 (군주와 주민 모두) ----------------
  socket.on('wonderStart', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const res = wonders.start(msg && msg.id, P(r.rt).pid);
    if (res.error) return reply(ack, res);
    done(ack);
  });
  socket.on('wonderGive', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myNation();
    if (r.error) return reply(ack, r);
    const res = wonders.give(msg && msg.id, P(r.rt).pid, msg && msg.res, Number(msg && msg.amount));
    if (res.error) return reply(ack, res);
    done(ack, { given: res.given, done: res.done });
  });

  // ---------------- 칭호와 국기 장식 (군주만) ----------------
  socket.on('setTitle', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = achievements.setTitle(P(token).pid, msg && msg.id);
    if (res.error) return reply(ack, res);
    done(ack);
  });
  socket.on('setDeco', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const r = myRule();
    if (r.error) return reply(ack, r);
    const res = achievements.setDeco(P(token).pid, msg && msg.id);
    if (res.error) return reply(ack, res);
    done(ack);
  });

  // ---------------- 채팅 ----------------
  // 보내기: { ch: 'world' | 'nation', text }. 나라 채팅은 같은 나라 사람에게만 가요.
  socket.on('chat:send', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    const res = chat.send(token, msg && msg.ch, msg && msg.text);
    if (res.error) return reply(ack, res);
    if (res.msg.ch === 'world') io.emit('chat:msg', res.msg);
    else { const rt = rulerOf(token); if (rt) for (const m of membersOf(rt)) emitTo(m, 'chat:msg', res.msg); }
    reply(ack, { ok: true, id: res.msg.id });
  });
  // 채팅방 청소 (관리자): { ch: 'world' | 'nation', password }. 채팅창에 /clear 를 입력하면 화면이 비밀번호를 물어봐요
  socket.on('chat:clear', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    const ch = msg && msg.ch;
    if (ch !== 'world' && ch !== 'nation') return reply(ack, { error: '채팅방이 올바르지 않아요.' });
    const rt = rulerOf(token);
    if (ch === 'nation' && !rt) return reply(ack, { error: '나라에 속해야 우리 나라 채팅을 청소할 수 있어요.' });
    const ok = admin.check(msg && msg.password, account || token);
    if (ok.error) { console.log(`[관리자] ${P(token).nickname}님의 채팅 청소 비밀번호가 틀렸어요`); return reply(ack, ok); }
    const nationPid = ch === 'nation' ? P(rt).pid : null;
    const removed = chat.clear(ch, nationPid);
    const ev = { ch, nation: nationPid, at: Date.now() };
    if (ch === 'world') io.emit('chat:cleared', ev);
    else for (const m of membersOf(rt)) emitTo(m, 'chat:cleared', ev);
    console.log(`[관리자] ${P(token).nickname}님이 ${ch === 'world' ? '전체' : `${nationName(rt)} 나라`} 채팅을 청소했어요 (메시지 ${removed}개)`);
    reply(ack, { ok: true, removed });
  });
  // 기록: 전체 채팅 + 내 나라 채팅 (닉네임이 없어도 전체 채팅은 읽을 수 있어요)
  socket.on('chat:history', (_msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    reply(ack, chat.history(token));
  });

  // ---------------- 공지사항 ----------------
  // 보기: 누구나 (로그인하기 전에도)
  socket.on('notice:list', (_msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    reply(ack, { list: notices.list() });
  });
  // 쓰기·지우기: 관리자 비밀번호가 맞아야 해요
  socket.on('notice:post', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    const ok = admin.check(msg && msg.password, account || token);
    if (ok.error) { console.log(`[관리자] ${P(token).nickname}님의 공지 비밀번호가 틀렸어요`); return reply(ack, ok); }
    const res = notices.add(msg && msg.title, msg && msg.body);
    if (res.error) return reply(ack, res);
    io.emit('notice:new', res.notice);
    console.log(`[관리자] ${P(token).nickname}님이 공지를 올렸어요: ${res.notice.title}`);
    reply(ack, { ok: true, notice: res.notice });
  });
  socket.on('notice:delete', (msg, ack) => {
    if (!token) return reply(ack, NEED_NICK);
    if (!allow()) return reply(ack, SLOW);
    const id = msg && msg.id;
    if (!Number.isInteger(id)) return reply(ack, { error: '없는 공지예요.' });
    const ok = admin.check(msg && msg.password, account || token);
    if (ok.error) return reply(ack, ok);
    const res = notices.remove(id);
    if (res.error) return reply(ack, res);
    io.emit('notice:removed', { id });
    console.log(`[관리자] ${P(token).nickname}님이 공지를 지웠어요 (번호 ${id})`);
    reply(ack, { ok: true });
  });

  // 세계 연대기 보기: 최신부터 limit 개, before 보다 오래된 것, nation(군주 pid)이 있으면 그 나라 역사만
  socket.on('chronicle:get', (msg, ack) => {
    if (!allow()) return reply(ack, SLOW);
    const before = Number.isInteger(msg?.before) ? msg.before : Infinity;
    const nation = typeof msg?.nation === 'string' ? msg.nation : null;
    const limit = Math.min(100, Math.max(1, Number(msg?.limit) || 40));
    reply(ack, chronicle.list({ before, nation, limit }));
  });

  socket.on('disconnect', () => {
    if (!token) return;
    detach();
    broadcast();
  });
});

load();
refreshFx();
achievements.checkAll();
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { chronicle.flush(); chat.flush(); accounts.flush(); clearTimeout(saveTimer); writeNow(); process.exit(0); });
setInterval(productionLoop, PROD_STEP);
setInterval(warTurn, Math.max(50, Math.min(1000, Math.round(WAR_MS / 20))));
setInterval(cleanRequests, 10_000);
http.listen(PORT, () => {
  console.log(`\n🌍 아르덴 온라인 서버가 켜졌어요!`);
  console.log(`   내 컴퓨터에서:  http://localhost:${PORT}`);
  for (const list of Object.values(networkInterfaces())) {
    for (const a of list || []) {
      if (a.family === 'IPv4' && !a.internal) console.log(`   같은 와이파이 친구: http://${a.address}:${PORT}`);
    }
  }
  console.log('');
});
