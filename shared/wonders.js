// 세계 불가사의와 공동 프로젝트 규칙 (서버와 브라우저가 함께 써요)
//
// solo  : 조건을 갖춘 나라가 혼자 짓는 불가사의. 여러 나라가 동시에 공사할 수 있고, 먼저 완공한 나라가 가져가요.
//         나머지 나라의 공사는 멈추고 넣은 자원의 절반을 돌려받아요.
// joint : 여러 나라가 자원을 모아 함께 짓는 공동 프로젝트. 한 나라는 자원마다 최대 maxShare 까지만 낼 수 있어서
//         반드시 두 나라 이상이 힘을 모아야 해요. 전체의 minShare 이상 기여한 나라가 모두 혜택을 받아요.
import { STAGES, BUILDING, TECH, RES_INFO } from './rules.js';

export const WONDERS = [
  {
    id: 'pyramid', name: '거대한 피라미드', kind: 'solo',
    desc: '수많은 일꾼이 함께 쌓아 올린 거대한 돌 무덤. 나라의 건설 기술이 한층 발전해요.',
    need: { stage: 2, buildings: { farm: 4, lumber: 4 }, techs: ['build2'] },
    cost: { gold: 1500, wood: 1800, ore: 700 },
    fx: { buildCost: -0.15, pop: 10 }, fxText: '건설 비용 -15%, 인구 +10만',
  },
  {
    id: 'library', name: '고대 도서관', kind: 'solo',
    desc: '세계의 지식을 모은 도서관. 학자들이 모여들어 연구가 크게 빨라져요.',
    need: { stage: 2, buildings: { lab: 3 }, techCount: 6 },
    cost: { gold: 1200, wood: 900, ore: 900, rp: 250 },
    fx: { rpPct: 0.5 }, fxText: '연구 +50%',
  },
  {
    id: 'tower', name: '하늘의 탑', kind: 'solo',
    desc: '구름 위까지 솟은 탑. 멀리서 오는 위험을 먼저 보고 나라를 지켜요.',
    need: { stage: 3, buildings: { wall: 4 }, techs: ['mil2'] },
    cost: { gold: 2500, wood: 2000, ore: 2200 },
    fx: { defPct: 0.5, milPct: 0.25, goldPct: 0.1 }, fxText: '방어력 +50%, 군사력 +25%, 금화 +10%',
  },
  {
    id: 'tradehub', name: '세계 무역 중심지', kind: 'joint', maxShare: 0.6, minShare: 0.1,
    desc: '여러 나라가 함께 세우는 거대한 시장 도시. 참여한 모든 나라의 무역이 활발해져요.',
    need: { buildings: { market: 2 } },
    cost: { gold: 5000, wood: 2500, ore: 1500 },
    fx: { tradePct: 0.5, routes: 1, fee: -0.1 }, fxText: '무역 수익 +50%, 무역로 +1, 시장 수수료 -10%p',
  },
  {
    id: 'granary', name: '만국 곡물 창고', kind: 'joint', maxShare: 0.6, minShare: 0.1,
    desc: '세계의 곡식을 함께 모아 두는 큰 창고. 참여한 나라는 흉년에도 덜 굶주려요.',
    need: { buildings: { farm: 3 } },
    cost: { gold: 2500, food: 3000, wood: 2000 },
    fx: { foodUse: -0.25, foodPct: 0.15 }, fxText: '식량 소비 -25%, 식량 생산 +15%',
  },
];
export const WONDER = Object.fromEntries(WONDERS.map((w) => [w.id, w]));

// 기여도를 비교할 때 쓰는 자원 가치 (금화 기준)
export const VALUE = { gold: 1, food: 0.5, wood: 0.6, ore: 1.2, rp: 2 };
export const valueOf = (res = {}) => Object.entries(res).reduce((a, [k, v]) => a + (VALUE[k] || 0) * (v || 0), 0);
export const SOLO_REFUND = 0.5;

// 조건 확인: { ok, checks: [{ label, ok }] }
export function needCheck(w, n) {
  const checks = [];
  const need = w.need || {};
  if (need.stage != null) checks.push({ label: `도시 단계 ${STAGES[need.stage].name} 이상`, ok: n.stage >= need.stage });
  for (const [id, lv] of Object.entries(need.buildings || {})) {
    const have = (n.buildings && n.buildings[id]) || 0;
    checks.push({ label: `${BUILDING[id].name} ${lv}레벨 이상 (지금 ${have})`, ok: have >= lv });
  }
  for (const t of need.techs || []) checks.push({ label: `기술: ${TECH[t].name}`, ok: (n.techs || []).includes(t) });
  if (need.techCount) checks.push({ label: `기술 ${need.techCount}개 이상 (지금 ${(n.techs || []).length})`, ok: (n.techs || []).length >= need.techCount });
  return { ok: checks.every((c) => c.ok), checks };
}

const sumRes = (list) => {
  const out = {};
  for (const r of list) for (const [k, v] of Object.entries(r || {})) out[k] = (out[k] || 0) + v;
  return out;
};
// 지금까지 모인 자원
export function gathered(w, entry, pid) {
  if (!entry) return {};
  if (w.kind === 'solo') return (entry.projects && entry.projects[pid] && entry.projects[pid].res) || {};
  return sumRes(Object.values(entry.contributors || {}));
}
// 진행률 0~1 (가치 기준)
export const progressOf = (w, got) => Math.min(1, valueOf(got) / valueOf(w.cost));

// 이 나라가 지금 낼 수 있는 최대량 (자원 하나)
export function giveLimit(w, entry, pid, res, have) {
  const total = w.cost[res] || 0;
  const got = gathered(w, entry, pid)[res] || 0;
  let room = Math.max(0, total - got);
  if (w.kind === 'joint') {
    const mine = (entry && entry.contributors && entry.contributors[pid] && entry.contributors[pid][res]) || 0;
    room = Math.min(room, Math.max(0, Math.floor(total * w.maxShare) - mine));
  }
  return Math.max(0, Math.min(room, Math.floor(have || 0)));
}
export function isComplete(w, got) {
  return Object.entries(w.cost).every(([k, v]) => (got[k] || 0) >= v);
}
// 공동 프로젝트 기여율 { pid: 0~1 }
export function shares(w, entry) {
  const total = valueOf(w.cost);
  const out = {};
  for (const [pid, r] of Object.entries((entry && entry.contributors) || {})) out[pid] = valueOf(r) / total;
  return out;
}

// 이 나라가 받는 불가사의 효과를 모두 합쳐요. state: { [wonderId]: entry }
export function fxFor(pid, state) {
  const fx = {};
  const add = (w) => { for (const [k, v] of Object.entries(w.fx)) fx[k] = (fx[k] || 0) + v; };
  for (const w of WONDERS) {
    const e = state && state[w.id];
    if (!e || e.status !== 'built') continue;
    if (w.kind === 'solo' ? e.owner === pid : (e.beneficiaries || []).includes(pid)) add(w);
  }
  return fx;
}
// 이 나라가 가진(혜택 받는) 불가사의 목록
export function ownedBy(pid, state) {
  return WONDERS.filter((w) => {
    const e = state && state[w.id];
    return e && e.status === 'built' && (w.kind === 'solo' ? e.owner === pid : (e.beneficiaries || []).includes(pid));
  });
}
export const resName = (k) => RES_INFO[k].name;
