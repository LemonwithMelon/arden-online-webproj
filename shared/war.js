// 아르덴 온라인 - 군사·동맹·전쟁 규칙 (서버와 브라우저가 함께 써요)
// 숫자를 바꾸면 서버와 화면에 똑같이 적용돼요. 바꾼 뒤에는 서버를 다시 켜고 브라우저를 새로고침하세요.
import { STAGES, levelOf, canAfford, missing } from './rules.js';

// ======================================================================
// 전쟁 기본 규칙
// ======================================================================
export const WAR = {
  minStage: 1,                 // 소도시부터 전쟁할 수 있어요 (마을은 보호)
  maxTurns: 30,                // 이만큼 전투하면 자동으로 휴전해요
  ceasefireTurns: 5,           // 휴전(중재) 기간: 이 안에 협정이 없으면 중재안대로 끝나요
  protectMs: 30 * 60_000,      // 전쟁에 진 나라는 30분 동안 공격받지 않아요
  cooldownMs: 10 * 60_000,     // 전쟁이 끝난 나라는 10분 동안 새 전쟁을 선포할 수 없어요
  revengeMs: 24 * 3_600_000,   // 보복 전쟁은 공격받은 뒤 24시간 안에
  offerMs: 10 * 60_000,        // 평화 협정 제안은 10분 동안 유효해요
  maxAllies: 3,                // 동맹은 3개 나라까지
  aggressorMerit: -20,         // 전쟁을 선포하면 외교력 -20 (침략 악명)
  allyMerit: 25,               // 이긴 쪽으로 참전한 동맹국 외교력 +25
  winMerit: 10,                // 이긴 나라 외교력 +10
  spoils: 0.5,                 // 멸망시킨 나라 자원의 절반을 가져가요
  surrenderGold: 0.25,         // 항복하면 금화의 25%를 내요
  capitalPenalty: 0.35,        // 수도가 임시 점령되면 모든 생산 -35%
  lootPct: 0.05,               // 약탈 전쟁: 이길 때마다 상대 자원 5%
  lootMax: 300,                // 약탈은 한 번에 자원마다 300까지
  maxLead: 2,                  // 한 나라가 앞장서서(선포하거나 선포받아) 치르는 전쟁은 2개까지
  workerLoss: { lose: 0.15, win: 0.05, draw: 0.08 }, // 전쟁이 끝나면 일꾼(인구)이 이만큼 줄어요
  keepEnded: 20,               // 끝난 전쟁 기록은 20개까지 남겨요
};

// ======================================================================
// 사기·보급·전쟁 피로도·국가 불안정 (나라마다, 전투 턴마다 바뀌어요)
// ======================================================================
export const MORALE = { regen: 8, hqRegen: 2, win: 3, lose: 6, loseBig: 10, unpaid: 5 };
export const SUPPLY = { regen: 12, depotRegen: 3, drain: 8, depotCut: 1, minDrain: 3, unpaid: 12 };
export const FATIGUE = { leader: 2, ally: 1, max: 50, decay: 3 };
export const INSTAB = { lose: 20, loseAlly: 8, win: 6, winAlly: 3, draw: 10, decay: 1, max: 30 };
// 전쟁 피로도가 쌓이면 사기 최대치가 낮아져요
export const moraleMax = (m) => Math.max(40, Math.round(100 - (m.fatigue || 0) / 2));

export function newMil(now = Date.now()) {
  return { morale: 100, supply: 100, fatigue: 0, instab: 0, protectUntil: 0, cooldownUntil: 0, peaceSince: now, merit: 0, wins: 0, losses: 0, defended: 0, lastAttacked: {} };
}

// 생산에 주는 영향: 피로도 1마다 -0.4%, 불안정 1마다 -1%
export function milFx(m) {
  if (!m) return {};
  const pct = (m.fatigue || 0) * 0.004 + (m.instab || 0) * 0.01;
  return pct > 0 ? { prodPct: -Math.round(pct * 1000) / 1000 } : {};
}

// 평화로운 턴: 사기·보급이 차오르고 피로도·불안정이 줄어요
export function peaceTurn(m, n) {
  m.morale = Math.min(moraleMax(m), (m.morale ?? 100) + MORALE.regen + levelOf(n, 'hq') * MORALE.hqRegen);
  m.supply = Math.min(100, (m.supply ?? 100) + SUPPLY.regen + levelOf(n, 'depot') * SUPPLY.depotRegen);
  m.fatigue = Math.max(0, (m.fatigue || 0) - FATIGUE.decay);
  m.instab = Math.max(0, (m.instab || 0) - INSTAB.decay);
}

