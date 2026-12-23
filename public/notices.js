// 공지사항 창: 업데이트 소식과 관리자 공지
// - 아직 읽지 않은 공지가 있으면 위쪽 '공지' 버튼에 빨간 점이 생기고, 로그인한 뒤 한 번 저절로 열려요.
//   (어디까지 읽었는지는 이 브라우저에 저장해요)
// - 관리자는 창 아래 '관리자'를 열고 비밀번호를 넣어 공지를 쓰거나 지울 수 있어요. 비밀번호는 서버가 확인해요.
// - 공지 글은 항상 글자(textContent)로만 넣어서 안전해요.
import { $, h, icon, confirmBox } from './ui.js';

const SEEN_KEY = 'nara.noticeSeen';
const seenGet = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
const seenSet = (v) => { try { localStorage.setItem(SEEN_KEY, String(v)); } catch { /* 저장 못 해도 괜찮아요 */ } };
const dateText = (at) => { const d = new Date(at); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; };
const TITLE_MAX = 40, BODY_MAX = 1500; // game/notices.js 의 NOTICE 와 같아요

// 공지 내용 그리기: '- '로 시작하는 줄은 목록, 목록 바로 앞의 짧은 줄은 작은 제목
function bodyEl(text) {
  const out = h('div', { class: 'nt-body' });
  const lines = text.split('\n');
  let ul = null;
  lines.forEach((line, i) => {
    const item = /^\s*[-•]\s+/.test(line);
    if (item) {
      if (!ul) { ul = h('ul'); out.append(ul); }
      ul.append(h('li', null, line.replace(/^\s*[-•]\s+/, '')));
      return;
    }
    ul = null;
    if (!line.trim()) return;
    const next = lines[i + 1] || '';
    const heading = /^\s*[-•]\s+/.test(next) && [...line].length <= 24 && i > 0;
    out.append(h('p', { class: heading ? 'nt-h' : '' }, line));
  });
  return out;
}

