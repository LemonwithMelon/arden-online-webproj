// 세계 지도 생성기
//   npm run new-world            -> 기본 시드(2026)로 shared/world.json 생성
//   npm run new-world -- 7777    -> 다른 시드로 새 지도 생성
// 지도를 새로 만들면 기존 나라 주인 기록(data/state.json)은 지워야 합니다 (npm run reset).
// 단, 아래 EXTRA 에 대륙을 더하는 것만이면 원래 대륙과 나라 모양은 그대로라서 기록을 지우지 않아도 돼요
// (서버가 world.json 의 extends 를 보고 예전 기록을 이어서 불러와요).

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { landAt, countryWarp } from '../shared/terrain.js';
import { computeNeighbors } from './neighbors.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SEED = Number(process.argv[2] ?? 2026) | 0;

// ---- 대륙과 나라 이름 (자유롭게 바꿔도 됩니다) ----
const CONTINENTS = [
  { name: '테라노바', desc: '푸른 초원과 숲이 펼쳐진 온화한 대륙', biome: '#78b35c', lat: 30, lon: -38, r: 0.40, bonus: { food: 0.25 }, bonusText: '식량 생산 +25%',
    countries: ['벨모어', '리드한', '카스텔라', '오르빈', '실버린', '그린홀트', '에메랄드'] },
  { name: '사하르', desc: '황금빛 사막과 오아시스의 대륙', biome: '#dcb46a', lat: 4, lon: 44, r: 0.40, bonus: { gold: 0.25 }, bonusText: '금화 생산 +25%',
    countries: ['아즈란', '미라즈', '카르툼', '솔레아', '듄하르', '샤피라'] },
  { name: '글라시아', desc: '눈과 얼음으로 덮인 북쪽 대륙', biome: '#e4edf5', lat: 68, lon: 75, r: 0.30, bonus: { def: 0.3, ore: 0.1 }, bonusText: '방어력 +30%, 광물 +10%',
    countries: ['노르헬', '프로스티아', '빌드뢰', '하임스카', '스노벨'] },
  { name: '실바니아', desc: '울창한 밀림이 우거진 남쪽 대륙', biome: '#2f8f4e', lat: -24, lon: -102, r: 0.38, bonus: { wood: 0.25 }, bonusText: '목재 생산 +25%',
    countries: ['베르데', '아마라', '토루카', '리아나', '몬테바', '키우라', '파로나'] },
  { name: '이그니스', desc: '화산과 용암이 들끓는 불의 대륙', biome: '#9a5b45', lat: -38, lon: 112, r: 0.31, bonus: { ore: 0.25 }, bonusText: '광물 생산 +25%',
    countries: ['볼카노', '마그마르', '애쉬번', '이프란', '카르데아'] },
  { name: '마레아 제도', desc: '산호초 바다에 떠 있는 섬들의 대륙', biome: '#9ad67e', lat: 14, lon: 170, r: 0.11, islands: 8, spread: 0.40, bonus: { trade: 0.3 }, bonusText: '무역 수익 +30%',
    countries: ['코랄리스', '아쿠아린', '펄하버', '시레나', '라군타', '마리나'] },
  { name: '루미나', desc: '보랏빛 수정 숲이 빛나는 신비한 대륙', biome: '#b49ce0', lat: -64, lon: -20, r: 0.33, bonus: { rp: 0.25 }, bonusText: '연구 +25%',
    countries: ['아스트라', '셀레네', '루멘', '크리스탈라', '오팔리아', '네불라'] },
];

// ---- 나중에 더한 대륙 ----
// 원래 대륙들의 모양과 나라를 하나도 바꾸지 않으려고 난수를 따로 써서 맨 뒤에 만들어요.
// 대륙을 먼저 지방(provinces) 몇 개로 나누고, 지방마다 작은 지역(땅)으로 잘게 나눠요.
// side: 지방이 대륙의 어느 쪽에 있는지 (north / east / south / west), regions: 지역 이름 (큰 지방은 5개, 작은 지방은 4개를 써요)
// 지구본 셰이더(public/globe.js)는 대륙 8개, 땅 64개, 원 48개까지 그릴 수 있어요.
const EXTRA = [
  { name: '아르덴', desc: '작은 영지들이 촘촘히 나뉜 성과 기사의 대륙', biome: '#c9925a', lat: 46, lon: -124, r: 0.43, sats: 4, salt: 8,
    bonus: { gold: 0.08, food: 0.08, wood: 0.08, ore: 0.08 }, bonusText: '금화·식량·목재·광물 +8%', regions: 18,
    provinces: [
      { name: '왕관 고원', side: 'north', regions: ['아르덴하임', '발렌호프', '에델바인', '그라펜토르', '슈타인펠'] },
      { name: '황금 평원', side: 'east', regions: ['하르벤', '밀레트', '에스페란', '골디아', '오르소'] },
      { name: '안개 구릉', side: 'south', regions: ['미스틸', '펜로우', '그레이몬', '엘더린', '모르웬'] },
      { name: '은빛 해안', side: 'west', regions: ['루시안', '마렌가르트', '벨라포르트', '포르텔라', '세이렌'] },
    ] },
];