// ======================================================================
// 전투력
// ======================================================================
export const ALLY_SHARE = 0.7;  // 동맹국은 군사력의 70%로 싸워요 (먼 원정)
export const econFactor = (s) => 1 + Math.min(0.25, (s.econ || 0) / 4000);      // 경제력이 높으면 최대 +25%
export const moraleFactor = (m) => 0.6 + (0.4 * Math.max(0, m?.morale ?? 100)) / 100; // 사기 0이면 60%
export const supplyFactor = (m) => 0.5 + (0.5 * Math.max(0, m?.supply ?? 100)) / 100; // 보급 0이면 50%
// s: nationStats 결과, m: 사기·보급 상태
export function fightPower(s, m, ally = false) {
  return Math.round(s.military * moraleFactor(m) * supplyFactor(m) * econFactor(s) * (ally ? ALLY_SHARE : 1));
}

// 지형 (대륙 번호 순서): 그 대륙의 땅을 지킬 때 방어 배수, 공격하는 쪽 보급 소모
export const TERRAIN = [
  { name: '평원', def: 1.0, drain: 0, desc: '평평한 땅이라 지형 보너스가 없어요' },
  { name: '사막', def: 1.05, drain: 2, desc: '방어 +5%, 공격하는 쪽 보급 소모 +2' },
  { name: '빙원', def: 1.2, drain: 1, desc: '방어 +20%, 공격하는 쪽 보급 소모 +1' },
  { name: '숲', def: 1.15, drain: 0, desc: '방어 +15%' },
  { name: '화산 지대', def: 1.1, drain: 1, desc: '방어 +10%, 공격하는 쪽 보급 소모 +1' },
  { name: '섬', def: 1.25, drain: 1, desc: '바다를 건너야 해서 방어 +25%' },
  { name: '수정 고원', def: 1.1, drain: 0, desc: '방어 +10%' },
  { name: '성채 언덕', def: 1.1, drain: 1, desc: '작은 성이 많아서 방어 +10%, 공격하는 쪽 보급 소모 +1' },
];
export const terrainOf = (cont) => TERRAIN[cont] || TERRAIN[0];
export const OVERSEAS = 0.85, OVERSEAS_PORT = 0.95; // 다른 대륙의 땅을 공격하면 약해져요 (항구가 있으면 덜)
export const FIEF_DEF = 0.5;                       // 수도가 아닌 땅(영지)을 지킬 때 방어력은 절반

// 지키는 땅의 방어 점수
export function guardOf(s, cont, isCapital) {
  return Math.round(s.defense * (isCapital ? 1 : FIEF_DEF) * terrainOf(cont).def);
}

// 한 번의 전투: 양쪽 점수에 운(0.6~1.4배)을 곱해서 높은 쪽이 이겨요.
// 그래서 힘이 센 나라가 유리하지만 늘 이기지는 않아요 (힘이 1.3배면 약 4번 중 3번).
export const LUCK = { lo: 0.6, span: 0.8 };
export function resolveBattle(attPower, defPower, rng = Math.random) {
  const a = Math.max(1, Math.round(attPower * (LUCK.lo + rng() * LUCK.span)));
  const d = Math.max(1, Math.round(defPower * (LUCK.lo + rng() * LUCK.span)));
  const winner = a >= d ? 'att' : 'def';
  const margin = Math.abs(a - d) / Math.max(a, d);
  return { a, d, winner, margin };
}
// 이긴 차이가 클수록 점령 진행도가 많이 올라요 (10~50%)
export const progressGain = (margin, mult = 1) => Math.max(5, Math.round((10 + 40 * Math.min(1, margin)) * mult));

// ======================================================================
// 전쟁 비용
// ======================================================================
const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
// 전투 턴마다 드는 전쟁 유지비 (보급 창고가 있으면 줄어요)
export function warUpkeep(s, n) {
  const cut = 1 - Math.min(0.4, levelOf(n, 'depot') * 0.06);
  return { gold: Math.round((4 + s.military * 0.05) * cut), food: Math.round((3 + s.military * 0.04) * cut) };
}
// 전투 턴마다 보급이 줄어드는 양
export const supplyDrain = (n, extra = 0) => Math.max(SUPPLY.minDrain, SUPPLY.drain - levelOf(n, 'depot') * SUPPLY.depotCut) + extra;

