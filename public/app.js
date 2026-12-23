// 아르덴 온라인 - 화면과 서버 연결
import { Globe } from './globe.js';
import * as R from '/shared/rules.js';
import { $, h, icon, fmt, signed, toast, confirmBox, initConfirm, josa, costChips } from './ui.js';
import * as W from '/shared/wonders.js';
import * as WR from '/shared/war.js';
import * as LD from '/shared/lands.js';
import { createWondersView } from './wonders.js';
import * as A from '/shared/achievements.js';
import { createAchView } from './achievements.js';
import { drawDeco } from './flagdeco.js';
import { createNationWindow } from './nation.js';
import { createRanking } from './ranking.js';
import { createChronicle } from './chronicle.js';
import { initSound, play } from './sound.js';
import { createChatView } from './chat.js';
import { createWarView, leftText } from './war.js';
import { createNoticeView } from './notices.js';

// 서버(server.js)의 COLORS 와 같은 목록
const COLORS = ['#ef4444', '#f97316', '#facc15', '#84cc16', '#14b8a6', '#38bdf8', '#6366f1', '#a855f7', '#ec4899', '#f5f5f4'];
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* 저장 못 해도 게임은 됩니다 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 괜찮아요 */ } },
};
const isMobile = () => window.matchMedia('(max-width: 760px)').matches;

// 국기: 가로 32칸 x 세로 20칸, 칸마다 물감 번호(0~f) 한 글자 (server.js 의 FLAG_* 와 같아야 해요)
const FLAG_W = 32, FLAG_H = 20;
const FLAG_PALETTE = ['#ffffff', '#111827', '#dc2626', '#f97316', '#facc15', '#16a34a', '#0ea5e9', '#1d4ed8',
  '#7c3aed', '#ec4899', '#92400e', '#9ca3af', '#84cc16', '#14b8a6', '#fde68a', '#7f1d1d'];
function drawFlag(canvas, flag) {
  canvas.width = FLAG_W; canvas.height = FLAG_H;
  const ctx = canvas.getContext('2d');
  for (let i = 0; i < FLAG_W * FLAG_H; i++) {
    ctx.fillStyle = FLAG_PALETTE[parseInt(flag[i], 16)] || '#fff';
    ctx.fillRect(i % FLAG_W, Math.floor(i / FLAG_W), 1, 1);
  }
  return canvas;
}

// 로그인 세션 열쇠: 로그인하면 서버가 주고, 이 브라우저에만 저장해요 (비밀번호는 저장하지 않아요)
let session = store.get('nara.session');
// 예전 버전이 이 브라우저에 남긴 플레이어 열쇠: 회원가입할 때 그 기록(닉네임·나라)을 이어 받는 데 한 번 써요
let legacyToken = store.get('nara.token');
if (legacyToken && !/^[A-Za-z0-9-]{16,64}$/.test(legacyToken)) legacyToken = null;

// ======================================================================
// 상태
// ======================================================================
const S = {
  me: null,          // { pid, nickname, color, flag, role: 'ruler'|'citizen'|null, nation: 군주 pid }
  players: [],       // 접속 중이거나 나라에 속한 사람들
  nations: {},       // 군주 pid -> 나라 살림
  owners: {},        // 나라(땅) 번호 -> 군주 pid
  online: 0,
  requests: { incoming: [], outgoing: [] },
  focus: -1,         // 보고 있는 대륙
  selected: -1,      // 고른 땅
};
let byPid = new Map();
let statCache = new Map();

const world = await fetch('/shared/world.json').then((r) => r.json());
const C = world.countries;
const K = world.continents;

initConfirm();
initSound($('soundBtn'));
const globe = new Globe({
  canvas: $('globe'),
  labelLayer: $('labels'),
  world,
  onHover: (hv) => {
    document.querySelectorAll('.cont-card').forEach((c, i) => c.classList.toggle('hover', S.focus < 0 && i === hv.cont));
  },
  onClick: (hit) => {
    if (!hit || hit.cont < 0) { if (S.selected >= 0) select(-1); return; }
    play('select');
    if (S.focus !== hit.cont) { focusContinent(hit.cont); return; }
    select(hit.country);
  },
});
$('loading').remove();

// ======================================================================
// 계산 도우미
// ======================================================================
const player = (pid) => byPid.get(pid);
const nation = (pid) => S.nations[pid];
const myNationPid = () => (S.me && S.me.nation) || null;
const isRuler = () => !!S.me && S.me.role === 'ruler';
function ctxOf(pid) {
  const n = S.nations[pid];
  const cont = C[n.country].c;
  return {
    bonus: K[cont].bonus || {},
    coastal: !!C[n.country].coastal,
    citizens: n.citizens.length,
    routes: n.routes.filter((p) => S.nations[p]).map((p) => ({ sea: C[S.nations[p].country].c !== cont, partner: p })),
    fief: LD.fiefTotals((n.lands || []).filter((cid) => !isHeld(cid)).map((cid) => C[cid].c)), // 임시 점령된 영지는 생산하지 않아요
  };
}
// 전쟁에서 임시 점령된 땅인지
const isHeld = (cid) => { const x = WR.landInWar(S.war && S.war.wars, cid); return !!(x && x.held); };
// 나라가 가진 땅 [수도, ...영지]와 영토 확장 검사에 쓰는 정보
const landsOf = (pid) => { const n = S.nations[pid]; return n ? [n.country, ...(n.lands || [])] : []; };
const landInfo = (pid) => ({ n: S.nations[pid], lands: landsOf(pid), coastal: !!C[S.nations[pid].country].coastal });
function stats(pid) {
  if (!statCache.has(pid)) statCache.set(pid, R.nationStats(S.nations[pid], ctxOf(pid)));
  return statCache.get(pid);
}
const tradeInfo = (pid) => { const n = S.nations[pid]; return { n, cont: C[n.country].c, coastal: !!C[n.country].coastal, routes: n.routes.length }; };
const ownerOf = (cid) => S.owners[cid] || null;
// 땅 이름: 수도인 땅은 나라 이름, 영지와 빈 땅은 원래 땅 이름
const nameOf = (cid) => { const pid = ownerOf(cid); const n = pid && S.nations[pid]; return (n && n.country === cid && n.name) || C[cid].name; };
// 나라 국기 (없으면 색 동그라미). 업적 장식은 G.decorate 가 붙여요
function flagEl(pid, cls = 'flag-mini') {
  const p = player(pid);
  if (!p || !p.flag) return h('span', { class: cls.includes('big') ? 'swatch big' : 'dot', '--c': p ? p.color : '#888' });
  const cv = drawFlag(h('canvas', { class: cls }), p.flag);
  return G.decorate ? G.decorate(cv, pid) : cv;
}
function flagOrDot(pid) {
  const p = player(pid);
  if (p && p.flag) return drawFlag(h('canvas', { class: 'flag-mini' }), p.flag);
  return h('span', { class: 'dot', '--c': p ? p.color : '#888' });
}
// 땅 하나의 상태: free 빈 땅 / mine 내가 군주 / ours 내가 주민 / other 다른 나라
// fief: 수도가 아닌 땅(영지)인지
function statusOf(cid) {
  const pid = ownerOf(cid);
  if (!pid) return { kind: 'free', text: '빈 땅' };
  const p = player(pid);
  const nick = p ? p.nickname : '누군가';
  const kind = S.me && pid === S.me.pid ? 'mine' : S.me && S.me.nation === pid ? 'ours' : 'other';
  const fief = !!S.nations[pid] && S.nations[pid].country !== cid;
  const what = fief ? '영지' : '나라';
  return { kind, pid, nick, fief, color: p ? p.color : '#9aa5cc', text: kind === 'mine' ? `나의 ${what}` : kind === 'ours' ? `우리 ${what}` : `${nick}님의 ${what}` };
}
const freeCount = (ci) => C.filter((c) => c.c === ci && !ownerOf(c.id)).length;
const totalCount = (ci) => C.filter((c) => c.c === ci).length;
// 지역이 잘게 나뉜 대륙(지방이 있는 대륙)은 땅을 '지역'이라고 불러요
const unitOf = (ci) => (K[ci] && K[ci].provinces ? '지역' : '나라');
const provName = (cid) => { const pv = LD.provinceOf(world, cid); return pv ? pv.name : null; };

