// 아르덴 온라인 - 영토 규칙 (서버와 브라우저가 함께 써요)
// 나라는 수도가 있는 땅 하나로 시작해요. 국력(종합 국력 최고 기록)이 커지면 이웃한 빈 땅을
// 영지로 만들어 영토를 넓힐 수 있어요. 영지는 생산할 때마다 자원과 인구를 보태고 관리비가 조금 들어요.
// 숫자를 바꾸면 서버와 화면에 똑같이 적용돼요. 바꾼 뒤에는 서버를 다시 켜고 브라우저를 새로고침하세요.
import { STAGES, RES_INFO, canAfford, missing, levelOf, nationFx } from './rules.js';

export const LAND = {
  yield: { gold: 5, food: 6, wood: 5, ore: 2 }, // 영지 하나가 생산할 때마다 보태는 자원
  pop: 4,          // 영지 하나마다 인구 +4만
  upkeep: 2,       // 영지 하나마다 생산할 때 금화 관리비
  minStage: 1,     // 소도시부터 영토를 넓힐 수 있어요
};
// n번째 땅을 가질 수 있는 국력 최고 기록: 1번째(수도)는 처음부터, 2번째는 500점, ...
export const LAND_STEPS = [0, 500, 900, 1400, 2000, 2800, 3800];
// 대륙마다 나는 특산물 (대륙 번호 순서): 그 대륙의 영지는 이만큼 더 생산해요
export const SPECIALTY = [
  { res: 'food', amt: 6 },  // 테라노바
  { res: 'gold', amt: 5 },  // 사하르
  { res: 'ore', amt: 4 },   // 글라시아
  { res: 'wood', amt: 6 },  // 실바니아
  { res: 'ore', amt: 4 },   // 이그니스
  { res: 'gold', amt: 5 },  // 마레아 제도
  { res: 'rp', amt: 3 },    // 루미나
  { res: 'gold', amt: 3 },  // 아르덴 (지역이 작고 많아서 조금만)
];
const round5 = (x) => Math.max(5, Math.round(x / 5) * 5);

// 지금 가질 수 있는 땅의 수 (수도 포함)
export function landCap(n) {
  if (n.stage < LAND.minStage) return 1;
  const peak = n.peak || 0;
  return LAND_STEPS.filter((s) => peak >= s).length;
}
// 다음 땅을 가질 수 있게 되는 국력 (끝까지 왔으면 null)
export const nextLandScore = (n) => (landCap(n) < LAND_STEPS.length ? LAND_STEPS[landCap(n)] : null);
// 땅을 하나 더 넓히는 비용: 지금 가진 땅 수(수도 포함)가 많을수록 비싸져요
export function expandCost(count) {
  return { gold: round5(250 * count), food: round5(120 * count), wood: round5(180 * count) };
}
// 영지 하나가 생산할 때마다 보태는 자원 (대륙 특산물 포함)
export function landYield(cont) {
  const y = { ...LAND.yield };
  const sp = SPECIALTY[cont];
  if (sp) y[sp.res] = (y[sp.res] || 0) + sp.amt;
  return y;
}
export const specialtyText = (cont) => { const sp = SPECIALTY[cont]; return sp ? `${RES_INFO[sp.res].name} +${sp.amt}` : ''; };
// 영지들(대륙 번호 목록)을 모두 더한 값: nationStats 의 ctx.fief 로 넘겨요
export function fiefTotals(conts) {
  const t = { gold: 0, food: 0, wood: 0, ore: 0, rp: 0, pop: 0, upkeep: 0, count: conts.length };
  for (const c of conts) {
    for (const [k, v] of Object.entries(landYield(c))) t[k] += v;
    t.pop += LAND.pop;
    t.upkeep += LAND.upkeep;
  }
  return t;
}
// 영토 넓이 합계 (km²): 수도 + 영지
export const totalArea = (world, cids) => cids.reduce((a, cid) => a + (world.countries[cid] ? world.countries[cid].area : 0), 0);

