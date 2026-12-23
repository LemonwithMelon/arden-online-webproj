// 3D 지구본 (three.js)
// 대륙과 나라 모양은 셰이더가 픽셀마다 계산합니다. 같은 계산을 /shared/terrain.js 가 자바스크립트로 해서
// 마우스로 누른 곳이 어느 나라인지 알아냅니다.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { sampleWorld, T } from '/shared/terrain.js';
import { drawDeco } from './flagdeco.js';

const MAX_BLOBS = 48;
const MAX_SEEDS = 64;
const MAX_CONT = 8;
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

const VERT = /* glsl */ `
varying vec3 vPos;
varying vec3 vNormalV;
varying vec3 vViewPos;
void main() {
  vPos = position;
  vNormalV = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vViewPos = mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec3 uOffset;
uniform vec4 uBlobs[${MAX_BLOBS}];
uniform float uBlobC[${MAX_BLOBS}];
uniform int uNumBlobs;
uniform vec4 uSeeds[${MAX_SEEDS}];
uniform int uNumSeeds;
uniform vec3 uBiome[${MAX_CONT}];
uniform vec4 uOwn[${MAX_SEEDS}];
uniform int uFocus;
uniform int uHoverCont;
uniform int uHoverCountry;
uniform int uSelected;
uniform float uTime;
// 전쟁 정보 (나라마다 두 칸): 0줄 = 빗금 색(rgb) + 상태(a: 0 없음, 0.5 싸움터, 1 임시 점령)
//                              1줄 = r 전쟁 중인 나라, g 주인이 바뀐 반짝임(0~1), b 점령 진행도(0~1)
uniform sampler2D uWarTex;
varying vec3 vPos;
varying vec3 vNormalV;
varying vec3 vViewPos;

float hash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float vnoise(vec3 x) {
  vec3 i = floor(x);
  vec3 fr = x - i;
  vec3 u = fr * fr * (3.0 - 2.0 * fr);
  float a = hash3(i), b = hash3(i + vec3(1, 0, 0));
  float c = hash3(i + vec3(0, 1, 0)), d = hash3(i + vec3(1, 1, 0));
  float e = hash3(i + vec3(0, 0, 1)), g = hash3(i + vec3(1, 0, 1));
  float h = hash3(i + vec3(0, 1, 1)), k = hash3(i + vec3(1, 1, 1));
  float x1 = mix(a, b, u.x), x2 = mix(c, d, u.x), x3 = mix(e, g, u.x), x4 = mix(h, k, u.x);
  return mix(mix(x1, x2, u.y), mix(x3, x4, u.y), u.z);
}
// 지방: 나라 씨앗 w 의 소수 부분에 지방 번호(1부터)를 0.08 간격으로 넣었어요 (0 = 지방 없는 대륙)
int provOf(float w) { return int(floor((w - floor(w + 0.5)) / 0.08 + 0.5)); }
// 지방마다 땅 색을 살짝 다르게 (고원은 밝게, 평원은 금빛, 구릉은 짙게, 해안은 은빛)
vec3 provTint(int pv) {
  if (pv == 1) return vec3(1.06, 1.04, 1.08);
  if (pv == 2) return vec3(1.1, 1.04, 0.78);
  if (pv == 3) return vec3(0.86, 0.95, 0.92);
  if (pv == 4) return vec3(0.94, 1.0, 1.1);
  return vec3(1.0);
}
float fbm(vec3 p, int oct) {
  float s = 0.0, a = 0.5, fq = 1.0, n = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= oct) break;
    s += a * vnoise(p * fq);
    n += a; a *= 0.5; fq *= 2.03;
  }
  return s / n;
}

void main() {
  vec3 p = normalize(vPos);

  // ---- 대륙 (shared/terrain.js 의 landAt 과 같은 계산) ----
  vec3 a = p * ${f(T.WARP1_FREQ)} + uOffset;
  vec3 w = vec3(fbm(a, 3), fbm(a + vec3(5.2, 1.3, 7.1), 3), fbm(a + vec3(2.9, 8.4, 3.7), 3)) - 0.5;
  vec3 q = normalize(p + ${f(T.WARP1_AMP)} * w);
  float best = -9.0;
  float contF = 0.0;
  for (int i = 0; i < ${MAX_BLOBS}; i++) {
    if (i >= uNumBlobs) break;
    vec4 b = uBlobs[i];
    float l = b.w - acos(clamp(dot(q, b.xyz), -1.0, 1.0));
    if (l > best) { best = l; contF = uBlobC[i]; }
  }
  float cn = fbm(p * ${f(T.COAST_FREQ)} + uOffset + vec3(19.1, 4.7, 11.3), 4) - 0.5;
  float land = best + ${f(T.COAST_AMP)} * cn;
  int cont = int(contF + 0.5);

  vec3 N = normalize(vNormalV);
  vec3 V = normalize(-vViewPos);
  vec3 L = normalize(vec3(-0.35, 0.5, 0.8));
  float diff = max(dot(N, L), 0.0);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float landPx = land / max(fwidth(land), 1e-6);
  float pix = max(max(length(dFdx(p)), length(dFdy(p))), 1e-6);
  vec3 col;

  if (land <= 0.0) {
    // ---- 바다 ----
    float depth = clamp(-land * 5.0, 0.0, 1.0);
    col = mix(vec3(0.13, 0.58, 0.74), vec3(0.025, 0.13, 0.33), smoothstep(0.0, 1.0, sqrt(depth)));
    col *= 0.94 + 0.1 * vnoise(p * 38.0 + vec3(uTime * 0.05));
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(N, H), 0.0), 140.0) * 0.28;
    col = col * (0.45 + 0.7 * diff) + vec3(spec);
    float surf = 1.0 - smoothstep(0.0, 3.5, -landPx);
    col = mix(col, vec3(0.78, 0.92, 0.96), surf * 0.35);
  } else {
    // ---- 나라 (countryWarp + 가장 가까운 나라 씨앗) ----
    vec3 a2 = p * ${f(T.WARP2_FREQ)} + uOffset + vec3(31.7, 2.3, 17.9);
    vec3 v = vec3(fbm(a2, 2), fbm(a2 + vec3(6.1, 9.2, 1.4), 2), fbm(a2 + vec3(3.3, 4.4, 8.8), 2)) - 0.5;
    vec3 r = normalize(p + ${f(T.WARP2_AMP)} * v);
    float d1 = -9.0, d2 = -9.0;
    int id = 0, id2 = 0;
    for (int i = 0; i < ${MAX_SEEDS}; i++) {
      if (i >= uNumSeeds) break;
      vec4 s = uSeeds[i];
      if (int(s.w + 0.5) != cont) continue;
      float d = dot(r, s.xyz);
      if (d > d1) { d2 = d1; id2 = id; d1 = d; id = i; } else if (d > d2) { d2 = d; id2 = i; }
    }
    // 경계까지 거리(라디안) -> 화면 픽셀
    float sep = length(uSeeds[id].xyz - uSeeds[id2].xyz);
    float edgePx = d2 < -1.0 ? 1e4 : ((d1 - d2) / max(sep, 1e-3)) / pix;
    float inner = min(edgePx, landPx);

    int pv1 = provOf(uSeeds[id].w), pv2 = provOf(uSeeds[id2].w);
    bool provEdge = pv1 > 0 && pv2 > 0 && pv1 != pv2 && d2 > -1.0; // 지방과 지방 사이 경계
    vec3 base = uBiome[cont] * (0.86 + 0.22 * hash3(vec3(float(id) * 7.1, 1.3, 2.7)));
    if (pv1 > 0) base *= provTint(pv1);
    float relief = vnoise(p * 24.0) * 0.6 + vnoise(p * 61.0) * 0.4;
    base *= 0.84 + 0.26 * relief;

    vec4 own = uOwn[id];
    bool owned = own.w > 0.5;
    bool mine = own.w > 1.5;
    if (owned) base = mix(base, own.rgb * (0.9 + 0.2 * relief), mine ? 0.74 : 0.64);
    else base = mix(base, vec3(0.95, 0.89, 0.7), (1.0 - smoothstep(1.0, 4.0, landPx)) * 0.7);

    // ---- 전쟁 ----
    vec4 occ = texture2D(uWarTex, vec2((float(id) + 0.5) / ${f(MAX_SEEDS)}, 0.25));
    vec4 wfx = texture2D(uWarTex, vec2((float(id) + 0.5) / ${f(MAX_SEEDS)}, 0.75));
    float stripeWave = (p.x + p.y * 0.72 + p.z * 0.41) * 240.0;
    if (occ.a > 0.75) {
      // 임시 점령: 점령한 나라 색 빗금
      float st = smoothstep(-0.2, 0.2, sin(stripeWave));
      base = mix(base, occ.rgb * (0.92 + 0.16 * relief), st * 0.78);
    } else if (occ.a > 0.25) {
      // 싸움터: 공격하는 나라 색 빗금이 흘러가요 (점령 진행도가 높을수록 진하게)
      float st = smoothstep(0.1, 0.5, sin(stripeWave - uTime * 2.5));
      base = mix(base, occ.rgb, st * (0.2 + 0.5 * wfx.b));
    }

    bool inFocus = uFocus < 0 || cont == uFocus;
    if (!inFocus) { float gr = dot(base, vec3(0.3, 0.59, 0.11)); base = mix(base, vec3(gr), 0.5) * 0.6; }
    if (uFocus < 0 && cont == uHoverCont) base = base * 1.15 + 0.05;
    if (id == uHoverCountry) base = mix(base, vec3(1.0, 0.97, 0.86), 0.18);

    if (owned) {
      float band = 1.0 - smoothstep(2.0, 5.0, inner);
      base = mix(base, mine ? min(own.rgb * 1.2 + 0.12, vec3(1.0)) : own.rgb, band * 0.9);
    }
    bool strong = cont == uFocus;
    float bw = strong ? (provEdge ? 2.8 : 1.5) : (provEdge ? 1.5 : 0.9); // 지방 경계는 더 굵게
    float bl = 1.0 - smoothstep(bw - 0.6, bw + 0.6, edgePx);
    base = mix(base, vec3(0.08, 0.07, 0.06), bl * (strong ? (provEdge ? 0.95 : 0.85) : (uFocus < 0 ? (provEdge ? 0.6 : 0.45) : 0.25)));

    // 전쟁 중인 나라: 가장자리가 붉게 깜빡여요
    if (wfx.r > 0.5) {
      float wp = 0.5 + 0.5 * sin(uTime * 3.2);
      float wb = 1.0 - smoothstep(0.0, 6.5, inner);
      base = mix(base, vec3(1.0, 0.27, 0.22), wb * (0.4 + 0.4 * wp));
    }
    // 주인이 바뀐 땅: 금빛으로 반짝여요
    if (wfx.g > 0.004) base = mix(base, vec3(1.0, 0.93, 0.62), wfx.g * 0.75);

    if (id == uSelected) {
      float pulse = 0.5 + 0.5 * sin(uTime * 4.0);
      float glow = 1.0 - smoothstep(0.0, 7.0, inner);
      base = mix(base, vec3(1.0, 0.86, 0.35), glow * (0.65 + 0.35 * pulse));
      base = mix(base, vec3(1.0, 0.9, 0.5), 0.08 + 0.06 * pulse);
    }
    col = base * (0.45 + 0.66 * diff);
  }
  float facing = smoothstep(0.04, 0.3, dot(N, V));
  float coast = (1.0 - smoothstep(0.4, 1.4, abs(landPx))) * facing;
  col = mix(col, vec3(0.03, 0.07, 0.13), coast * 0.5);
  col += rim * vec3(0.3, 0.55, 1.0) * 0.35;
  gl_FragColor = vec4(col, 1.0);
}`;

