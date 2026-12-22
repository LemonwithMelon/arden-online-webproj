// 이웃 나라 계산: 땅끼리 국경이 붙은 나라(nb)와 좁은 바다를 사이에 둔 나라(sea)
// 영토 확장과 전쟁에서 "이웃 땅"을 정할 때 써요.
//   node tools/neighbors.js   -> shared/world.json 에 nb, sea 를 채워 넣어요 (땅 모양은 그대로예요)
// npm run new-world 로 지도를 새로 만들면 저절로 같이 계산돼요.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { sampleWorld } from '../shared/terrain.js';

export const SEA_GAP = 0.09; // 바닷가끼리 이만큼(라디안, 약 5도) 가까우면 바다 이웃

export function computeNeighbors(world, { N = 160000, step = 0.011 } = {}) {
  const C = world.countries;
  const land = new Map(); // "a|b" -> 맞닿은 점 수
  const coast = C.map(() => []);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - ((i + 0.5) / N) * 2;
    const r = Math.sqrt(1 - y * y);
    const p = [Math.cos(golden * i) * r, y, Math.sin(golden * i) * r];
    const s = sampleWorld(world, p[0], p[1], p[2]);
    if (s.country < 0) continue;
    // 국경 근처나 바닷가 근처만 둘레를 살펴봐요
    if (s.edge > 0.04 && s.land > 0.03) continue;
    const up = Math.abs(p[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const t1 = norm(cross(p, up)), t2 = cross(p, t1);
    let shore = false;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      const q = norm([p[0] + (t1[0] * Math.cos(a) + t2[0] * Math.sin(a)) * step, p[1] + (t1[1] * Math.cos(a) + t2[1] * Math.sin(a)) * step, p[2] + (t1[2] * Math.cos(a) + t2[2] * Math.sin(a)) * step]);
      const o = sampleWorld(world, q[0], q[1], q[2]);
      if (o.country < 0) shore = true;
      else if (o.country !== s.country) {
        const key = s.country < o.country ? `${s.country}|${o.country}` : `${o.country}|${s.country}`;
        land.set(key, (land.get(key) || 0) + 1);
      }
    }
    if (shore) coast[s.country].push(p);
  }
  const nb = C.map(() => new Set());
  for (const [key, n] of land) {
    if (n < 3) continue; // 모서리만 살짝 닿은 곳은 빼요
    const [a, b] = key.split('|').map(Number);
    nb[a].add(b); nb[b].add(a);
  }
  // 바다 이웃: 바닷가 점끼리 가장 가까운 거리
  const thin = coast.map((list) => (list.length > 500 ? list.filter((_, i) => i % Math.ceil(list.length / 500) === 0) : list));
  const sea = C.map(() => new Set());
  const gap = {};
  const minDot = Math.cos(SEA_GAP);
  for (let a = 0; a < C.length; a++) {
    for (let b = a + 1; b < C.length; b++) {
      if (nb[a].has(b)) continue;
      let best = -2;
      for (const p of thin[a]) for (const q of thin[b]) { const d = p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; if (d > best) best = d; }
      if (best >= minDot) { sea[a].add(b); sea[b].add(a); gap[`${a}|${b}`] = Math.acos(Math.min(1, best)); }
    }
  }
  return { nb: nb.map((s) => [...s].sort((x, y) => x - y)), sea: sea.map((s) => [...s].sort((x, y) => x - y)), gap };
}

function norm(v) { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }

// 바로 실행하면 world.json 에 채워 넣어요
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'shared', 'world.json');
  const world = JSON.parse(readFileSync(file, 'utf8'));
  const t0 = Date.now();
  const { nb, sea, gap } = computeNeighbors(world);
  world.countries.forEach((c, i) => { c.nb = nb[i]; c.sea = sea[i]; });
  writeFileSync(file, JSON.stringify(world, null, 1));
  const name = (i) => world.countries[i].name;
  console.log(`이웃 계산 끝 (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
  for (const c of world.countries) console.log(`  ${c.name}: 땅 ${c.nb.map(name).join(', ') || '-'} | 바다 ${c.sea.map(name).join(', ') || '-'}`);
  console.log('  바다 거리:', Object.entries(gap).map(([k, v]) => `${k.split('|').map(Number).map(name).join('-')} ${(v * 57.3).toFixed(1)}°`).join(', '));
}
