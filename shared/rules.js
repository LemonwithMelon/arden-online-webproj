// 아르덴 온라인 - 게임 규칙
// 서버(server.js)와 브라우저(public/*.js)가 함께 쓰는 파일이에요.
// 숫자를 바꾸면 서버와 화면에 똑같이 적용돼요. 바꾼 뒤에는 서버를 다시 켜고 브라우저를 새로고침하세요.

// ---------------- 자원 ----------------
export const RES = ['gold', 'food', 'wood', 'ore'];
export const RES_INFO = {
  gold: { name: '금화', use: '건설과 거래에 써요' },
  food: { name: '식량', use: '인구를 먹여 살려요' },
  wood: { name: '목재', use: '건물을 지을 때 써요' },
  ore: { name: '광물', use: '고급 건축과 기술 연구에 써요' },
  rp: { name: '연구', use: '기술을 연구할 때 써요' },
};
export const ALL_RES = [...RES, 'rp'];

// 나라를 처음 세울 때 받는 자원
export const START_RES = { gold: 200, food: 100, wood: 200, ore: 60, rp: 0 };

// ---------------- 도시 발전 단계 ----------------
// maxLevel: 건물 최대 레벨, pop: 기본 인구, citizens: 받을 수 있는 주민 수
export const STAGES = [
  { name: '마을', maxLevel: 3, pop: 10, citizens: 2, perk: '농장·벌목장·광산·시장을 지을 수 있어요' },
  { name: '소도시', maxLevel: 5, pop: 20, citizens: 4, perk: '연구소·성벽 건설, 2단계 기술 연구',
    cost: { gold: 200, wood: 200, ore: 50 }, need: { levels: 4 } },
  { name: '대도시', maxLevel: 7, pop: 34, citizens: 6, perk: '항구 건설, 3단계 기술 연구',
    cost: { gold: 700, wood: 650, ore: 280 }, need: { levels: 12, techs: 3 } },
  { name: '수도', maxLevel: 9, pop: 52, citizens: 10, perk: '4단계 기술 연구, 무역로 +1',
    cost: { gold: 1800, wood: 1500, ore: 900 }, need: { levels: 22, techs: 7, citizens: 1 } },
  { name: '제국의 수도', maxLevel: 12, pop: 75, citizens: 20, perk: '모든 생산 +20%',
    cost: { gold: 4500, wood: 4000, ore: 2600 }, need: { levels: 36, techs: 13, citizens: 2 } },
];
export const EMPIRE_BONUS = 0.2;

// ---------------- 건물 ----------------
// per: 레벨마다 늘어나는 양, base: 1레벨 건설 비용 (레벨이 오를수록 GROWTH 배씩 비싸져요)
export const BUILDINGS = [
  { id: 'farm', name: '농장', stage: 0, base: { gold: 30, wood: 40 }, per: { food: 10 }, desc: '식량 생산량 증가' },
  { id: 'lumber', name: '벌목장', stage: 0, base: { gold: 35, food: 20 }, per: { wood: 9 }, desc: '목재 생산량 증가' },
  { id: 'mine', name: '광산', stage: 0, base: { gold: 50, wood: 60 }, per: { ore: 6 }, desc: '광물 생산량 증가' },
  { id: 'market', name: '시장', stage: 0, base: { gold: 60, wood: 80, ore: 10 }, per: { gold: 8 }, desc: '금화 생산량 증가, 시장 거래·무역 가능' },
  { id: 'lab', name: '연구소', stage: 1, base: { gold: 90, wood: 90, ore: 40 }, per: { rp: 3 }, desc: '기술 연구 효율 증가' },
  { id: 'wall', name: '성벽', stage: 1, base: { gold: 60, wood: 80, ore: 80 }, per: { def: 20 }, desc: '영토 방어력 증가' },
  { id: 'port', name: '항구', stage: 2, base: { gold: 160, wood: 220, ore: 60 }, per: { gold: 5 }, coastal: true, desc: '해상 무역 활성화' },
  // 군사 시설 (group: 'mil' 은 군사 및 방어 탭에도 보여요)
  { id: 'barracks', name: '병영', stage: 0, group: 'mil', base: { gold: 50, wood: 60, food: 30 }, per: { mil: 12 }, desc: '기본 군사력 증가 (병사 유지비가 들어요)' },
  { id: 'training', name: '훈련소', stage: 1, group: 'mil', base: { gold: 110, wood: 90, ore: 60 }, per: { milPct: 0.08 }, desc: '훈련으로 군사력 효율 증가' },
  { id: 'depot', name: '보급 창고', stage: 1, group: 'mil', base: { gold: 80, wood: 120, food: 80 }, per: { depot: 1 }, desc: '전쟁 때 보급 소모와 전쟁 비용 감소, 보급 회복 증가' },
  { id: 'hq', name: '사령부', stage: 2, group: 'mil', base: { gold: 250, wood: 200, ore: 200 }, per: { hq: 0.05 }, desc: '군사력·방어력 증가, 사기 회복 증가, 군사 유지비 감소' },
];
// 군사 시설 효과
export const BARRACKS_MIL = 12;        // 병영 1레벨: 기본 군사력 +12
export const TRAINING_PCT = 0.08;      // 훈련소 1레벨: 군사력 +8%
export const HQ_PCT = 0.05;            // 사령부 1레벨: 군사력·방어력 +5%, 군사 유지비 -5%
export const MIL_UPKEEP = { barracks: { gold: 1, food: 1.5 }, training: { gold: 1 }, hq: { gold: 2 } }; // 레벨마다 생산할 때 드는 군사 유지비
export const BUILDING = Object.fromEntries(BUILDINGS.map((b) => [b.id, b]));
export const GROWTH = 1.5;
export const UPKEEP_PER_LEVEL = 0.5; // 건물 1레벨마다 매 분 금화 유지비