// 펄럭이는 깃발 천
const FLAG_VERT = /* glsl */ `
uniform float uTime;
uniform float uPhase;
uniform float uW;
varying vec2 vUv;
varying float vShade;
void main() {
  vUv = uv;
  vec3 p = position;
  float k = clamp((p.x / uW) + 0.5, 0.0, 1.0);
  float wave = sin(k * 7.0 - uTime * 4.5 + uPhase);
  p.z += wave * 0.0045 * k;
  p.y += cos(k * 5.0 - uTime * 3.0 + uPhase) * 0.0015 * k;
  vShade = 0.86 + 0.14 * wave * k;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;
const FLAG_FRAG = /* glsl */ `
uniform sampler2D map;
varying vec2 vUv;
varying float vShade;
void main() {
  vec3 c = texture2D(map, vUv).rgb;
  gl_FragColor = vec4(c * vShade, 1.0);
}`;
const FLAG_PALETTE = ['#ffffff', '#111827', '#dc2626', '#f97316', '#facc15', '#16a34a', '#0ea5e9', '#1d4ed8',
  '#7c3aed', '#ec4899', '#92400e', '#9ca3af', '#84cc16', '#14b8a6', '#fde68a', '#7f1d1d'];
const POLE_H = 0.1, FLAG_W = 0.072, FLAG_H = 0.045;

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export class Globe {
  constructor({ canvas, labelLayer, world, onHover, onClick }) {
    this.canvas = canvas;
    this.world = world;
    this.onHover = onHover || (() => {});
    this.onClick = onClick || (() => {});
    this.focus = -1;
    this.inset = { x: 0, y: 0 };
    this.hover = { cont: -1, country: -1 };
    this.pointer = null;
    this.pointerDirty = false;
    this.fly = null;
    this.lastInteract = 0;
    this.paused = false;

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x000000, 0);
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.05, 300);
    const start = new THREE.Vector3(0.75, 0.42, -0.5).normalize();
    this.camera.position.copy(start.multiplyScalar(3.6));

    const controls = new OrbitControls(this.camera, canvas);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.rotateSpeed = 0.5;
    controls.zoomSpeed = 0.7;
    controls.minDistance = 1.3;
    controls.maxDistance = 6;
    controls.minPolarAngle = 0.18;
    controls.maxPolarAngle = Math.PI - 0.18;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.35;
    controls.addEventListener('start', () => { this.lastInteract = performance.now(); controls.autoRotate = false; });
    this.controls = controls;

    this.#buildGlobe();
    this.#buildAtmosphere();
    this.#buildStars();
    this.#prepareContinents();
    this.#buildLabels(labelLayer);
    this.flags = new Map(); // 나라 번호 -> { group, spinner, tex, key, mat }
    this.flagRoot = new THREE.Group();
    this.scene.add(this.flagRoot);
    this.#bindPointer();

    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.camera.position.setLength(this.overviewDistance());

    const loop = (now) => {
      requestAnimationFrame(loop);
      if (!this.paused) this.frame(now);
    };
    requestAnimationFrame(loop);
  }

  // ---------- 장면 만들기 ----------
  #buildGlobe() {
    const W = this.world;
    const blobs = Array.from({ length: MAX_BLOBS }, () => new THREE.Vector4());
    const blobC = new Array(MAX_BLOBS).fill(0);
    W.blobs.forEach((b, i) => { blobs[i].set(b.x, b.y, b.z, b.r); blobC[i] = b.c; });
    const seeds = Array.from({ length: MAX_SEEDS }, () => new THREE.Vector4());
    // w = 대륙 번호 (+ 지방이 있으면 0.08 × 지방 번호)
    W.countries.forEach((c, i) => seeds[i].set(c.seed[0], c.seed[1], c.seed[2], c.c + (Number.isInteger(c.prov) ? 0.08 * (c.prov + 1) : 0)));
    const biome = Array.from({ length: MAX_CONT }, () => new THREE.Vector3());
    W.continents.forEach((c, i) => biome[i].set(...c.biome));
    this.own = Array.from({ length: MAX_SEEDS }, () => new THREE.Vector4());
    this.warData = new Uint8Array(MAX_SEEDS * 2 * 4);
    this.warTex = new THREE.DataTexture(this.warData, MAX_SEEDS, 2, THREE.RGBAFormat);
    this.warTex.magFilter = THREE.NearestFilter;
    this.warTex.minFilter = THREE.NearestFilter;
    this.warTex.needsUpdate = true;
    this.flashes = new Map(); // 땅 번호 -> 반짝이기 시작한 시각

    this.uniforms = {
      uOffset: { value: new THREE.Vector3(...W.offset) },
      uBlobs: { value: blobs },
      uBlobC: { value: blobC },
      uNumBlobs: { value: W.blobs.length },
      uSeeds: { value: seeds },
      uNumSeeds: { value: W.countries.length },
      uBiome: { value: biome },
      uOwn: { value: this.own },
      uFocus: { value: -1 },
      uHoverCont: { value: -1 },
      uHoverCountry: { value: -1 },
      uSelected: { value: -1 },
      uTime: { value: 0 },
      uWarTex: { value: this.warTex },
    };
    const mat = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG });
    this.globe = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), mat);
    this.scene.add(this.globe);
  }

  #buildAtmosphere() {
    const mat = new THREE.ShaderMaterial({
      vertexShader: `varying vec3 vN; varying vec3 vV;
        void main() { vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV;
        void main() { float d = -dot(normalize(vN), normalize(vV));
          float i = pow(clamp(d / 0.42, 0.0, 1.0), 3.0);
          gl_FragColor = vec4(vec3(0.33, 0.62, 1.0) * i * 0.75, 1.0); }`,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(1.1, 96, 64), mat));
  }

  #buildStars() {
    const n = 1800, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    let s = 12345;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1, t = rnd() * Math.PI * 2, r = 80 + rnd() * 40, k = Math.sqrt(1 - u * u);
      pos.set([Math.cos(t) * k * r, u * r, Math.sin(t) * k * r], i * 3);
      const b = 0.35 + rnd() * 0.65, warm = rnd();
      col.set([b * (0.85 + warm * 0.15), b * 0.9, b * (1.05 - warm * 0.2)], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.7, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9 })));
  }

  #prepareContinents() {
    this.contInfo = this.world.continents.map((c) => {
      const dir = new THREE.Vector3(...c.focus).normalize();
      let ang = 0.15;
      for (const b of this.world.blobs) {
        if (b.c !== c.id) continue;
        ang = Math.max(ang, dir.angleTo(new THREE.Vector3(b.x, b.y, b.z)) + b.r);
      }
      return { dir, ang: ang + 0.04, label: new THREE.Vector3(...c.label) };
    });
    this.countryDir = this.world.countries.map((c) => new THREE.Vector3(...c.label).normalize());
  }

  // ---------- 이름표 ----------
  #buildLabels(layer) {
    this.contEls = this.world.continents.map(() => {
      const el = document.createElement('div');
      el.className = 'lbl cont';
      el.append(document.createElement('b'), document.createElement('small'));
      layer.appendChild(el);
      return el;
    });
    this.countryEls = this.world.countries.map((c) => {
      const el = document.createElement('div');
      // 지역이 잘게 나뉜 대륙(지방이 있는 대륙)은 이름표를 조금 작게 (style.css 의 .dense)
      el.className = this.world.continents[c.c] && this.world.continents[c.c].provinces ? 'lbl country dense' : 'lbl country';
      const own = document.createElement('span');
      own.className = 'own';
      own.append(document.createElement('i'), document.createElement('em'));
      const meta = document.createElement('small');
      meta.className = 'meta';
      el.append(document.createElement('b'), own, meta);
      layer.appendChild(el);
      return el;
    });
    this.countryKind = this.world.countries.map(() => 'free');
  }

  // info: { continents: [{name, sub}], countries: [{name, owner, color, kind, meta}] }
  setLabelInfo(info) {
    info.continents.forEach((c, i) => {
      const el = this.contEls[i];
      el.children[0].textContent = c.name;
      el.children[1].textContent = c.sub;
    });
    info.countries.forEach((c, i) => {
      const el = this.countryEls[i];
      el.children[0].textContent = c.name;
      const own = el.children[1];
      own.className = 'own ' + c.kind;
      own.style.setProperty('--c', c.color || '#fff');
      own.children[1].textContent = c.owner;
      el.children[2].textContent = c.meta || '';
      el.classList.toggle('war', !!c.war); // 전쟁 중이거나 점령된 땅은 이름표 아랫줄이 붉어요
      this.countryKind[i] = c.kind;
    });
  }

  #updateLabels() {
    const cam = this.camera, W = this.width, H = this.height;
    const dist = cam.position.length();
    const camDir = cam.position.clone().normalize();
    const v = new THREE.Vector3();
    const place = (el, dir, alpha, extra = 0) => {
      const facing = dir.dot(camDir) - 1 / dist;
      const op = Math.min(1, Math.max(0, facing * 5)) * alpha;
      if (op <= 0.02) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
      v.copy(dir).project(cam);
      const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
      if (el.style.display === 'none') el.style.display = '';
      el.style.transform = `translate(${x.toFixed(1)}px, ${(y + extra).toFixed(1)}px) translate(-50%, -50%)`;
      el.style.opacity = op.toFixed(3);
      el.style.zIndex = String(Math.round(facing * 100) + (alpha >= 1 ? 100 : 0));
    };
    this.contEls.forEach((el, i) => {
      if (this.focus === i) { el.style.display = 'none'; return; }
      place(el, this.contInfo[i].label, this.focus < 0 ? 1 : 0.7);
    });
    this.countryEls.forEach((el, i) => {
      const c = this.world.countries[i];
      const kind = this.countryKind[i];
      if (this.focus === c.c) {
        el.classList.remove('compact');
        place(el, this.countryDir[i], 1, this.flags.has(i) ? 22 : 0);
      } else if (kind !== 'free') {
        el.classList.add('compact');
        place(el, this.countryDir[i], this.focus < 0 ? 1 : 0.8, this.flags.has(i) ? 18 : 0);
      } else if (el.style.display !== 'none') {
        el.style.display = 'none';
      }
    });
  }

  // ---------- 마우스 / 터치 ----------
  #bindPointer() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      this.lastInteract = performance.now();
    });
    c.addEventListener('pointerup', (e) => {
      if (!down) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 700;
      down = null;
      if (moved < 7 && quick && !this.fly) this.onClick(this.pick(e.clientX, e.clientY));
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.pointer = { x: e.clientX, y: e.clientY, dragging: e.buttons !== 0 };
      this.pointerDirty = true;
    });
    c.addEventListener('pointerleave', () => { this.pointer = null; this.pointerDirty = true; });
  }

  pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const o = ray.ray.origin, d = ray.ray.direction;
    const b = o.dot(d), cc = o.lengthSq() - 1, disc = b * b - cc;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t < 0) return null;
    const p = o.clone().addScaledVector(d, t).normalize();
    const s = sampleWorld(this.world, p.x, p.y, p.z);
    return { cont: s.cont, country: s.country, point: p };
  }

  #updateHover() {
    if (!this.pointerDirty) return;
    this.pointerDirty = false;
    let hit = null;
    if (this.pointer && !this.pointer.dragging && !this.fly) hit = this.pick(this.pointer.x, this.pointer.y);
    const cont = hit ? hit.cont : -1;
    const country = hit && hit.cont === this.focus ? hit.country : -1;
    this.canvas.classList.toggle('pointer', cont >= 0);
    if (cont !== this.hover.cont || country !== this.hover.country) {
      this.hover = { cont, country };
      this.uniforms.uHoverCont.value = this.focus < 0 ? cont : -1;
      this.uniforms.uHoverCountry.value = country;
      this.onHover(this.hover);
    }
  }

  // 패널(오른쪽 또는 아래)에 가려지는 만큼 지구본을 옆으로/위로 옮깁니다
  setInset(x, y) {
    x = Math.round(x); y = Math.round(y);
    if (x === this.inset.x && y === this.inset.y) return;
    this.inset = { x, y };
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.width = w; this.height = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    if (this.inset.x || this.inset.y) this.camera.setViewOffset(w, h, this.inset.x, this.inset.y, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = this.overviewDistance() * 1.35;
  }

  #tanAvail() {
    const tanV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const availW = this.width - 2 * this.inset.x, availH = this.height - 2 * this.inset.y;
    return (tanV * Math.max(120, Math.min(availW, availH))) / this.height;
  }
  overviewDistance() { return 1.3 / Math.sin(Math.atan(this.#tanAvail())); }
  resetView() { this.camera.position.setLength(this.overviewDistance()); this.controls.update(); }
  focusDistance(ci) {
    const s = Math.sin(Math.min(this.contInfo[ci].ang, 1.3));
    return Math.min(this.overviewDistance(), Math.max(1.45, 1 + (s * 1.08) / this.#tanAvail()));
  }

  // ---------- 카메라 이동 ----------
  flyTo(dir, dist, dur = 1100) {
    this.fly = { from: this.camera.position.clone(), toDir: dir.clone().normalize(), toDist: dist, t0: performance.now(), dur };
    this.controls.enabled = false;
    this.controls.autoRotate = false;
  }

  setFocus(ci, { fly = true } = {}) {
    this.focus = ci;
    this.uniforms.uFocus.value = ci;
    this.uniforms.uHoverCont.value = -1;
    this.uniforms.uHoverCountry.value = -1;
    this.hover = { cont: -1, country: -1 };
    this.pointerDirty = true;
    this.lastInteract = performance.now();
    if (!fly) return;
    if (ci >= 0) this.flyTo(this.contInfo[ci].dir, this.focusDistance(ci));
    else this.flyTo(this.camera.position.clone().normalize(), this.overviewDistance(), 900);
  }

  setSelected(id) { this.uniforms.uSelected.value = id; }
  setHoverCont(ci) { if (this.focus < 0) this.uniforms.uHoverCont.value = ci; }

  flyToCountry(id) {
    const c = this.world.countries[id];
    const dist = Math.min(this.camera.position.length(), this.focusDistance(c.c));
    this.flyTo(this.countryDir[id], dist, 800);
  }

  // 깃발: 나라 번호마다 { flag: 국기 문자열(32x20 칸, 칸마다 0~f), stage: 도시 단계 } 또는 null
  // 도시가 발전할수록 깃발이 커져요
  setFlags(list) {
    list.forEach((item, cid) => {
      const cur = this.flags.get(cid);
      if (!item) {
        if (cur) { this.flagRoot.remove(cur.group); cur.tex.dispose(); cur.mat.dispose(); this.flags.delete(cid); }
        return;
      }
      const flag = item.flag;
      const scale = item.scale || 1 + (item.stage || 0) * 0.15; // 영지 깃발은 작게
      if (cur) cur.group.scale.setScalar(scale);
      const key = `${flag}|${item.deco || ''}`;
      if (cur && cur.key === key) return;
      const canvas = cur ? cur.tex.image : document.createElement('canvas');
      canvas.width = 32; canvas.height = 20;
      const ctx = canvas.getContext('2d');
      for (let i = 0; i < 640; i++) {
        ctx.fillStyle = FLAG_PALETTE[parseInt(flag[i], 16)] || '#fff';
        ctx.fillRect(i % 32, Math.floor(i / 32), 1, 1);
      }
      drawDeco(ctx, item.deco);
      if (cur) { cur.tex.needsUpdate = true; cur.key = key; return; }
      const tex = new THREE.CanvasTexture(canvas);
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      const mat = new THREE.ShaderMaterial({
        uniforms: { map: { value: tex }, uTime: this.uniforms.uTime, uPhase: { value: cid * 1.7 }, uW: { value: FLAG_W } },
        vertexShader: FLAG_VERT, fragmentShader: FLAG_FRAG, side: THREE.DoubleSide,
      });
      const group = new THREE.Group();
      const dir = this.countryDir[cid];
      group.position.copy(dir);
      group.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      const spinner = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.0018, 0.0022, POLE_H, 6), this.poleMat || (this.poleMat = new THREE.MeshBasicMaterial({ color: 0xdedbd2 })));
      pole.position.y = POLE_H / 2;
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 8, 6), this.knobMat || (this.knobMat = new THREE.MeshBasicMaterial({ color: 0xffc94d })));
      knob.position.y = POLE_H;
      const cloth = new THREE.Mesh(new THREE.PlaneGeometry(FLAG_W, FLAG_H, 16, 2), mat);
      cloth.position.set(FLAG_W / 2 + 0.002, POLE_H - FLAG_H / 2 - 0.004, 0);
      spinner.add(pole, knob, cloth);
      group.add(spinner);
      group.scale.setScalar(scale);
      this.flagRoot.add(group);
      this.flags.set(cid, { group, spinner, tex, mat, key });
    });
  }

  // 깃대를 화면 위쪽으로 살짝 기울이고 천이 카메라를 보게 해서, 어느 각도에서도 국기가 보이게 합니다
  #turnFlags() {
    if (!this.flags.size) return;
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const y = new THREE.Vector3(), z = new THREE.Vector3(), x = new THREE.Vector3(), m = new THREE.Matrix4();
    for (const f of this.flags.values()) {
      const n = f.group.position;
      y.copy(n).multiplyScalar(0.55).add(camUp).normalize();
      z.copy(this.camera.position).sub(n).normalize();
      z.addScaledVector(y, -z.dot(y)).normalize();
      x.crossVectors(y, z).normalize();
      m.makeBasis(x, y, z);
      f.group.quaternion.setFromRotationMatrix(m);
    }
  }

  // 무역로: [[나라 번호 A, 나라 번호 B, 해상 무역인지], ...] 를 금빛(육상)·하늘빛(해상) 호로 그려요
  setRoutes(pairs) {
    const key = JSON.stringify(pairs);
    if (key === this.routeKey) return;
    this.routeKey = key;
    this.routeGroup = this.#arcs(this.routeGroup, pairs.map(([a, b, sea]) => [a, b, sea ? 0x7dd3fc : 0xffc94d, 0.7]));
  }
  // 전선: [[공격하는 나라의 수도, 싸움터 땅], ...] 를 붉은 호로 그려요 (빠르게 흘러요)
  setWarLines(pairs) {
    const key = JSON.stringify(pairs);
    if (key === this.warKey) return;
    this.warKey = key;
    this.warGroup = this.#arcs(this.warGroup, pairs.map(([a, b]) => [a, b, 0xff5a52, 1.6]));
  }
  #arcs(old, list) {
    if (old) {
      this.scene.remove(old);
      old.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    }
    const group = new THREE.Group();
    for (const [a, b, color, speed] of list) {
      const A = this.countryDir[a], B = this.countryDir[b];
      const ang = A.angleTo(B);
      if (ang < 1e-3) continue;
      const lift = 0.03 + ang * 0.16;
      const pts = [];
      for (let i = 0; i <= 64; i++) {
        const t = i / 64;
        const p = A.clone().multiplyScalar(Math.sin((1 - t) * ang)).addScaledVector(B, Math.sin(t * ang)).divideScalar(Math.sin(ang));
        pts.push(p.multiplyScalar(1.004 + Math.sin(Math.PI * t) * lift));
      }
      const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 128, 0.0032, 6, false);
      const mat = new THREE.ShaderMaterial({
        uniforms: { uTime: this.uniforms.uTime, uLen: { value: Math.max(3, ang * 14) }, uColor: { value: new THREE.Color(color) }, uSpeed: { value: speed } },
        vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform float uTime; uniform float uLen; uniform vec3 uColor; uniform float uSpeed; varying vec2 vUv;
          void main() { float d = fract(vUv.x * uLen - uTime * uSpeed);
            float a = smoothstep(0.0, 0.15, d) * (1.0 - smoothstep(0.45, 0.6, d));
            gl_FragColor = vec4(uColor * (0.55 + 0.8 * a), 0.35 + 0.65 * a); }`,
        transparent: true, depthWrite: false,
      });
      group.add(new THREE.Mesh(geo, mat));
    }
    this.scene.add(group);
    return group;
  }

  // 전쟁 표시: 땅 번호마다 { mode: 'held'(임시 점령) | 'front'(싸움터) | null, color: 빗금 색, progress: 0~1, atWar: 전쟁 중인 나라의 땅 }
  setWar(list) {
    const d = this.warData, col = new THREE.Color();
    for (let i = 0; i < MAX_SEEDS; i++) {
      const o = list[i];
      const r0 = i * 4, r1 = (MAX_SEEDS + i) * 4;
      if (o && o.mode) { col.set(o.color || '#ff5a52'); d[r0] = col.r * 255; d[r0 + 1] = col.g * 255; d[r0 + 2] = col.b * 255; d[r0 + 3] = o.mode === 'held' ? 255 : 128; }
      else { d[r0] = d[r0 + 1] = d[r0 + 2] = d[r0 + 3] = 0; }
      d[r1] = o && o.atWar ? 255 : 0;
      d[r1 + 2] = o && o.progress ? Math.round(Math.min(1, o.progress) * 255) : 0;
    }
    this.warTex.needsUpdate = true;
  }
  // 주인이 바뀐 땅을 2초 동안 반짝이게 해요
  flash(ids) {
    const now = performance.now();
    for (const id of ids) if (id >= 0 && id < MAX_SEEDS) this.flashes.set(id, now);
  }
  #updateFlashes(now) {
    if (!this.flashes.size) return;
    const d = this.warData;
    for (const [id, t0] of this.flashes) {
      const t = (now - t0) / 1000;
      const i = (MAX_SEEDS + id) * 4 + 1;
      if (t > 2.2) { this.flashes.delete(id); d[i] = 0; continue; }
      const v = Math.pow(1 - t / 2.2, 1.4) * (0.55 + 0.45 * Math.cos(t * 9));
      d[i] = Math.round(Math.max(0, v) * 255);
    }
    this.warTex.needsUpdate = true;
  }

  // ownership: 나라 번호마다 { color: '#rrggbb', mine: true/false } 또는 null
  setOwnership(list) {
    const col = new THREE.Color();
    list.forEach((o, i) => {
      if (!o) { this.own[i].set(0, 0, 0, 0); return; }
      col.set(o.color);
      this.own[i].set(col.r, col.g, col.b, o.mine ? 2 : 1);
    });
  }

  frame(now = performance.now()) {
    this.uniforms.uTime.value = now / 1000;
    if (this.fly) {
      const F = this.fly;
      const t = Math.min(1, (now - F.t0) / F.dur), e = easeInOut(t);
      const fromDir = F.from.clone().normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(fromDir, F.toDir);
      const qt = new THREE.Quaternion().slerpQuaternions(new THREE.Quaternion(), q, e);
      const ang = fromDir.angleTo(F.toDir);
      const d0 = F.from.length();
      const d = d0 + (F.toDist - d0) * e + Math.sin(Math.PI * e) * Math.min(ang, 1.6) * 0.45;
      this.camera.position.copy(fromDir.applyQuaternion(qt).multiplyScalar(d));
      this.camera.lookAt(0, 0, 0);
      if (t >= 1) {
        this.fly = null;
        this.controls.enabled = true;
        this.controls.update();
        this.lastInteract = now;
      }
    } else {
      if (this.focus < 0 && !this.controls.autoRotate && now - this.lastInteract > 9000) this.controls.autoRotate = true;
      const dist = this.camera.position.length();
      this.controls.rotateSpeed = 0.18 + 0.32 * Math.min(1, (dist - 1) / 2.4);
      this.controls.update();
    }
    this.#updateHover();
    this.#updateFlashes(now);
    this.#turnFlags();
    this.#updateLabels();
    this.renderer.render(this.scene, this.camera);
  }
}