// 서버에 요청 보내기: 성공하면 답을, 실패하면 알림을 띄우고 null
// 큰 일이 잘 되면 '띠로링', 안 되면 '뽀옹~' 소리가 나요
const OK_SOUND = new Set(['build', 'upgradeCity', 'research', 'speedUp', 'claim', 'wonderStart', 'setName', 'setTitle', 'setDeco', 'expand', 'moveCapital', 'declareWar', 'peaceAccept']);
function act(ev, data = {}) {
  return new Promise((resolve) => {
    socket.timeout(8000).emit(ev, data, (err, res) => {
      if (err) { play('error'); toast('서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.', 'bad'); return resolve(null); }
      if (res && res.error) { play('error'); toast(res.error, 'bad'); return resolve(null); }
      if (OK_SOUND.has(ev) || (ev === 'respond' && data.accept)) play(ev === 'expand' ? 'gain' : 'ok');
      if (res && res.me) S.me = { ...S.me, ...res.me };
      resolve(res || {});
    });
  });
}

let ranking;
const G = {
  S, world, C, K, act, toast, play, stats, ctx: ctxOf, nation, player, myNationPid, isRuler, tradeInfo, drawFlag, flagOrDot, landsOf, landInfo, ownerOf,
  rank: (pid, id) => ranking.rankOf(pid, id),
  cityCheck: (pid) => R.cityCheck(S.nations[pid], ctxOf(pid)),
  focusCountry: (cid) => focusCountry(cid),
  flagEl: (pid, cls) => flagEl(pid, cls),
  openName: () => openNameModal(),
  openDesc: () => openDescModal(),
  openFlag: () => openFlagModal(),
  openRanking: () => ranking.open(),
  openTab: (t) => nationWin.open(t),
  // 업적 보상
  titleOf: (pid) => (S.ach ? A.titleText(pid, S.ach.byNation[pid], S.ach.holders) : null),
  decoFor: (pid) => (S.ach ? A.decoOf(pid, S.ach.byNation[pid], S.ach.holders) : null),
  decorate: (cv, pid) => { const d = G.decoFor(pid); if (d) drawDeco(cv.getContext('2d'), d); return cv; },
  flagPreview: (pid, deco) => {
    const p = player(pid);
    const cv = h('canvas', { class: 'flag-mini' });
    if (p && p.flag) drawFlag(cv, p.flag);
    else { cv.width = 32; cv.height = 20; const c = cv.getContext('2d'); c.fillStyle = p ? p.color : '#888'; c.fillRect(0, 0, 32, 20); }
    if (deco) drawDeco(cv.getContext('2d'), deco);
    return cv;
  },
  // 업적 조건 계산에 쓰는 값 (서버의 achievements.nations() 와 같은 모양)
  achInput: (pid) => {
    const owned = W.ownedBy(pid, S.wonders);
    return { pid, n: { ...S.nations[pid], lands: landsOf(pid).length, area: LD.totalArea(world, landsOf(pid)) }, s: stats(pid), wonders: owned.length, joint: owned.filter((w) => w.kind === 'joint').length, war: G.warStats(pid), geo: LD.geoOf(world, landsOf(pid)), now: G.serverNow() };
  },
  // 랭킹에 쓰는 영토 넓이와 외교력
  rankX: (pid) => {
    const n = S.nations[pid];
    const joint = W.WONDERS.filter((w) => w.kind === 'joint' && S.wonders[w.id] && S.wonders[w.id].contributors && S.wonders[w.id].contributors[pid]).length;
    return { land: R.landArea(LD.totalArea(world, landsOf(pid))), diplo: R.diplomacyScore(n, stats(pid), joint, G.warStats(pid)) };
  },
  // 동맹
  alliesOf: (pid) => ((S.war && S.war.alliances) || []).filter((x) => x[0] === pid || x[1] === pid).map((x) => ({ pid: x[0] === pid ? x[1] : x[0], since: x[2] })),
  allied: (a, b) => ((S.war && S.war.alliances) || []).some((x) => (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a)),
  // 업적·랭킹에 쓰는 전쟁 기록 (서버 game/war.js 의 statsFor 와 같은 모양)
  warStats: (pid) => {
    const m = G.milOf(pid);
    return { allies: G.alliesOf(pid).length, merit: m.merit || 0, wins: m.wins || 0, losses: m.losses || 0, defended: m.defended || 0, peaceSince: m.peaceSince || 0, atWar: WR.warsOf(S.war && S.war.wars, pid).length > 0, lands: landsOf(pid).length };
  },
  costChips,
  tickMs: () => tickMs,
  // 나라에 붙는 바깥 효과(불가사의, 업적): 서버의 fxSources 와 같은 계산
  fxSources: [(pid) => W.fxFor(pid, S.wonders), (pid) => {
    // 서버 game/war.js 의 fxFor 와 같은 계산: 피로도·불안정 + 수도가 점령당하면 모든 생산 -35%
    const fx = WR.milFx(S.war && S.war.mil[pid]);
    if (S.nations[pid] && isHeld(S.nations[pid].country)) fx.prodPct = Math.round(((fx.prodPct || 0) - WR.WAR.capitalPenalty) * 1000) / 1000;
    return fx;
  }],
  atWar: (pid) => WR.warsOf(S.war && S.war.wars, pid).length > 0,
  workerPause: (pid) => (WR.warsOf(S.war && S.war.wars, pid).some((w) => w.status === 'active') ? '전쟁 중에는 일꾼이 늘지 않아요. 전쟁이 끝나면 다시 늘어요.' : ''),
  isHeld: (cid) => isHeld(cid),
  // 나라의 사기·보급·피로도·불안정 (아직 기록이 없으면 처음 값)
  milOf: (pid) => (S.war && S.war.mil[pid]) || WR.newMil((S.nations[pid] && S.nations[pid].founded) || 0),
  serverNow: () => Date.now() + clockSkew,
};
const nationWin = createNationWindow(G);
ranking = createRanking(G);
G.wondersView = createWondersView(G);
G.achView = createAchView(G);
G.warView = createWarView(G);
G.openChronicle = () => nationWin.open('chronicle');
window.nara = { globe, S, drawFlag, G }; // 브라우저 개발자 도구와 테스트에서 살펴볼 수 있게

// ======================================================================
// 그리기
// ======================================================================
function renderMe() {
  const box = $('meCard');
  if (!S.me) { box.hidden = true; $('openNation').hidden = true; return; }
  box.hidden = false;
  $('meColor').style.setProperty('--c', S.me.color);
  $('meName').textContent = S.me.nickname;
  const role = $('meRole');
  role.textContent = '';
  const n = nation(myNationPid());
  const tt = n ? G.titleOf(myNationPid()) : null;
  if (n && S.me.role === 'ruler') role.append(h('span', null, icon('crown'), ' ', h('b', null, n.name), `의 군주 · ${R.STAGES[n.stage].name}`));
  else if (n) role.append(h('span', null, h('b', null, n.name), `의 주민 · ${R.STAGES[n.stage].name}`));
  else role.append('무소속 · 빈 나라를 차지하거나 초대를 받아 보세요');
  if (tt) role.append(h('span', { class: 'title-chip sm' }, tt));
  $('meNation').hidden = !n;
  $('openNation').hidden = !n;
}

let tickMs = 60000; // 서버의 기본 생산 주기 (생산 가속 전)
function renderRes() {
  const bar = $('resBar');
  const pid = myNationPid();
  if (!S.me) { bar.hidden = true; return; }
  bar.hidden = false;
  const list = $('resList');
  list.textContent = '';
  if (!pid || !nation(pid)) {
    list.append(h('span', { class: 'muted small' }, '나라에 속하면 1분마다 자원이 쌓여요'));
  } else {
    const n = nation(pid), s = stats(pid);
    for (const k of R.ALL_RES) {
      list.append(h('span', { class: `res-pill res-${k}`, title: `${R.RES_INFO[k].name}: ${R.RES_INFO[k].use}` },
        icon(k), h('b', null, fmt(n.res[k])), h('small', { class: s.net[k] < 0 ? 'neg' : '' }, signed(s.net[k]))));
    }
    if (n.starving) list.append(h('span', { class: 'starve' }, '식량 부족!'));
  }
  updateCountdown();
}
// 다음 생산까지 남은 시간 (나라마다 주기가 달라요: 생산 가속)
function updateCountdown() {
  const box = $('resNext');
  const n = nation(myNationPid());
  if (!n || !Number.isFinite(n.nextAt)) { box.textContent = ''; return; }
  const cycle = R.cycleMs(n, tickMs);
  const left = Math.max(0, n.nextAt - (Date.now() + clockSkew));
  box.textContent = `다음 생산 ${Math.ceil(left / 1000)}초`;
  if (R.speedOf(n)) box.append(h('small', { class: 'cyc' }, icon('bolt'), `${Math.round(cycle / 1000)}초마다`));
  box.append(h('span', { class: 'bar' }, h('i', { style: `width:${Math.min(100, Math.max(0, 100 - (left / cycle) * 100))}%` })));
}

