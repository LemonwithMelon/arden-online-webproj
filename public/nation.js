// 나라 관리 창
// 탭: 국가 정보 / 자원 및 경제 / 도시 발전 / 기술 연구 / 외교 관리 / 무역 시장 / 군사 및 방어 / 전쟁 / 국가 업적 / 세계 연대기
// 불가사의(G.wondersView)와 업적(G.achView)은 다른 모듈이 붙여 줘요.
import * as R from '/shared/rules.js';
import * as WR from '/shared/war.js';
import * as LD from '/shared/lands.js';
import { $, h, icon, fmt, signed, costChips, confirmBox, josa } from './ui.js';
import { turnText } from './war.js';

const TABS = [
  { id: 'info', name: '국가 정보', icon: 'flag' },
  { id: 'economy', name: '자원 및 경제', icon: 'chart' },
  { id: 'city', name: '도시 발전', icon: 'city' },
  { id: 'tech', name: '기술 연구', icon: 'rp' },
  { id: 'diplomacy', name: '외교 관리', icon: 'people' },
  { id: 'market', name: '무역 시장', icon: 'market' },
  { id: 'military', name: '군사 및 방어', icon: 'shield' },
  { id: 'war', name: '전쟁', icon: 'war', module: 'warView' },
  { id: 'ach', name: '국가 업적', icon: 'trophy', module: 'achView' },
  { id: 'chronicle', name: '세계 연대기', icon: 'scroll' },
];
// 예전 탭 이름으로 열어도 알맞은 탭으로
const ALIAS = { overview: 'info', build: 'city', trade: 'market', people: 'diplomacy' };
const PER_TEXT = { food: '식량', wood: '목재', ore: '광물', gold: '금화', rp: '연구', def: '방어력' };
const PER_FMT = {
  mil: (v) => `군사력 +${v}`,
  milPct: (v) => `군사력 +${Math.round(v * 100)}%`,
  depot: (v) => `보급 소모 −${v} · 전쟁 비용 −${Math.min(40, v * 6)}%`,
  hq: (v) => `군사력·방어력 +${Math.round(v * 100)}%`,
};
const effectText = (b, lv) => Object.entries(b.per).map(([k, v]) => (PER_FMT[k] ? PER_FMT[k](Math.round(v * lv * 100) / 100) : `${PER_TEXT[k]} +${v * lv}`)).join(', ');
const BUILD_NOTE = {
  market: ' · 시장 거래와 무역 가능', port: ' · 다른 대륙과 해상 무역',
  barracks: ` · 유지비 레벨마다 금화 ${R.MIL_UPKEEP.barracks.gold}·식량 ${R.MIL_UPKEEP.barracks.food}`,
  training: ` · 유지비 레벨마다 금화 ${R.MIL_UPKEEP.training.gold}`,
  hq: ` · 유지비 레벨마다 금화 ${R.MIL_UPKEEP.hq.gold}, 사기 회복 +${WR.MORALE.hqRegen}`,
  depot: ` · 평화로울 때 보급 회복 +${WR.SUPPLY.depotRegen}`,
};
const dateText = (at) => { const d = new Date(at); return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`; };
const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
// 영토 넓이: 지구 표면적에 대한 비율로 계산한 가상의 넓이

export function createNationWindow(G) {
  let tab = 'info';
  let techSel = null;
  let amount = R.MARKET_AMOUNTS[0];
  const box = $('nationModal');
  const body = $('nationBody');
  const tabsEl = $('nationTabs');

  $('nationClose').addEventListener('click', close);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });

  // 큰 창이 열려 있으면 알림 카드가 창의 탭을 가리지 않게 오른쪽 아래로 옮겨요 (style.css 의 body.win-open)
  const mark = () => document.body.classList.toggle('win-open', !box.hidden || !$('rankModal').hidden);
  function open(t) {
    if (t) tab = ALIAS[t] || t;
    box.hidden = false;
    mark();
    body.scrollTop = 0;
    fadeIn();
    render();
  }
  function close() { box.hidden = true; mark(); }
  const isOpen = () => !box.hidden;
  // 탭을 바꿀 때만 살짝 나타나는 효과를 줘요
  const fadeIn = () => { body.classList.remove('tab-in'); void body.offsetWidth; body.classList.add('tab-in'); setTimeout(() => body.classList.remove('tab-in'), 300); };
  const go = (t, sel) => { tab = t; if (sel) techSel = sel; body.scrollTop = 0; fadeIn(); render(); };

  // 생산 주기 글자: 기본(60초)이면 '1분마다' '/분', 생산 가속으로 바뀌면 '45초마다' '/회'
  const cycleSec = (n) => Math.round(R.cycleMs(n, G.tickMs()) / 1000);
  const every = (n) => (cycleSec(n) === 60 ? '1분마다' : `${cycleSec(n)}초마다`);
  const per = (n) => (cycleSec(n) === 60 ? '/분' : '/회');
  G.every = every;
  G.per = per;

  // 버튼을 누르면 서버에 보내고, 답이 올 때까지 잠깐 막아 둬요
  function actBtn(label, ev, data, opts = {}) {
    const b = h('button', { class: opts.cls || 'primary', type: 'button', disabled: opts.disabled }, opts.icon ? icon(opts.icon) : null, label);
    b.addEventListener('click', async () => {
      if (opts.confirm && !(await confirmBox(opts.confirm))) return;
      b.disabled = true;
      const res = await G.act(ev, data);
      if (res && opts.done) opts.done(res);
      if (b.isConnected) b.disabled = false;
    });
    return b;
  }
  G.actBtn = actBtn;

  function render() {
    if (box.hidden) return;
    const pid = G.myNationPid();
    const n = pid && G.nation(pid);
    tabsEl.textContent = '';
    if (!n) {
      // 나라가 없어도 세계 연대기는 볼 수 있어요
      $('nationHead').textContent = '';
      $('nationHead').append(h('div', { class: 'nh-text' }, h('div', { class: 'nh-name' }, '세계 연대기'),
        h('div', { class: 'nh-sub' }, '아직 속한 나라가 없어요. 빈 나라를 세우거나 초대를 받으면 나라 관리 메뉴가 열려요.')));
      $('nationRes').textContent = '';
      tab = 'chronicle';
      const keep = body.scrollTop;
      body.textContent = '';
      body.append(...G.chronicle.renderTab(render));
      body.scrollTop = keep;
      return;
    }
    const s = G.stats(pid);
    const ruler = G.player(pid);
    const ruling = G.isRuler();
    const tabs = TABS.filter((t) => !t.module || G[t.module]);
    if (!tabs.some((t) => t.id === tab)) tab = 'info';

    // ---- 머리 ----
    const head = $('nationHead');
    head.textContent = '';
    const rank = G.rank(pid, 'score');
    const title = G.titleOf ? G.titleOf(pid) : null;
    head.append(G.flagEl(pid, 'flag-mini big'),
      h('div', { class: 'nh-text' },
        h('div', { class: 'nh-name' }, n.name, title ? h('span', { class: 'title-chip' }, title) : null),
        h('div', { class: 'nh-sub' },
          h('span', { class: 'stage-badge' }, R.STAGES[n.stage].name),
          ` 군주 ${ruler ? ruler.nickname : '?'} · 주민 ${n.citizens.length}명 · 인구 ${fmt(s.pop)}만`,
          rank ? h('span', { class: 'rank-chip' }, icon('trophy'), `종합 ${rank}위`) : null)));

    // ---- 자원 줄 ----
    const resRow = $('nationRes');
    resRow.textContent = '';
    for (const k of R.ALL_RES) {
      resRow.append(h('span', { class: `res-pill res-${k}`, title: `${R.RES_INFO[k].name}: ${R.RES_INFO[k].use} (생산할 때마다 ${signed(s.net[k])})` },
        icon(k), h('b', null, fmt(n.res[k])), h('small', { class: s.net[k] < 0 ? 'neg' : '' }, `${signed(s.net[k])}${per(n)}`)));
    }

    // ---- 탭 ----
    for (const t of tabs) {
      const hot = t.id === 'war' && G.atWar && G.atWar(pid);
      const b = h('button', { class: `ntab${hot ? ' hot' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(t.id === tab) }, icon(t.icon), t.name, hot ? h('span', { class: 'hot-dot', 'aria-label': '전쟁 중' }) : null);
      b.addEventListener('click', () => go(t.id));
      tabsEl.append(b);
    }
    const active = tabsEl.querySelector('[aria-selected="true"]');
    if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });

    const keep = body.scrollTop;
    body.textContent = '';
    const views = {
      info, economy, city, tech, diplomacy, market, military,
      ach: () => G.achView.renderTab(pid, n, s, ruling, render),
      war: () => G.warView.renderTab(pid, n, s, ruling, render),
      chronicle: () => G.chronicle.renderTab(render),
    };
    body.append(...[].concat(views[tab](pid, n, s, ruling)));
    body.scrollTop = keep;
  }

  // ================= 국가 정보 =================
  function info(pid, n, s, ruling) {
    const c = G.C[n.country];
    const cont = G.K[c.c];
    const ruler = G.player(pid);
    const out = [];
    const row = (label, value) => h('div', { class: 'kv' }, h('span', null, label), h('b', null, value));
    const descBox = n.desc ? h('div', { class: 'nation-desc big' }, h('p', null, n.desc))
      : h('p', { class: 'muted small desc-empty' }, ruling ? '아직 나라 소개가 없어요. 우리 나라가 어떤 나라인지 소개 글을 써 보세요! 지도에서 우리 나라를 누르면 누구나 읽을 수 있어요.' : '아직 나라 소개가 없어요. 군주가 쓸 수 있어요.');
    out.push(h('section', { class: 'card' }, h('h4', null, icon('flag'), '나라 소개'),
      descBox,
      ruling ? h('div', { class: 'btn-row' }, h('button', { class: n.desc ? 'ghost small' : 'primary small', type: 'button', onclick: () => G.openDesc() }, icon('scroll'), n.desc ? '소개 고치기' : '소개 쓰기')) : null,
      h('div', { class: 'info-grid' },
        row('나라 이름', n.name),
        row('군주', ruler ? ruler.nickname : '?'),
        row('세운 날', dateText(n.founded)),
        row('도시 단계', R.STAGES[n.stage].name),
        row('수도가 있는 땅', `${placeText(n.country)}의 ${c.name}`),
        row('영토 넓이', `${fmt(G.rankX(pid).land)} km² (땅 ${G.landsOf(pid).length}개)`),
        row('땅 모양', c.coastal ? '바닷가 (항구 가능)' : '내륙 (항구 불가)'),
        row('대륙 보너스', cont.bonusText),
        row('주민', `${n.citizens.length} / ${s.citizenCap}명`),
        row('무역 협정', `${n.routes.length} / ${s.tradeSlots}개`)),
      h('div', { class: 'btn-row' },
        ruling ? h('button', { class: 'ghost small', type: 'button', onclick: () => G.openName() }, icon('flag'), '나라 이름 짓기') : null,
        ruling ? h('button', { class: 'ghost small', type: 'button', onclick: () => G.openFlag() }, icon('flag'), G.S.me.flag ? '국기 다시 그리기' : '국기 그리기') : null,
        h('button', { class: 'ghost small', type: 'button', onclick: () => G.chronicle.showNation(pid) }, icon('scroll'), '우리 나라 역사 보기'),
        h('button', { class: 'ghost small', type: 'button', onclick: () => { close(); G.focusCountry(n.country); } }, icon('city'), '지도에서 보기'))));

    out.push(landCard(pid, n, s, ruling));

    // 순위
    const rx = G.rankX(pid);
    const ranks = R.RANKS.map((r) => h('div', { class: 'stat' }, icon(r.icon || 'trophy'), h('span', null, r.name),
      h('b', null, `${G.rank(pid, r.id)}위`), h('small', null, `${fmt((r.show || r.get)(s, rx))}${r.unit}`)));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('trophy'), '국가 순위'),
      h('div', { class: 'stat-grid' }, ranks),
      h('button', { class: 'ghost small', type: 'button', onclick: () => G.openRanking() }, '전체 랭킹 보기')));

    if (G.wondersView) out.push(...G.wondersView.infoSection(pid));

    if (ruling) {
      out.push(h('section', { class: 'card danger-zone' }, h('h4', null, '나라 포기하기'),
        h('p', { class: 'muted small' }, '건물·연구·자원이 모두 사라지고, 주민은 무소속이 되고, 땅은 빈 땅이 돼요.'),
        actBtn('나라 포기하기', 'release', {}, { cls: 'ghost small danger', confirm: {
          title: '나라 포기하기', text: `${josa(n.name, '을', '를')} 포기하면 건물·연구·자원이 모두 사라져요. 정말 포기할까요?`, ok: '포기하기', danger: true } })));
    }
    return out;
  }

  // ---- 영토: 가진 땅과 넓힐 수 있는 땅 ----
  // 땅이 있는 곳: '테라노바' 또는 '아르덴 왕관 고원' (지방이 있는 대륙)
  const placeText = (cid) => { const pv = LD.provinceOf(G.world, cid); return pv ? `${G.K[pv.cont].name} ${pv.name}` : G.K[G.C[cid].c].name; };
  function landCard(pid, n, s, ruling) {
    const lands = G.landsOf(pid);
    const cap = LD.landCap(n);
    const next = LD.nextLandScore(n);
    const yText = (cont) => Object.entries(LD.landYield(cont)).map(([k, v]) => `${R.RES_INFO[k].name} +${v}`).join(' · ');
    const card = h('section', { class: 'card land-card' }, h('h4', null, icon('land'), `영토 · 땅 ${lands.length} / ${cap}`),
      h('p', { class: 'muted' }, `종합 국력 최고 기록이 커질수록 땅을 더 가질 수 있어요. 우리 땅과 국경이 붙은 빈 땅(섬은 좁은 바다 건너도)을 영지로 만들면 생산할 때마다 자원과 인구(+${LD.LAND.pop}만)를 보태요. 영지마다 생산할 때 관리비로 금화 ${LD.LAND.upkeep}씩 들어요.`));
    if (n.stage < LD.LAND.minStage) {
      card.append(h('div', { class: 'alert' }, icon('lock'), `${R.STAGES[LD.LAND.minStage].name}가 되면 영토를 넓힐 수 있어요.`));
    } else if (next) {
      const from = LD.LAND_STEPS[cap - 1];
      const pct = Math.max(0, Math.min(100, (((n.peak || 0) - from) / (next - from)) * 100));
      card.append(h('div', { class: 'wk-grow' },
        h('div', { class: 'row-between' }, h('span', null, `국력 최고 기록 ${fmt(n.peak || 0)}점`), h('small', { class: 'muted' }, `${fmt(next)}점이 되면 땅 ${cap + 1}개까지`)),
        h('span', { class: 'bar' }, h('i', { style: `width:${pct.toFixed(1)}%` }))));
    } else {
      card.append(h('p', { class: 'small muted' }, `땅을 가장 많이(${cap}개) 가질 수 있는 나라예요.`));
    }
    const list = h('div', { class: 'land-list' });
    for (const cid of lands) {
      const c = G.C[cid], capital = cid === n.country;
      list.append(h('div', { class: 'tr-row' },
        h('span', { class: `land-tag${capital ? ' cap' : ''}` }, capital ? '수도' : '영지'),
        h('div', { class: 'tr-text' }, h('b', null, c.name), h('small', null, `${placeText(cid)} · ${fmt(R.landArea(c.area))} km²${capital ? '' : ` · ${yText(c.c)}`}`)),
        h('button', { class: 'ghost small', type: 'button', onclick: () => { close(); G.focusCountry(cid); } }, '지도')));
    }
    card.append(list);
    if (s.fief && s.fief.count) card.append(h('p', { class: 'small muted' }, `영지 ${s.fief.count}곳이 생산할 때마다 보태는 양: ${['gold', 'food', 'wood', 'ore', 'rp'].filter((k) => s.fief[k]).map((k) => `${R.RES_INFO[k].name} +${s.fief[k]}`).join(' · ')} (관리비 금화 ${s.fief.upkeep})`));

    const opts = LD.expandOptions(G.world, G.landInfo(pid), G.ownerOf);
    card.append(h('h5', null, '넓힐 수 있는 땅'),
      h('div', { class: 'row-between' }, h('small', { class: 'muted' }, `다음 땅 비용 (땅이 많을수록 비싸져요)`), costChips(LD.expandCost(lands.length), n.res)));
    if (!opts.length) card.append(h('p', { class: 'muted small' }, '우리 땅 근처에 빈 땅이 없어요. 항구를 짓고 항해술(무역 3단계)을 연구하면 먼 바다 건너 바닷가 땅도 넓힐 수 있어요.'));
    for (const o of opts.slice(0, 8)) {
      const c = G.C[o.cid];
      let action = null;
      if (!ruling) action = null;
      else if (o.check.ok) action = actBtn('넓히기', 'expand', { country: o.cid }, { cls: 'primary small', icon: 'land', done: () => G.toast(`${c.name}${josa(c.name, '이', '가').slice(c.name.length)} 우리 영토가 되었어요!`, 'good') });
      else action = h('small', { class: 'reason' }, o.check.locked ? '아직 넓힐 수 없어요' : o.check.reason);
      card.append(h('div', { class: 'tr-row' },
        h('span', { class: 'land-tag free' }, o.via === 'land' ? '이웃' : '바다'),
        h('div', { class: 'tr-text' }, h('b', null, c.name), h('small', null, `${placeText(o.cid)} · ${LD.VIA_TEXT[o.via]} · 특산물 ${LD.specialtyText(c.c)}`)),
        action));
    }
    if (opts.length > 8) card.append(h('p', { class: 'small muted' }, `그 밖에 ${opts.length - 8}곳 더 있어요. 지도에서 빈 땅을 눌러도 넓힐 수 있어요.`));
    const lock = opts.find((o) => o.check.locked);
    if (lock && ruling) card.append(h('p', { class: 'reason' }, lock.check.reason));
    if (!ruling) card.append(h('p', { class: 'muted small' }, '영토는 군주가 넓혀요.'));
    return card;
  }

  // ================= 자원 및 경제 =================
  function economy(pid, n, s) {
    const out = [];
    if (n.starving) out.push(h('div', { class: 'alert bad' }, icon('food'), '식량이 떨어져서 식량 말고 다른 생산이 절반으로 줄었어요. 농장을 늘리거나 무역 시장에서 식량을 사 주세요.'));
    if (s.portIdle) out.push(h('div', { class: 'alert' }, icon('port'), '이 땅은 바다와 닿지 않아서 항구가 쉬고 있어요.'));
    const L = (id) => R.levelOf(n, id);
    const pctTxt = (k) => {
      const p = Math.round((s.pct[k] + (n.stage >= 4 ? R.EMPIRE_BONUS : 0)) * 100);
      return p ? `보너스 ${p > 0 ? '+' : ''}${p}%` : null;
    };
    const parts = {
      gold: [['기본', R.BASE.gold], ['세금', s.tax], ['시장', L('market') * R.BUILDING.market.per.gold], ['항구', s.portOn * R.BUILDING.port.per.gold], ['일꾼', s.work.gold], ['영지', s.fief.gold], ['무역', s.routeGold]],
      food: [['기본', R.BASE.food], ['농장', L('farm') * R.BUILDING.farm.per.food], ['일꾼', s.work.food], ['영지', s.fief.food]],
      wood: [['기본', R.BASE.wood], ['벌목장', L('lumber') * R.BUILDING.lumber.per.wood], ['일꾼', s.work.wood], ['영지', s.fief.wood]],
      ore: [['기본', R.BASE.ore], ['광산', L('mine') * R.BUILDING.mine.per.ore], ['일꾼', s.work.ore], ['영지', s.fief.ore]],
      rp: [['기본', R.BASE.rp], ['연구소', L('lab') * R.BUILDING.lab.per.rp], ['주민', s.citizens * R.RP_PER_CITIZEN], ['영지', s.fief.rp]],
    };
    const useTxt = {
      gold: [s.buildUse ? `건물 유지비 ${s.buildUse}` : null, s.milUse.gold ? `군사 유지비 ${s.milUse.gold}` : null, s.landUse ? `영지 관리비 ${s.landUse}` : null].filter(Boolean).join(' · '),
      food: [`인구 ${s.pop}만이 먹는 양 ${s.popUse}`, s.milUse.food ? `병사 식량 ${s.milUse.food}` : null].filter(Boolean).join(' · '),
    };
    const rows = R.ALL_RES.map((k) => h('tr', null,
      h('th', null, h('span', { class: `res-name res-${k}` }, icon(k), R.RES_INFO[k].name), h('small', { class: 'have' }, `보유 ${fmt(n.res[k])}`)),
      h('td', null, fmt(s.prod[k]), h('small', null,
        [...parts[k].filter(([, v]) => v).map(([a, v]) => `${a} ${Math.round(v)}`), pctTxt(k), n.starving && k !== 'food' ? '굶주림 -50%' : null].filter(Boolean).join(' · '))),
      h('td', null, s.use[k] ? `−${fmt(s.use[k])}` : '0', useTxt[k] ? h('small', null, useTxt[k]) : null),
      h('td', { class: s.net[k] < 0 ? 'neg' : 'pos' }, signed(s.net[k]))));
    out.push(speedCard(pid, n, s), workerCard(pid, n, s));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('chart'), `${every(n)} 생산과 소비`),
      h('div', { class: 'scroll' }, h('table', { class: 'econ' },
        h('thead', null, h('tr', null, h('th', null, '자원'), h('th', null, '생산'), h('th', null, '소비'), h('th', null, '변화'))),
        h('tbody', null, rows)))));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('gold'), '자원 쓰임새'),
      h('ul', { class: 'plain' }, R.ALL_RES.map((k) => h('li', null, h('span', { class: `res-name res-${k}` }, icon(k), R.RES_INFO[k].name), ` ${R.RES_INFO[k].use}`))),
      h('p', { class: 'muted small' }, `경제력 ${fmt(s.econ)} (1분 동안의 생산 가치) · 경제력 ${G.rank(pid, 'econ')}위. 자원은 나라 국고에 모이고 군주와 주민이 함께 써요.`)));
    return out;
  }

  // ---- 국가 능력: 생산 가속 ----
  function speedCard(pid, n) {
    const lv = R.speedOf(n);
    const sec = (l) => Math.round((G.tickMs() * R.SPEED[l].mult) / 1000);
    const chk = R.speedCheck(n);
    const more = (l) => Math.round((1 / R.SPEED[l].mult - 1) * 100);
    const card = h('section', { class: 'card speed-card' }, h('h4', null, icon('bolt'), '국가 능력 · 생산 가속'),
      h('p', { class: 'muted' }, `자원이 들어오는 시간을 줄이는 능력이에요. 한 번에 들어오는 양은 그대로이고 더 자주 들어와요. 지금은 ${sec(lv)}초마다 생산해요${lv ? ` (기본보다 ${more(lv)}% 더 많이)` : ''}.`),
      h('ol', { class: 'speed-track' }, R.SPEED.map((sp, i) => h('li', { class: i < lv ? 'done' : i === lv ? 'now' : '' },
        h('b', null, `Lv${i}`), h('small', null, `${sec(i)}초`)))));
    if (chk.max) {
      card.append(h('p', { class: 'done-tag' }, icon('check'), '가장 높은 레벨이에요'));
    } else {
      card.append(h('div', { class: 'row-between' },
        h('div', { class: 'sp-next' }, h('b', null, `Lv${lv + 1} · ${sec(lv + 1)}초마다 생산 (+${more(lv + 1)}%)`),
          chk.locked ? h('small', { class: 'reason' }, icon('lock'), chk.reason) : h('small', { class: 'muted' }, `${R.STAGES[chk.next.stage].name}부터 올릴 수 있어요`)),
        h('div', { class: 'row-end' }, costChips(chk.cost, n.res), actBtn('능력 올리기', 'speedUp', {}, { disabled: !chk.ok, icon: 'bolt', cls: 'primary small' }))));
      if (!chk.ok && !chk.locked) card.append(h('p', { class: 'reason' }, chk.reason));
    }
    return card;
  }

  // ---- 일꾼: 국력이 커지면 늘어나는 주민 ----
  function workerCard(pid, n, s) {
    const jobs = s.jobs;
    const idle = s.workers - sum(jobs);
    const max = R.WORKER_CAP[n.stage];
    const nextAt = R.nextWorkerScore(n);
    const card = h('section', { class: 'card worker-card' },
      h('h4', null, icon('worker'), `일꾼 ${s.workers}명`, h('small', { class: 'muted' }, ` · ${R.STAGES[n.stage].name} 최대 ${max}명`)),
      h('p', { class: 'muted' }, `종합 국력이 최고 기록을 ${R.WORKER_STEP_SCORE}점 넘길 때마다 일꾼(나라에 새로 온 주민)이 ${R.WORKER_STEP}명씩 와요. 일꾼은 맡은 일을 해서 생산할 때마다 자원을 벌고, 인구에도 들어가서 세금을 내고 식량을 먹어요.`));
    if (G.workerPause && G.workerPause(pid)) card.append(h('div', { class: 'alert bad' }, icon('war'), G.workerPause(pid)));
    if (nextAt) {
      const from = nextAt - R.WORKER_STEP_SCORE;
      const pct = Math.max(0, Math.min(100, (((n.peak || 0) - from) / R.WORKER_STEP_SCORE) * 100));
      card.append(h('div', { class: 'wk-grow' },
        h('div', { class: 'row-between' }, h('span', null, `국력 최고 기록 ${fmt(n.peak || 0)}점`), h('small', { class: 'muted' }, `${fmt(nextAt)}점이 되면 일꾼 +${R.WORKER_STEP}`)),
        h('span', { class: 'bar' }, h('i', { style: `width:${pct.toFixed(1)}%` }))));
    } else {
      card.append(h('p', { class: 'small muted' }, `지금 도시 단계에서 받을 수 있는 일꾼(${max}명)이 다 찼어요. 도시를 발전시키면 더 올 수 있어요.`));
    }
    if (s.workers < s.workerCap) card.append(h('p', { class: 'small muted' }, `일꾼 ${s.workerCap - s.workers}명이 오는 중이에요 (생산할 때마다 ${R.WORKER_STEP}명씩).`));

    const rows = h('div', { class: 'jobs' });
    for (const j of R.JOBS) {
      const cnt = jobs[j.id];
      const set = (v) => G.act('jobs', { jobs: { ...jobs, [j.id]: v } });
      rows.append(h('div', { class: 'job-row' },
        h('span', { class: `res-name res-${j.res}` }, icon(j.res), j.name),
        h('small', { class: 'muted' }, `1명당 ${R.RES_INFO[j.res].name} +${j.per}`),
        h('div', { class: 'stepper' },
          h('button', { class: 'ghost small', type: 'button', 'aria-label': `${j.name} 한 명 빼기`, disabled: cnt <= 0, onclick: () => set(cnt - 1) }, icon('minus')),
          h('b', null, `${cnt}명`),
          h('button', { class: 'ghost small', type: 'button', 'aria-label': `${j.name} 한 명 더`, disabled: idle <= 0, onclick: () => set(cnt + 1) }, icon('plus'))),
        h('span', { class: 'gain-tag' }, `+${fmt(cnt * j.per)}`)));
    }
    card.append(rows,
      h('p', { class: 'small muted' }, idle > 0 ? `쉬는 일꾼 ${idle}명 · + 를 눌러 일을 맡겨 보세요.` : '모든 일꾼이 일하고 있어요.',
        ` 표의 수는 보너스(기술·대륙) 전, ${every(n)} 버는 양이에요.`));
    return card;
  }

  // ================= 도시 발전 =================
  function bCard(b, n, s, ctx) {
    const lv = R.levelOf(n, b.id);
    const chk = R.buildCheck(n, b.id, ctx);
    const locked = chk.locked;
    const extra = BUILD_NOTE[b.id] || '';
    return h('div', { class: `b-card${locked ? ' locked' : ''}${lv ? ' built' : ''}` },
      h('div', { class: 'b-top' }, icon(b.id, 'b-ic'),
        h('div', null, h('div', { class: 'b-name' }, b.name), h('div', { class: 'b-lv' }, locked ? '잠김' : `${lv} / ${s.maxLevel}레벨`))),
      h('p', { class: 'b-desc' }, b.desc),
      h('p', { class: 'b-eff' }, lv ? `지금 ${effectText(b, lv)}` : '아직 없음', chk.max || locked ? '' : ` → 다음 ${effectText(b, lv + 1)}`, extra),
      locked ? h('p', { class: 'b-lock' }, icon('lock'), chk.reason)
        : chk.max ? h('p', { class: 'b-lock' }, chk.reason)
          : h('div', { class: 'b-foot' }, costChips(chk.cost, n.res),
            actBtn(lv ? '올리기' : '짓기', 'build', { id: b.id }, { disabled: !chk.ok, cls: 'primary small' })));
  }

  function city(pid, n, s, ruling) {
    const out = [];
    const steps = h('ol', { class: 'stage-track' },
      R.STAGES.map((st, i) => h('li', { class: i < n.stage ? 'done' : i === n.stage ? 'now' : '' }, h('span', { class: 'dot' }), h('span', null, st.name))));
    const cc = G.cityCheck(pid);
    let next;
    if (cc.done) next = h('p', { class: 'muted' }, '가장 높은 단계인 제국의 수도예요! 모든 생산이 20% 늘어나요.');
    else {
      next = h('div', { class: 'next-stage' },
        h('div', { class: 'ns-title' }, '다음 단계: ', h('b', null, cc.next.name)),
        h('p', { class: 'muted' }, cc.next.perk, ` · 건물 최대 ${cc.next.maxLevel}레벨 · 주민 ${cc.next.citizens}명까지 · 기본 인구 ${cc.next.pop}만`),
        h('ul', { class: 'checks' }, cc.checks.map((c) => h('li', { class: c.ok ? 'ok' : 'no' }, icon(c.ok ? 'check' : 'cross'), c.label))),
        h('div', { class: 'row-between' }, costChips(cc.cost, n.res),
          actBtn(`${cc.next.name}로 발전`, 'upgradeCity', {}, { disabled: !cc.ok, icon: 'city' })));
    }
    out.push(h('section', { class: 'card' }, h('h4', null, icon('city'), '도시 단계'), steps, next));

    const ctx = G.ctx(pid);
    out.push(h('section', { class: 'card' }, h('h4', null, icon('farm'), '건물'),
      h('p', { class: 'muted small' }, `건물은 생산할 때마다 레벨당 금화 ${R.UPKEEP_PER_LEVEL}씩 유지비가 들어요. 지금 도시 단계(${R.STAGES[n.stage].name})에서는 ${s.maxLevel}레벨까지 올릴 수 있어요.`),
      h('div', { class: 'b-grid' }, R.BUILDINGS.map((b) => bCard(b, n, s, ctx)))));

    if (G.wondersView) out.push(...G.wondersView.citySection(pid, n, s, ruling, render));
    return out;
  }

  // ================= 기술 연구 =================
  function tech(pid, n, s) {
    const grid = h('div', { class: 'tech-grid' });
    grid.append(h('div', { class: 'tg-corner' }));
    for (let t = 1; t <= 4; t++) grid.append(h('div', { class: 'tg-tier' }, `${t}단계`, h('small', null, `${R.STAGES[R.TIERS[t].stage].name}부터`)));
    for (const f of R.FIELDS) {
      grid.append(h('div', { class: 'tg-field' }, h('b', null, f.name), h('small', null, f.desc)));
      for (const t of R.TECHS.filter((x) => x.field === f.id)) grid.append(techNode(n, t));
    }
    const out = [
      h('p', { class: 'muted' }, `연구 포인트는 연구소와 주민이 만들어요. 지금 ${every(n)} ${s.prod.rp}씩 쌓여요. 원하는 분야를 골라 나라를 키워 보세요.`),
      grid,
    ];
    out.push(techDetail(n) || h('p', { class: 'pick-hint' }, '기술을 눌러 자세히 보고 연구해 보세요.'));
    return out;
  }
  function techNode(n, t) {
    const c = R.techCheck(n, t.id);
    const state = c.done ? 'done' : c.ok ? 'ready' : c.locked ? 'locked' : 'short';
    const node = h('button', { class: `tnode ${state}${techSel === t.id ? ' sel' : ''}`, type: 'button' },
      h('span', { class: 'tn-name' }, c.done ? icon('check') : c.locked ? icon('lock') : null, t.name),
      h('span', { class: 'tn-desc' }, t.desc));
    node.addEventListener('click', () => {
      techSel = t.id;
      render();
      const d = body.querySelector('.tech-detail');
      if (d) d.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return node;
  }
  function techDetail(n) {
    const sel = techSel && R.TECH[techSel];
    if (!sel) return null;
    const c = R.techCheck(n, sel.id);
    return h('section', { class: 'card tech-detail' },
      h('div', { class: 'row-between' },
        h('div', null, h('h4', null, sel.name), h('p', { class: 'muted' }, `${R.FIELDS.find((f) => f.id === sel.field).name} ${sel.tier}단계 · ${sel.desc}`)),
        c.done ? h('span', { class: 'done-tag' }, icon('check'), '연구 완료') : null),
      sel.req ? h('p', { class: 'small' }, '먼저 필요한 기술: ', sel.req.map((r) => `${R.TECH[r].name}${n.techs.includes(r) ? ' (완료)' : ''}`).join(', ')) : null,
      c.done ? null : h('div', { class: 'row-between' }, costChips(c.cost, n.res),
        actBtn('연구하기', 'research', { id: sel.id }, { disabled: !c.ok, icon: 'rp' })),
      !c.done && !c.ok ? h('p', { class: 'reason' }, c.reason) : null);
  }

  // ================= 외교 관리 =================
  function diplomacy(pid, n, s, ruling) {
    const out = [];
    const rx = G.rankX(pid);
    out.push(h('section', { class: 'card' }, h('h4', null, icon('people'), '외교력'),
      h('div', { class: 'stat-grid' },
        h('div', { class: 'stat' }, icon('trophy'), h('span', null, '외교력'), h('b', null, `${fmt(rx.diplo)}점`), h('small', null, `${G.rank(pid, 'diplo')}위`)),
        h('div', { class: 'stat' }, icon('trade'), h('span', null, '무역 협정'), h('b', null, `${n.routes.length}개`), h('small', null, '협정 1개 30점')),
        h('div', { class: 'stat' }, icon('people'), h('span', null, '주민'), h('b', null, `${n.citizens.length}명`), h('small', null, '주민 1명 20점')),
        h('div', { class: 'stat' }, icon('ally'), h('span', null, '동맹국'), h('b', null, `${G.alliesOf(pid).length}개`), h('small', null, '동맹 1개 40점'))),
      h('p', { class: 'muted small' }, `외교력 = 무역 협정×30 + 주민×20 + 공동 프로젝트 참여×40 + 동맹×40 + 누적 무역 금화÷50 + 전쟁 공로(${signed(G.milOf(pid).merit || 0)})`)));
    out.push(allianceSection(pid, n, ruling));
    // 무역 협정
    const myCont = G.C[n.country].c;
    const ts = h('section', { class: 'card' }, h('h4', null, icon('trade'), `무역 협정 ${n.routes.length} / ${s.tradeSlots}`));
    ts.append(h('p', { class: 'muted' }, `협정을 맺으면 두 나라 모두 생산할 때마다 금화를 벌어요. 같은 대륙은 양쪽에 시장만 있으면 되고, 다른 대륙과는 항해술과 양쪽 항구가 필요해요(수익 ×${R.SEA_ROUTE_MULT}). 협정 수는 시장, 무역 기술, 수도 단계로 늘어나요.`));
    if (s.routes.length) {
      ts.append(h('h5', null, '맺은 협정'));
      for (const r of s.routes) {
        const other = G.nation(r.partner);
        if (!other) continue;
        ts.append(h('div', { class: 'tr-row' },
          G.flagEl(r.partner),
          h('div', { class: 'tr-text' }, h('b', null, other.name), h('small', null, `${G.K[G.C[other.country].c].name} · ${r.sea ? '해상 무역' : '육상 무역'}`)),
          h('span', { class: 'gain-tag' }, `금화 +${r.gold}${per(n)}`),
          ruling ? actBtn('끝내기', 'cancelTrade', { pid: r.partner }, { cls: 'ghost small', confirm: { title: '무역 협정 끝내기', text: `${other.name}와의 무역을 끝낼까요? 두 나라 모두 무역 수익이 사라져요.`, ok: '끝내기', danger: true } }) : null));
      }
    }
    const others = Object.keys(G.S.nations).filter((p) => p !== pid && !n.routes.includes(p));
    others.sort((a, b) => (G.C[G.nation(a).country].c === myCont ? 0 : 1) - (G.C[G.nation(b).country].c === myCont ? 0 : 1) || G.stats(b).score - G.stats(a).score);
    ts.append(h('h5', null, '협정을 맺을 나라 찾기'));
    if (!ruling) ts.append(h('p', { class: 'muted small' }, '무역 협정은 군주가 맺어요.'));
    if (!others.length) ts.append(h('p', { class: 'muted' }, '아직 다른 나라가 없어요.'));
    const sent = new Set(G.S.requests.outgoing.filter((r) => r.type === 'trade').map((r) => r.to));
    for (const p of others) {
      const o = G.nation(p);
      const ru = G.player(p);
      const check = R.tradeCheck(G.tradeInfo(pid), G.tradeInfo(p));
      let action = null;
      if (!ruling) action = null;
      else if (sent.has(p)) action = h('span', { class: 'pending' }, '제안 보냄');
      else if (!check.ok) action = h('small', { class: 'reason' }, check.reason);
      else if (!ru || !ru.online) action = h('small', { class: 'muted' }, '군주가 접속 중일 때 제안할 수 있어요');
      else action = actBtn('협정 제안', 'proposeTrade', { pid: p }, { cls: 'primary small', done: () => G.toast(`${o.name}에 무역 협정을 제안했어요`) });
      ts.append(h('div', { class: 'tr-row' },
        G.flagEl(p),
        h('div', { class: 'tr-text' }, h('b', null, o.name),
          h('small', null, `${G.K[G.C[o.country].c].name} · 군주 ${ru ? ru.nickname : '?'}${ru && ru.online ? ' (접속 중)' : ''}${check.sea ? ' · 해상' : ''}`)),
        action));
    }
    out.push(ts);

    if (G.wondersView) out.push(...G.wondersView.diplomacySection(pid));

    // 주민
    const ruler = G.player(pid);
    const members = h('section', { class: 'card' }, h('h4', null, icon('people'), `우리 나라 사람들 · 주민 ${n.citizens.length} / ${s.citizenCap}`));
    members.append(h('p', { class: 'muted' }, `주민 1명마다 인구 +${R.POP_PER_CITIZEN}만, 연구 +${R.RP_PER_CITIZEN}${per(n)}이 늘어요. 주민도 건물을 짓고 연구하고 시장에서 거래할 수 있어요. 수도가 되려면 주민 1명, 제국의 수도는 2명이 필요해요.`));
    const row = (p, role) => h('div', { class: `pp-row${p && p.online ? '' : ' off'}` },
      h('span', { class: 'dot', '--c': p ? p.color : '#888' }),
      h('b', null, p ? p.nickname : '?'),
      role === 'ruler' ? h('span', { class: 'role-tag' }, icon('crown'), '군주') : h('span', { class: 'role-tag soft' }, '주민'),
      G.S.me && p && p.pid === G.S.me.pid ? h('span', { class: 'you' }, '나') : null,
      h('small', { class: 'muted push' }, p && p.online ? '접속 중' : '오프라인'),
      ruling && role !== 'ruler' && p ? actBtn('추방', 'kick', { pid: p.pid }, { cls: 'ghost small danger', confirm: { title: '주민 추방', text: `${p.nickname}님을 나라에서 내보낼까요?`, ok: '추방하기', danger: true } }) : null);
    members.append(row(ruler, 'ruler'));
    for (const c of n.citizens) members.append(row(G.player(c), 'citizen'));
    out.push(members);

    if (ruling) {
      const inv = h('section', { class: 'card' }, h('h4', null, icon('mail'), '주민 초대하기'));
      inv.append(h('p', { class: 'muted' }, '지금 접속한 사람을 초대할 수 있어요. 상대가 수락하면 우리 나라 주민이 돼요. 초대는 5분 동안 유효해요.'));
      const sentInv = new Set(G.S.requests.outgoing.filter((r) => r.type === 'invite').map((r) => r.to));
      const cands = G.S.players.filter((p) => p.online && p.pid !== G.S.me.pid && p.nation !== pid);
      if (!cands.length) inv.append(h('p', { class: 'muted' }, '지금 초대할 수 있는 사람이 없어요. 친구에게 게임 주소를 알려 주세요!'));
      const full = n.citizens.length >= s.citizenCap;
      for (const p of cands) {
        const status = p.role === 'ruler' ? `${G.nation(p.pid) ? G.nation(p.pid).name : ''}의 군주`
          : p.role === 'citizen' ? `${G.nation(p.nation) ? G.nation(p.nation).name : ''}의 주민` : '무소속';
        inv.append(h('div', { class: 'pp-row' },
          h('span', { class: 'dot', '--c': p.color }), h('b', null, p.nickname), h('small', { class: 'muted' }, status),
          h('span', { class: 'push' }),
          sentInv.has(p.pid) ? h('span', { class: 'pending' }, '초대 보냄')
            : full ? h('small', { class: 'reason' }, '주민 자리가 가득 찼어요')
              : actBtn('초대', 'invite', { pid: p.pid }, { cls: 'primary small', done: () => G.toast(`${p.nickname}님에게 초대를 보냈어요`) })));
      }
      out.push(inv);
    } else {
      out.push(h('section', { class: 'card' }, h('h4', null, '나라 떠나기'),
        h('p', { class: 'muted' }, `${josa(n.name, '을', '를')} 떠나면 무소속이 돼요. 다시 들어오려면 군주에게 초대를 받아야 해요.`),
        actBtn('나라 떠나기', 'leave', {}, { cls: 'ghost danger', confirm: { title: '나라 떠나기', text: `정말 ${josa(n.name, '을', '를')} 떠날까요?`, ok: '떠나기', danger: true } })));
    }
    return out;
  }

  // ---- 동맹 ----
  function allianceSection(pid, n, ruling) {
    const allies = G.alliesOf(pid);
    const sec = h('section', { class: 'card' }, h('h4', null, icon('ally'), `동맹 ${allies.length} / ${WR.WAR.maxAllies}`),
      h('p', { class: 'muted' }, '동맹국끼리는 전쟁할 수 없고, 전쟁이 나면 동맹국에 참전을 요청할 수 있어요. 동맹 1개마다 외교력 +40. 함께 전쟁 중일 때는 동맹을 끊을 수 없어요.'));
    if (allies.length) {
      sec.append(h('h5', null, '우리 동맹국'));
      for (const a of allies) {
        const o = G.nation(a.pid);
        if (!o) continue;
        sec.append(h('div', { class: 'tr-row' }, G.flagEl(a.pid),
          h('div', { class: 'tr-text' }, h('b', null, o.name), h('small', null, `${G.K[G.C[o.country].c].name} · ${dateText(a.since)}부터 · 군사력 ${fmt(G.stats(a.pid).military)}`)),
          ruling ? actBtn('동맹 끊기', 'breakAlliance', { pid: a.pid }, { cls: 'ghost small danger', confirm: { title: '동맹 끊기', text: `${josa(o.name, '과', '와')}의 동맹을 끊을까요? 세계 연대기에 기록되고 상대 나라에도 알려져요.`, ok: '끊기', danger: true } }) : null));
      }
    }
    const others = Object.keys(G.S.nations).filter((p) => p !== pid && !G.allied(pid, p));
    sec.append(h('h5', null, '동맹을 맺을 나라 찾기'));
    if (!ruling) sec.append(h('p', { class: 'muted small' }, '동맹은 군주가 맺어요.'));
    if (!others.length) sec.append(h('p', { class: 'muted' }, '아직 다른 나라가 없어요.'));
    const sent = new Set(G.S.requests.outgoing.filter((r) => r.type === 'ally').map((r) => r.to));
    const full = allies.length >= WR.WAR.maxAllies;
    for (const p of others) {
      const o = G.nation(p), ru = G.player(p);
      const theirs = G.alliesOf(p).length;
      let action = null;
      if (!ruling) action = null;
      else if (sent.has(p)) action = h('span', { class: 'pending' }, '제안 보냄');
      else if (full) action = h('small', { class: 'reason' }, '동맹이 가득 찼어요');
      else if (theirs >= WR.WAR.maxAllies) action = h('small', { class: 'reason' }, '상대 동맹이 가득 찼어요');
      else if (G.atWarWith && G.atWarWith(pid, p)) action = h('small', { class: 'reason' }, '전쟁 중인 나라예요');
      else if (!ru || !ru.online) action = h('small', { class: 'muted' }, '군주가 접속 중일 때 제안할 수 있어요');
      else action = actBtn('동맹 제안', 'proposeAlliance', { pid: p }, { cls: 'primary small', done: () => G.toast(`${o.name}에 동맹을 제안했어요`) });
      sec.append(h('div', { class: 'tr-row' }, G.flagEl(p),
        h('div', { class: 'tr-text' }, h('b', null, o.name), h('small', null, `${G.K[G.C[o.country].c].name} · 군주 ${ru ? ru.nickname : '?'}${ru && ru.online ? ' (접속 중)' : ''} · 동맹 ${theirs}개`)),
        action));
    }
    return sec;
  }

  // ================= 무역 시장 =================
  function market(pid, n, s) {
    const out = [];
    const sec = h('section', { class: 'card' }, h('h4', null, icon('market'), '시장 거래'));
    if (!R.levelOf(n, 'market')) {
      sec.append(h('p', { class: 'muted' }, '시장을 지으면 식량·목재·광물을 금화로 바꾸거나 금화로 살 수 있어요.'),
        h('button', { class: 'ghost small', type: 'button', onclick: () => go('city') }, icon('market'), '도시 발전에서 시장 짓기'));
    } else {
      const seg = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': '거래 수량' },
        R.MARKET_AMOUNTS.map((a) => {
          const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(a === amount) }, `${a}개`);
          b.addEventListener('click', () => { amount = a; render(); });
          return b;
        }));
      sec.append(h('div', { class: 'row-between' }, h('p', { class: 'muted' }, `수수료 ${Math.round(s.fee * 100)}% (시장 레벨과 무역·경제 기술로 줄어요)`), seg));
      for (const k of Object.keys(R.MARKET_PRICE)) {
        const sell = R.marketCheck(n, k, 'sell', amount);
        const buy = R.marketCheck(n, k, 'buy', amount);
        sec.append(h('div', { class: 'mk-row' },
          h('span', { class: `res-name res-${k}` }, icon(k), R.RES_INFO[k].name, h('small', null, `보유 ${fmt(n.res[k])}`)),
          actBtn(`${amount}개 팔기 · 금화 +${R.marketQuote(n, k, 'sell', amount)}`, 'market', { res: k, side: 'sell', amount }, { cls: 'ghost small', disabled: !sell.ok }),
          actBtn(`${amount}개 사기 · 금화 −${R.marketQuote(n, k, 'buy', amount)}`, 'market', { res: k, side: 'buy', amount }, { cls: 'ghost small', disabled: !buy.ok })));
      }
    }
    out.push(sec);

    // 무역 수익
    const total = n.totals ? n.totals.trade || 0 : 0;
    const inc = h('section', { class: 'card' }, h('h4', null, icon('trade'), '무역 수익'),
      h('div', { class: 'stat-grid' },
        h('div', { class: 'stat' }, icon('gold'), h('span', null, cycleSec(n) === 60 ? '1분 무역 수익' : '1회 무역 수익'), h('b', null, `+${fmt(s.routeGold)}`), h('small', null, `협정 ${n.routes.length}개`)),
        h('div', { class: 'stat' }, icon('trade'), h('span', null, '지금까지 번 무역 금화'), h('b', null, fmt(total)), h('small', null, '누적 무역 실적')),
        h('div', { class: 'stat' }, icon('market'), h('span', null, '시장 수수료'), h('b', null, `${Math.round(s.fee * 100)}%`), h('small', null, R.levelOf(n, 'market') ? `시장 ${R.levelOf(n, 'market')}레벨` : '시장 없음'))));
    for (const r of s.routes) {
      const o = G.nation(r.partner);
      if (o) inc.append(h('div', { class: 'tr-row' }, G.flagEl(r.partner), h('div', { class: 'tr-text' }, h('b', null, o.name), h('small', null, r.sea ? '해상 무역' : '육상 무역')), h('span', { class: 'gain-tag' }, `금화 +${r.gold}${per(n)}`)));
    }
    inc.append(h('button', { class: 'ghost small', type: 'button', onclick: () => go('diplomacy') }, icon('people'), '무역 협정 맺기·끝내기는 외교 관리에서'));
    out.push(inc);
    return out;
  }

  // ================= 군사 및 방어 =================
  // 사기·보급 같은 막대: value / max, 좋은 쪽이 높으면 good=true
  function gauge(label, ic, value, max, note, good = true) {
    const pct = Math.max(0, Math.min(100, (value / max) * 100));
    const level = good ? (pct >= 66 ? 'hi' : pct >= 33 ? 'mid' : 'lo') : (pct <= 20 ? 'hi' : pct <= 50 ? 'mid' : 'lo');
    return h('div', { class: `gauge ${level}` },
      h('div', { class: 'g-top' }, icon(ic), h('span', null, label), h('b', null, `${Math.round(value)}`, h('small', null, ` / ${max}`))),
      h('span', { class: 'g-bar' }, h('i', { style: `width:${pct.toFixed(1)}%` })),
      h('small', { class: 'muted' }, note));
  }
  function military(pid, n, s) {
    const out = [];
    const fx = s.fx;
    const L = (id) => R.levelOf(n, id);
    const cont = G.C[n.country].c;
    const bonus = G.K[cont].bonus || {};
    const m = G.milOf(pid);
    const pctTxt = (v) => `${Math.round(v * 100)}%`;
    const milParts = [`인구 ${s.pop}×1.5`, L('mine') ? `광산 ${L('mine')}×3` : null, L('wall') ? `성벽 ${L('wall')}×2` : null, L('barracks') ? `병영 ${L('barracks')}×${R.BARRACKS_MIL}` : null].filter(Boolean).join(' + ');
    const effParts = [fx.milPct ? `기술 +${pctTxt(fx.milPct)}` : null, L('training') ? `훈련소 +${pctTxt(L('training') * R.TRAINING_PCT)}` : null, L('hq') ? `사령부 +${pctTxt(L('hq') * R.HQ_PCT)}` : null].filter(Boolean).join(', ');
    const defPct = (fx.defPct || 0) + (bonus.def || 0) + L('hq') * R.HQ_PCT;
    const power = WR.fightPower(s, m);
    out.push(h('section', { class: 'card' }, h('h4', null, icon('sword'), '군사력과 방어력'),
      h('div', { class: 'stat-grid' },
        h('div', { class: 'stat' }, icon('sword'), h('span', null, '군사력'), h('b', null, fmt(s.military)),
          h('small', null, `${milParts}${effParts ? ` · 효율 ${effParts}` : ''}`)),
        h('div', { class: 'stat' }, icon('shield'), h('span', null, '방어력'), h('b', null, fmt(s.defense)),
          h('small', null, `기본 15 + 성벽 ${L('wall')}×20 + 도시 단계 ${n.stage}×10${defPct ? ` · 보너스 +${pctTxt(defPct)}` : ''}`)),
        h('div', { class: 'stat hot' }, icon('war'), h('span', null, '전투력'), h('b', null, fmt(power)),
          h('small', null, `군사력 × 사기 ${pctTxt(WR.moraleFactor(m))} × 보급 ${pctTxt(WR.supplyFactor(m))} × 경제력 ${pctTxt(WR.econFactor(s))}`))),
      h('p', { class: 'muted small' }, `전투력은 전쟁에서 실제로 싸우는 힘이에요. 땅을 지킬 때는 방어력과 지형(${WR.terrainOf(cont).name}: ${WR.terrainOf(cont).desc})이 더해져요. 군사력 순위 ${G.rank(pid, 'mil')}위.`)));

    const now = G.serverNow();
    const prot = m.protectUntil > now ? Math.ceil((m.protectUntil - now) / 60000) : 0;
    const cool = m.cooldownUntil > now ? Math.ceil((m.cooldownUntil - now) / 60000) : 0;
    const readiness = h('section', { class: 'card' }, h('h4', null, icon('morale'), '사기와 보급'),
      h('div', { class: 'gauges' },
        gauge('사기', 'morale', m.morale, 100, `전투력 ${pctTxt(WR.moraleFactor(m))} · 이기면 오르고 지면 떨어져요 (최대 ${WR.moraleMax(m)})`),
        gauge('보급', 'depot', m.supply, 100, `전투력 ${pctTxt(WR.supplyFactor(m))} · 전쟁 중 턴마다 ${WR.supplyDrain(n)}씩 줄어요`),
        gauge('전쟁 피로도', 'bolt', m.fatigue, WR.FATIGUE.max, m.fatigue ? `모든 생산 −${(m.fatigue * 0.4).toFixed(1)}% · 사기 최대치 ↓` : '오래 싸우면 쌓여요', false),
        gauge('국가 불안정', 'cross', m.instab, WR.INSTAB.max, m.instab ? `모든 생산 −${m.instab}% · 턴마다 ${WR.INSTAB.decay}씩 회복` : '전쟁이 끝나면 생겨요', false)),
      h('p', { class: 'muted small' }, `평화로울 때는 전투 턴(${turnText(G.S.war.turnMs)})마다 사기 +${WR.MORALE.regen + L('hq') * WR.MORALE.hqRegen}, 보급 +${WR.SUPPLY.regen + L('depot') * WR.SUPPLY.depotRegen}씩 회복돼요.`),
      prot ? h('div', { class: 'alert' }, icon('shield'), `전쟁 후 회복 중이라 앞으로 ${prot}분 동안 다른 나라가 공격할 수 없어요.`) : null,
      cool ? h('div', { class: 'alert' }, icon('peace'), `전쟁이 끝난 지 얼마 안 돼서 ${cool}분 뒤에 새 전쟁을 선포할 수 있어요.`) : null);
    out.push(readiness);

    const wu = WR.warUpkeep(s, n);
    out.push(h('section', { class: 'card' }, h('h4', null, icon('gold'), '군사 유지비'),
      h('div', { class: 'stat-grid two' },
        h('div', { class: 'stat' }, icon('barracks'), h('span', null, `평소 (${every(n)})`), h('b', null, `금화 ${s.milUse.gold} · 식량 ${s.milUse.food}`),
          h('small', null, '병영·훈련소·사령부를 유지하는 비용이에요. 사령부가 있으면 줄어요.')),
        h('div', { class: 'stat' }, icon('war'), h('span', null, '전쟁 중 (전투 턴마다)'), h('b', null, `금화 ${wu.gold} · 식량 ${wu.food}`),
          h('small', null, '군사력이 클수록 많이 들어요. 못 내면 보급과 사기가 떨어져요. 보급 창고가 있으면 줄어요.')))));

    const ctx = G.ctx(pid);
    const milB = R.BUILDINGS.filter((b) => b.group === 'mil').map((b) => b.id);
    out.push(h('section', { class: 'card' }, h('h4', null, icon('wall'), '군사 시설'),
      h('div', { class: 'b-grid' }, [...milB, 'wall', 'mine'].map((id) => bCard(R.BUILDING[id], n, s, ctx)))));

    const mt = h('div', { class: 'tech-row' }, R.TECHS.filter((t) => t.field === 'mil').map((t) => {
      const nd = techNode(n, t);
      nd.addEventListener('click', () => go('tech', t.id));
      return nd;
    }));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('rp'), '군사 기술'),
      h('p', { class: 'muted small' }, '기술을 누르면 기술 연구 탭에서 연구할 수 있어요.'), mt));
    return out;
  }

  return { open, close, render, isOpen };
}
