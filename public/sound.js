// 아르덴 온라인 - 효과음
// 소리 파일 없이 브라우저(Web Audio)에서 바로 만들어요. 귀엽고 통통 튀는 느낌이 나도록
// 높이가 휙 올라가는 짧은 '뽁' 소리를 공이 튀듯 두 번 겹쳐 써요.
// 버튼·탭·창을 누르면 저절로 소리가 나요 (init 이 문서 전체의 클릭을 지켜봐요).
// 소리 켜기/끄기는 이 브라우저에 저장돼요 (localStorage 'nara.sound').

const KEY = 'nara.sound';
const store = {
  get() { try { return localStorage.getItem(KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(KEY, v); } catch { /* 저장 못 해도 괜찮아요 */ } },
};

// ---------------- 소리 재료 ----------------
// 뽁: 높이가 f0 에서 f1 로 휙 올라갔다가 살짝 내려오며 빨리 사라지는 소리 (물방울·공 튀는 느낌)
function bloop(ctx, out, t, f0, f1, dur, gain, type = 'sine') {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.4);
  o.frequency.exponentialRampToValueAtTime(f1 * 0.9, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}
// 미끄럼: f0 에서 f1 로 부드럽게 이어지는 소리 (창 열기·닫기)
function slide(ctx, out, t, f0, f1, dur, gain) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.8);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.012);
  g.gain.setValueAtTime(gain, t + dur * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}
// 딩: 맑은 종소리 (배음 하나를 살짝 섞어요)
function bell(ctx, out, t, f, dur, gain) {
  for (const [mult, part] of [[1, 1], [2.01, 0.28]]) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(f * mult, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain * part, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (mult > 1 ? 0.6 : 1));
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
}
// 둥: 작은 북 (낮게 떨어지는 소리)
function drum(ctx, out, t, f, dur, gain) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(f * 1.8, t);
  o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + dur + 0.02);
}

// ---------------- 효과음 목록 ----------------
// v: 누를 때마다 높이를 ±4% 바꿔서 같은 버튼을 여러 번 눌러도 생생하게 들려요
export const SYNTHS = {
  // 보통 버튼: 통·통 (작은 공이 두 번 튀어요)
  tap: (c, o, t, v) => { bloop(c, o, t, 520 * v, 830 * v, 0.085, 0.3); bloop(c, o, t + 0.07, 720 * v, 1080 * v, 0.065, 0.12); },
  // 중요한 버튼(금색): 뽀옹·통 (조금 더 통통하게)
  pop: (c, o, t, v) => { bloop(c, o, t, 400 * v, 900 * v, 0.12, 0.34); bloop(c, o, t + 0.085, 660 * v, 1200 * v, 0.08, 0.15); },
  // 탭·고르기: 가벼운 똑
  tab: (c, o, t, v) => { bloop(c, o, t, 880 * v, 1320 * v, 0.055, 0.2); },
  // 조심해야 하는 버튼(포기·추방 등): 낮고 부드러운 뽁
  soft: (c, o, t, v) => { bloop(c, o, t, 300 * v, 420 * v, 0.1, 0.26, 'triangle'); },
  // 창 열기: 뾰로롱 (위로)
  open: (c, o, t, v) => { slide(c, o, t, 420 * v, 1150 * v, 0.15, 0.2); bloop(c, o, t + 0.11, 900 * v, 1400 * v, 0.06, 0.1); },
  // 창 닫기: 뿅 (아래로)
  close: (c, o, t, v) => { slide(c, o, t, 950 * v, 420 * v, 0.12, 0.18); },
  // 지구본에서 땅 고르기: 퐁 (물방울)
  select: (c, o, t, v) => { bloop(c, o, t, 330 * v, 990 * v, 0.14, 0.3); },
  // 성공: 띠로링 (도·미·솔)
  ok: (c, o, t) => { [1046.5, 1318.5, 1568].forEach((f, i) => bell(c, o, t + i * 0.075, f, 0.28, 0.16)); },
  // 실패: 뽀옹~ 하고 낮게 두 번
  error: (c, o, t) => { bloop(c, o, t, 360, 250, 0.13, 0.26, 'triangle'); bloop(c, o, t + 0.13, 280, 190, 0.17, 0.24, 'triangle'); },
  // 채팅·알림: 작은 딩동
  msg: (c, o, t) => { bell(c, o, t, 1568, 0.16, 0.12); bell(c, o, t + 0.08, 2093, 0.2, 0.09); },
  // 전쟁 알림: 둥·둥
  alarm: (c, o, t) => { drum(c, o, t, 110, 0.26, 0.5); drum(c, o, t + 0.2, 98, 0.32, 0.55); },
  // 땅을 얻음: 뾰로롱 + 딩
  gain: (c, o, t) => { slide(c, o, t, 500, 1300, 0.14, 0.16); bell(c, o, t + 0.12, 1568, 0.3, 0.14); bell(c, o, t + 0.2, 2093, 0.3, 0.1); },
};

// ---------------- 재생 ----------------
let ctx = null, master = null;
let on = store.get() !== 'off';
let lastAt = 0, lastKind = '';

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // 여러 소리가 겹쳐도 귀가 아프지 않게 살짝 눌러 줘요
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.ratio.value = 6;
  master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(comp).connect(ctx.destination);
  return ctx;
}

export function play(kind = 'tap') {
  if (!on || !SYNTHS[kind]) return;
  const c = audio();
  if (!c) return;
  if (c.state === 'suspended') c.resume();
  // 같은 소리가 아주 짧은 사이에 겹치면 한 번만 (연타·두 번 불림 방지)
  const now = performance.now();
  if (kind === lastKind && now - lastAt < 45) return;
  lastAt = now; lastKind = kind;
  try { SYNTHS[kind](c, master, c.currentTime + 0.005, 1 + (Math.random() - 0.5) * 0.08); } catch { /* 소리가 안 나도 게임은 돼요 */ }
}

export const isOn = () => on;
export function setOn(v) {
  on = !!v;
  store.set(on ? 'on' : 'off');
  if (on) play('pop');
}

// 누른 것이 무엇인지 보고 어울리는 소리를 골라요
function kindFor(el) {
  if (el.dataset.sound) return el.dataset.sound;
  if (el.matches('.ntab, [role="tab"]')) return 'tab';
  if (el.matches('[role="radio"], .seg button, .tool, .tnode, .stepper button')) return 'tab';
  if (el.matches('.icon-btn') && /닫기/.test(el.getAttribute('aria-label') || '')) return 'close';
  if (el.matches('.danger')) return 'soft';
  if (el.matches('.primary, .gold')) return 'pop';
  return 'tap';
}

// 문서 전체의 클릭을 지켜보다가 버튼·탭이면 소리를 내요
export function initSound(button) {
  document.addEventListener('click', (e) => {
    const el = e.target.closest('button, [role="tab"], [role="radio"], a[href], summary, select, input[type="checkbox"], .clickable');
    if (el) {
      if (el.disabled || el.closest('[data-silent]')) return;
      play(kindFor(el));
      return;
    }
    // 창 바깥 어두운 곳을 눌러서 닫을 때
    if (e.target.classList && e.target.classList.contains('modal')) play('close');
  }, true);
  if (button) {
    const draw = () => {
      button.setAttribute('aria-pressed', String(on));
      button.setAttribute('aria-label', on ? '효과음 끄기' : '효과음 켜기');
      button.title = on ? '효과음 끄기' : '효과음 켜기';
      button.classList.toggle('off', !on);
    };
    button.dataset.silent = '';
    button.addEventListener('click', () => { setOn(!on); draw(); });
    draw();
  }
}
