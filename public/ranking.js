// 국가 랭킹 창과 패널의 TOP 3
import * as R from '/shared/rules.js';
import { $, h, icon, fmt } from './ui.js';

export function createRanking(G) {
  let tab = 'score';
  const box = $('rankModal');
  $('rankClose').addEventListener('click', close);
  box.addEventListener('click', (e) => { if (e.target === box) close(); });

  // 나라들을 순위대로: [{ pid, n, s, value, show }]
  function list(id = tab) {
    const def = R.RANKS.find((r) => r.id === id);
    return Object.keys(G.S.nations)
      .map((pid) => { const s = G.stats(pid), x = G.rankX(pid); return { pid, n: G.nation(pid), s, value: def.get(s, x), show: (def.show || def.get)(s, x) }; })
      .sort((a, b) => b.value - a.value || a.n.founded - b.n.founded);
  }
  function rankOf(pid, id) {
    const i = list(id).findIndex((x) => x.pid === pid);
    return i < 0 ? 0 : i + 1;
  }

  const mark = () => document.body.classList.toggle('win-open', !$('nationModal').hidden || !box.hidden);
  function open(t) { if (t) tab = t; box.hidden = false; mark(); render(); }
  function close() { box.hidden = true; mark(); }

  function render() {
    if (box.hidden) return;
    const tabs = $('rankTabs');
    tabs.textContent = '';
    for (const r of R.RANKS) {
      const b = h('button', { class: 'ntab', type: 'button', role: 'tab', 'aria-selected': String(r.id === tab) }, r.name);
      b.addEventListener('click', () => { tab = r.id; render(); });
      tabs.append(b);
    }
    const def = R.RANKS.find((r) => r.id === tab);
    const body = $('rankBody');
    body.textContent = '';
    const rows = list();
    if (!rows.length) { body.append(h('p', { class: 'muted pad' }, '아직 세워진 나라가 없어요. 첫 번째 나라를 세워 보세요!')); return; }
    const myPid = G.myNationPid();
    const max = Math.max(1, ...rows.map((r) => r.value));
    rows.forEach((r, i) => {
      const ruler = G.player(r.pid);
      const title = G.titleOf(r.pid);
      const row = h('button', { class: `rk-row${r.pid === myPid ? ' mine' : ''}`, type: 'button' },
        h('span', { class: `rk-num${i < 3 ? ` top${i + 1}` : ''}` }, String(i + 1)),
        G.flagEl(r.pid),
        h('span', { class: 'rk-text' }, h('b', null, r.n.name, title ? h('span', { class: 'title-chip sm' }, title) : null),
          h('small', null, `${R.STAGES[r.n.stage].name} · ${G.K[G.C[r.n.country].c].name} · 군주 ${ruler ? ruler.nickname : '?'} · 주민 ${r.n.citizens.length}명`)),
        h('span', { class: 'rk-val' }, h('b', null, fmt(r.show)), h('small', null, def.unit),
          h('span', { class: 'rk-bar' }, h('i', { style: `width:${Math.max(4, (r.value / max) * 100)}%` }))));
      row.addEventListener('click', () => { close(); G.focusCountry(r.n.country); });
      body.append(row);
    });
    body.append(h('p', { class: 'muted small pad' }, '종합 국력 = 경제력·인구·건물·도시 단계·기술·주민·군사력을 합친 점수예요. 영토 보유량은 다스리는 땅의 넓이, 외교력은 무역 협정·주민·공동 프로젝트 참여·무역 실적으로 매겨요. 나라를 누르면 지구본에서 보여 줘요.'));
  }

  // 패널에 보이는 TOP 3
  function renderTop(container) {
    container.textContent = '';
    const rows = list('score').slice(0, 3);
    const head = h('div', { class: 'row-between' }, h('h3', null, icon('trophy'), '국가 랭킹'),
      h('button', { class: 'ghost small', type: 'button', onclick: () => open('score') }, '전체 보기'));
    container.append(head);
    if (!rows.length) { container.append(h('p', { class: 'hint' }, '첫 번째 나라를 세워서 1위가 되어 보세요!')); return; }
    rows.forEach((r, i) => {
      const b = h('button', { class: 'top-row', type: 'button' },
        h('span', { class: `rk-num top${i + 1}` }, String(i + 1)), G.flagEl(r.pid),
        h('span', { class: 'rk-text' }, h('b', null, r.n.name), h('small', null, R.STAGES[r.n.stage].name)),
        h('span', { class: 'rk-val' }, h('b', null, fmt(r.value)), h('small', null, '점')));
      b.addEventListener('click', () => G.focusCountry(r.n.country));
      container.append(b);
    });
  }

  return { open, close, render, rankOf, renderTop, isOpen: () => !box.hidden };
}
