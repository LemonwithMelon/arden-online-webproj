// 세계 연대기 화면: 나라 관리 창의 '세계 연대기' 탭과 위쪽 '세계 소식'
import { $, h, icon } from './ui.js';

// 사건 종류 -> [아이콘, 짧은 이름]
const TYPE = {
  found: ['crown', '건국'], rename: ['flag', '나라 이름'], move: ['trade', '수도 이전'], fall: ['cross', '멸망'],
  merge: ['people', '합병'], stage: ['city', '도시 발전'], tech: ['rp', '기술'], citizen: ['people', '주민'],
  trade_on: ['trade', '무역 협정'], trade_off: ['trade', '협정 종료'], famine: ['food', '기근'], flag: ['flag', '국기'],
  wonder: ['wonder', '불가사의'], project: ['wonder', '공동 프로젝트'], achieve: ['trophy', '업적'],
  ability: ['bolt', '국가 능력'], alliance: ['ally', '동맹'], alliance_off: ['ally', '동맹 파기'],
  expand: ['land', '영토 확장'], land_off: ['land', '영지 포기'],
  war_declare: ['war', '전쟁 선포'], war_join: ['ally', '동맹국 참전'], battle: ['sword', '전투'], occupy: ['target', '영토 점령'],
  liberate: ['shield', '영토 탈환'], peace_offer: ['peace', '평화 제안'], ceasefire: ['peace', '휴전'], war_end: ['peace', '전쟁 종료'],
  land_change: ['land', '영토 주인 변경'],
  world: ['land', '새 대륙'],
};
const typeOf = (t) => TYPE[t] || ['chart', '사건'];

