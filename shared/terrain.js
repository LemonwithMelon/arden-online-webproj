// 아르덴 온라인 - 지형 함수 (서버의 지도 생성기와 브라우저가 함께 씁니다)
// 같은 계산을 public/globe.js 의 GLSL 셰이더도 똑같이 합니다.
// 여기 숫자를 바꾸면 셰이더 쪽 숫자도 꼭 같이 바꿔 주세요.

const fract = (x) => x - Math.floor(x);

export function hash3(x, y, z) {
  x = fract(x * 0.1031);
  y = fract(y * 0.1031);
  z = fract(z * 0.1031);
  const d = x * (y + 33.33) + y * (z + 33.33) + z * (x + 33.33);
  x += d; y += d; z += d;
  return fract((x + y) * z);
}

export function vnoise(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash3(ix, iy, iz), b = hash3(ix + 1, iy, iz);
  const c = hash3(ix, iy + 1, iz), d = hash3(ix + 1, iy + 1, iz);
  const e = hash3(ix, iy, iz + 1), f = hash3(ix + 1, iy, iz + 1);
  const g = hash3(ix, iy + 1, iz + 1), h = hash3(ix + 1, iy + 1, iz + 1);
  const x1 = a + (b - a) * ux, x2 = c + (d - c) * ux;
  const x3 = e + (f - e) * ux, x4 = g + (h - g) * ux;
  const y1 = x1 + (x2 - x1) * uy, y2 = x3 + (x4 - x3) * uy;
  return y1 + (y2 - y1) * uz;
}

export function fbm(x, y, z, oct) {
  let s = 0, a = 0.5, f = 1, n = 0;
  for (let i = 0; i < oct; i++) {
    s += a * vnoise(x * f, y * f, z * f);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

// 셰이더와 똑같이 맞춰야 하는 상수들
export const T = {
  WARP1_FREQ: 1.7, WARP1_AMP: 0.62,
  COAST_FREQ: 5.0, COAST_AMP: 0.2,
  WARP2_FREQ: 3.2, WARP2_AMP: 0.16,
};

// 대륙 판정: 어느 대륙 땅인지, 해안선에서 얼마나 안쪽인지(land > 0 이면 육지)
export function landAt(world, x, y, z) {
  const O = world.offset;
  const s1 = T.WARP1_FREQ;
  const ax = x * s1 + O[0], ay = y * s1 + O[1], az = z * s1 + O[2];
  const wx = fbm(ax, ay, az, 3) - 0.5;
  const wy = fbm(ax + 5.2, ay + 1.3, az + 7.1, 3) - 0.5;
  const wz = fbm(ax + 2.9, ay + 8.4, az + 3.7, 3) - 0.5;
  let qx = x + T.WARP1_AMP * wx, qy = y + T.WARP1_AMP * wy, qz = z + T.WARP1_AMP * wz;
  const ql = Math.hypot(qx, qy, qz);
  qx /= ql; qy /= ql; qz /= ql;

  let best = -9, cont = -1;
  const B = world.blobs;
  for (let i = 0; i < B.length; i++) {
    const b = B[i];
    let d = qx * b.x + qy * b.y + qz * b.z;
    d = d > 1 ? 1 : d < -1 ? -1 : d;
    const l = b.r - Math.acos(d);
    if (l > best) { best = l; cont = b.c; }
  }
  const s2 = T.COAST_FREQ;
  const cn = fbm(x * s2 + O[0] + 19.1, y * s2 + O[1] + 4.7, z * s2 + O[2] + 11.3, 4) - 0.5;
  return { land: best + T.COAST_AMP * cn, cont };
}

// 나라 경계에 쓰는 일그러뜨린 좌표 (나라 씨앗과 상관없이 위치만으로 정해짐)
export function countryWarp(world, x, y, z) {
  const O = world.offset;
  const s = T.WARP2_FREQ;
  const ax = x * s + O[0] + 31.7, ay = y * s + O[1] + 2.3, az = z * s + O[2] + 17.9;
  const vx = fbm(ax, ay, az, 2) - 0.5;
  const vy = fbm(ax + 6.1, ay + 9.2, az + 1.4, 2) - 0.5;
  const vz = fbm(ax + 3.3, ay + 4.4, az + 8.8, 2) - 0.5;
  let rx = x + T.WARP2_AMP * vx, ry = y + T.WARP2_AMP * vy, rz = z + T.WARP2_AMP * vz;
  const rl = Math.hypot(rx, ry, rz);
  return [rx / rl, ry / rl, rz / rl];
}

// 한 지점(단위 벡터)이 어느 대륙·나라인지 알려 줍니다
export function sampleWorld(world, x, y, z) {
  const { land, cont } = landAt(world, x, y, z);
  if (land <= 0) return { land, cont: -1, country: -1, edge: 0 };
  const [rx, ry, rz] = countryWarp(world, x, y, z);
  let d1 = -9, d2 = -9, i1 = -1;
  const C = world.countries;
  for (let i = 0; i < C.length; i++) {
    const s = C[i];
    if (s.c !== cont) continue;
    const d = rx * s.seed[0] + ry * s.seed[1] + rz * s.seed[2];
    if (d > d1) { d2 = d1; d1 = d; i1 = i; }
    else if (d > d2) { d2 = d; }
  }
  return { land, cont, country: i1, edge: d2 < -1 ? 1 : d1 - d2 };
}