// ---- 도우미 ----
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);
const rad = (d) => (d * Math.PI) / 180;
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
const fromLatLon = (lat, lon) => [Math.cos(rad(lat)) * Math.cos(rad(lon)), Math.sin(rad(lat)), -Math.cos(rad(lat)) * Math.sin(rad(lon))];
function around(c, theta, phi) {
  const up = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = norm(cross(c, up)), t2 = cross(c, t1);
  const s = Math.sin(theta), k = Math.cos(theta);
  return norm([
    c[0] * k + (t1[0] * Math.cos(phi) + t2[0] * Math.sin(phi)) * s,
    c[1] * k + (t1[1] * Math.cos(phi) + t2[1] * Math.sin(phi)) * s,
    c[2] * k + (t1[2] * Math.cos(phi) + t2[2] * Math.sin(phi)) * s,
  ]);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const r5 = (x) => Math.round(x * 1e5) / 1e5;

// ---- 1. 대륙 모양(원 여러 개를 겹친 덩어리) ----
const world = { version: 1, seed: SEED, offset: [rng() * 40, rng() * 40, rng() * 40], continents: [], blobs: [], countries: [] };

CONTINENTS.forEach((def, ci) => {
  const center = fromLatLon(def.lat + (rng() - 0.5) * 6, def.lon + (rng() - 0.5) * 8);
  if (def.islands) {
    world.blobs.push({ c: ci, x: center[0], y: center[1], z: center[2], r: def.r * 1.1 });
    for (let i = 0; i < def.islands; i++) {
      const p = around(center, def.spread * (0.45 + 0.55 * rng()), (i / def.islands) * Math.PI * 2 + rng() * 0.6);
      world.blobs.push({ c: ci, x: p[0], y: p[1], z: p[2], r: def.r * (0.6 + 0.5 * rng()) });
    }
  } else {
    world.blobs.push({ c: ci, x: center[0], y: center[1], z: center[2], r: def.r });
    const n = 4;
    for (let i = 0; i < n; i++) {
      const p = around(center, def.r * (0.6 + 0.45 * rng()), (i / n) * Math.PI * 2 + rng() * 1.2);
      world.blobs.push({ c: ci, x: p[0], y: p[1], z: p[2], r: def.r * (0.35 + 0.28 * rng()) });
    }
  }
  world.continents.push({ id: ci, name: def.name, desc: def.desc, bonus: def.bonus, bonusText: def.bonusText, biome: hex(def.biome).map(r5), center: center.map(r5) });
});

// 나중에 더한 대륙: 가운데 큰 원 하나와 둘레의 작은 원들 (난수는 대륙마다 따로)
const BASE_COUNTRIES = CONTINENTS.reduce((a, d) => a + d.countries.length, 0);
const ALL = [...CONTINENTS, ...EXTRA];
const extraRng = EXTRA.map((def) => mulberry32((SEED * 7919 + def.salt * 104729) | 0));
EXTRA.forEach((def, k) => {
  const ci = CONTINENTS.length + k, rr = extraRng[k];
  const center = fromLatLon(def.lat, def.lon);
  world.blobs.push({ c: ci, x: center[0], y: center[1], z: center[2], r: def.r });
  for (let i = 0; i < def.sats; i++) {
    const p = around(center, def.r * (0.5 + 0.3 * rr()), (i / def.sats) * Math.PI * 2 + rr() * 0.9);
    world.blobs.push({ c: ci, x: p[0], y: p[1], z: p[2], r: def.r * (0.3 + 0.18 * rr()) });
  }
  world.continents.push({ id: ci, name: def.name, desc: def.desc, bonus: def.bonus, bonusText: def.bonusText, biome: hex(def.biome).map(r5), center: center.map(r5) });
});

// 서로 다른 대륙이 붙지 않았는지 확인
for (const a of world.blobs) for (const b of world.blobs) {
  if (a.c >= b.c) continue;
  const gap = angle([a.x, a.y, a.z], [b.x, b.y, b.z]) - a.r - b.r;
  if (gap < 0.18) console.warn(`경고: ${ALL[a.c].name} 와 ${ALL[b.c].name} 가 너무 가깝습니다 (간격 ${gap.toFixed(2)})`);
}

// ---- 2. 구 표면 샘플 (피보나치 점) ----
const N = 120000;
const pts = [];
const GA = Math.PI * (3 - Math.sqrt(5));
for (let i = 0; i < N; i++) {
  const y = 1 - (2 * (i + 0.5)) / N;
  const r = Math.sqrt(1 - y * y);
  const p = [Math.cos(GA * i) * r, y, Math.sin(GA * i) * r];
  const { land, cont } = landAt(world, p[0], p[1], p[2]);
  if (land > 0) pts.push({ p, land, cont, w: countryWarp(world, p[0], p[1], p[2]) });
}
console.log(`육지 비율 ${(pts.length / N * 100).toFixed(1)}%`);

// ---- 3. 나라 씨앗 배치 + 로이드 완화로 크기 고르게 ----
let ci0 = 0;
CONTINENTS.forEach((def, ci) => {
  const members = pts.filter((q) => q.cont === ci && q.land > 0.02);
  if (members.length < 200) throw new Error(`${def.name} 대륙이 너무 작습니다`);
  const seeds = [];
  for (let k = 0; k < def.countries.length; k++) {
    let best = null, bestD = -1;
    for (let t = 0; t < 40; t++) {
      const cand = members[Math.floor(rng() * members.length)].w;
      const d = seeds.length ? Math.min(...seeds.map((s) => angle(s, cand))) : 1;
      if (d > bestD) { bestD = d; best = cand; }
    }
    seeds.push(best);
  }
  const all = pts.filter((q) => q.cont === ci);
  for (let it = 0; it < 12; it++) {
    const acc = seeds.map(() => [0, 0, 0, 0]);
    for (const q of all) {
      let bi = 0, bd = -9;
      seeds.forEach((s, i) => { const d = dot(q.w, s); if (d > bd) { bd = d; bi = i; } });
      const a = acc[bi]; a[0] += q.w[0]; a[1] += q.w[1]; a[2] += q.w[2]; a[3]++;
    }
    acc.forEach((a, i) => { if (a[3] > 0) seeds[i] = norm(a); });
  }
  def.countries.forEach((name, k) => {
    world.countries.push({ id: ci0 + k, name, c: ci, seed: seeds[k] });
  });
  ci0 += def.countries.length;
});

// 나중에 더한 대륙: 먼저 지방으로 나누고, 지방마다 작은 지역으로 나눠요
// 점들을 k개 무리로 묶는 함수 (서로 먼 점에서 시작해서 무리 가운데로 여러 번 옮겨요)
function cluster(list, k, rr, iters) {
  const seeds = [];
  for (let s = 0; s < k; s++) {
    let best = null, bestD = -1;
    for (let t = 0; t < 60; t++) {
      const cand = list[Math.floor(rr() * list.length)].w;
      const d = seeds.length ? Math.min(...seeds.map((x) => angle(x, cand))) : 1;
      if (d > bestD) { bestD = d; best = cand; }
    }
    seeds.push(best);
  }
  const nearest = (q) => { let bi = 0, bd = -9; seeds.forEach((s, i) => { const d = dot(q.w, s); if (d > bd) { bd = d; bi = i; } }); return bi; };
  for (let it = 0; it < iters; it++) {
    const acc = seeds.map(() => [0, 0, 0, 0]);
    for (const q of list) { const a = acc[nearest(q)]; a[0] += q.w[0]; a[1] += q.w[1]; a[2] += q.w[2]; a[3]++; }
    acc.forEach((a, i) => { if (a[3] > 0) seeds[i] = norm(a); });
  }
  return { seeds, nearest };
}
EXTRA.forEach((def, k) => {
  const ci = CONTINENTS.length + k, rr = extraRng[k];
  const all = pts.filter((q) => q.cont === ci);
  if (all.length < 600) throw new Error(`${def.name} 대륙이 너무 작습니다`);
  const center = fromLatLon(def.lat, def.lon);
  // 1) 지방: 대륙을 지방 수만큼 나눠요
  const P = def.provinces.length;
  const prov = cluster(all, P, rr, 25);
  const groups = prov.seeds.map(() => []);
  for (const q of all) groups[prov.nearest(q)].push(q);
  // 2) 지방마다 지역 수: 넓은 지방일수록 많이 (모두 합쳐 def.regions 개)
  const share = groups.map((g) => (g.length / all.length) * def.regions);
  const counts = share.map((x) => Math.max(3, Math.floor(x)));
  while (counts.reduce((a, b) => a + b, 0) < def.regions) { let bi = 0; share.forEach((x, i) => { if (x - counts[i] > share[bi] - counts[bi]) bi = i; }); counts[bi]++; share[bi] = -9; }
  // 3) 지방 이름: 대륙 가운데에서 본 방향(북·동·남·서)이 가장 잘 맞게 붙여요
  const east = norm(fromLatLon(def.lat, def.lon + 1).map((v, i) => v - center[i]));
  const north = norm(fromLatLon(def.lat + 1, def.lon).map((v, i) => v - center[i]));
  const SIDE = { east: 0, north: Math.PI / 2, west: Math.PI, south: -Math.PI / 2 };
  const dirs = prov.seeds.map((s) => Math.atan2(dot(s, north), dot(s, east)));
  const diff = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return Math.min(d, Math.PI * 2 - d); };
  const perms = (arr) => (arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms([...arr.slice(0, i), ...arr.slice(i + 1)]).map((p) => [x, ...p])));
  let bestPerm = null, bestCost = Infinity;
  for (const p of perms([...Array(P).keys()])) { // p[g] = 이 무리에 붙일 지방 정의 번호
    const cost = p.reduce((a, d, g) => a + diff(dirs[g], SIDE[def.provinces[d].side]), 0);
    if (cost < bestCost) { bestCost = cost; bestPerm = p; }
  }
  // 4) 지역: 지방마다 따로 나눈 다음, 대륙 전체에서 조금 더 고르게 다듬어요
  const regions = []; // { seed, prov, name }
  groups.forEach((g, gi) => {
    const pdef = def.provinces[bestPerm[gi]];
    const n = Math.min(counts[gi], pdef.regions.length);
    const sub = cluster(g, n, rr, 20);
    // 대륙 가운데에 가까운 지역부터 이름을 붙여요
    sub.seeds.slice().sort((a, b) => angle(a, center) - angle(b, center))
      .forEach((s, j) => regions.push({ seed: s, prov: bestPerm[gi], name: pdef.regions[j] }));
  });
  for (let it = 0; it < 3; it++) {
    const acc = regions.map(() => [0, 0, 0, 0]);
    for (const q of all) {
      let bi = 0, bd = -9;
      regions.forEach((r, i) => { const d = dot(q.w, r.seed); if (d > bd) { bd = d; bi = i; } });
      const a = acc[bi]; a[0] += q.w[0]; a[1] += q.w[1]; a[2] += q.w[2]; a[3]++;
    }
    acc.forEach((a, i) => { if (a[3] > 0) regions[i].seed = norm(a); });
  }
  // 지방 순서는 정의 순서(provinces 배열)대로, 지역은 지방 순서대로 번호를 붙여요
  regions.sort((a, b) => a.prov - b.prov);
  regions.forEach((r, j) => world.countries.push({ id: ci0 + j, name: r.name, c: ci, prov: r.prov, seed: r.seed }));
  world.continents[ci].provinces = def.provinces.map((p) => ({ name: p.name }));
  ci0 += regions.length;
});