function renderOverview() {
  $('viewOverview').hidden = S.focus >= 0;
  const list = $('contList');
  list.textContent = '';
  K.forEach((k, ci) => {
    const strip = h('div', { class: 'strip' },
      C.filter((c) => c.c === ci).map((c) => {
        const st = statusOf(c.id);
        return h('span', { title: `${nameOf(c.id)} · ${st.text}`, style: st.kind !== 'free' ? `background:${st.color}` : null });
      }));
    const card = h('button', { class: 'cont-card', type: 'button' },
      h('div', { class: 'cont-head' },
        h('span', { class: 'biome', style: `background:rgb(${k.biome.map((v) => Math.round(v * 255)).join(',')})` }),
        h('span', { class: 'cont-name' }, k.name),
        h('span', { class: 'cont-free' }, `빈 ${unitOf(ci)} `, h('b', null, String(freeCount(ci))), ` / ${totalCount(ci)}`)),
      h('div', { class: 'cont-desc' }, k.desc, h('span', { class: 'bonus' }, k.bonusText),
        k.provinces ? h('span', { class: 'bonus prov' }, `지방 ${k.provinces.length}곳 · 지역 ${totalCount(ci)}곳`) : null),
      strip);
    card.addEventListener('click', () => focusContinent(ci));
    card.addEventListener('mouseenter', () => globe.setHoverCont(ci));
    card.addEventListener('mouseleave', () => globe.setHoverCont(-1));
    list.append(card);
  });
  ranking.renderTop($('rankTop'));
}

function renderFocus() {
  $('viewFocus').hidden = S.focus < 0;
  if (S.focus < 0) return;
  const k = K[S.focus];
  $('focusName').textContent = k.name;
  $('focusDesc').textContent = `${k.desc} · ${k.bonusText} · ${k.provinces ? `지방 ${k.provinces.length}곳 · ` : ''}빈 ${unitOf(S.focus)} ${freeCount(S.focus)} / ${totalCount(S.focus)}`;
  $('countryListTitle').textContent = k.provinces ? '지방과 지역' : '나라 목록';

  const has = S.selected >= 0 && C[S.selected] && C[S.selected].c === S.focus;
  const box = $('detail');
  box.hidden = !has;
  $('pickHint').hidden = has;
  box.textContent = '';
  if (has) box.append(...detailFor(S.selected));

  const list = $('countryList');
  list.textContent = '';
  const row = (c) => {
    const st = statusOf(c.id);
    const b = h('button', { type: 'button', class: c.id === S.selected ? 'active' : '' },
      h('span', { class: `dot${st.kind === 'free' ? ' empty' : ''}`, '--c': st.color || '#fff' }),
      h('span', { class: 'nm' }, nameOf(c.id), c.coastal ? null : h('small', null, ' 내륙')),
      h('span', { class: `st${st.kind === 'mine' || st.kind === 'ours' ? ' mine' : ''}` }, st.text));
    b.addEventListener('click', () => select(c.id, true));
    return h('li', null, b);
  };
  if (!k.provinces) { C.filter((c) => c.c === S.focus).forEach((c) => list.append(row(c))); return; }
  // 지방마다 묶어서 보여 줘요. 한 나라가 지방을 모두 차지하면 '통일'이라고 알려 줘요
  k.provinces.forEach((pv, pi) => {
    const ids = LD.provinceLands(world, S.focus, pi);
    const owners = new Set(ids.map((cid) => ownerOf(cid)));
    const one = owners.size === 1 ? [...owners][0] : null;
    const free = ids.filter((cid) => !ownerOf(cid)).length;
    list.append(h('li', { class: 'prov-head' },
      h('b', null, pv.name), h('small', null, one && nation(one) ? `${nation(one).name} 통일` : `빈 지역 ${free} / ${ids.length}`)));
    ids.forEach((cid) => list.append(row(C[cid])));
  });
}