// ======================================================================
// 전쟁 명분
// ======================================================================
export const CASUS = [
  { id: 'border', name: '영토 분쟁', short: '영토 전쟁', desc: '같은 대륙에 있는 이웃 나라의 땅을 두고 싸워요.', effect: '점령 속도 +20%', need: '같은 대륙에 상대 나라의 땅이 있어야 해요.', cost: 1, prog: 1.2, morale: 0 },
  { id: 'plunder', name: '자원 확보', short: '약탈 전쟁', desc: '상대의 자원을 빼앗으려고 싸워요.', effect: '이길 때마다 상대 자원 5% 약탈 · 점령 속도 -30% · 비용 20% 할인', need: '어느 나라에나 쓸 수 있어요.', cost: 0.8, prog: 0.7, morale: 0, loot: true },
  { id: 'revenge', name: '보복 전쟁', short: '보복 전쟁', desc: '우리를 공격했거나 땅을 빼앗아 간 나라에 되갚아 줘요.', effect: '사기 +15 · 비용 반값', need: '24시간 안에 우리에게 전쟁을 선포했거나 우리 땅을 가져간 나라여야 해요.', cost: 0.5, prog: 1, morale: 15 },
  { id: 'hegemony', name: '패권 전쟁', short: '패권 전쟁', desc: '우리보다 강한 나라에 도전해 세계의 패권을 다퉈요.', effect: '이기면 외교력 +40 · 사기 +5 · 비용 1.5배', need: '종합 국력이 우리보다 높은 나라여야 해요.', cost: 1.5, prog: 1, morale: 5, merit: 40 },
  { id: 'independence', name: '독립 전쟁', short: '독립 전쟁', desc: '빼앗긴 옛 땅을 되찾아 독립시켜요.', effect: '옛 땅만 노려요 · 점령 속도 +30% · 사기 +25 · 비용 반값', need: '상대가 원래 우리 땅이었던 곳을 가지고 있어야 해요.', cost: 0.5, prog: 1.3, morale: 25 },
];
export const CB = Object.fromEntries(CASUS.map((c) => [c.id, c]));

// 전쟁 선포 비용
export function declareCost(n, cb) {
  const m = CB[cb] ? CB[cb].cost : 1;
  return { gold: round5((150 + 100 * n.stage) * m), food: round5((80 + 40 * n.stage) * m) };
}

// ======================================================================
// 평화 협정
// ======================================================================
export const TREATIES = [
  { id: 'white', name: '무조건 평화', desc: '양쪽 모두 전쟁을 끝내요. 임시 점령한 땅은 원래 주인에게 돌아가요.' },
  { id: 'cede', name: '영토 할양', desc: '임시 점령된 땅의 주인을 바꾸고 전쟁을 끝내요. 마지막 땅까지 넘기면 그 나라는 멸망해요.' },
  { id: 'gold', name: '금화 배상', desc: '한쪽이 금화를 내고 전쟁을 끝내요. 임시 점령한 땅은 돌아가요.' },
  { id: 'res', name: '자원 배상', desc: '한쪽이 식량·목재·광물을 내고 전쟁을 끝내요. 임시 점령한 땅은 돌아가요.' },
  { id: 'indep', name: '독립 승인', desc: '예전에 빼앗은 상대의 옛 땅을 모두 돌려주고 독립을 인정해요.' },
  { id: 'surrender', name: '항복', desc: '진 쪽이 이긴 쪽 조건을 모두 받아들여요: 임시 점령된 땅을 모두 넘기고 금화의 25%를 내요.' },
];
export const TREATY = Object.fromEntries(TREATIES.map((t) => [t.id, t]));

// ======================================================================
// 동맹
// ======================================================================
export const STATUS_TEXT = { active: '교전 중', ceasefire: '휴전 중', ended: '종료' };

