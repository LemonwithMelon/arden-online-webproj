// 국가 업적 탭: 업적 목록, 칭호 고르기, 국기 장식 고르기
import * as A from '/shared/achievements.js';
import { h, icon, fmt } from './ui.js';

const when = (at) => { const d = new Date(at); return `${d.getMonth() + 1}월 ${d.getDate()}일`; };

export function createAchView(G) {
  const st = () => G.S.ach || { byNation: {}, firsts: {}, holders: {} };
  const nameOf = (pid) => (G.nation(pid) ? G.nation(pid).name : '사라진 나라');

  function renderTab(pid, n, s, ruling) {
    const ach = st();
    const mine = ach.byNation[pid] || { list: [], title: null, deco: null };
    const got = new Map(mine.list.map((x) => [x.id, x.at]));
    const rw = A.rewardsOf(pid, mine, ach.holders);
    const x = G.achInput(pid);
    const out = [];

    // ---- 보상 고르기 ----
    const titleSel = h('div', { class: 'reward-row' },
      [{ id: '', title: '칭호 없음' }, ...rw.titles].map((t) => {
        const on = (mine.title || '') === t.id && (t.id === '' || A.titleText(pid, mine, ach.holders));
        const b = h('button', { class: `reward${on ? ' on' : ''}`, type: 'button', disabled: !ruling }, t.title);
        b.addEventListener('click', () => G.act('setTitle', { id: t.id }));
        return b;
      }));
    const decoSel = h('div', { class: 'reward-row' },
      [null, ...rw.decos].map((d) => {
        const on = (A.decoOf(pid, mine, ach.holders) || null) === d;
        const b = h('button', { class: `reward deco${on ? ' on' : ''}`, type: 'button', disabled: !ruling },
          G.flagPreview(pid, d), d ? A.DECOS[d].name : '장식 없음');
        b.addEventListener('click', () => G.act('setDeco', { id: d || '' }));
        return b;
      }));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('crown'), '업적 보상'),
      h('p', { class: 'muted small' }, ruling ? '업적을 달성하면 칭호와 국기 장식을 얻어요. 고른 칭호는 나라 이름 옆에, 장식은 국기와 지구본 깃발에 보여요.' : '칭호와 국기 장식은 군주가 골라요.'),
      h('h5', null, `칭호 ${rw.titles.length}개`), titleSel,
      h('h5', null, `국기 장식 ${rw.decos.length}개`), rw.decos.length ? decoSel : h('p', { class: 'muted small' }, '세계 최초 업적이나 일부 업적을 달성하면 국기 장식을 얻어요.')));

    // ---- 업적 목록 ----
    const item = (a) => {
      const firstBy = a.first ? ach.firsts[a.id] : null;
      const holder = a.holder ? ach.holders[a.id] : null;
      const done = a.holder ? holder === pid : got.has(a.id);
      let status;
      if (a.holder) status = holder ? (holder === pid ? '지금 우리 나라가 가지고 있어요' : `지금 주인: ${nameOf(holder)}`) : '아직 주인이 없어요';
      else if (done) status = `${when(got.get(a.id))} 달성`;
      else if (a.first && firstBy) status = `${nameOf(firstBy)}에서 먼저 달성했어요`;
      else if (a.progress) { const [cur, goal, label] = a.progress(x); status = `${label} ${fmt(Math.min(cur, goal))} / ${fmt(goal)}`; }
      else status = '아직 아무도 달성하지 못했어요';
      const pct = !done && a.progress ? Math.min(100, (a.progress(x)[0] / a.progress(x)[1]) * 100) : done ? 100 : 0;
      const closed = a.first && firstBy && firstBy !== pid;
      return h('div', { class: `ach${done ? ' done' : ''}${closed ? ' closed' : ''}` },
        h('span', { class: 'ach-ic' }, icon(done ? 'trophy' : closed ? 'lock' : 'trophy')),
        h('div', { class: 'ach-body' },
          h('b', null, a.name, a.first ? h('span', { class: 'ach-tag' }, '세계 최초') : a.holder ? h('span', { class: 'ach-tag blue' }, '1위 칭호') : null),
          h('p', null, a.desc),
          h('small', null, status),
          !done && a.progress && !closed ? h('span', { class: 'ach-bar' }, h('i', { style: `width:${pct}%` })) : null,
          h('small', { class: 'ach-reward' }, [a.title && `칭호 '${a.title}'`, a.deco && `장식 '${A.DECOS[a.deco].name}'`].filter(Boolean).join(' · '))));
    };
    const total = A.ACHIEVEMENTS.filter((a) => !a.holder).length;
    out.push(h('section', { class: 'card' }, h('h4', null, icon('trophy'), `세계 최초 업적`),
      h('p', { class: 'muted small' }, '세계에서 단 한 나라만 받을 수 있어요. 동맹·전쟁 기능이 생기면 최초 동맹, 가장 오래 평화를 지킨 나라 업적도 더해져요.'),
      h('div', { class: 'ach-grid' }, A.ACHIEVEMENTS.filter((a) => a.first).map(item))));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('trophy'), `나라 업적 ${mine.list.length} / ${total}`),
      h('div', { class: 'ach-grid' }, A.ACHIEVEMENTS.filter((a) => !a.first && !a.holder).map(item))));
    out.push(h('section', { class: 'card' }, h('h4', null, icon('crown'), '1위 칭호'),
      h('p', { class: 'muted small' }, '세계에서 1위인 나라가 들고 있는 칭호예요. 1위가 바뀌면 칭호도 옮겨 가요.'),
      h('div', { class: 'ach-grid' }, A.ACHIEVEMENTS.filter((a) => a.holder).map(item))));
    return out;
  }

  return { renderTab };
}