// 고른 땅의 설명과 할 수 있는 일
function detailFor(cid) {
  const c = C[cid];
  const st = statusOf(cid);
  const out = [];
  const n = st.pid && nation(st.pid);
  const owner = st.pid && player(st.pid);
  out.push(h('div', { class: 'detail-head' },
    owner && owner.flag ? G.decorate(drawFlag(h('canvas', { class: 'flag-mini' }), owner.flag), st.pid) : null,
    h('div', null, h('div', { class: 'detail-name' }, nameOf(cid)),
      h('div', { class: 'detail-orig' }, [nameOf(cid) !== c.name ? `원래 땅 이름: ${c.name}` : null, provName(cid) ? `${provName(cid)} 지방` : null, c.coastal ? '바닷가' : '내륙 (항구 불가)'].filter(Boolean).join(' · ')))));

  if (st.kind === 'free') {
    out.push(h('div', { class: 'detail-owner' }, '아직 주인이 없는 빈 땅이에요'));
    if (!S.me) out.push(h('button', { class: 'primary', disabled: true, type: 'button' }, '닉네임을 먼저 정해 주세요'));
    else if (S.me.role === 'ruler') {
      const my = nation(myNationPid());
      if (!my) return out; // 새 나라 정보가 도착하기 직전
      out.push(expandBox(cid, my));
      const cost = R.moveCost(my);
      out.push(actButton(`이 땅으로 수도 옮기기 (천도) · 금화 ${cost.gold}`, 'claim', { country: cid }, { cls: 'ghost', disabled: !R.canAfford(my.res, cost), confirm: {
        title: '수도 옮기기 (천도)', text: `수도를 ${josa(C[cid].name, '으로', '로')} 옮기면 지금 수도가 있는 땅(${C[my.country].name})은 빈 땅이 돼요. 건물·기술·자원·주민은 모두 따라오고, 영지는 그대로예요.`, ok: '수도 옮기기' } }));
    } else if (S.me.role === 'citizen' && nation(myNationPid())) {
      out.push(actButton('여기에 새 나라 세우기', 'claim', { country: cid }, {
        confirm: { title: '새 나라 세우기', text: `지금 나라(${nation(myNationPid()).name})를 떠나 이 땅에 새 나라를 세울까요?`, ok: '새 나라 세우기' } }));
    } else {
      out.push(actButton('이 나라를 내 땅으로!', 'claim', { country: cid }, { done: () => toast(`${C[cid].name}에 나라를 세웠어요! 나라 관리에서 건물을 지어 보세요.`, 'good') }));
    }
    return out;
  }

  const s = stats(st.pid);
  out.push(h('div', { class: 'detail-owner' }, h('i', { '--c': st.color }),
    h('span', null, st.kind === 'other' ? [h('b', null, st.nick), st.fief ? '님의 영지' : '님의 나라'] : [h('b', null, st.text), st.kind === 'ours' ? ` · 군주 ${st.nick}` : ''])));
  out.push(h('div', { class: 'mini-stats' },
    h('span', null, icon('city'), R.STAGES[n.stage].name),
    h('span', null, icon('people'), `인구 ${fmt(s.pop)}만 · 주민 ${n.citizens.length}`),
    h('span', null, icon('trophy'), `국력 ${fmt(s.score)} (${ranking.rankOf(st.pid, 'score')}위)`)));

  if (n.desc) out.push(h('div', { class: 'nation-desc' }, h('small', null, icon('scroll'), ` ${n.name}의 소개`), h('p', null, n.desc)));
  if (st.fief) out.push(fiefInfo(cid, st));
  const occ = WR.landInWar(S.war && S.war.wars, cid);
  if (occ) out.push(h('p', { class: 'note war-note' }, icon('target'), occ.held ? ` 전쟁에서 ${nation(occ.w[occ.by]) ? nation(occ.w[occ.by]).name : '?'}이(가) 임시 점령한 땅이에요 (${occ.w.name})` : ` 지금 전투가 벌어지는 땅 · 점령 진행도 ${occ.p}% (${occ.w.name})`));
  if (st.kind === 'mine' || st.kind === 'ours') {
    out.push(h('button', { class: 'primary', type: 'button', onclick: () => nationWin.open('overview') }, icon('city'), '나라 관리 열기'));
    for (const w of WR.warsOf(S.war && S.war.wars, st.pid)) out.push(h('button', { class: 'ghost danger', type: 'button', onclick: () => nationWin.open('war') }, icon('war'), `${w.name} · ${WR.STATUS_TEXT[w.status]}`));
    if (st.kind === 'mine' && st.fief) {
      const cost = R.moveCost(n);
      out.push(h('div', { class: 'my-tools stack' },
        actButton(`여기로 수도 옮기기 · 금화 ${cost.gold}`, 'moveCapital', { country: cid }, { cls: 'ghost', disabled: !R.canAfford(n.res, cost), confirm: {
          title: '수도 옮기기', text: `수도를 영지 ${josa(C[cid].name, '으로', '로')} 옮길까요? 지금 수도(${C[n.country].name})는 영지가 돼요.`, ok: '옮기기' } }),
        actButton('영지 포기하기', 'abandonLand', { country: cid }, { cls: 'ghost danger', confirm: {
          title: '영지 포기하기', text: `${josa(C[cid].name, '을', '를')} 포기하면 빈 땅이 되고, 다른 나라가 가져갈 수 있어요. 넓히는 데 쓴 자원은 돌아오지 않아요.`, ok: '포기하기', danger: true } })));
    } else if (st.kind === 'mine') {
      out.push(h('div', { class: 'my-tools' },
        h('button', { class: 'ghost', type: 'button', onclick: openNameModal }, '나라 이름 짓기'),
        h('button', { class: 'ghost', type: 'button', onclick: openFlagModal }, S.me.flag ? '국기 다시 그리기' : '국기 그리기')));
      out.push(h('button', { class: 'ghost', type: 'button', onclick: openDescModal }, icon('scroll'), n.desc ? '나라 소개 고치기' : '나라 소개 쓰기'));
      out.push(actButton('나라 포기하기', 'release', {}, { cls: 'ghost small danger', confirm: {
        title: '나라 포기하기', text: `${josa(n.name, '을', '를')} 포기하면 건물·연구·자원이 모두 사라지고, 주민은 무소속이 되고, 땅은 빈 땅이 돼요. 정말 포기할까요?`, ok: '포기하기', danger: true } }));
    }
    return out;
  }

  // 군사력과 전쟁 (다른 나라면 전쟁 선포 버튼)
  out.push(...G.warView.detailSection(st.pid));
  // 다른 나라: 무역
  const my = myNationPid();
  if (my && isRuler()) {
    const trading = nation(my).routes.includes(st.pid);
    if (trading) {
      out.push(h('p', { class: 'note' }, icon('trade'), ' 이 나라와 무역 중이에요.'));
      out.push(actButton('무역 협정 끝내기', 'cancelTrade', { pid: st.pid }, { cls: 'ghost small', confirm: { title: '무역 협정 끝내기', text: `${n.name}와의 무역을 끝낼까요?`, ok: '끝내기', danger: true } }));
    } else {
      const check = R.tradeCheck(tradeInfo(my), tradeInfo(st.pid));
      const sent = S.requests.outgoing.some((r) => r.type === 'trade' && r.to === st.pid);
      if (sent) out.push(h('button', { class: 'ghost', type: 'button', disabled: true }, '무역 제안 보냄'));
      else if (!check.ok) out.push(h('p', { class: 'reason' }, `무역 협정: ${check.reason}`));
      else if (!owner || !owner.online) out.push(h('p', { class: 'reason' }, '무역 협정: 군주가 접속 중일 때 제안할 수 있어요.'));
      else out.push(actButton('무역 협정 제안', 'proposeTrade', { pid: st.pid }, { cls: 'ghost', done: () => toast(`${n.name}에 무역 협정을 제안했어요`) }));
    }
    // 동맹
    if (G.allied(my, st.pid)) out.push(h('p', { class: 'note' }, icon('ally'), ' 우리 동맹국이에요.'));
    else if (S.requests.outgoing.some((r) => r.type === 'ally' && r.to === st.pid)) out.push(h('button', { class: 'ghost', type: 'button', disabled: true }, '동맹 제안 보냄'));
    else if (owner && owner.online) out.push(actButton('동맹 제안', 'proposeAlliance', { pid: st.pid }, { cls: 'ghost', done: () => toast(`${n.name}에 동맹을 제안했어요`) }));
  }
  return out;
}

// 빈 땅을 영지로 만드는 상자 (군주만)
const yieldText = (y) => Object.entries(y).map(([k, v]) => `${R.RES_INFO[k].name} +${v}`).join(' · ');
function expandBox(cid, my) {
  const pid = myNationPid();
  const info = landInfo(pid);
  const ex = LD.expandCheck(world, info, cid, ownerOf);
  return h('div', { class: 'expand-box' },
    h('div', { class: 'eb-title' }, icon('land'), h('b', null, '영토로 만들기'), h('small', null, `우리 땅 ${info.lands.length} / ${LD.landCap(my)}`)),
    h('p', { class: 'note' }, `영지가 되면 생산할 때마다 ${yieldText(LD.landYield(C[cid].c))}, 인구 +${LD.LAND.pop}만 (관리비 금화 ${LD.LAND.upkeep})`),
    ex.via ? h('p', { class: 'note' }, icon('check'), ` ${LD.VIA_TEXT[ex.via]}`) : null,
    ex.cost ? h('div', { class: 'row-between' }, costChips(ex.cost, my.res),
      actButton('영토 넓히기', 'expand', { country: cid }, { cls: 'primary small', disabled: !ex.ok, done: () => toast(`${C[cid].name}${josa(C[cid].name, '이', '가').slice(C[cid].name.length)} 우리 영토가 되었어요!`, 'good') })) : null,
    !ex.ok ? h('p', { class: 'reason' }, ex.reason) : null);
}
// 영지 정보 한 줄
function fiefInfo(cid, st) {
  const n = nation(st.pid);
  return h('p', { class: 'note' }, icon('land'), ` ${n ? n.name : ''}의 영지 · 수도 ${n ? C[n.country].name : ''} · 생산할 때마다 ${yieldText(LD.landYield(C[cid].c))}`);
}

function actButton(label, ev, data, opts = {}) {
  const b = h('button', { class: opts.cls || 'primary', type: 'button', disabled: opts.disabled }, label);
  b.addEventListener('click', async () => {
    if (opts.confirm && !(await confirmBox(opts.confirm))) return;
    b.disabled = true;
    const res = await act(ev, data);
    if (res && opts.done) opts.done(res);
    if (b.isConnected) b.disabled = false;
    renderAll();
  });
  return b;
}

function renderPlayers() {
  const list = $('playerList');
  list.textContent = '';
  const ps = [...S.players].sort((a, b) => (b.online - a.online) || a.nickname.localeCompare(b.nickname, 'ko'));
  $('playerCount').textContent = `${ps.length}명`;
  if (!ps.length) { list.append(h('li', { class: 'empty-msg' }, '아직 아무도 없어요.')); return; }
  const my = myNationPid();
  const ruling = isRuler();
  const sent = new Set(S.requests.outgoing.filter((r) => r.type === 'invite').map((r) => r.to));
  const myN = my && nation(my);
  const full = ruling && myN && myN.citizens.length >= R.citizenCap(myN);
  for (const p of ps) {
    const n = p.nation && nation(p.nation);
    const where = p.role === 'ruler' && n ? `${n.name}의 군주` : p.role === 'citizen' && n ? `${n.name}의 주민` : '무소속';
    let action = null;
    if (ruling && p.online && p.pid !== S.me.pid && p.nation !== my) {
      if (sent.has(p.pid)) action = h('span', { class: 'pending' }, '초대 보냄');
      else if (!full) action = actButton('초대', 'invite', { pid: p.pid }, { cls: 'ghost small', done: () => toast(`${p.nickname}님에게 초대를 보냈어요`) });
    }
    list.append(h('li', { class: p.online ? '' : 'off' },
      p.role === 'ruler' && p.flag ? G.decorate(drawFlag(h('canvas', { class: 'pf' }), p.flag), p.pid) : h('span', { class: 'dot', '--c': p.color }),
      h('span', { class: 'pn' }, p.nickname, S.me && p.pid === S.me.pid ? h('span', { class: 'you' }, '나') : null),
      h('span', { class: 'pc' }, `${where}${p.online ? '' : ' · 오프라인'}`),
      action));
  }
}