// ---- 4. 나라별 넓이와 이름표 위치 ----
const stats = world.countries.map(() => ({ n: 0, sum: [0, 0, 0], list: [], minLand: 9 }));
for (const q of pts) {
  let d1 = -9, d2 = -9, i1 = -1;
  for (const c of world.countries) {
    if (c.c !== q.cont) continue;
    const d = dot(q.w, c.seed);
    if (d > d1) { d2 = d1; d1 = d; i1 = c.id; } else if (d > d2) d2 = d;
  }
  q.country = i1; q.edge = d1 - d2;
  const s = stats[i1]; s.n++; s.minLand = Math.min(s.minLand, q.land); s.sum[0] += q.p[0]; s.sum[1] += q.p[1]; s.sum[2] += q.p[2]; s.list.push(q);
}
world.countries.forEach((c, i) => {
  const s = stats[i];
  const mean = norm(s.sum);
  let best = null, bestScore = -9;
  for (const q of s.list) {
    const score = Math.min(q.edge * 4, q.land) - 0.25 * angle(q.p, mean);
    if (score > bestScore) { bestScore = score; best = q.p; }
  }
  c.area = r5(s.n / N);
  c.coastal = s.minLand < 0.012;
  c.label = best.map(r5);
  c.seed = c.seed.map(r5);
  if (s.n < 150) console.warn(`경고: ${c.name} 이(가) 너무 작습니다 (${s.n})`);
});
world.continents.forEach((ct) => {
  const mine = pts.filter((q) => q.cont === ct.id);
  const mean = norm(mine.reduce((a, q) => [a[0] + q.p[0], a[1] + q.p[1], a[2] + q.p[2]], [0, 0, 0]));
  let best = mine[0].p, bd = -9;
  for (const q of mine) { const d = dot(q.p, mean) + q.land * 0.5; if (d > bd) { bd = d; best = q.p; } }
  ct.label = best.map(r5);
  ct.focus = mean.map(r5);
  // 지방 이름표: 지방에 속한 지역들의 가운데쯤
  (ct.provinces || []).forEach((pv, pi) => {
    const ids = new Set(world.countries.filter((c) => c.c === ct.id && c.prov === pi).map((c) => c.id));
    const list = mine.filter((q) => ids.has(q.country));
    const m = norm(list.reduce((a, q) => [a[0] + q.p[0], a[1] + q.p[1], a[2] + q.p[2]], [0, 0, 0]));
    let pb = list[0].p, pd = -9;
    for (const q of list) { const d = dot(q.p, m) + q.land * 0.3; if (d > pd) { pd = d; pb = q.p; } }
    pv.label = pb.map(r5);
  });
});
world.blobs = world.blobs.map((b) => ({ c: b.c, x: r5(b.x), y: r5(b.y), z: r5(b.z), r: r5(b.r) }));
world.offset = world.offset.map(r5);