// ---------------- 기술 ----------------
export const FIELDS = [
  { id: 'agri', name: '농업', desc: '식량 생산 효율' },
  { id: 'econ', name: '경제', desc: '금화 생산 효율' },
  { id: 'build', name: '건축', desc: '건설 비용 감소' },
  { id: 'mil', name: '군사', desc: '군사력·방어력' },
  { id: 'trade', name: '무역', desc: '무역 효율·범위' },
];
// 단계별 연구 비용과 필요한 도시 단계
export const TIERS = [
  null,
  { cost: { rp: 15, gold: 40 }, stage: 0 },
  { cost: { rp: 50, gold: 150, ore: 40 }, stage: 1 },
  { cost: { rp: 130, gold: 450, ore: 150 }, stage: 2 },
  { cost: { rp: 300, gold: 1000, ore: 400 }, stage: 3 },
];
// fx 효과 이름: foodPct goldPct woodPct orePct rpPct taxPct(세금) pop(인구) foodUse(식량 소비)
// upkeep(유지비) buildCost cityCost maxLevel milPct defPct fee(시장 수수료) routes(무역로) tradePct sea(해상 무역)
// 바깥 모듈이 붙이는 효과: prodPct(모든 생산 %) flatGold flatFood flatWood flatOre(고정 생산) upkeepGold(금화 유지비)
export const TECHS = [
  { id: 'agri1', field: 'agri', tier: 1, name: '관개 수로', desc: '식량 생산 +20%', fx: { foodPct: 0.2 } },
  { id: 'agri2', field: 'agri', tier: 2, name: '윤작법', desc: '식량 생산 +25%, 인구 +5', req: ['agri1'], fx: { foodPct: 0.25, pop: 5 } },
  { id: 'agri3', field: 'agri', tier: 3, name: '품종 개량', desc: '식량 생산 +30%, 식량 소비 -15%', req: ['agri2'], fx: { foodPct: 0.3, foodUse: -0.15 } },
  { id: 'agri4', field: 'agri', tier: 4, name: '농업 혁명', desc: '식량 생산 +25%, 인구 +15', req: ['agri3', 'build2'], fx: { foodPct: 0.25, pop: 15 } },

  { id: 'econ1', field: 'econ', tier: 1, name: '화폐 주조', desc: '금화 생산 +15%', fx: { goldPct: 0.15 } },
  { id: 'econ2', field: 'econ', tier: 2, name: '세금 제도', desc: '세금 수입 +60%', req: ['econ1'], fx: { taxPct: 0.6 } },
  { id: 'econ3', field: 'econ', tier: 3, name: '은행', desc: '금화 생산 +25%, 건물 유지비 -30%', req: ['econ2', 'trade1'], fx: { goldPct: 0.25, upkeep: -0.3 } },
  { id: 'econ4', field: 'econ', tier: 4, name: '중앙은행', desc: '금화 생산 +35%, 시장 수수료 -10%p', req: ['econ3'], fx: { goldPct: 0.35, fee: -0.1 } },

  { id: 'build1', field: 'build', tier: 1, name: '석공술', desc: '건설 비용 -10%', fx: { buildCost: -0.1 } },
  { id: 'build2', field: 'build', tier: 2, name: '제재 기술', desc: '목재 생산 +30%', req: ['build1'], fx: { woodPct: 0.3 } },
  { id: 'build3', field: 'build', tier: 3, name: '건축학', desc: '건설·도시 발전 비용 -15%', req: ['build2'], fx: { buildCost: -0.15, cityCost: -0.15 } },
  { id: 'build4', field: 'build', tier: 4, name: '도시 계획', desc: '건물 최대 레벨 +2, 인구 +10', req: ['build3', 'econ2'], fx: { maxLevel: 2, pop: 10 } },

  { id: 'mil1', field: 'mil', tier: 1, name: '청동 무기', desc: '군사력 +20%', fx: { milPct: 0.2 } },
  { id: 'mil2', field: 'mil', tier: 2, name: '축성술', desc: '방어력 +40%', req: ['mil1', 'build1'], fx: { defPct: 0.4 } },
  { id: 'mil3', field: 'mil', tier: 3, name: '철제 무기', desc: '군사력 +40%, 광물 생산 +15%', req: ['mil2'], fx: { milPct: 0.4, orePct: 0.15 } },
  { id: 'mil4', field: 'mil', tier: 4, name: '상비군', desc: '군사력 +60%, 방어력 +30%', req: ['mil3', 'agri2'], fx: { milPct: 0.6, defPct: 0.3 } },

  { id: 'trade1', field: 'trade', tier: 1, name: '물물교환', desc: '시장 수수료 -15%p', fx: { fee: -0.15 } },
  { id: 'trade2', field: 'trade', tier: 2, name: '상단', desc: '무역로 +1, 무역 수익 +20%', req: ['trade1'], fx: { routes: 1, tradePct: 0.2 } },
  { id: 'trade3', field: 'trade', tier: 3, name: '항해술', desc: '다른 대륙과 무역(항구 필요), 무역로 +1', req: ['trade2', 'build2'], fx: { routes: 1, sea: 1 } },
  { id: 'trade4', field: 'trade', tier: 4, name: '무역 회사', desc: '무역 수익 +50%, 무역로 +1', req: ['trade3', 'econ2'], fx: { routes: 1, tradePct: 0.5 } },
];
export const TECH = Object.fromEntries(TECHS.map((t) => [t.id, t]));