// 받은 초대·무역 제안 카드 (카드는 한 번만 만들고, 바뀐 글자만 고쳐요)
const reqCards = new Map();
function requestText(r) {
  if (r.type === 'invite') {
    const my = nation(myNationPid());
    let warn = null;
    if (isRuler() && my) warn = `수락하면 지금 내 나라(${my.name})는 사라지고(건물·연구 포함) 모은 자원은 ${r.nationName} 국고로 옮겨져요.`;
    else if (my) warn = `수락하면 지금 나라(${my.name})를 떠나요.`;
    return { title: '주민 초대', text: `${r.fromNick}님이 ${r.nationName}의 주민으로 초대했어요.`, warn };
  }
  if (r.type === 'call') {
    return { title: '참전 요청', text: `${josa(r.nationName, '이', '가')} ${r.warName || '전쟁'}에 함께 싸우자고 참전을 요청했어요.`, warn: '수락하면 전쟁에 함께해요. 전투 턴마다 전쟁 유지비가 들고, 전쟁 중에는 일꾼이 늘지 않아요. 이긴 쪽이 되면 외교력 +25.' };
  }
  if (r.type === 'ally') {
    return { title: '동맹 제안', text: `${josa(r.nationName, '이', '가')} 동맹을 제안했어요. 동맹국끼리는 전쟁할 수 없고, 전쟁이 나면 서로 참전을 요청할 수 있어요.`, warn: null };
  }
  const gain = tradeGainPreview(r.from);
  return { title: '무역 협정 제안', text: `${josa(r.nationName, '이', '가')} 무역 협정을 제안했어요.${gain ? ` 우리 나라는 생산할 때마다 금화 +${gain}을 벌어요.` : ''}`, warn: null };
}
const REQ_ICON = { invite: 'mail', trade: 'trade', ally: 'ally', call: 'war', peace: 'peace' };
const minutesLeft = (r) => Math.max(0, Math.ceil((r.expiresAt - (Date.now() + clockSkew)) / 60000));
function renderRequests() {
  const box = $('requests');
  const ids = new Set(S.requests.incoming.map((r) => r.id));
  for (const [id, card] of reqCards) if (!ids.has(id)) { card.el.remove(); reqCards.delete(id); }
  for (const r of S.requests.incoming) {
    const t = requestText(r);
    let card = reqCards.get(r.id);
    if (!card) {
      const accept = h('button', { class: 'primary small', type: 'button' }, '수락');
      const decline = h('button', { class: 'ghost small', type: 'button' }, '거절');
      const time = h('small', { class: 'req-time' });
      const text = h('p');
      const warn = h('p', { class: 'req-warn' });
      const el = h('div', { class: 'req-card' },
        h('div', { class: 'req-title' }, icon(REQ_ICON[r.type] || 'bell'), t.title, time),
        text, warn, h('div', { class: 'req-actions' }, decline, accept));
      accept.addEventListener('click', async () => {
        const cur = requestText(r);
        if (r.type === 'invite' && isRuler() && !(await confirmBox({ title: '나라를 합칠까요?', text: cur.warn, ok: '수락하기', danger: true }))) return;
        accept.disabled = decline.disabled = true;
        const res = await act('respond', { id: r.id, accept: true });
        if (res && r.type === 'invite') toast(`${r.nationName}의 주민이 되었어요! 나라 관리에서 함께 나라를 키워 보세요.`, 'good');
        if (res && r.type === 'ally') toast(`${josa(r.nationName, '과', '와')} 동맹을 맺었어요!`, 'good');
        if (res && r.type === 'call') { toast(`${r.warName}에 참전했어요! 나라 관리 › 전쟁에서 상황을 볼 수 있어요.`, 'war'); G.warView && nationWin.open('war'); }
        if (!res) accept.disabled = decline.disabled = false;
        renderAll();
      });
      decline.addEventListener('click', async () => {
        accept.disabled = decline.disabled = true;
        if (!(await act('respond', { id: r.id, accept: false }))) accept.disabled = decline.disabled = false;
      });
      card = { el, time, text, warn };
      reqCards.set(r.id, card);
      box.append(el);
      play('msg');
    }
    card.text.textContent = t.text;
    card.warn.textContent = t.warn || '';
    card.warn.hidden = !t.warn;
    card.time.textContent = `${minutesLeft(r)}분 남음`;
  }
}
function tradeGainPreview(fromPid) {
  const my = myNationPid();
  if (!my || !nation(my) || !nation(fromPid)) return 0;
  const ctx = ctxOf(my);
  const sea = C[nation(fromPid).country].c !== C[nation(my).country].c;
  const with1 = R.nationStats(nation(my), { ...ctx, routes: [...ctx.routes, { sea }] });
  return with1.routeGold - stats(my).routeGold;
}

function updateGlobe() {
  const wonderLabels = G.wondersView.labelsByCountry();
  // 전쟁: 전쟁 중인 나라, 임시 점령된 땅(빗금), 싸움터, 전선
  const wars = WR.live(S.war && S.war.wars);
  const fighting = new Set();
  for (const w of wars) if (w.status === 'active') for (const p of [...w.sides.att, ...w.sides.def]) fighting.add(p);
  globe.setWar(C.map((c) => {
    const owner = ownerOf(c.id);
    const o = { atWar: !!owner && fighting.has(owner) };
    const occ = WR.landInWar(wars, c.id);
    if (occ) {
      const by = occ.w[occ.by];
      o.mode = occ.held ? 'held' : 'front';
      o.color = player(by) ? player(by).color : '#ff5a52';
      o.progress = occ.held ? 1 : occ.p / 100;
    }
    return o;
  }));
  const wx = { wars: S.war ? S.war.wars : [], landsOf: (pid) => (nation(pid) ? landsOf(pid) : []), contOf: (cid) => C[cid].c, origins: (S.war && S.war.origins) || {} };
  const lines = [];
  for (const w of wars) {
    if (w.status !== 'active') continue;
    const side = w.front ? w.front.by : 'att';
    const to = w.front ? w.front.cid : WR.pickTarget(w, 'att', wx);
    const from = nation(w[side]);
    if (from && to !== null && to !== undefined) lines.push([from.country, to]);
  }
  globe.setWarLines(lines);
  globe.setOwnership(C.map((c) => {
    const st = statusOf(c.id);
    return st.kind === 'free' ? null : { color: st.color, mine: st.kind === 'mine' || st.kind === 'ours' };
  }));
  globe.setLabelInfo({
    continents: K.map((k, ci) => ({ name: k.name, sub: `빈 ${unitOf(ci)} ${freeCount(ci)} / ${totalCount(ci)}` })),
    countries: C.map((c) => {
      const st = statusOf(c.id);
      const n = st.pid && nation(st.pid);
      const wl = wonderLabels[c.id];
      const occ = WR.landInWar(wars, c.id);
      const warMeta = occ ? (occ.held ? `⚔ ${nation(occ.w[occ.by]) ? nation(occ.w[occ.by]).name : '?'} 임시 점령` : `⚔ 전투 중 · 점령 ${occ.p}%`)
        : st.pid && fighting.has(st.pid) && !st.fief ? '⚔ 전쟁 중' : '';
      const base = n && st.fief ? `${n.name}의 영지` : n ? `${G.titleOf(st.pid) ? `「${G.titleOf(st.pid)}」 ` : ''}${R.STAGES[n.stage].name}${n.citizens.length ? ` · 주민 ${n.citizens.length}` : ''}${wl ? ` · ★ ${wl.join(', ')}` : ''}` : '';
      return { name: nameOf(c.id), owner: st.text, color: st.color, kind: st.kind, war: !!warMeta, meta: warMeta ? (base ? `${warMeta} · ${base}` : warMeta) : base };
    }),
  });
  globe.setFlags(C.map((c) => {
    const pid = ownerOf(c.id);
    const p = pid && player(pid);
    const n = pid && nation(pid);
    return p && p.flag ? { flag: p.flag, stage: n ? n.stage : 0, deco: G.decoFor(pid), scale: n && n.country !== c.id ? 0.72 : undefined } : null;
  }));
  const pairs = [];
  for (const [pid, n] of Object.entries(S.nations)) {
    for (const o of n.routes) if (pid < o && S.nations[o]) pairs.push([n.country, S.nations[o].country, C[n.country].c !== C[S.nations[o].country].c]);
  }
  globe.setRoutes(pairs);
}