// ---------------- 지방 (지역이 잘게 나뉜 대륙, 예: 아르덴) ----------------
// world.continents[c].provinces = [{ name }], 그 대륙의 땅마다 world.countries[cid].prov = 지방 번호
export const hasProvinces = (world, cont) => !!(world.continents[cont] && world.continents[cont].provinces);
export function provinceOf(world, cid) {
  const c = world.countries[cid];
  if (!c || !Number.isInteger(c.prov) || !hasProvinces(world, c.c)) return null;
  return { cont: c.c, prov: c.prov, name: world.continents[c.c].provinces[c.prov].name };
}
// 한 지방에 속한 땅 번호들
export const provinceLands = (world, cont, prov) => world.countries.filter((c) => c.c === cont && c.prov === prov).map((c) => c.id);
// 업적에 쓰는 땅 정보: conts 땅이 있는 대륙 수, prov 모두 차지한 지방 수, subdiv 지방이 있는 대륙에 가진 땅 수,
// best [차지한 지역 수, 그 지방의 지역 수] (통일에 가장 가까운 지방)
export function geoOf(world, lands) {
  const mine = new Set(lands);
  const conts = new Set(lands.filter((cid) => world.countries[cid]).map((cid) => world.countries[cid].c));
  let prov = 0, subdiv = 0, best = null;
  for (const cid of mine) if (provinceOf(world, cid)) subdiv++;
  world.continents.forEach((k, ci) => {
    if (!k.provinces) return;
    k.provinces.forEach((_, pi) => {
      const ids = provinceLands(world, ci, pi);
      const have = ids.filter((x) => mine.has(x)).length;
      if (ids.length && have === ids.length) prov++;
      if (!best || have / ids.length > best[0] / best[1] || (have / ids.length === best[0] / best[1] && ids.length < best[1])) best = [have, ids.length];
    });
  });
  return { conts: conts.size, prov, subdiv, best: best || [0, 0] };
}

/**
 * 어느 빈 땅으로 넓힐 수 있는지
 * me: { n: 나라 살림, lands: [수도, ...영지] (땅 번호), coastal: 수도가 바닷가인지 }
 * ownerOf(cid): 그 땅의 주인 (없으면 null)
 * 돌려주는 값: { ok, reason, via: 'land'(국경) | 'sea'(좁은 바다) | 'overseas'(항구+항해술), cost, locked }
 */
export function expandCheck(world, me, cid, ownerOf) {
  const C = world.countries;
  const c = C[cid];
  if (!c) return { ok: false, reason: '없는 땅이에요.' };
  if (ownerOf(cid)) return { ok: false, reason: '이미 주인이 있는 땅이에요.' };
  const n = me.n;
  const cost = expandCost(me.lands.length);
  if (n.stage < LAND.minStage) return { ok: false, locked: true, cost, reason: `${STAGES[LAND.minStage].name}가 되면 영토를 넓힐 수 있어요.` };
  const cap = landCap(n);
  if (me.lands.length >= cap) {
    const next = nextLandScore(n);
    return { ok: false, locked: true, cost, reason: next ? `국력 최고 기록이 ${next.toLocaleString('ko-KR')}점이 되면 땅을 하나 더 가질 수 있어요 (지금 ${Math.floor(n.peak || 0).toLocaleString('ko-KR')}점).` : `땅은 ${cap}개까지 가질 수 있어요.` };
  }
  const via = routeTo(world, me, cid);
  if (!via) return { ok: false, far: true, cost, reason: c.coastal ? '우리 땅과 붙어 있지 않아요. 바다 건너 땅은 항구와 항해술이 있으면 넓힐 수 있어요.' : '우리 땅과 국경이 붙어 있는 땅만 넓힐 수 있어요.' };
  if (!canAfford(n.res, cost)) return { ok: false, via, cost, reason: `${missing(n.res, cost).join(', ')} 더 필요해요.` };
  return { ok: true, via, cost };
}
// 우리 땅에서 그 땅까지 가는 길: 국경(land) > 좁은 바다(sea) > 먼 바다(overseas)
export function routeTo(world, me, cid) {
  const C = world.countries;
  if (me.lands.some((l) => (C[l].nb || []).includes(cid))) return 'land';
  if (me.lands.some((l) => (C[l].sea || []).includes(cid))) return 'sea';
  if (C[cid].coastal && me.coastal && levelOf(me.n, 'port') > 0 && nationFx(me.n).sea) return 'overseas';
  return null;
}
export const VIA_TEXT = { land: '국경이 붙은 땅', sea: '좁은 바다 건너', overseas: '먼 바다 건너 (항구·항해술)' };

// 지금 넓힐 수 있는 빈 땅 목록 (조건이 맞지 않아도 가까운 땅은 보여 줘요)
export function expandOptions(world, me, ownerOf) {
  const out = [];
  for (const c of world.countries) {
    if (ownerOf(c.id)) continue;
    const via = routeTo(world, me, c.id);
    if (!via) continue;
    out.push({ cid: c.id, via, check: expandCheck(world, me, c.id, ownerOf) });
  }
  const rank = { land: 0, sea: 1, overseas: 2 };
  return out.sort((a, b) => rank[a.via] - rank[b.via] || b.check.ok - a.check.ok || world.countries[b.cid].area - world.countries[a.cid].area);
}