// ---------------- 시장과 무역 ----------------
// 시장에서 사고팔 때의 기준 가격 (금화 몇 개와 바꾸는지). 수수료만큼 싸게 팔고 비싸게 사요.
export const MARKET_PRICE = { food: 1, wood: 1.2, ore: 2.5 };
export const MARKET_AMOUNTS = [10, 50, 200];
const BASE_FEE = 0.35, MIN_FEE = 0.05, FEE_PER_MARKET = 0.03;
export const ROUTE_GOLD = 8;       // 무역로 하나가 매 분 양쪽 나라에 주는 기본 금화
export const SEA_ROUTE_MULT = 1.6; // 다른 대륙과의 해상 무역은 더 많이 벌어요

// 인구와 시민
export const POP_PER_CITIZEN = 5;
export const RP_PER_CITIZEN = 1;
export const TAX_PER_POP = 0.3;
export const FOOD_PER_POP = 0.5;
export const BASE = { gold: 6, food: 6, wood: 6, ore: 2, rp: 1 };

// ---------------- 나라 소개 ----------------
// 군주가 쓰는 우리 나라 소개 글 (지도에서 나라를 누르면 누구나 볼 수 있어요)
export const DESC = { max: 300, lines: 8 };
// 보이지 않는 글자를 지우고 줄바꿈은 남겨요. { text } 또는 { error }
export function cleanDesc(raw) {
  if (typeof raw !== 'string') return { error: '나라 소개가 올바르지 않아요.' };
  const text = raw.normalize('NFC').replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .split('\n').map((line) => line.replace(/ {2,}/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  if ([...text].length > DESC.max) return { error: `나라 소개는 ${DESC.max}글자까지 쓸 수 있어요.` };
  if (text.split('\n').length > DESC.lines) return { error: `나라 소개는 ${DESC.lines}줄까지 쓸 수 있어요.` };
  return { text };
}

// ---------------- 국가 능력: 생산 가속 ----------------
// 레벨을 올릴수록 자원이 들어오는 주기가 짧아져요 (기본 60초 -> 최대 45초).
// 한 번에 들어오는 양은 같고, 더 자주 들어와요.
export const SPEED = [
  { mult: 1 },
  { mult: 0.95, stage: 1, cost: { gold: 250, ore: 60, rp: 40 } },
  { mult: 0.9, stage: 1, cost: { gold: 600, ore: 180, rp: 100 } },
  { mult: 0.85, stage: 2, cost: { gold: 1300, ore: 450, rp: 220 } },
  { mult: 0.8, stage: 3, cost: { gold: 2600, ore: 1000, rp: 450 } },
  { mult: 0.75, stage: 4, cost: { gold: 5000, ore: 2000, rp: 800 } },
];
export const speedOf = (n) => Math.min(SPEED.length - 1, Math.max(0, Math.floor(n.speed || 0)));
// 이 나라의 생산 주기 (밀리초). base 는 기본 주기 (서버의 TICK_MS)
export const cycleMs = (n, base = 60000) => Math.round(base * SPEED[speedOf(n)].mult);

// ---------------- 일꾼: 국력이 커지면 늘어나는 주민 ----------------
// 종합 국력이 최고 기록을 300점 넘길 때마다 일꾼이 2명씩 와요 (도시 단계마다 최대 인원이 있어요).
// 일꾼은 맡은 일을 해서 생산할 때마다 자원을 조금씩 벌고, 인구에 들어가서 세금도 내고 식량도 먹어요.
export const WORKER_STEP_SCORE = 300;
export const WORKER_STEP = 2;
export const WORKER_CAP = [4, 10, 18, 28, 40];
export const JOBS = [
  { id: 'gold', res: 'gold', name: '금화 벌이', per: 2 },
  { id: 'wood', res: 'wood', name: '나무 베기', per: 2.5 },
  { id: 'food', res: 'food', name: '농사일', per: 3 },
  { id: 'ore', res: 'ore', name: '광석 캐기', per: 1 },
];
export const JOB = Object.fromEntries(JOBS.map((j) => [j.id, j]));
// 국력 최고 기록으로 받을 수 있는 일꾼 수
export const workerCap = (n) => Math.min(WORKER_CAP[n.stage] || 0, Math.floor((n.peak || 0) / WORKER_STEP_SCORE) * WORKER_STEP);
// 다음에 일꾼이 늘어나는 국력 (도시 단계 최대에 닿았으면 null)
export function nextWorkerScore(n) {
  if (workerCap(n) >= (WORKER_CAP[n.stage] || 0)) return null;
  return (Math.floor((n.peak || 0) / WORKER_STEP_SCORE) + 1) * WORKER_STEP_SCORE;
}
export function jobsOf(n) {
  const out = {};
  for (const j of JOBS) { const v = n.jobs && n.jobs[j.id]; out[j.id] = Number.isInteger(v) && v > 0 ? v : 0; }
  return out;
}
// 이번 생산 때 늘어날 일꾼 수
export function workerGrowth(n) {
  const cap = workerCap(n), cur = n.workers || 0;
  return cur < cap ? Math.min(WORKER_STEP, cap - cur) : 0;
}
// 새 일꾼은 가장 적은 일(금화·나무·농사 중)에 먼저 들어가요
export function autoAssign(n, count) {
  const jobs = jobsOf(n);
  for (let i = 0; i < count; i++) {
    const pick = ['gold', 'wood', 'food'].reduce((a, b) => (jobs[b] < jobs[a] ? b : a));
    jobs[pick] += 1;
  }
  n.jobs = jobs;
}
// 일꾼이 줄면(전쟁 피해 등) 사람이 가장 많은 일에서 먼저 빠져요
export function trimJobs(n) {
  const jobs = jobsOf(n);
  let over = Object.values(jobs).reduce((a, b) => a + b, 0) - (n.workers || 0);
  while (over > 0) {
    const pick = JOBS.map((j) => j.id).reduce((a, b) => (jobs[b] > jobs[a] ? b : a));
    jobs[pick] -= 1;
    over -= 1;
  }
  n.jobs = jobs;
}
// 군주나 주민이 정한 일 배치가 올바른지
export function jobsCheck(n, want) {
  if (!want || typeof want !== 'object') return { ok: false, reason: '일 배치가 올바르지 않아요.' };
  const jobs = {};
  let sum = 0;
  for (const j of JOBS) {
    const v = want[j.id] ?? 0;
    if (!Number.isInteger(v) || v < 0 || v > 999) return { ok: false, reason: '일꾼 수가 올바르지 않아요.' };
    jobs[j.id] = v;
    sum += v;
  }
  if (sum > (n.workers || 0)) return { ok: false, reason: `일꾼은 ${n.workers || 0}명뿐이에요.` };
  return { ok: true, jobs };
}

// ---------------- 계산 ----------------
export function techFx(techs = []) {
  const fx = {};
  for (const id of techs) {
    const t = TECH[id];
    if (!t) continue;
    for (const [k, v] of Object.entries(t.fx)) fx[k] = (fx[k] || 0) + v;
  }
  return fx;
}

// 나라가 받는 모든 효과: 기술 + (불가사의·업적처럼 바깥에서 붙인) n.fxExtra
export function nationFx(n) {
  const fx = techFx(n.techs);
  if (n.fxExtra) for (const [k, v] of Object.entries(n.fxExtra)) fx[k] = (fx[k] || 0) + v;
  return fx;
}

export const levelOf = (n, id) => (n.buildings && n.buildings[id]) || 0;
export const totalLevels = (n) => BUILDINGS.reduce((a, b) => a + levelOf(n, b.id), 0);
export const maxLevelOf = (n) => STAGES[n.stage].maxLevel + (nationFx(n).maxLevel || 0);
export const citizenCap = (n) => STAGES[n.stage].citizens;
export function tradeSlots(n) {
  const fx = nationFx(n);
  return (levelOf(n, 'market') > 0 ? 1 : 0) + (fx.routes || 0) + (n.stage >= 3 ? 1 : 0);
}
export function marketFee(n) {
  const fx = nationFx(n);
  return Math.max(MIN_FEE, BASE_FEE - FEE_PER_MARKET * levelOf(n, 'market') + (fx.fee || 0));
}

const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);
function scaleCost(cost, mult) {
  const out = {};
  for (const [k, v] of Object.entries(cost)) out[k] = round5(v * mult);
  return out;
}
export function canAfford(res, cost) {
  return Object.entries(cost).every(([k, v]) => (res[k] || 0) >= v);
}
export function missing(res, cost) {
  return Object.entries(cost).filter(([k, v]) => (res[k] || 0) < v).map(([k, v]) => `${RES_INFO[k].name} ${v - Math.floor(res[k] || 0)}`);
}
export function pay(res, cost) {
  for (const [k, v] of Object.entries(cost)) res[k] = (res[k] || 0) - v;
}

/**
 * 나라 하나의 모든 수치를 계산해요.
 * n:   { stage, buildings, techs, starving }
 * ctx: { bonus: 대륙 보너스, coastal: 바다와 닿았는지, citizens: 주민 수, routes: [{ sea }],
 *        fief: 영지들이 보태는 값 { gold, food, wood, ore, rp, pop, upkeep, count } (shared/lands.js 의 fiefTotals) }
 */
export function nationStats(n, ctx = {}) {
  const fx = nationFx(n);
  const bonus = ctx.bonus || {};
  const citizens = ctx.citizens || 0;
  const stage = STAGES[n.stage];
  const L = (id) => levelOf(n, id);
  const portOn = ctx.coastal !== false ? L('port') : 0;

  const workers = Math.max(0, Math.floor(n.workers || 0));
  const jobs = jobsOf(n);
  const fief = ctx.fief || {};
  const pop = stage.pop + citizens * POP_PER_CITIZEN + (fx.pop || 0) + workers + (fief.pop || 0);
  const tax = pop * TAX_PER_POP * (1 + (fx.taxPct || 0));
  const work = { gold: jobs.gold * JOB.gold.per, food: jobs.food * JOB.food.per, wood: jobs.wood * JOB.wood.per, ore: jobs.ore * JOB.ore.per };

  // 무역 수익
  const tradeMult = 1 + (fx.tradePct || 0) + (bonus.trade || 0);
  const routes = (ctx.routes || []).map((r) => {
    const gold = Math.round(ROUTE_GOLD * tradeMult * (r.sea ? SEA_ROUTE_MULT : 1) + (r.sea ? portOn * 2 : 0));
    return { ...r, gold };
  });
  const routeGold = routes.reduce((a, r) => a + r.gold, 0);

  const raw = {
    gold: BASE.gold + tax + L('market') * BUILDING.market.per.gold + portOn * BUILDING.port.per.gold + work.gold + (fx.flatGold || 0) + (fief.gold || 0),
    food: BASE.food + L('farm') * BUILDING.farm.per.food + work.food + (fx.flatFood || 0) + (fief.food || 0),
    wood: BASE.wood + L('lumber') * BUILDING.lumber.per.wood + work.wood + (fx.flatWood || 0) + (fief.wood || 0),
    ore: BASE.ore + L('mine') * BUILDING.mine.per.ore + work.ore + (fx.flatOre || 0) + (fief.ore || 0),
    rp: BASE.rp + L('lab') * BUILDING.lab.per.rp + citizens * RP_PER_CITIZEN + (fief.rp || 0),
  };
  // prodPct: 모든 생산에 붙는 효과 (전쟁 피로도·국가 불안정처럼 바깥 모듈이 붙여요)
  const all = fx.prodPct || 0;
  const pct = {
    gold: (fx.goldPct || 0) + (bonus.gold || 0) + all,
    food: (fx.foodPct || 0) + (bonus.food || 0) + all,
    wood: (fx.woodPct || 0) + (bonus.wood || 0) + all,
    ore: (fx.orePct || 0) + (bonus.ore || 0) + all,
    rp: (fx.rpPct || 0) + (bonus.rp || 0) + all,
  };
  const empire = n.stage >= 4 ? EMPIRE_BONUS : 0;
  const hungry = n.starving ? 0.5 : 1; // 식량이 떨어지면 식량 말고 다른 생산이 절반으로
  const prod = {};
  for (const k of ALL_RES) {
    const starveMult = k === 'food' ? 1 : hungry;
    prod[k] = Math.max(0, Math.round(raw[k] * Math.max(0.1, 1 + pct[k] + empire) * starveMult));
  }
  prod.gold += routeGold;

  const levels = totalLevels(n);
  // 군사 유지비: 병영·훈련소·사령부 (사령부가 있으면 조금 줄어요)
  const milCut = 1 - Math.min(0.4, L('hq') * HQ_PCT);
  const milUse = { gold: 0, food: 0 };
  for (const [id, c] of Object.entries(MIL_UPKEEP)) for (const [k, v] of Object.entries(c)) milUse[k] += L(id) * v;
  milUse.gold = Math.round(milUse.gold * milCut);
  milUse.food = Math.round(milUse.food * milCut);
  const buildUse = Math.round(levels * UPKEEP_PER_LEVEL * (1 + (fx.upkeep || 0)));
  const popUse = Math.round(pop * FOOD_PER_POP * (1 + (fx.foodUse || 0)));
  const landUse = Math.round((fx.upkeepGold || 0) + (fief.upkeep || 0)); // 영지 관리비
  const use = { gold: buildUse + milUse.gold + landUse, food: popUse + milUse.food };
  const net = {};
  for (const k of ALL_RES) net[k] = prod[k] - (use[k] || 0);

  // 군사력: 인구·광산·성벽·병영 × (군사 기술 + 훈련소 + 사령부), 방어력: 성벽·도시 단계 × (방어 기술 + 대륙 + 사령부)
  const milBase = pop * 1.5 + L('mine') * 3 + L('wall') * 2 + L('barracks') * BARRACKS_MIL;
  const milMult = 1 + (fx.milPct || 0) + L('training') * TRAINING_PCT + L('hq') * HQ_PCT;
  const military = Math.round(milBase * milMult);
  const defense = Math.round((15 + L('wall') * BUILDING.wall.per.def + n.stage * 10) * (1 + (fx.defPct || 0) + (bonus.def || 0) + L('hq') * HQ_PCT));
  // 경제력: 1분 동안의 생산 가치 (생산 가속으로 주기가 짧으면 그만큼 커져요)
  const perMin = 1 / SPEED[speedOf(n)].mult;
  const econ = Math.round((prod.gold + prod.food * 0.5 + prod.wood * 0.6 + prod.ore * 1.2 + prod.rp) * perMin);
  const techCount = (n.techs || []).length;
  const score = Math.round(econ * 2 + pop * 2 + levels * 10 + n.stage * 120 + techCount * 35 + citizens * 50 + (military + defense) * 0.3);

  return {
    fx, pop, tax: Math.round(tax), raw, pct, prod, use, net, routes, routeGold,
    levels, military, defense, econ, score, techCount, citizens,
    workers, jobs, work, workerCap: workerCap(n), speed: speedOf(n), perMin,
    milUse, buildUse, popUse, landUse, milBase: Math.round(milBase), milMult, lands: fief.count || 0, fief,
    portOn, portIdle: L('port') > 0 && !portOn,
    maxLevel: maxLevelOf(n), citizenCap: citizenCap(n), tradeSlots: tradeSlots(n), fee: marketFee(n),
    canSea: !!fx.sea,
  };
}

// 다음 레벨 건설 비용 (최대 레벨이면 null)
export function buildCost(n, id) {
  const b = BUILDING[id];
  const lv = levelOf(n, id);
  const fx = nationFx(n);
  return scaleCost(b.base, Math.pow(GROWTH, lv) * (1 + (fx.buildCost || 0)));
}

// 건설할 수 있는지: { ok, reason, cost, locked }
export function buildCheck(n, id, ctx = {}) {
  const b = BUILDING[id];
  if (!b) return { ok: false, reason: '없는 건물이에요.' };
  if (n.stage < b.stage) return { ok: false, locked: true, reason: `${STAGES[b.stage].name}가 되면 지을 수 있어요.` };
  if (b.coastal && ctx.coastal === false) return { ok: false, locked: true, reason: '바다와 닿은 나라에만 지을 수 있어요.' };
  const lv = levelOf(n, id);
  const max = maxLevelOf(n);
  if (lv >= max) return { ok: false, max: true, reason: n.stage < STAGES.length - 1 ? `지금은 ${max}레벨이 최대예요. 도시를 발전시키면 더 올릴 수 있어요.` : '최대 레벨이에요.' };
  const cost = buildCost(n, id);
  if (!canAfford(n.res, cost)) return { ok: false, cost, reason: `${missing(n.res, cost).join(', ')} 더 필요해요.` };
  return { ok: true, cost };
}

// 도시 발전: { next, cost, checks: [{ label, ok }], ok }
export function cityCheck(n, ctx = {}) {
  const next = STAGES[n.stage + 1];
  if (!next) return { ok: false, done: true, reason: '이미 가장 높은 단계예요.' };
  const fx = nationFx(n);
  const cost = scaleCost(next.cost, 1 + (fx.cityCost || 0));
  const levels = totalLevels(n);
  const techs = (n.techs || []).length;
  const citizens = ctx.citizens || 0;
  const checks = [];
  if (next.need.levels) checks.push({ label: `건물 레벨 합계 ${next.need.levels} 이상 (지금 ${levels})`, ok: levels >= next.need.levels });
  if (next.need.techs) checks.push({ label: `기술 ${next.need.techs}개 이상 연구 (지금 ${techs})`, ok: techs >= next.need.techs });
  if (next.need.citizens) checks.push({ label: `주민 ${next.need.citizens}명 이상 (지금 ${citizens})`, ok: citizens >= next.need.citizens });
  const enough = canAfford(n.res, cost);
  checks.push({ label: enough ? '자원 충분' : `${missing(n.res, cost).join(', ')} 더 필요`, ok: enough });
  const ok = checks.every((c) => c.ok);
  return { ok, next, cost, checks, reason: ok ? '' : checks.find((c) => !c.ok).label };
}

export function techCost(id) {
  return { ...TIERS[TECH[id].tier].cost };
}
// 기술 상태: { done, ok, reason, cost }
export function techCheck(n, id) {
  const t = TECH[id];
  if (!t) return { ok: false, reason: '없는 기술이에요.' };
  const cost = techCost(id);
  if ((n.techs || []).includes(id)) return { done: true, ok: false, cost, reason: '연구 완료' };
  const tier = TIERS[t.tier];
  if (n.stage < tier.stage) return { ok: false, locked: true, cost, reason: `${STAGES[tier.stage].name}부터 연구할 수 있어요.` };
  const lack = (t.req || []).filter((r) => !(n.techs || []).includes(r));
  if (lack.length) return { ok: false, locked: true, cost, reason: `먼저 연구: ${lack.map((r) => TECH[r].name).join(', ')}` };
  if (!canAfford(n.res, cost)) return { ok: false, cost, reason: `${missing(n.res, cost).join(', ')} 더 필요해요.` };
  return { ok: true, cost };
}

// 시장 거래: side 'sell' 이면 받을 금화, 'buy' 면 낼 금화
export function marketQuote(n, res, side, amount) {
  const price = MARKET_PRICE[res];
  if (!price || !(amount > 0)) return null;
  const fee = marketFee(n);
  return side === 'sell' ? Math.floor(amount * price * (1 - fee)) : Math.ceil(amount * price * (1 + fee));
}
export function marketCheck(n, res, side, amount) {
  if (levelOf(n, 'market') < 1) return { ok: false, reason: '시장을 지어야 거래할 수 있어요.' };
  if (!MARKET_PRICE[res]) return { ok: false, reason: '사고팔 수 없는 자원이에요.' };
  if (side !== 'sell' && side !== 'buy') return { ok: false, reason: '거래 방법이 올바르지 않아요.' };
  if (!MARKET_AMOUNTS.includes(amount)) return { ok: false, reason: '거래 수량이 올바르지 않아요.' };
  const gold = marketQuote(n, res, side, amount);
  if (side === 'sell' && (n.res[res] || 0) < amount) return { ok: false, gold, reason: `${RES_INFO[res].name}${res === 'wood' ? '가' : '이'} 모자라요.` };
  if (side === 'buy' && (n.res.gold || 0) < gold) return { ok: false, gold, reason: '금화가 모자라요.' };
  return { ok: true, gold };
}

// 생산 가속 능력을 다음 레벨로 올릴 수 있는지: { ok, reason, cost, next, max, locked }
export function speedCheck(n) {
  const lv = speedOf(n);
  const next = SPEED[lv + 1];
  if (!next) return { ok: false, max: true, reason: '가장 높은 레벨이에요.' };
  if (n.stage < next.stage) return { ok: false, locked: true, next, cost: next.cost, reason: `${STAGES[next.stage].name}가 되면 올릴 수 있어요.` };
  if (!canAfford(n.res, next.cost)) return { ok: false, next, cost: next.cost, reason: `${missing(n.res, next.cost).join(', ')} 더 필요해요.` };
  return { ok: true, next, cost: next.cost };
}

// 다른 빈 나라로 나라를 옮길 때(천도) 드는 비용
export const moveCost = (n) => ({ gold: 100 * (n.stage + 1) });

/**
 * 두 나라가 무역 협정을 맺을 수 있는지 (a 가 제안하는 쪽)
 * A, B: { n: 나라 데이터, cont: 대륙 번호, coastal, routes: 지금 무역로 수 }
 */
export function tradeCheck(A, B) {
  const sea = A.cont !== B.cont;
  if (levelOf(A.n, 'market') < 1) return { ok: false, sea, reason: '내 나라에 시장이 있어야 해요.' };
  if (levelOf(B.n, 'market') < 1) return { ok: false, sea, reason: '상대 나라에 시장이 없어요.' };
  if (A.routes >= tradeSlots(A.n)) return { ok: false, sea, reason: `무역로가 가득 찼어요 (${tradeSlots(A.n)}개).` };
  if (B.routes >= tradeSlots(B.n)) return { ok: false, sea, reason: '상대 나라의 무역로가 가득 찼어요.' };
  if (sea) {
    if (!nationFx(A.n).sea) return { ok: false, sea, reason: '다른 대륙과 무역하려면 항해술을 연구해야 해요.' };
    if (!(levelOf(A.n, 'port') > 0 && A.coastal)) return { ok: false, sea, reason: '다른 대륙과 무역하려면 내 나라에 항구가 있어야 해요.' };
    if (!(levelOf(B.n, 'port') > 0 && B.coastal)) return { ok: false, sea, reason: '상대 나라에 항구가 없어요.' };
  }
  return { ok: true, sea };
}

// 영토 넓이: 지구 표면적에 대한 비율로 계산한 가상의 넓이 (km²)
export const landArea = (area) => Math.round((area * 510_000_000) / 1000) * 1000;
// 외교력: 무역 협정, 주민, 공동 프로젝트 참여, 무역 실적, 동맹, 전쟁 공로(merit: 참전 +, 침략 -)
export function diplomacyScore(n, s, joint = 0, war = {}) {
  return Math.max(0, Math.round(n.routes.length * 30 + s.citizens * 20 + joint * 40 + ((n.totals && n.totals.trade) || 0) / 50 + (war.allies || 0) * 40 + (war.merit || 0)));
}

// 랭킹 항목: get(s, x) 의 x = { land: 영토 넓이, diplo: 외교력 }
export const RANKS = [
  { id: 'score', name: '종합 국력', unit: '점', icon: 'trophy', get: (s) => s.score },
  { id: 'econ', name: '경제력', unit: '/분', icon: 'chart', get: (s) => s.econ },
  { id: 'land', name: '영토 보유량', unit: 'km²', icon: 'flag', get: (s, x) => x.land },
  { id: 'pop', name: '인구', unit: '만', icon: 'people', get: (s) => s.pop },
  { id: 'tech', name: '기술력', unit: '개', icon: 'rp', get: (s) => s.techCount * 1000 + s.prod.rp, show: (s) => s.techCount },
  { id: 'mil', name: '군사력', unit: '', icon: 'sword', get: (s) => s.military + s.defense },
  { id: 'diplo', name: '외교력', unit: '점', icon: 'people', get: (s, x) => x.diplo },
];