export function createNoticeView(G) {
  const box = $('noticeModal'), body = $('noticeBody'), dot = $('noticeDot');
  let list = [];          // 최신 공지부터
  let loaded = false;
  let wantShow = false;   // 목록이 오면 열어 보여 줄지
  let shownOnce = false;  // 이번 접속에서 저절로 연 적이 있는지
  let seenAtOpen = 0;     // 창을 열 때까지 읽었던 시각 ('새 공지' 표시에 써요)

  const latestAt = () => list.reduce((a, n) => Math.max(a, n.at), 0);
  const unread = () => latestAt() > seenGet();
  const drawDot = () => { dot.hidden = !unread(); };
  const markSeen = () => { if (latestAt() > seenGet()) seenSet(latestAt()); drawDot(); };
  // 큰 창이 열려 있으면 알림 카드를 오른쪽 아래로 (style.css 의 body.win-open)
  const mark = () => document.body.classList.toggle('win-open', !box.hidden || !$('nationModal').hidden || !$('rankModal').hidden);

  // ---------------- 창의 뼈대 (관리자 칸은 한 번만 만들어서, 다시 그려도 입력한 글이 남아요) ----------------
  const listEl = h('div', { class: 'notice-list' });
  const pwIn = h('input', { class: 'text-input', type: 'password', id: 'noticePw', autocomplete: 'off', maxlength: '100', placeholder: '관리자 비밀번호' });
  const titleIn = h('input', { class: 'text-input', id: 'noticeTitleIn', maxlength: String(TITLE_MAX), placeholder: `공지 제목 (${TITLE_MAX}글자까지)` });
  const textIn = h('textarea', { class: 'text-input notice-text', id: 'noticeText', rows: '6', maxlength: String(BODY_MAX * 2), placeholder: "공지 내용 ('- '로 시작하는 줄은 목록으로 보여요)" });
  const errEl = h('p', { class: 'error', role: 'alert' });
  const postBtn = h('button', { class: 'primary', type: 'button', id: 'noticePost' }, icon('bell'), '공지 올리기');
  const admin = h('details', { class: 'notice-admin card' },
    h('summary', null, icon('lock'), ' 관리자'),
    h('p', { class: 'muted small' }, '관리자 비밀번호를 넣으면 새 공지를 올리거나, 공지마다 생기는 지우기 버튼으로 지울 수 있어요. 새 공지는 접속 중인 모두에게 바로 알려 줘요.'),
    h('label', { for: 'noticePw' }, '관리자 비밀번호'), pwIn,
    h('label', { for: 'noticeTitleIn' }, '제목'), titleIn,
    h('label', { for: 'noticeText' }, '내용'), textIn,
    errEl, postBtn);
  body.append(listEl, admin);
  admin.addEventListener('toggle', () => { body.classList.toggle('admin', admin.open); if (admin.open) setTimeout(() => pwIn.focus(), 30); });

  const err = (t) => { errEl.textContent = t; if (t) G.play('error'); };
  let busy = false;
  postBtn.addEventListener('click', () => {
    if (busy) return;
    const password = pwIn.value, title = titleIn.value.trim(), text = textIn.value.trim();
    if (!password) return err('관리자 비밀번호를 넣어 주세요.');
    if (!title) return err('공지 제목을 적어 주세요.');
    if (!text) return err('공지 내용을 적어 주세요.');
    if ([...text].length > BODY_MAX) return err(`내용은 ${BODY_MAX}글자까지 쓸 수 있어요.`);
    busy = true; postBtn.disabled = true; err('');
    G.socket.timeout(8000).emit('notice:post', { password, title, body: text }, (e, res) => {
      busy = false; postBtn.disabled = false;
      if (e) return err('서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.');
      if (res && res.error) return err(res.error);
      titleIn.value = ''; textIn.value = '';
      G.play('ok');
      G.toast('공지를 올렸어요. 접속 중인 모두에게 알렸어요.', 'good');
      if (res && res.notice) add(res.notice, false);
      body.scrollTop = 0;
    });
  });

  async function remove(n) {
    if (!pwIn.value) { admin.open = true; err('지우려면 먼저 관리자 비밀번호를 넣어 주세요.'); pwIn.focus(); return; }
    if (!(await confirmBox({ title: '공지 지우기', text: `'${n.title}' 공지를 지울까요? 모두의 공지사항에서 사라져요.`, ok: '지우기', danger: true }))) return;
    G.socket.timeout(8000).emit('notice:delete', { password: pwIn.value, id: n.id }, (e, res) => {
      if (e) return err('서버가 대답하지 않아요. 잠시 뒤 다시 해 주세요.');
      if (res && res.error) return err(res.error);
      err('');
      G.play('ok');
      list = list.filter((x) => x.id !== n.id);
      render();
      drawDot();
    });
  }

  // ---------------- 그리기 ----------------
  function render() {
    listEl.textContent = '';
    if (!loaded) { listEl.append(h('p', { class: 'muted' }, '공지를 불러오는 중…')); return; }
    if (!list.length) { listEl.append(h('p', { class: 'muted' }, '아직 공지가 없어요.')); return; }
    for (const n of list) {
      const fresh = n.at > seenAtOpen;
      const del = h('button', { class: 'ghost small danger nt-del', type: 'button' }, '지우기');
      del.addEventListener('click', () => remove(n));
      listEl.append(h('article', { class: `notice card${fresh ? ' fresh' : ''}` },
        h('div', { class: 'nt-head' },
          h('div', { class: 'nt-title' }, fresh ? h('span', { class: 'nt-new' }, 'NEW') : null, h('b', null, n.title)),
          h('small', null, dateText(n.at)), del),
        bodyEl(n.body)));
    }
  }

  function open() {
    seenAtOpen = seenGet();
    box.hidden = false;
    mark();
    render();
    markSeen();
    body.scrollTop = 0;
  }
  function close() {
    box.hidden = true;
    pwIn.value = ''; // 비밀번호는 창을 닫으면 지워요
    errEl.textContent = '';
    admin.open = false;
    mark();
  }
  $('noticeBtn').addEventListener('click', open);
  $('noticeClose').addEventListener('click', close);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });

  // 다른 창(로그인·닉네임)이 떠 있지 않을 때만 저절로 열어요
  function maybeShow() {
    if (!loaded) { wantShow = true; return; }
    wantShow = false;
    if (shownOnce || !unread()) return;
    if (!$('authModal').hidden || !$('nickModal').hidden) return;
    shownOnce = true;
    open();
  }

  function add(n, live) {
    if (!n || list.some((x) => x.id === n.id)) return;
    list.push(n);
    list.sort((a, b) => b.at - a.at || b.id - a.id);
    if (!box.hidden) { render(); markSeen(); return; }
    drawDot();
    if (live) { G.play('msg'); G.toast(`새 공지: ${n.title} (위쪽 '공지'에서 볼 수 있어요)`, 'good'); }
  }

  function load() {
    G.socket.timeout(8000).emit('notice:list', {}, (e, res) => {
      if (e || !res || res.error) return;
      list = (res.list || []).slice().sort((a, b) => b.at - a.at || b.id - a.id);
      loaded = true;
      drawDot();
      if (!box.hidden) render();
      if (wantShow) maybeShow();
    });
  }

  G.socket.on('notice:new', (n) => add(n, true));
  G.socket.on('notice:removed', ({ id }) => { list = list.filter((x) => x.id !== id); if (!box.hidden) render(); drawDot(); });

  return { load, open, close, maybeShow, isOpen: () => !box.hidden };
}
