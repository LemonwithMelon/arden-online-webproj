// 화면 도우미: 요소 만들기, 아이콘, 알림, 확인 창
import { RES_INFO } from '/shared/rules.js';

export const $ = (id) => document.getElementById(id);

// h('div', { class: 'x', onclick: fn }, '글자', 자식요소...)
// 글자는 항상 textContent 로 들어가서 다른 사람이 쓴 이름도 안전해요.
export function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') e.className = v;
      else if (k.startsWith('--')) e.style.setProperty(k, v);
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'disabled') e.disabled = !!v;
      else e.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const k of kids.flat(3)) if (k != null && k !== false) e.append(k instanceof Node ? k : String(k));
  return e;
}

export const fmt = (n) => Math.floor(n || 0).toLocaleString('ko-KR');
export const signed = (n) => (n > 0 ? '+' : n < 0 ? '−' : '±') + Math.abs(Math.round(n)).toLocaleString('ko-KR');

// 한국어 조사: josa('벨모어', '이', '가') -> '벨모어가'
export function josa(word, withFinal, withoutFinal) {
  const ch = word.charCodeAt(word.length - 1);
  if (ch < 0xac00 || ch > 0xd7a3) return `${word}${withFinal}(${withoutFinal})`;
  const fin = (ch - 0xac00) % 28;
  if (withFinal === '으로') return word + (fin === 0 || fin === 8 ? '로' : '으로');
  return word + (fin ? withFinal : withoutFinal);
}

// ---------------- 아이콘 (선으로 그린 SVG) ----------------
const P = {
  gold: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><path d="M12 9.5v5"/>',
  food: '<path d="M12 21V9"/><path d="M12 9C9.5 8 8.5 6 8.5 3.5 11 4.5 12 6.5 12 9zM12 9c2.5-1 3.5-3 3.5-5.5C13 4.5 12 6.5 12 9z"/><path d="M12 14.5c-2.5-1-3.5-3-3.5-5.5 2.5 1 3.5 3 3.5 5.5zM12 14.5c2.5-1 3.5-3 3.5-5.5-2.5 1-3.5 3-3.5 5.5z"/>',
  wood: '<ellipse cx="7" cy="12" rx="3" ry="5.5"/><path d="M7 6.5h10a3 5.5 0 0 1 0 11H7"/><circle cx="7" cy="12" r="1.2"/>',
  ore: '<path d="M5.5 9.5 9 5h6l3.5 4.5L12 20z"/><path d="M5.5 9.5h13M9 5l3 4.5L15 5M12 9.5V20"/>',
  rp: '<path d="M9.5 3h5M10.5 3v6L5.5 18a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3l-5-9V3"/><path d="M7.5 15h9"/>',
  farm: '<path d="M3.5 11 12 4l8.5 7v9.5h-17z"/><path d="M9 20.5V14h6v6.5M9 14l6 6.5M15 14l-6 6.5"/>',
  lumber: '<path d="M12 3 18 11h-3l4 6.5H5L9 11H6z"/><path d="M12 17.5V21"/>',
  mine: '<path d="M5 20 14 11"/><path d="M5.5 7.5C9.5 4 15 3.5 19.5 6.5 15.5 6 12 7.5 9.5 10.5z"/>',
  market: '<path d="M4 10h16l-2-5H6z"/><path d="M4 10a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0"/><path d="M5.5 12.5V20h13v-7.5M10 20v-4h4v4"/>',
  lab: '<path d="M9.5 3h5M10.5 3v6L5.5 18a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3l-5-9V3"/><circle cx="10" cy="16" r="1"/><circle cx="14" cy="17.5" r="1"/>',
  wall: '<path d="M4 21V8h3v2h2.5V8h2.5v2h2.5V8h2.5v2H20V8h0v13z"/><path d="M10 21v-4a2 2 0 0 1 4 0v4"/>',
  port: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 10.5h8M4.5 14a7.5 7.5 0 0 0 15 0"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  people: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M15.5 14.5c3 0 5.5 2 5.5 5.5"/>',
  sword: '<path d="M20 4 9 15M20 4h-4.5M20 4v4.5M7 13l4 4M8.5 15.5 4 20"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  trade: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3.5 4M16 6h3a3 3 0 0 1-3.5 4M12 13v4M8 21h8M9 17h6"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6 6l12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  city: '<path d="M3 21V10l5-3v14M8 21V4h8v17M16 21V9l5 2v10M11 8h2M11 12h2M11 16h2"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 6.5 8.5 7 8.5-7"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4.5h11l-2.2 4 2.2 4H5"/>',
  wonder: '<path d="M2.5 20.5h19L12 4z"/><path d="M12 4v16.5M7.2 13h9.6"/>',
  scroll: '<path d="M7 4h11a2 2 0 0 1 2 2v1h-4"/><path d="M16 7v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-1h10v1"/><path d="M7 4a2 2 0 0 0-2 2v11M9 9h4M9 12.5h4"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  bolt: '<path d="M13.5 2.5 5 13.5h6L10 21.5l8.5-11h-6z"/>',
  worker: '<circle cx="8.5" cy="6.5" r="2.5"/><path d="M4 20.5V17a4.5 4.5 0 0 1 9 0v3.5"/><path d="M15 20.5 19.5 11M16 10.5c1.5-1.3 3.5-1.6 5.5-.8"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  war: '<path d="M4 4l10 10M4 4h3.5M4 4v3.5M20 4 10 14M20 4h-3.5M20 4v3.5M6.5 13.5l4 4M5.5 18.5 3.5 20.5M17.5 13.5l-4 4M18.5 18.5l2 2"/>',
  peace: '<path d="M6 21V3.5"/><path d="M6 4.5c3-1.8 5.5 1.5 8.5 0s4.5-.8 4.5-.8v8.5s-1.5-.7-4.5.8-5.5-1.8-8.5 0"/>',
  ally: '<path d="M2.5 11.5 6.5 7.5l4 1.5 2.5-1.5 4.5 1 4 3.5"/><path d="M6.5 7.5v4.5l4.5 4.5 1.5.8 1.5-.8 4.5-4.5"/><path d="M11 13.5l2.5-2.5M13 15.5l2-2"/>',
  barracks: '<path d="M2.5 20.5 12 4l9.5 16.5z"/><path d="M12 4v16.5M8.5 20.5 12 14l3.5 6.5"/>',
  training: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.2"/>',
  depot: '<path d="M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4z"/><path d="M3.5 7.5 12 11.5l8.5-4M12 11.5v9"/>',
  hq: '<path d="M4 21V11l4-3 4 3 4-3 4 3v10z"/><path d="M12 11V2.5l4.5 1.8L12 6"/><path d="M10 21v-4h4v4"/>',
  morale: '<path d="M12 21.5c-4 0-6.5-2.6-6.5-6.2 0-4.3 3.6-5.6 4.2-10.3 2 1.9 3.1 4 3.1 6.2 1-.9 1.6-2.4 1.6-4 2.6 2.1 4.6 4.6 4.6 8.1 0 3.6-2.6 6.2-7 6.2z"/>',
  sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  chat: '<path d="M4 5.5h16v10.5H10l-4.5 3.5V16H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  send: '<path d="M21 3 3 10.5l7 2.5 2.5 7z"/><path d="M21 3 10 13"/>',
  land: '<path d="M3.5 7 9 4.5l6 2.5 5.5-2.5v12.5L15 19.5l-6-2.5-5.5 2.5z"/><path d="M9 4.5v12.5M15 7v12.5"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/><circle cx="12" cy="12" r="2"/>',
};
export function icon(name, cls = '') {
  const s = document.createElement('span');
  s.className = `ic ${cls}`;
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return s;
}