// 누르고 있는 동안에는 화면을 다시 그리지 않아요 (버튼이 바뀌어서 클릭이 사라지지 않게)
let pressing = false, pressAt = 0, pending = false, pendTimer = 0;
const released = () => { pressing = false; if (pending) { pending = false; setTimeout(renderAll, 0); } };
document.addEventListener('pointerdown', () => { pressing = true; pressAt = performance.now(); }, true);
document.addEventListener('pointerup', released, true);
document.addEventListener('pointercancel', released, true);
window.addEventListener('blur', released);

function renderAll() {
  if (pressing && performance.now() - pressAt < 1500) {
    pending = true;
    clearTimeout(pendTimer);
    pendTimer = setTimeout(renderAll, 1600);
    return;
  }
  byPid = new Map(S.players.map((p) => [p.pid, p]));
  statCache = new Map();
  $('onlineCount').textContent = String(S.online);
  const area = $('scrollArea');
  const keep = area.scrollTop;
  renderMe();
  renderRes();
  renderOverview();
  renderFocus();
  renderPlayers();
  renderRequests();
  updateGlobe();
  area.scrollTop = keep;
  nationWin.render();
  ranking.render();
  if (G.chat) G.chat.sync();
  G.warView.syncOffers();
}

// ======================================================================
// 지도 조작
// ======================================================================
function focusContinent(ci) {
  S.focus = ci;
  S.selected = -1;
  globe.setSelected(-1);
  globe.setFocus(ci);
  setCollapsed(false);
  renderAll();
  $('scrollArea').scrollTop = 0;
}
function showOverview() {
  S.focus = -1;
  S.selected = -1;
  globe.setSelected(-1);
  globe.setFocus(-1);
  renderAll();
}
function select(cid, fly = false) {
  S.selected = cid;
  globe.setSelected(cid);
  if (cid >= 0 && fly) globe.flyToCountry(cid);
  renderAll();
  if (cid >= 0) {
    setCollapsed(false);
    $('detail').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}
function focusCountry(cid) {
  if (S.focus !== C[cid].c) {
    S.focus = C[cid].c;
    globe.setFocus(S.focus, { fly: false });
  }
  S.selected = cid;
  globe.setSelected(cid);
  globe.flyToCountry(cid, true);
  setCollapsed(false);
  renderAll();
}

$('backBtn').addEventListener('click', showOverview);
$('meNation').addEventListener('click', () => nationWin.open());
$('openNation').addEventListener('click', () => nationWin.open());
$('openRank').addEventListener('click', () => ranking.open());
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('flagModal').hidden) { $('flagModal').hidden = true; return; }
  if (!$('descModal').hidden) { $('descModal').hidden = true; return; }
  if (G.warView.isModalOpen()) { G.warView.closeModal(); return; }
  if (!$('nameModal').hidden) { $('nameModal').hidden = true; return; }
  if (!$('authModal').hidden) return; // 로그인 창은 닫을 수 없어요
  if (!$('nickModal').hidden) { if (!$('nickCancel').hidden) closeModal(); return; }
  if (G.chat && G.chat.isOpen() && document.activeElement === $('chatInput')) return;
  if (G.notices && G.notices.isOpen()) { G.notices.close(); return; }
  if (nationWin.isOpen()) { nationWin.close(); return; }
  if (ranking.isOpen()) { ranking.close(); return; }
  if (S.selected >= 0) select(-1);
  else if (S.focus >= 0) showOverview();
});

// ---------------- 패널 (휴대폰에서는 아래 시트) ----------------
const panel = $('panel');
function setCollapsed(v) { panel.classList.toggle('collapsed', v && isMobile()); updateInset(); }
$('sheetHandle').addEventListener('click', () => setCollapsed(!panel.classList.contains('collapsed')));
function updateInset() {
  const r = panel.getBoundingClientRect();
  if (isMobile()) globe.setInset(0, Math.max(0, window.innerHeight - r.top) / 2);
  else globe.setInset(Math.max(0, window.innerWidth - r.left) / 2, 0);
}
new ResizeObserver(updateInset).observe(panel);
window.addEventListener('resize', updateInset);
updateInset();
globe.resetView();

// ======================================================================
// 닉네임 창
// ======================================================================
let modalColor = store.get('nara.color');
if (!COLORS.includes(modalColor)) modalColor = COLORS[Math.floor(Math.random() * COLORS.length)];
let modalMode = 'first';

function drawColors() {
  const box = $('colorPick');
  box.textContent = '';
  COLORS.forEach((c) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(c === modalColor), 'aria-label': `색 ${c}`, '--c': c });
    b.addEventListener('click', () => { modalColor = c; drawColors(); });
    box.append(b);
  });
}
function openModal({ mode = 'first', value = '', error = '' } = {}) {
  modalMode = mode;
  if (mode === 'rename' && S.me) modalColor = S.me.color;
  $('nickLead').textContent = mode === 'rename'
    ? `아이디 ${S.account || ''} · 새 닉네임과 색을 골라 주세요. 내 나라 이름표도 같이 바뀌어요.`
    : `${S.account || ''} 계정으로 로그인했어요. 게임에서 쓸 닉네임과 내 나라 색을 정해 주세요.`;
  $('nickLogout').textContent = mode === 'rename' ? '로그아웃' : '다른 아이디로 로그인';
  $('nickSubmit').textContent = mode === 'rename' ? '바꾸기' : '시작하기';
  $('nickCancel').hidden = mode !== 'rename';
  $('nickInput').value = value;
  $('nickError').textContent = error;
  drawColors();
  $('nickModal').hidden = false;
  setTimeout(() => $('nickInput').focus(), 50);
}
function closeModal() { $('nickModal').hidden = true; }

$('renameBtn').addEventListener('click', () => openModal({ mode: 'rename', value: S.me ? S.me.nickname : '' }));
$('nickCancel').addEventListener('click', closeModal);
$('nickLogout').addEventListener('click', async () => {
  if (S.me && !(await confirmBox({ title: '로그아웃', text: '이 기기에서 로그아웃할까요? 나라와 자원은 그대로 남고, 다시 로그인하면 이어서 할 수 있어요.', ok: '로그아웃' }))) return;
  logout();
});
$('nickForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const nickname = $('nickInput').value.trim();
  if ([...nickname].length < 2) { $('nickError').textContent = '닉네임은 2글자 이상이어야 해요.'; return; }
  $('nickSubmit').disabled = true;
  join(nickname, modalColor, (error) => {
    $('nickSubmit').disabled = false;
    if (error) { play('error'); $('nickError').textContent = error; return; }
    const first = modalMode === 'first';
    if (first) play('ok');
    closeModal();
    if (first) toast(`환영해요, ${S.me.nickname}님! 대륙을 눌러 나라를 골라 보세요.`, 'good');
    if (first) noticeView.maybeShow();
  });
});

function join(nickname, color, done) {
  socket.timeout(8000).emit('join', { nickname, color }, (err, res) => {
    if (err) return done('서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.');
    if (res.error) return done(res.error);
    S.me = res.me;
    store.set('nara.nick', res.me.nickname);
    store.set('nara.color', res.me.color);
    renderAll();
    done(null);
  });
}