// ======================================================================
// 전쟁 데이터 다루기 (서버와 화면이 똑같이 써요)
// war = { id, name, cb, att, def(앞장선 두 나라 pid), sides: { att: [pid], def: [pid] }, status,
//         startedAt, endedAt, turn, ceaseTurns, front: { cid, by, p } | null, occ: { 땅: { by, owner } },
//         aim: { att, def }, score: { att, def }, costs: { pid: { gold, food } }, battles, log, offers, mediation, result }
// ======================================================================
export const other = (side) => (side === 'att' ? 'def' : 'att');
// 한국어 조사: josa('가람 왕국', '이', '가') -> '가람 왕국이'
export function josa(word, a, b) {
  const w = String(word);
  const ch = w.charCodeAt(w.length - 1);
  if (!(ch >= 0xac00 && ch <= 0xd7a3)) return `${w}${a}(${b})`;
  const fin = (ch - 0xac00) % 28;
  if (a === '으로') return w + (fin === 0 || fin === 8 ? '로' : '으로');
  return w + (fin ? a : b);
}
export const live = (wars) => (wars || []).filter((w) => w.status !== 'ended');
export function sideOf(w, pid) {
  if (w.sides.att.includes(pid)) return 'att';
  if (w.sides.def.includes(pid)) return 'def';
  return null;
}
export const warsOf = (wars, pid) => live(wars).filter((w) => sideOf(w, pid));
export const leading = (wars, pid) => live(wars).filter((w) => w.att === pid || w.def === pid);
export function enemies(wars, a, b) {
  return live(wars).some((w) => { const x = sideOf(w, a), y = sideOf(w, b); return x && y && x !== y; });
}
export function sameSide(wars, a, b) {
  return live(wars).some((w) => { const x = sideOf(w, a); return x && x === sideOf(w, b); });
}
export const warBetween = (wars, a, b) => live(wars).find((w) => (w.att === a && w.def === b) || (w.att === b && w.def === a)) || null;
// 그 땅이 지금 어느 전쟁에서 점령됐거나 싸움터인지
export function landInWar(wars, cid) {
  for (const w of live(wars)) {
    if (w.occ[cid]) return { w, held: true, by: w.occ[cid].by };
    if (w.front && w.front.cid === cid) return { w, held: false, by: w.front.by, p: w.front.p };
  }
  return null;
}
// 군사 기술 수준 (군사 분야 기술 수)
export const milTech = (n) => (n.techs || []).filter((t) => /^mil\d$/.test(t)).length;

/**
 * 공격 목표 고르기: 상대 편 대표 나라의 땅 가운데 아직 점령하지 않은 땅
 * x: { wars, landsOf(pid), contOf(cid), origins }
 * 대표가 고른 목표(aim)가 있으면 그 땅, 없으면 영지(같은 대륙 먼저) → 수도 순서
 */
export function targets(w, side, x) {
  const enemy = w[other(side)];
  const mine = x.landsOf(w[side]);
  const myConts = new Set(mine.map((c) => x.contOf(c)));
  let list = x.landsOf(enemy).filter((cid) => !w.occ[cid] && !(landInWar(x.wars, cid) && landInWar(x.wars, cid).w.id !== w.id));
  if (w.cb === 'independence' && side === 'att') list = list.filter((cid) => x.origins[cid] === w.att);
  const cap = x.landsOf(enemy)[0];
  return list.sort((a, b) => (a === cap) - (b === cap) || myConts.has(x.contOf(b)) - myConts.has(x.contOf(a)) || a - b);
}
export function pickTarget(w, side, x) {
  const list = targets(w, side, x);
  return list.includes(w.aim && w.aim[side]) ? w.aim[side] : list[0] ?? null;
}

