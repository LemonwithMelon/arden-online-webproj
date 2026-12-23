// 채팅 창: 전체 채팅과 우리 나라 채팅 (같은 나라 군주·주민끼리)
// 서버(game/chat.js)가 나라 채팅은 그 나라 사람에게만 보내 줘요.
// 다른 사람이 쓴 글은 항상 글자(textContent)로만 넣어서 안전해요.
// 관리자 명령: /clear 를 보내면 비밀번호를 물어보고, 맞으면 지금 채팅방(전체 또는 우리 나라)을 청소해요.
//   (/clear 비밀번호 처럼 한 번에 써도 돼요. 명령과 비밀번호는 채팅으로 보내지 않아요)
import { $, h, icon } from './ui.js';

const KEEP = 150;
const CLEAR_RE = /^\/clear(?:\s+(\S+))?$/i;

export function createChatView(G) {
  const dock = $('chatDock'), panel = $('chatPanel'), list = $('chatList');
  const form = $('chatForm'), input = $('chatInput'), sendBtn = $('chatSend');
  const toggle = $('chatToggle'), topBtn = $('chatTop');
  const badges = [$('chatBadge'), $('chatTopBadge')];
  const tabs = [...document.querySelectorAll('#chatTabs [role="tab"]')];
  toggle.querySelector('.ct-ic').append(icon('chat'));
  sendBtn.append(icon('send'));

  let ch = 'world';
  let open = false;
  let nationPid = null;          // 지금 기록을 가진 우리 나라
  const msgs = { world: [], nation: [] };
  const unread = { world: 0, nation: 0 };
  const seen = new Set();        // 같은 메시지를 두 번 넣지 않게
  let lastDing = 0;
  const isMobile = () => window.matchMedia('(max-width: 760px)').matches;

  // ---------------- 열고 닫기 ----------------
  function setOpen(v) {
    open = v;
    dock.classList.toggle('open', v);
    panel.hidden = !v;
    toggle.setAttribute('aria-expanded', String(v));
    if (v) {
      unread[ch] = 0;
      render();
      if (!isMobile()) setTimeout(() => input.focus(), 40);
    }
    badgesDraw();
  }
  toggle.addEventListener('click', () => setOpen(true));
  topBtn.addEventListener('click', () => setOpen(!open));
  $('chatClose').addEventListener('click', () => setOpen(false));
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    if (pwFor) { endPw(); return; }
    if (input.value) input.value = ''; else setOpen(false);
  });
  for (const b of tabs) b.addEventListener('click', () => setCh(b.dataset.ch));

  function setCh(c) {
    if (pwFor && pwFor !== c) endPw();
    ch = c;
    unread[c] = 0;
    for (const b of tabs) b.setAttribute('aria-selected', String(b.dataset.ch === c));
    render();
    badgesDraw();
    if (!isMobile()) input.focus();
  }

  // ---------------- 그리기 ----------------
  const pad = (n) => String(n).padStart(2, '0');
  const timeText = (at) => { const d = new Date(at); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const dayKey = (at) => { const d = new Date(at); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const dayText = (at) => { const d = new Date(at); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };

  function msgEl(m, fresh) {
    if (m.sys) return h('div', { class: `cmsg sys${fresh ? ' fresh' : ''}` }, h('span', { class: 'cm-time' }, timeText(m.at)), h('span', { class: 'cm-text' }, m.text));
    const mine = G.S.me && m.pid === G.S.me.pid;
    return h('div', { class: `cmsg${mine ? ' mine' : ''}${fresh ? ' fresh' : ''}` },
      h('span', { class: 'cm-time' }, timeText(m.at)),
      m.ch === 'world' && m.nationName ? h('span', { class: 'cm-nat', '--c': natColor(m), title: m.nationName }, m.nationName) : null,
      h('b', { class: 'cm-nick', '--c': m.color || '#fff' }, m.role === 'ruler' && m.ch === 'nation' ? icon('crown') : null, m.nick),
      h('span', { class: 'cm-text' }, m.text));
  }
  // 나라 이름표 색: 그 나라 군주의 색
  function natColor(m) {
    const ruler = m.nation && G.player(m.nation);
    return ruler ? ruler.color : m.color || '#888';
  }

  function emptyText() {
    if (ch === 'nation' && !G.myNationPid()) return '나라에 속하면 같은 나라 사람들(군주·주민)끼리만 이야기할 수 있어요.';
    if (ch === 'nation') return '아직 우리 나라 채팅이 없어요. 같은 나라 사람들에게 먼저 인사해 보세요!';
    return '아직 아무도 말하지 않았어요. 먼저 인사해 보세요!';
  }

  function render() {
    if (!open) return;
    list.textContent = '';
    const arr = msgs[ch];
    if (!arr.length) list.append(h('p', { class: 'chat-empty' }, emptyText()));
    let day = '';
    for (const m of arr) {
      const k = dayKey(m.at);
      if (k !== day) { if (day) list.append(h('div', { class: 'cm-day' }, dayText(m.at))); day = k; }
      list.append(msgEl(m, false));
    }
    list.scrollTop = list.scrollHeight;
    inputState();
  }

  function inputState() {
    if (pwFor) return; // 비밀번호를 입력하는 중
    const me = G.S.me;
    const my = G.myNationPid();
    const n = my && G.nation(my);
    let off = '';
    if (!me) off = '닉네임을 정하면 채팅할 수 있어요';
    else if (ch === 'nation' && !n) off = '나라에 속하면 쓸 수 있어요';
    input.disabled = !!off;
    sendBtn.disabled = !!off;
    input.placeholder = off || (ch === 'world' ? '모두에게 말하기…' : `${n.name} 사람들에게 말하기…`);
  }

  function badgesDraw() {
    for (const b of tabs) {
      const c = b.dataset.ch;
      const cb = b.querySelector('.cb');
      const v = c === ch && open ? 0 : unread[c];
      cb.hidden = !v;
      cb.textContent = v > 99 ? '99+' : String(v);
    }
    const total = open ? 0 : unread.world + unread.nation;
    for (const b of badges) { b.hidden = !total; b.textContent = total > 99 ? '99+' : String(total); }
  }

  // ---------------- 받기 ----------------
  function add(m, live) {
    if (!m || seen.has(m.id)) return;
    if (m.ch === 'nation' && m.nation !== nationPid) return; // 예전 나라의 메시지
    seen.add(m.id);
    const arr = msgs[m.ch];
    arr.push(m);
    if (arr.length > KEEP) arr.splice(0, arr.length - KEEP);
    if (!live) return;
    const mine = G.S.me && m.pid === G.S.me.pid;
    const visible = open && ch === m.ch;
    if (visible) {
      const near = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      list.querySelector('.chat-empty')?.remove();
      const last = arr[arr.length - 2];
      if (last && dayKey(last.at) !== dayKey(m.at)) list.append(h('div', { class: 'cm-day' }, dayText(m.at)));
      list.append(msgEl(m, true));
      while (list.children.length > KEEP + 20) list.firstChild.remove();
      if (near || mine) list.scrollTop = list.scrollHeight;
    } else if (!mine) {
      unread[m.ch] += 1;
      badgesDraw();
    }
    // 다른 사람이 말하면 작은 '딩동' (자주 울리지 않게)
    if (!mine && !visible && Date.now() - lastDing > 2500) { lastDing = Date.now(); G.play('msg'); }
  }

  // 처음 들어왔을 때나 나라가 바뀌었을 때 기록을 받아요
  let loading = false;
  function load() {
    loading = true;
    G.socket.timeout(8000).emit('chat:history', {}, (err, res) => {
      loading = false;
      if (err || !res || res.error) return;
      msgs.world = []; msgs.nation = [];
      seen.clear();
      nationPid = res.nationPid || null;
      for (const m of res.world || []) add(m, false);
      for (const m of res.nation || []) add(m, false);
      render();
      sync(); // 기다리는 동안 나라가 바뀌었으면 한 번 더
    });
  }

  // 화면이 다시 그려질 때마다: 내 나라가 바뀌었으면 우리 나라 채팅을 새로 받아요
  function sync() {
    const my = G.myNationPid();
    if (!loading && my !== nationPid) {
      nationPid = my;
      msgs.nation = [];
      unread.nation = 0;
      badgesDraw();
      if (my) load();
      else render();
    }
    inputState();
  }

  // ---------------- 관리자: 채팅방 청소 (/clear) ----------------
  // 화면에만 보이는 안내 줄 (서버로 보내지 않아요)
  function sysLine(c, text) {
    const m = { sys: true, ch: c, at: G.serverNow(), text };
    msgs[c].push(m);
    if (msgs[c].length > KEEP) msgs[c].splice(0, msgs[c].length - KEEP);
    if (open && ch === c) { list.querySelector('.chat-empty')?.remove(); list.append(msgEl(m, true)); list.scrollTop = list.scrollHeight; }
  }
  let pwFor = null; // 비밀번호를 물어보는 중인 채팅방
  function startPw(c) {
    pwFor = c;
    form.classList.add('pw');
    input.value = '';
    input.type = 'password';
    input.autocomplete = 'off';
    input.placeholder = '관리자 비밀번호 (Esc: 취소)';
    sysLine(c, `${c === 'world' ? '전체 채팅' : '우리 나라 채팅'}을 청소하려면 관리자 비밀번호를 입력하세요. (Esc를 누르면 취소)`);
    input.focus();
  }
  function endPw() {
    pwFor = null;
    form.classList.remove('pw');
    input.value = '';
    input.type = 'text';
    inputState();
  }
  function clearRoom(c, password) {
    sending = true;
    G.socket.timeout(8000).emit('chat:clear', { ch: c, password }, (err, res) => {
      sending = false;
      if (err) { G.play('error'); G.toast('서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.', 'bad'); return; }
      if (res && res.error) { G.play('error'); G.toast(res.error, 'bad'); sysLine(c, `청소하지 못했어요: ${res.error}`); return; }
      G.play('ok');
      G.toast(`${c === 'world' ? '전체 채팅' : '우리 나라 채팅'}을 청소했어요 (메시지 ${res.removed}개).`, 'good');
    });
  }
  // 누군가(관리자) 채팅방을 청소하면 모두의 화면에서 지워요
  G.socket.on('chat:cleared', (e) => {
    const c = e && e.ch;
    if (c !== 'world' && c !== 'nation') return;
    if (c === 'nation' && e.nation !== nationPid) return;
    msgs[c] = [];
    unread[c] = 0;
    badgesDraw();
    sysLine(c, '관리자가 채팅방을 깨끗하게 청소했어요.');
    render();
  });

  // ---------------- 보내기 ----------------
  let sending = false;
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (sending) return;
    // 비밀번호 입력을 마쳤어요
    if (pwFor) {
      const c = pwFor, pw = input.value;
      endPw();
      if (pw) clearRoom(c, pw);
      return;
    }
    const text = input.value.trim();
    if (!text) return;
    const cmd = text.match(CLEAR_RE);
    if (cmd) {
      input.value = '';
      if (cmd[1]) clearRoom(ch, cmd[1]);
      else startPw(ch);
      return;
    }
    sending = true;
    G.socket.timeout(8000).emit('chat:send', { ch, text }, (err, res) => {
      sending = false;
      if (err) { G.play('error'); G.toast('서버가 대답하지 않아요. 잠시 뒤 다시 보내 주세요.', 'bad'); return; }
      if (res && res.error) { G.play('error'); G.toast(res.error, 'bad'); return; }
      input.value = '';
    });
  });

  G.socket.on('chat:msg', (m) => add(m, true));
  return { load, sync, open: () => setOpen(true), isOpen: () => open, setCh };
}