// ======================================================================
// 로그인 · 회원가입
// ======================================================================
let authMode = 'login';
let legacyInfo = null; // 이 브라우저의 예전 기록 { nickname, nation }
function setAuthMode(mode) {
  authMode = mode;
  for (const b of document.querySelectorAll('#authTabs [role="tab"]')) b.setAttribute('aria-selected', String(b.dataset.mode === mode));
  const signup = mode === 'signup';
  $('authPw2Row').hidden = !signup;
  $('authPw2').required = signup;
  $('authPw').autocomplete = signup ? 'new-password' : 'current-password';
  $('authSubmit').textContent = signup ? '가입하고 시작하기' : '로그인';
  $('authLead').textContent = signup
    ? '아이디와 비밀번호를 정하면 계정이 만들어져요. 다음 화면에서 닉네임을 정해요.'
    : '로그인하면 닉네임을 정하고 나만의 나라를 세울 수 있어요. 다른 기기에서도 같은 나라로 이어서 할 수 있어요.';
  const lg = $('authLegacy');
  lg.hidden = !legacyInfo;
  if (legacyInfo) {
    const what = `'${legacyInfo.nickname}'${legacyInfo.nation ? ` (${legacyInfo.nation})` : ''}`;
    lg.textContent = signup
      ? `이 브라우저에서 쓰던 ${what} 기록을 새 계정으로 그대로 이어 받아요.`
      : `이 브라우저에 예전 기록 ${what}이 있어요. 회원가입하면 그 나라를 그대로 이어 받을 수 있어요.`;
  }
  $('authError').textContent = '';
}
function openAuth({ legacy = null, expired = false } = {}) {
  legacyInfo = legacy;
  $('nickModal').hidden = true;
  setAuthMode(legacy ? 'signup' : 'login');
  $('authId').value = store.get('nara.id') || '';
  $('authPw').value = ''; $('authPw2').value = '';
  if (expired && !legacy) $('authError').textContent = '다시 로그인해 주세요.';
  $('authModal').hidden = false;
  setTimeout(() => ($('authId').value ? $('authPw') : $('authId')).focus(), 50);
}
for (const b of document.querySelectorAll('#authTabs [role="tab"]')) b.addEventListener('click', () => { setAuthMode(b.dataset.mode); $('authId').focus(); });
$('authForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const id = $('authId').value.trim().toLowerCase();
  const password = $('authPw').value;
  const err = (t) => { play('error'); $('authError').textContent = t; };
  if (!/^[a-z0-9_]{4,16}$/.test(id)) return err('아이디는 영문 소문자, 숫자, _ 로 4~16글자예요.');
  if (password.length < 8) return err('비밀번호는 8글자 이상이어야 해요.');
  if (authMode === 'signup' && password !== $('authPw2').value) return err('비밀번호 확인이 같지 않아요.');
  $('authSubmit').disabled = true;
  const ev = authMode === 'signup' ? 'auth:signup' : 'auth:login';
  const data = authMode === 'signup' ? { id, password, legacy: legacyInfo ? legacyToken : null } : { id, password };
  socket.timeout(15000).emit(ev, data, (e2, res) => {
    $('authSubmit').disabled = false;
    if (e2) return err('서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.');
    if (res.error) return err(res.error);
    $('authPw').value = ''; $('authPw2').value = '';
    session = res.session;
    store.set('nara.session', session);
    store.set('nara.id', res.account);
    if (res.linked) { store.del('nara.token'); legacyToken = null; }
    $('authModal').hidden = true;
    applyState(res.state);
    signedIn(res, authMode === 'signup' ? (res.linked ? 'linked' : 'new') : 'login');
  });
});
// 로그인한 뒤: 닉네임이 있으면 바로 게임, 없으면 닉네임 창
function signedIn(res, how = 'auto') {
  S.account = res.account;
  $('authModal').hidden = true;
  if (res.me) {
    S.me = res.me;
    closeModal();
    renderAll();
    G.chat && G.chat.load();
    if (how === 'linked') { play('gain'); toast(`예전 기록을 이어 받았어요. 다시 만나서 반가워요, ${res.me.nickname}님!`, 'good'); }
    else if (how === 'login') { play('ok'); toast(`다시 오셨네요, ${res.me.nickname}님!`, 'good'); }
    noticeView.maybeShow(); // 아직 읽지 않은 공지가 있으면 보여 줘요
    return;
  }
  S.me = null;
  renderAll();
  if (how !== 'auto') play('ok');
  openModal({ value: '' });
}
function logout() {
  socket.timeout(5000).emit('auth:logout', { session }, () => {
    store.del('nara.session');
    location.reload();
  });
}

// ======================================================================
// 서버 연결
// ======================================================================
const socket = io();
let clockSkew = 0; // 서버 시계 - 내 시계
G.socket = socket;
const chronicle = createChronicle(G);
G.chronicle = chronicle;
const chatView = createChatView(G);
G.chat = chatView;
const noticeView = createNoticeView(G);
G.notices = noticeView;
socket.on('chronicle:new', (ev) => chronicle.onNew(ev));
socket.on('connect', () => {
  $('conn').hidden = true;
  chronicle.init();
  noticeView.load();
  socket.emit('hello', { session, legacy: legacyToken }, (res) => {
    applyState(res.state);
    chatView.load();
    if (res.account) return signedIn(res);
    // 세션이 없거나 끝났으면 로그인 창
    if (session) { store.del('nara.session'); session = null; }
    S.me = null;
    renderAll();
    openAuth({ legacy: res.legacy, expired: !!store.get('nara.id') });
  });
});
socket.on('disconnect', () => { $('conn').hidden = false; });
socket.on('state', (st) => applyState(st));
socket.on('news', (n) => {
  if (n.kind === 'war-me') play('alarm');
  toast(n.text, n.kind === 'nation' ? 'nation' : n.kind === 'war-me' ? 'war' : n.kind || '');
});
socket.on('war:battle', (b) => G.warView.battlePopup(b));
socket.on('war:end', (e) => { play(e.winner === e.side ? 'gain' : e.winner === null ? 'msg' : 'error'); });
socket.on('requests', (r) => {
  S.requests = { incoming: r.incoming || [], outgoing: r.outgoing || [] };
  if (r.now) clockSkew = r.now - Date.now();
  renderAll();
});
socket.on('tick', ({ net, res, nextAt, workers }) => {
  // 내 나라 자원은 바로 고쳐요 (전체 상태는 조금 뒤에 와요)
  const n = nation(myNationPid());
  if (n && res) { n.res = res; n.nextAt = nextAt; if (Number.isInteger(workers)) n.workers = workers; renderAll(); }
  if (ranking.isOpen()) return;
  const r = (nationWin.isOpen() ? $('nationRes') : $('resList')).getBoundingClientRect();
  const parts = R.ALL_RES.filter((k) => net[k]).map((k) => `${R.RES_INFO[k].name} ${signed(net[k])}`);
  if (!parts.length) return;
  const g = h('div', { class: 'gain' }, parts.join('  '));
  g.style.left = `${Math.max(8, r.left)}px`;
  g.style.top = `${r.top - 6}px`;
  document.body.append(g);
  setTimeout(() => g.remove(), 1700);
});

function applyState(st) {
  if (!st) return;
  S.players = st.players;
  S.nations = st.nations || {};
  S.wonders = st.wonders || {};
  S.ach = st.achievements || { byNation: {}, firsts: {}, holders: {} };
  S.war = st.war || { mil: {} };
  for (const [pid, n] of Object.entries(S.nations)) {
    const fx = {};
    for (const src of G.fxSources) for (const [k, v] of Object.entries(src(pid))) fx[k] = (fx[k] || 0) + v;
    n.fxExtra = fx;
  }
  // 주인이 바뀐 땅은 지구본에서 반짝여요 (처음 받을 때는 빼고)
  const changed = [];
  if (S.ownersReady) {
    const before = S.owners || {}, after = st.owners || {};
    for (const cid of new Set([...Object.keys(before), ...Object.keys(after)])) if (before[cid] !== after[cid]) changed.push(Number(cid));
  }
  S.ownersReady = true;
  S.owners = st.owners;
  S.online = st.online;
  if (st.tickMs) tickMs = st.tickMs;
  if (st.now) clockSkew = st.now - Date.now();
  if (changed.length) globe.flash(changed);
  if (S.me) {
    const mine = st.players.find((p) => p.pid === S.me.pid);
    if (mine) S.me = { ...S.me, nickname: mine.nickname, color: mine.color, flag: mine.flag, role: mine.role, nation: mine.nation, country: mine.country, countryName: mine.countryName };
  }
  renderAll();
}

setInterval(() => {
  updateCountdown();
  // 다음 전투까지 남은 시간
  const now = Date.now() + clockSkew;
  document.querySelectorAll('[data-countdown]').forEach((el) => { el.textContent = leftText(Number(el.dataset.countdown) - now); });
  for (const r of S.requests.incoming) { const c = reqCards.get(r.id); if (c) c.time.textContent = `${minutesLeft(r)}분 남음`; }
}, 1000);