const pad = (n) => String(n).padStart(2, '0');
function when(at) {
  const d = new Date(at), now = new Date();
  const hm = `${d.getHours()}:${pad(d.getMinutes())}`;
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return `오늘 ${hm}`;
  if (diff === 1) return `어제 ${hm}`;
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${hm}`;
}
const dayTitle = (at) => { const d = new Date(at); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; };

export function createChronicle(G) {
  const latest = [];       // 최근 세계 사건 (최신 먼저) - 위쪽 소식에 써요
  let filter = 'all';      // 'all' 또는 나라(군주 pid)
  let list = [], more = false, loading = false, loadedKey = null;
  let rerender = () => {};

  function fetch(reset) {
    if (loading) return;
    loading = true;
    const key = filter;
    const before = reset || !list.length ? undefined : list[list.length - 1].id;
    G.socket.timeout(8000).emit('chronicle:get', { before, nation: key === 'all' ? null : key, limit: 40 }, (err, res) => {
      loading = false;
      if (err || !res || res.error) { G.toast(res && res.error ? res.error : '연대기를 불러오지 못했어요.', 'bad'); return; }
      if (key !== filter) return;
      list = reset ? res.events : list.concat(res.events);
      more = res.more;
      loadedKey = key;
      rerender();
    });
  }

  // 접속할 때 최근 소식 받아 오기
  function init() {
    G.socket.emit('chronicle:get', { limit: 20 }, (res) => {
      if (!res || !res.events) return;
      latest.splice(0, latest.length, ...res.events);
      showFeed(0, false);
      loadedKey = null; // 연대기 탭은 열 때 새로 불러와요
    });
  }

  function onNew(ev) {
    latest.unshift(ev);
    if (latest.length > 20) latest.pop();
    if (loadedKey !== null && (filter === 'all' || ev.nations.includes(filter))) list.unshift(ev);
    showFeed(0, true);
    rerender();
  }

  // ---------------- 위쪽 '세계 소식' ----------------
  const feed = $('worldFeed');
  const feedText = $('worldFeedText');
  let feedIdx = 0, shownAt = 0;
  function showFeed(i, fresh) {
    shownAt = Date.now();
    if (!latest.length) { feedText.textContent = '아직 기록된 사건이 없어요. 첫 나라를 세워 역사를 시작해 보세요!'; return; }
    feedIdx = i % Math.min(latest.length, 5);
    const ev = latest[feedIdx];
    feedText.classList.remove('swap');
    void feedText.offsetWidth; // 애니메이션 다시 시작
    feedText.textContent = '';
    feedText.append(icon(typeOf(ev.type)[0]), h('span', null, ev.text), h('small', null, when(ev.at)));
    feedText.classList.add('swap');
    feed.classList.toggle('fresh', !!fresh);
    if (fresh) setTimeout(() => feed.classList.remove('fresh'), 2500);
  }
  setInterval(() => { if (latest.length > 1 && Date.now() - shownAt >= 6900) showFeed(feedIdx + 1, false); }, 1000);
  feed.addEventListener('click', () => G.openChronicle());

  // ---------------- 연대기 탭 ----------------
  function renderTab(redraw) {
    rerender = redraw;
    if (loadedKey !== filter && !loading) fetch(true);

    const sel = h('select', { class: 'select', 'aria-label': '볼 역사 고르기' });
    const opts = [['all', '전체 세계']];
    const mine = G.myNationPid();
    if (mine && G.nation(mine)) opts.push([mine, `우리 나라 (${G.nation(mine).name})`]);
    for (const [pid, n] of Object.entries(G.S.nations)) if (pid !== mine) opts.push([pid, n.name]);
    if (filter !== 'all' && !opts.some(([v]) => v === filter)) opts.push([filter, '사라진 나라']);
    for (const [v, label] of opts) sel.append(h('option', { value: v, selected: v === filter }, label));
    sel.addEventListener('change', () => { filter = sel.value; list = []; loadedKey = null; fetch(true); redraw(); });

    const card = h('section', { class: 'card chron' },
      h('div', { class: 'row-between' }, h('h4', null, icon('scroll'), filter === 'all' ? '세계 연대기' : '나라의 역사'), sel),
      h('p', { class: 'muted small' }, filter === 'all'
        ? '이 세계에서 일어난 큰 사건이 시간순으로 자동 기록돼요. 모든 플레이어가 함께 보는 역사예요.'
        : '고른 나라가 겪은 사건만 모아서 보여 줘요.'));

    if (loadedKey !== filter) { card.append(h('p', { class: 'muted pad' }, '불러오는 중…')); return [card]; }
    if (!list.length) { card.append(h('p', { class: 'muted pad' }, '아직 기록된 사건이 없어요.')); return [card]; }

    let day = null, ol = null;
    for (const ev of list) {
      const d = dayTitle(ev.at);
      if (d !== day) { day = d; card.append(h('h5', { class: 'day' }, d)); ol = h('ol', { class: 'timeline' }); card.append(ol); }
      const [ic, label] = typeOf(ev.type);
      const chips = ev.nations.filter((p) => p !== filter && G.nation(p)).map((p) => {
        const b = h('button', { class: 'ev-nation', type: 'button' }, G.nation(p).name);
        b.addEventListener('click', () => { filter = p; list = []; loadedKey = null; fetch(true); redraw(); });
        return b;
      });
      ol.append(h('li', { class: `ev ev-${ev.type}` },
        h('span', { class: 'ev-ic' }, icon(ic)),
        h('div', { class: 'ev-body' }, h('p', null, ev.text),
          h('small', null, `${when(ev.at)} · ${label}`, chips.length ? ' · ' : null, chips))));
    }
    if (more) {
      const b = h('button', { class: 'ghost more', type: 'button' }, loading ? '불러오는 중…' : '더 오래된 사건 보기');
      b.addEventListener('click', () => { b.disabled = true; fetch(false); });
      card.append(b);
    }
    return [card];
  }

  // 한 나라의 역사만 보기
  function showNation(pid) {
    filter = pid;
    list = [];
    loadedKey = null;
    G.openChronicle();
  }

  return { init, onNew, renderTab, showNation };
}