// 비용을 자원 칩으로: 모자라는 자원은 빨갛게
export function costChips(cost, have = {}) {
  return h('span', { class: 'cost' },
    Object.entries(cost || {}).map(([k, v]) => h('span', { class: `chip res-${k}${(have[k] || 0) < v ? ' short' : ''}`, title: RES_INFO[k].name },
      icon(k), fmt(v))));
}

// ---------------- 알림 ----------------
const isMobile = () => window.matchMedia('(max-width: 760px)').matches;
export function toast(text, kind = '') {
  const box = $('toasts');
  const t = h('div', { class: `toast ${kind}` }, text);
  box.append(t);
  while (box.children.length > (isMobile() ? 2 : 4)) box.firstChild.remove();
  setTimeout(() => t.remove(), kind === 'bad' ? 5200 : 4200);
}

// ---------------- 확인 창 ----------------
let confirmResolve = null;
export function confirmBox({ title, text, ok = '확인', danger = false }) {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  const btn = $('confirmOk');
  btn.textContent = ok;
  btn.classList.toggle('danger-fill', danger);
  $('confirmModal').hidden = false;
  setTimeout(() => $('confirmCancel').focus(), 30);
  return new Promise((resolve) => { confirmResolve = resolve; });
}
function closeConfirm(v) {
  $('confirmModal').hidden = true;
  if (confirmResolve) { confirmResolve(v); confirmResolve = null; }
}
export function initConfirm() {
  $('confirmOk').addEventListener('click', () => closeConfirm(true));
  $('confirmCancel').addEventListener('click', () => closeConfirm(false));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('confirmModal').hidden) { e.stopImmediatePropagation(); closeConfirm(false); } }, true);
}