// ======================================================================
// 전쟁 선포 검사 (화면의 확인 창과 서버가 같은 규칙을 써요)
// A, B: { pid, n: 나라, s: nationStats, lands: [땅] }, x: { wars, mil, allied(a, b), origins, contOf(cid), now }
// ======================================================================
export function casusCheck(id, A, B, x) {
  switch (id) {
    case 'border': {
      const conts = new Set(A.lands.map(x.contOf));
      return B.lands.some((c) => conts.has(x.contOf(c))) ? '' : '같은 대륙에 상대 나라의 땅이 없어요.';
    }
    case 'plunder': return '';
    case 'revenge': {
      const at = (x.mil[A.pid] && x.mil[A.pid].lastAttacked && x.mil[A.pid].lastAttacked[B.pid]) || 0;
      return at > x.now - WAR.revengeMs ? '' : '24시간 안에 우리를 공격하거나 우리 땅을 가져간 나라가 아니에요.';
    }
    case 'hegemony': return B.s.score > A.s.score ? '' : '상대 나라의 종합 국력이 우리보다 높아야 해요.';
    case 'independence': return B.lands.some((c) => x.origins[c] === A.pid) ? '' : '상대 나라가 우리의 옛 땅을 가지고 있지 않아요.';
    default: return '없는 전쟁 명분이에요.';
  }
}
export function declareCheck(A, B, cb, x) {
  const cost = declareCost(A.n, cb);
  const fail = (reason, extra = {}) => ({ ok: false, reason, cost, ...extra });
  if (!CB[cb]) return fail('전쟁 명분을 골라 주세요.');
  if (!A.n || !B.n || A.pid === B.pid) return fail('전쟁할 수 없는 나라예요.');
  if (A.n.stage < WAR.minStage) return fail(`우리 나라가 ${STAGES[WAR.minStage].name}가 되어야 전쟁할 수 있어요.`, { locked: true });
  if (B.n.stage < WAR.minStage) return fail(`상대 나라는 아직 ${STAGES[B.n.stage].name}이라 보호받고 있어요.`, { locked: true });
  const mA = x.mil[A.pid] || {}, mB = x.mil[B.pid] || {};
  if ((mA.cooldownUntil || 0) > x.now) return fail(`전쟁이 끝난 지 얼마 안 돼서 ${Math.ceil((mA.cooldownUntil - x.now) / 60000)}분 뒤에 선포할 수 있어요.`, { locked: true });
  if ((mB.protectUntil || 0) > x.now) return fail(`상대 나라는 전쟁에서 회복하는 중이라 ${Math.ceil((mB.protectUntil - x.now) / 60000)}분 동안 공격할 수 없어요.`, { locked: true });
  if (x.allied(A.pid, B.pid)) return fail('동맹국에는 전쟁을 선포할 수 없어요. 먼저 동맹을 끊어야 해요.', { locked: true });
  if (enemies(x.wars, A.pid, B.pid)) return fail('이미 이 나라와 전쟁 중이에요.', { locked: true });
  if (sameSide(x.wars, A.pid, B.pid)) return fail('함께 싸우고 있는 나라예요.', { locked: true });
  if (leading(x.wars, A.pid).length >= WAR.maxLead) return fail(`앞장서서 치르는 전쟁은 ${WAR.maxLead}개까지예요.`, { locked: true });
  if (leading(x.wars, B.pid).length >= WAR.maxLead) return fail('상대 나라는 이미 전쟁을 여러 개 치르고 있어요.', { locked: true });
  const why = casusCheck(cb, A, B, x);
  if (why) return fail(why, { cbFail: true });
  if (!canAfford(A.n.res, cost)) return fail(`${missing(A.n.res, cost).join(', ')} 더 필요해요.`);
  return { ok: true, cost };
}

// 승리 확률 어림 (두 전투력에 운을 곱해 비교)
export function winChance(a, d) {
  if (a <= 0) return 0;
  if (d <= 0) return 1;
  let win = 0;
  const N = 40, u = (i) => LUCK.lo + ((i + 0.5) / N) * LUCK.span;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (a * u(i) >= d * u(j)) win++;
  return win / (N * N);
}