renderAll();

// ======================================================================
// 나라 이름 짓기
// ======================================================================
function openNameModal() {
  const n = nation(myNationPid());
  if (!n || !isRuler()) return;
  const c = C[n.country];
  $('nameLead').textContent = `지금 이름은 '${n.name}'이에요. 땅 이름은 '${c.name}'이에요. 다른 사람들에게도 새 이름으로 보여요. 비워 두면 땅 이름으로 돌아가요.`;
  $('nameInput').value = S.me.countryName || '';
  $('nameError').textContent = '';
  $('nameModal').hidden = false;
  setTimeout(() => $('nameInput').focus(), 50);
}
$('nameCancel').addEventListener('click', () => { $('nameModal').hidden = true; });
$('nameForm').addEventListener('submit', (e) => {
  e.preventDefault();
  $('nameSubmit').disabled = true;
  socket.timeout(8000).emit('setName', { name: $('nameInput').value }, (err, res) => {
    $('nameSubmit').disabled = false;
    if (err) { play('error'); $('nameError').textContent = '서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.'; return; }
    if (res.error) { play('error'); $('nameError').textContent = res.error; return; }
    play('ok');
    S.me = { ...S.me, ...res.me };
    $('nameModal').hidden = true;
    renderAll();
  });
});

// ======================================================================
// 나라 소개 쓰기 (군주): 줄바꿈 가능, 300글자까지 (서버가 다시 검사해요)
// ======================================================================
function openDescModal() {
  const n = nation(myNationPid());
  if (!n || !isRuler()) return;
  $('descLead').textContent = `${josa(n.name, '을', '를')} 소개해 보세요. 다른 사람들이 지도에서 우리 나라를 누르면 이 글을 읽어요. ${R.DESC.lines}줄까지 쓸 수 있어요.`;
  $('descInput').value = n.desc || '';
  $('descError').textContent = '';
  descCount();
  $('descModal').hidden = false;
  setTimeout(() => $('descInput').focus(), 50);
}
function descCount() {
  const len = [...$('descInput').value.trim()].length;
  $('descCount').textContent = `${len} / ${R.DESC.max}`;
  $('descCount').classList.toggle('over', len > R.DESC.max);
}
$('descInput').addEventListener('input', descCount);
$('descCancel').addEventListener('click', () => { $('descModal').hidden = true; });
$('descForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const check = R.cleanDesc($('descInput').value);
  if (check.error) { play('error'); $('descError').textContent = check.error; return; }
  $('descSubmit').disabled = true;
  socket.timeout(8000).emit('setDesc', { text: $('descInput').value }, (err, res) => {
    $('descSubmit').disabled = false;
    if (err) { play('error'); $('descError').textContent = '서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.'; return; }
    if (res.error) { play('error'); $('descError').textContent = res.error; return; }
    play('ok');
    $('descModal').hidden = true;
    toast(check.text ? '나라 소개를 저장했어요. 지도에서 우리 나라를 누르면 누구나 볼 수 있어요.' : '나라 소개를 지웠어요.', 'good');
    renderAll();
  });
});

// ======================================================================
// 국기 그리기
// ======================================================================
const fc = $('flagCanvas');
const fctx = fc.getContext('2d');
let grid = new Uint8Array(FLAG_W * FLAG_H);
let paint = 2, tool = 'brush', undoStack = [], painting = false;

function nearestPalette(hex) {
  const v = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const t = v(hex);
  let best = 0, bd = Infinity;
  FLAG_PALETTE.forEach((c, i) => { const d = v(c).reduce((a, x, k) => a + (x - t[k]) ** 2, 0); if (d < bd) { bd = d; best = i; } });
  return best;
}
function drawGrid() {
  const cw = fc.width / FLAG_W, ch = fc.height / FLAG_H;
  for (let i = 0; i < grid.length; i++) {
    fctx.fillStyle = FLAG_PALETTE[grid[i]];
    fctx.fillRect((i % FLAG_W) * cw, Math.floor(i / FLAG_W) * ch, cw, ch);
  }
  fctx.strokeStyle = 'rgba(0,0,0,0.08)';
  fctx.lineWidth = 1;
  fctx.beginPath();
  for (let x = 1; x < FLAG_W; x++) { fctx.moveTo(x * cw + 0.5, 0); fctx.lineTo(x * cw + 0.5, fc.height); }
  for (let y = 1; y < FLAG_H; y++) { fctx.moveTo(0, y * ch + 0.5); fctx.lineTo(fc.width, y * ch + 0.5); }
  fctx.stroke();
}
function drawPalette() {
  const box = $('flagPalette');
  box.textContent = '';
  FLAG_PALETTE.forEach((c, i) => {
    const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(i === paint), 'aria-label': `물감 ${i + 1}`, '--c': c });
    b.addEventListener('click', () => { paint = i; drawPalette(); });
    box.append(b);
  });
}
function cellAt(e) {
  const r = fc.getBoundingClientRect();
  const x = Math.floor(((e.clientX - r.left) / r.width) * FLAG_W);
  const y = Math.floor(((e.clientY - r.top) / r.height) * FLAG_H);
  return x >= 0 && y >= 0 && x < FLAG_W && y < FLAG_H ? [x, y] : null;
}
function floodFill(x, y) {
  const from = grid[y * FLAG_W + x];
  if (from === paint) return;
  const stack = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop();
    if (cx < 0 || cy < 0 || cx >= FLAG_W || cy >= FLAG_H || grid[cy * FLAG_W + cx] !== from) continue;
    grid[cy * FLAG_W + cx] = paint;
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
}
function applyTool(e) {
  const c = cellAt(e);
  if (!c) return;
  const [x, y] = c;
  if (tool === 'fill') floodFill(x, y);
  else {
    const r = tool === 'big' ? 1 : 0;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < FLAG_W && ny < FLAG_H) grid[ny * FLAG_W + nx] = paint;
    }
  }
  drawGrid();
}
fc.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  undoStack.push(grid.slice());
  if (undoStack.length > 30) undoStack.shift();
  painting = tool !== 'fill';
  fc.setPointerCapture(e.pointerId);
  applyTool(e);
});
fc.addEventListener('pointermove', (e) => { if (painting) applyTool(e); });
fc.addEventListener('pointerup', () => { painting = false; });
fc.addEventListener('pointercancel', () => { painting = false; });
document.querySelectorAll('.tool[data-tool]').forEach((b) => b.addEventListener('click', () => {
  tool = b.dataset.tool;
  document.querySelectorAll('.tool[data-tool]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
}));
$('flagUndo').addEventListener('click', () => { if (undoStack.length) { grid = undoStack.pop(); drawGrid(); } });
$('flagClear').addEventListener('click', () => { undoStack.push(grid.slice()); grid.fill(paint); drawGrid(); });

function openFlagModal() {
  if (!S.me) return;
  if (S.me.flag) grid = Uint8Array.from(S.me.flag, (ch) => parseInt(ch, 16));
  else {
    // 처음엔 내 색 바탕에 흰 줄 하나
    grid = new Uint8Array(FLAG_W * FLAG_H).fill(nearestPalette(S.me.color));
    for (let x = 0; x < FLAG_W; x++) for (let y = 8; y < 12; y++) grid[y * FLAG_W + x] = 0;
  }
  undoStack = [];
  $('flagError').textContent = '';
  drawPalette();
  drawGrid();
  $('flagModal').hidden = false;
}
$('flagCancel').addEventListener('click', () => { $('flagModal').hidden = true; });
$('flagSubmit').addEventListener('click', () => {
  const flag = Array.from(grid, (v) => v.toString(16)).join('');
  $('flagSubmit').disabled = true;
  socket.timeout(8000).emit('setFlag', { flag }, (err, res) => {
    $('flagSubmit').disabled = false;
    if (err) { play('error'); $('flagError').textContent = '서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.'; return; }
    if (res.error) { play('error'); $('flagError').textContent = res.error; return; }
    play('gain');
    S.me = { ...S.me, ...res.me };
    $('flagModal').hidden = true;
    renderAll();
    const n = nation(myNationPid());
    if (n && isRuler()) globe.flyToCountry(n.country);
  });
});