// ---- 5. 이웃 나라 (영토 확장·전쟁에 써요): 땅으로 붙은 나라 nb, 좁은 바다 건너 sea ----
{
  const { nb, sea } = computeNeighbors(world);
  world.countries.forEach((c, i) => { c.nb = nb[i]; c.sea = sea[i]; });
}
// 지방은 땅으로 이어져 있어야 해요 (한 지방을 모두 차지하는 업적이 있어요)
for (const ct of world.continents) {
  (ct.provinces || []).forEach((pv, pi) => {
    const ids = world.countries.filter((c) => c.c === ct.id && c.prov === pi).map((c) => c.id);
    const seen = new Set([ids[0]]), todo = [ids[0]];
    while (todo.length) for (const x of world.countries[todo.pop()].nb) if (ids.includes(x) && !seen.has(x)) { seen.add(x); todo.push(x); }
    if (seen.size !== ids.length) console.warn(`경고: ${ct.name}의 ${pv.name} 지방이 땅으로 이어져 있지 않아요`);
  });
}
// 이 지도가 이어받는 예전 지도 (대륙을 뒤에 더하기 전의 지도 열쇠): 서버가 예전 기록을 그대로 불러와요
world.extends = EXTRA.map((_, k) => `${SEED}:${world.countries.filter((c) => c.c < CONTINENTS.length + k).length}`);
if (world.extends.length && world.extends[0] !== `${SEED}:${BASE_COUNTRIES}`) throw new Error('나라 번호가 어긋났어요');
writeFileSync(join(ROOT, 'shared', 'world.json'), JSON.stringify(world, null, 1));
console.log(`대륙 ${world.continents.length}개, 나라 ${world.countries.length}개 -> shared/world.json`);
for (const c of world.continents) {
  const cs = world.countries.filter((x) => x.c === c.id);
  const one = (x) => `${x.name}(${(x.area * 1000).toFixed(1)}${x.coastal ? '' : ' 내륙'})`;
  if (c.provinces) {
    console.log(`  ${c.name} [${c.bonusText}]:`);
    c.provinces.forEach((pv, pi) => console.log(`    ${pv.name}: ${cs.filter((x) => x.prov === pi).map(one).join(', ')}`));
  } else console.log(`  ${c.name} [${c.bonusText}]: ${cs.map(one).join(', ')}`);
}