// ======================================================================
// 평화 협정 검사와 설명
// x: { nationOf(pid), nameOf(pid), landName(cid), ownerOf(cid), origins }
// terms: cede { lands } · gold { payer, amount } · res { payer, food, wood, ore } · indep { to } · surrender { by }
// ======================================================================
const isSide = (v) => v === 'att' || v === 'def';
const int = (v, hi) => (Number.isInteger(v) && v >= 0 && v <= hi ? v : null);
export function heldLands(w, by) { return Object.entries(w.occ).filter(([, o]) => !by || o.by === by).map(([cid]) => Number(cid)); }
// 독립 승인으로 돌려받는 땅: to 편 나라가 원래 주인이고 지금 다른 편 나라가 가진 땅
export function indepLands(w, to, x) {
  const from = other(to);
  return Object.entries(x.origins).filter(([cid, o]) => w.sides[to].includes(o) && w.sides[from].includes(x.ownerOf(Number(cid)))).map(([cid]) => Number(cid));
}
export function treatyCheck(w, kind, raw, x) {
  const t = raw && typeof raw === 'object' ? raw : {};
  const bad = (reason) => ({ ok: false, reason });
  if (!TREATY[kind]) return bad('없는 협정이에요.');
  let terms = {};
  if (kind === 'cede') {
    const held = heldLands(w);
    const lands = Array.isArray(t.lands) && t.lands.length ? t.lands.filter((c) => held.includes(c)) : held;
    if (!held.length) return bad('이 전쟁에서 임시 점령한 땅이 없어요.');
    if (!lands.length) return bad('넘길 땅을 골라 주세요 (임시 점령된 땅만).');
    terms = { lands: [...new Set(lands)] };
  } else if (kind === 'gold') {
    const amount = int(t.amount, 1e6);
    if (!isSide(t.payer) || !amount || amount < 10) return bad('배상할 금화를 10개 이상 정해 주세요.');
    const n = x.nationOf(w[t.payer]);
    if (!n || (n.res.gold || 0) < amount) return bad('내야 하는 나라의 금화가 모자라요.');
    terms = { payer: t.payer, amount };
  } else if (kind === 'res') {
    const food = int(t.food ?? 0, 1e6), wood = int(t.wood ?? 0, 1e6), ore = int(t.ore ?? 0, 1e6);
    if (!isSide(t.payer) || food === null || wood === null || ore === null || food + wood + ore < 10) return bad('배상할 자원을 정해 주세요.');
    const n = x.nationOf(w[t.payer]);
    if (!n || (n.res.food || 0) < food || (n.res.wood || 0) < wood || (n.res.ore || 0) < ore) return bad('내야 하는 나라의 자원이 모자라요.');
    terms = { payer: t.payer, food, wood, ore };
  } else if (kind === 'indep') {
    if (!isSide(t.to)) return bad('독립을 인정받을 쪽을 정해 주세요.');
    if (!indepLands(w, t.to, x).length) return bad('돌려줄 옛 땅이 없어요.');
    terms = { to: t.to };
  } else if (kind === 'surrender') {
    if (!isSide(t.by)) return bad('항복하는 쪽을 정해 주세요.');
    terms = { by: t.by };
  }
  return { ok: true, terms };
}
// 협정에서 이긴 쪽 ('att' | 'def' | null: 비김)
export function treatyWinner(w, kind, terms, x) {
  if (kind === 'gold' || kind === 'res') return other(terms.payer);
  if (kind === 'surrender') return other(terms.by);
  if (kind === 'indep') return terms.to;
  if (kind === 'cede') {
    let a = 0, d = 0;
    for (const c of terms.lands) (w.occ[c] && w.occ[c].by === 'att' ? a++ : d++);
    return a > d ? 'att' : d > a ? 'def' : null;
  }
  return null;
}
export function treatyText(w, kind, terms, x) {
  const nm = (side) => x.nameOf(w[side]) || '?';
  switch (kind) {
    case 'white': return '무조건 평화: 임시 점령한 땅은 모두 돌려주고 전쟁을 끝내요.';
    case 'cede': return `영토 할양: ${terms.lands.map((c) => `${x.landName(c)} → ${nm(w.occ[c] ? w.occ[c].by : 'att')}`).join(', ')}`;
    case 'gold': return `금화 배상: ${josa(nm(terms.payer), '이', '가')} 금화 ${terms.amount.toLocaleString('ko-KR')}개를 내요.`;
    case 'res': return `자원 배상: ${josa(nm(terms.payer), '이', '가')} ${[['food', '식량'], ['wood', '목재'], ['ore', '광물']].filter(([k]) => terms[k]).map(([k, l]) => `${l} ${terms[k].toLocaleString('ko-KR')}`).join(', ')}만큼 내요.`;
    case 'indep': return `독립 승인: ${nm(terms.to)}의 옛 땅(${indepLands(w, terms.to, x).map(x.landName).join(', ') || '없음'})을 돌려줘요.`;
    case 'surrender': return `항복: ${josa(nm(terms.by), '이', '가')} 항복해요. 임시 점령된 땅을 모두 넘기고 금화의 ${Math.round(WAR.surrenderGold * 100)}%를 내요.`;
    default: return '';
  }
}
// 오래 끌면 중재안: 점령한 땅이 있으면 할양, 아니면 많이 이긴 쪽이 배상받고, 비슷하면 무조건 평화
export function mediationFor(w, x) {
  const held = heldLands(w);
  if (held.length) return { kind: 'cede', terms: { lands: held } };
  const diff = (w.score.att || 0) - (w.score.def || 0);
  if (Math.abs(diff) >= 4) {
    const payer = diff > 0 ? 'def' : 'att';
    const n = x.nationOf(w[payer]);
    const amount = n ? Math.floor(Math.min((n.res.gold || 0) * 0.25, 150 * (n.stage + 1)) / 10) * 10 : 0;
    if (amount >= 10) return { kind: 'gold', terms: { payer, amount } };
  }
  return { kind: 'white', terms: {} };
}
export const needStageText = () => `${STAGES[WAR.minStage].name}부터 전쟁할 수 있어요.`;
