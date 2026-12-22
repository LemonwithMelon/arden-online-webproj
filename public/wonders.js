// 세계 불가사의 화면: 도시 발전 탭의 불가사의 목록, 국가 정보·외교 관리 탭의 요약
import * as W from '/shared/wonders.js';
import { h, icon, fmt } from './ui.js';

const GIVE_STEPS = [100, 500];

export function createWondersView(G) {
  const entryOf = (id) => (G.S.wonders && G.S.wonders[id]) || { status: 'open', contributors: {}, projects: {}, beneficiaries: [] };
  const nameOf = (pid) => (G.nation(pid) ? G.nation(pid).name : '사라진 나라');

  // 자원별 진행 막대 + 넣기 버튼
  function giveRows(w, e, pid, n, canGive) {
    const got = W.gathered(w, e, pid);
    return h('div', { class: 'w-res' }, Object.entries(w.cost).map(([k, need]) => {
      const have = got[k] || 0;
      const limit = W.giveLimit(w, e, pid, k, n.res[k]);
      const btns = canGive ? [...GIVE_STEPS.map((a) => G.actBtn(`+${a}`, 'wonderGive', { id: w.id, res: k, amount: a }, { cls: 'ghost small', disabled: limit < 1 })),
        G.actBtn('최대', 'wonderGive', { id: w.id, res: k, amount: 1e9 }, { cls: 'ghost small', disabled: limit < 1 })] : [];
      return h('div', { class: 'w-row' },
        h('span', { class: `res-name res-${k}` }, icon(k), W.resName(k)),
        h('span', { class: 'w-bar' }, h('i', { style: `width:${Math.min(100, (have / need) * 100)}%` })),
        h('small', { class: 'w-num' }, `${fmt(have)} / ${fmt(need)}`),
        h('span', { class: 'w-btns' }, btns));
    }));
  }

  function card(w, pid, n) {
    const e = entryOf(w.id);
    const mine = W.ownedBy(pid, G.S.wonders).some((x) => x.id === w.id);
    const head = h('div', { class: 'w-head' }, icon('wonder', 'w-ic'),
      h('div', null, h('div', { class: 'w-name' }, w.name),
        h('span', { class: `w-kind ${w.kind}` }, w.kind === 'solo' ? '단독 불가사의' : '공동 프로젝트')),
      e.status === 'built' ? h('span', { class: 'w-done' }, icon('check'), '완공') : null);
    const body = [h('p', { class: 'w-desc' }, w.desc), h('p', { class: 'w-fx' }, icon('trophy'), `효과: ${w.fxText}`)];

    if (e.status === 'built') {
      const who = w.kind === 'solo' ? `주인: ${nameOf(e.owner)}` : `혜택 받는 나라: ${(e.beneficiaries || []).map(nameOf).join(', ') || '없음'}`;
      body.push(h('p', { class: 'small' }, who));
      if (mine) body.push(h('p', { class: 'w-mine' }, icon('check'), '우리 나라에 효과가 적용되고 있어요'));
      return h('div', { class: `w-card built${mine ? ' mine' : ''}` }, head, body);
    }

    const need = W.needCheck(w, n);
    if (w.kind === 'solo') {
      const rivals = Object.keys(e.projects || {}).filter((p) => p !== pid);
      if (e.projects && e.projects[pid]) {
        const got = W.gathered(w, e, pid);
        body.push(h('p', { class: 'small' }, `공사 중 · 진행 ${Math.round(W.progressOf(w, got) * 100)}%${rivals.length ? ` · 경쟁 중인 나라: ${rivals.map(nameOf).join(', ')}` : ''}`));
        body.push(giveRows(w, e, pid, n, true));
        body.push(h('p', { class: 'muted small' }, `먼저 완공한 나라가 가져가요. 다른 나라가 먼저 완공하면 넣은 자원의 ${Math.round(W.SOLO_REFUND * 100)}%만 돌려받아요.`));
      } else {
        body.push(h('ul', { class: 'checks' }, need.checks.map((c) => h('li', { class: c.ok ? 'ok' : 'no' }, icon(c.ok ? 'check' : 'cross'), c.label))));
        body.push(h('div', { class: 'row-between' }, G.costChips(w.cost, n.res),
          G.actBtn('공사 시작', 'wonderStart', { id: w.id }, { cls: 'primary small', disabled: !need.ok })));
        if (rivals.length) body.push(h('p', { class: 'reason' }, `지금 ${rivals.map(nameOf).join(', ')}에서 공사 중이에요.`));
      }
    } else {
      const sh = W.shares(w, e);
      const got = W.gathered(w, e, pid);
      body.push(h('p', { class: 'small' }, `진행 ${Math.round(W.progressOf(w, got) * 100)}% · 한 나라는 자원마다 최대 ${Math.round(w.maxShare * 100)}%까지 낼 수 있어요 · 전체의 ${Math.round(w.minShare * 100)}% 이상 낸 나라가 혜택을 받아요`));
      body.push(giveRows(w, e, pid, n, need.ok));
      if (!need.ok) body.push(h('ul', { class: 'checks' }, need.checks.map((c) => h('li', { class: c.ok ? 'ok' : 'no' }, icon(c.ok ? 'check' : 'cross'), `참여 조건: ${c.label}`))));
      const list = Object.entries(sh).sort((a, b) => b[1] - a[1]);
      if (list.length) {
        body.push(h('div', { class: 'w-parts' }, list.map(([p, v]) => h('span', { class: `w-part${p === pid ? ' me' : ''}${v >= w.minShare ? ' ok' : ''}` },
          G.flagEl(p), nameOf(p), h('b', null, `${Math.round(v * 100)}%`)))));
      } else body.push(h('p', { class: 'muted small' }, '아직 참여한 나라가 없어요. 첫 번째로 자원을 내 보세요!'));
    }
    return h('div', { class: `w-card${mine ? ' mine' : ''}` }, head, body);
  }

  function citySection(pid, n) {
    return [h('section', { class: 'card' }, h('h4', null, icon('wonder'), '세계 불가사의'),
      h('p', { class: 'muted small' }, '세계에 하나뿐인 특별한 건축물이에요. 단독 불가사의는 조건을 갖춘 나라가 공사를 시작하고 먼저 완공한 나라가 가져가요. 공동 프로젝트는 여러 나라가 자원을 모아 함께 짓고, 참여한 나라들이 혜택을 나눠 받아요.'),
      h('div', { class: 'w-grid' }, W.WONDERS.map((w) => card(w, pid, n))))];
  }

  function infoSection(pid) {
    const owned = W.ownedBy(pid, G.S.wonders);
    const sec = h('section', { class: 'card' }, h('h4', null, icon('wonder'), `우리 나라의 불가사의 ${owned.length}개`));
    if (!owned.length) sec.append(h('p', { class: 'muted small' }, '아직 없어요. 도시 발전 탭에서 불가사의를 짓거나 공동 프로젝트에 참여해 보세요.'));
    for (const w of owned) sec.append(h('div', { class: 'tr-row' }, icon('wonder', 'w-ic sm'), h('div', { class: 'tr-text' }, h('b', null, w.name), h('small', null, w.fxText))));
    return [sec];
  }

  function diplomacySection(pid) {
    const joints = W.WONDERS.filter((w) => w.kind === 'joint');
    const sec = h('section', { class: 'card' }, h('h4', null, icon('wonder'), '공동 프로젝트'),
      h('p', { class: 'muted small' }, '다른 나라와 자원을 모아 함께 짓는 프로젝트예요. 자원을 내는 곳은 도시 발전 탭이에요.'));
    for (const w of joints) {
      const e = entryOf(w.id);
      const sh = W.shares(w, e);
      const partners = Object.keys(sh).filter((p) => p !== pid);
      const status = e.status === 'built' ? '완공' : `진행 ${Math.round(W.progressOf(w, W.gathered(w, e, pid)) * 100)}%`;
      sec.append(h('div', { class: 'tr-row' }, icon('wonder', 'w-ic sm'),
        h('div', { class: 'tr-text' }, h('b', null, w.name),
          h('small', null, `${status} · 우리 기여 ${Math.round((sh[pid] || 0) * 100)}% · 함께하는 나라 ${partners.length ? partners.map(nameOf).join(', ') : '없음'}`)),
        e.status === 'built' ? null : h('button', { class: 'ghost small', type: 'button', onclick: () => G.openTab('city') }, '참여하기')));
    }
    return [sec];
  }

  // 지도 이름표에 붙일 불가사의 이름: { 땅 번호: ['거대한 피라미드', ...] }
  function labelsByCountry() {
    const out = {};
    for (const w of W.WONDERS) {
      const e = G.S.wonders && G.S.wonders[w.id];
      if (!e || e.status !== 'built') continue;
      const holder = w.kind === 'solo' ? e.owner : [e.host, ...(e.beneficiaries || [])].find((p) => p && G.nation(p));
      const n = holder && G.nation(holder);
      if (n) (out[n.country] = out[n.country] || []).push(w.name);
    }
    return out;
  }

  return { citySection, infoSection, diplomacySection, labelsByCountry };
}
