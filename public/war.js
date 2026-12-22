// 전쟁 관리 화면: 나라 관리 창의 '전쟁' 탭, 전쟁 선포 확인 창, 평화 협정 제안 창, 전투 결과 알림
// 규칙은 shared/war.js 를 서버와 똑같이 써요. 실제로 바뀌는 것은 모두 서버가 다시 검사해요.
import * as R from '/shared/rules.js';
import * as WR from '/shared/war.js';
import { $, h, icon, fmt, signed, costChips, confirmBox, josa } from './ui.js';

const pad = (n) => String(n).padStart(2, '0');
const dateTime = (at) => { const d = new Date(at); return `${d.getMonth() + 1}월 ${d.getDate()}일 ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
// 오늘이면 시:분만, 아니면 월/일 시:분
const shortTime = (at) => { const d = new Date(at), n = new Date(); return d.toDateString() === n.toDateString() ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
function span(ms) {
  const m = Math.max(0, Math.floor(ms / 60000));
  if (m < 60) return `${m}분`;
  const hr = Math.floor(m / 60);
  if (hr < 48) return `${hr}시간 ${m % 60}분`;
  return `${Math.floor(hr / 24)}일 ${hr % 24}시간`;
}
// 전투 턴 길이 글자: '2분' 또는 (시험용으로 짧으면) '6초'
export const turnText = (ms = 120000) => (ms >= 60000 ? `${Math.round(ms / 60000)}분` : `${Math.round(ms / 1000)}초`);
export const leftText = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return s >= 60 ? `${Math.floor(s / 60)}분 ${pad(s % 60)}초` : `${s}초`; };
const RES_KO = { gold: '금화', food: '식량', wood: '목재', ore: '광물' };

export function createWarView(G) {
  const wars = () => (G.S.war && G.S.war.wars) || [];
  const name = (pid) => (G.nation(pid) ? G.nation(pid).name : '사라진 나라');
  const landName = (cid) => (G.C[cid] ? G.C[cid].name : '?');
  const X = () => ({
    wars: wars(), mil: (G.S.war && G.S.war.mil) || {}, origins: (G.S.war && G.S.war.origins) || {}, now: G.serverNow(), allied: G.allied,
    contOf: (cid) => G.C[cid].c, landName, landsOf: (pid) => (G.nation(pid) ? G.landsOf(pid) : []), nationOf: G.nation,
    nameOf: (pid) => (G.nation(pid) ? G.nation(pid).name : null), ownerOf: G.ownerOf,
  });
  const info = (pid) => ({ pid, n: G.nation(pid), s: G.stats(pid), lands: G.landsOf(pid) });
  const sideName = (w, side) => name(w[side]);
  const showLog = new Set(); // 기록을 모두 펼친 전쟁

  // 전쟁 상태 글자
  function statusChip(w) {
    if (w.status === 'ceasefire') return h('span', { class: 'war-status cease' }, icon('peace'), `휴전 중 · ${w.ceaseTurns}턴 남음`);
    if (w.status === 'ended') return h('span', { class: 'war-status ended' }, '끝남');
    return h('span', { class: 'war-status hot' }, icon('war'), '교전 중');
  }
  // 다음 전투까지 (app.js 가 1초마다 data-countdown 글자를 고쳐요)
  const nextBattle = () => { const at = (G.S.war && G.S.war.nextTurnAt) || 0; return h('span', { class: 'war-next', 'data-countdown': String(at) }, leftText(at - G.serverNow())); };

  // ================= 전쟁 탭 =================
  function renderTab(pid, n, s, ruling, rerender) {
    const out = [];
    const m = G.milOf(pid);
    const mine = WR.live(wars()).filter((w) => WR.sideOf(w, pid));
    const now = G.serverNow();
    // ---- 현황 ----
    const sum = h('section', { class: 'card' }, h('h4', null, icon('war'), mine.length ? `전쟁 ${mine.length}개 진행 중` : '지금은 평화로워요'));
    if (!mine.length) sum.append(h('p', { class: 'muted' }, `평화를 지킨 지 ${span(now - (m.peaceSince || now))} · 다른 나라를 고르면 전쟁을 선포할 수 있어요. 전쟁 중인 나라는 일꾼이 늘지 않고, 끝나면 후유증이 남아요.`));
    const power = WR.fightPower(s, m);
    sum.append(h('div', { class: 'stat-grid five' },
      stat('sword', '전투력', fmt(power), `군사력 ${fmt(s.military)}`),
      stat('morale', '사기', `${Math.round(m.morale ?? 100)}`, `최대 ${WR.moraleMax(m)}`),
      stat('depot', '보급', `${Math.round(m.supply ?? 100)}`, '/ 100'),
      stat('bolt', '전쟁 피로도', `${Math.round(m.fatigue || 0)}`, m.fatigue ? `생산 −${(m.fatigue * 0.4).toFixed(1)}%` : '없음'),
      stat('cross', '국가 불안정', `${Math.round(m.instab || 0)}`, m.instab ? `생산 −${Math.round(m.instab)}%` : '없음')),
      h('p', { class: 'small muted' }, `전쟁 기록: 승전 ${m.wins || 0} · 패전 ${m.losses || 0} · 방어 성공 ${m.defended || 0} · 전쟁 공로(외교력) ${signed(m.merit || 0)}`),
      h('button', { class: 'ghost small', type: 'button', onclick: () => G.openTab('military') }, icon('shield'), '군사 및 방어에서 군사력 키우기'));
    if ((m.protectUntil || 0) > now) sum.append(h('div', { class: 'alert' }, icon('shield'), `전쟁에서 회복하는 중이라 ${Math.ceil((m.protectUntil - now) / 60000)}분 동안 다른 나라가 공격할 수 없어요.`));
    if ((m.cooldownUntil || 0) > now) sum.append(h('div', { class: 'alert' }, icon('peace'), `전쟁이 끝난 지 얼마 안 돼서 ${Math.ceil((m.cooldownUntil - now) / 60000)}분 뒤에 새 전쟁을 선포할 수 있어요.`));
    out.push(sum);

    for (const w of mine) out.push(warCard(w, pid, ruling, rerender));
    if (ruling) out.push(declareSection(pid));
    else out.push(h('section', { class: 'card' }, h('h4', null, icon('war'), '전쟁 선포'), h('p', { class: 'muted' }, '전쟁 선포와 평화 협정은 군주가 해요. 주민은 건물·연구로 군사력을 키우고 전쟁 상황을 볼 수 있어요.')));
    const others = WR.live(wars()).filter((w) => !WR.sideOf(w, pid));
    if (others.length) out.push(worldWars(others));
    const past = wars().filter((w) => w.status === 'ended' && (w.sides.att.includes(pid) || w.sides.def.includes(pid) || w.att === pid || w.def === pid)).reverse();
    if (past.length) out.push(pastWars(past.slice(0, 6), pid));
    return out;
  }
  const stat = (ic, label, value, sub) => h('div', { class: 'stat' }, icon(ic), h('span', null, label), h('b', null, value), h('small', null, sub));

  // ---- 전쟁 하나 ----
  function warCard(w, me, ruling, rerender) {
    const my = WR.sideOf(w, me);
    const lead = w.att === me || w.def === me;
    const x = X();
    const card = h('section', { class: `card war-card ${w.status}` });
    // 기본 정보
    card.append(h('div', { class: 'war-head' },
      h('div', null, h('div', { class: 'war-name' }, w.name),
        h('div', { class: 'muted small' }, `명분: ${WR.CB[w.cb].name} · 시작 ${dateTime(w.startedAt)} · ${span(G.serverNow() - w.startedAt)}째 · 전투 ${w.turn} / ${WR.WAR.maxTurns}`)),
      h('div', { class: 'war-head-r' }, statusChip(w), w.status === 'active' ? h('small', { class: 'muted' }, '다음 전투 ', nextBattle()) : null)));
    card.append(h('div', { class: 'war-turns' }, h('i', { style: `width:${Math.min(100, (w.turn / WR.WAR.maxTurns) * 100).toFixed(1)}%` }),
      h('span', null, `${WR.WAR.maxTurns}번 싸우면 자동 휴전`)));

    // 군사 정보: 공격 측 / 방어 측
    const col = (side) => {
      const leader = w[side];
      const sideList = w.sides[side].filter((p) => G.nation(p));
      const ls = G.nation(leader) ? G.stats(leader) : null;
      const lm = G.milOf(leader);
      const pw = sideList.reduce((a, p) => a + WR.fightPower(G.stats(p), G.milOf(p), p !== leader), 0);
      const up = ls ? WR.warUpkeep(ls, G.nation(leader)) : { gold: 0, food: 0 };
      const cost = w.costs[leader] || { gold: 0, food: 0 };
      return h('div', { class: `side-col ${side}${side === my ? ' ours' : ''}` },
        h('div', { class: 'side-tag' }, side === 'att' ? '공격 국가' : '방어 국가', side === my ? h('span', { class: 'you' }, '우리 편') : null),
        h('div', { class: 'side-head' }, G.flagEl(leader), h('b', null, name(leader))),
        sideList.length > 1 ? h('div', { class: 'small muted' }, `참전: ${sideList.filter((p) => p !== leader).map(name).join(', ')}`) : null,
        h('div', { class: 'kv' }, h('span', null, '군사력'), h('b', null, ls ? fmt(ls.military) : '-')),
        h('div', { class: 'kv' }, h('span', null, '전투력 (참전국 포함)'), h('b', null, fmt(pw))),
        h('div', { class: 'kv' }, h('span', null, '군사 기술'), h('b', null, G.nation(leader) ? `${WR.milTech(G.nation(leader))} / 4` : '-')),
        h('div', { class: 'kv' }, h('span', null, '방어력'), h('b', null, ls ? fmt(ls.defense) : '-')),
        h('div', { class: 'kv' }, h('span', null, '사기 · 보급'), h('b', null, `${Math.round(lm.morale ?? 100)} · ${Math.round(lm.supply ?? 100)}`)),
        h('div', { class: 'kv' }, h('span', null, '이긴 전투'), h('b', null, `${w.score[side]}번`)),
        h('div', { class: 'kv' }, h('span', null, '전쟁 유지비 (턴마다)'), h('b', null, `금화 ${up.gold} · 식량 ${up.food}`)),
        h('div', { class: 'kv' }, h('span', null, '지금까지 쓴 비용'), h('b', null, `금화 ${fmt(cost.gold)} · 식량 ${fmt(cost.food)}`)));
    };
    card.append(h('h5', null, '군사 정보'), h('div', { class: 'vs-grid' }, col('att'), h('div', { class: 'vs' }, 'VS'), col('def')));

    // 점령 정보
    const occ = h('div', { class: 'occ-box' });
    if (w.front) {
      const by = w.front.by;
      occ.append(h('div', { class: 'front' },
        h('div', { class: 'row-between' }, h('span', null, icon('target'), ` 싸움터: ${landName(w.front.cid)} (${name(G.ownerOf(w.front.cid))}의 땅)`),
          h('b', { class: by === my ? 'pos' : 'neg' }, `${name(w[by])} 점령 ${w.front.p}%`)),
        h('span', { class: `bar front-bar ${by === my ? 'good' : 'bad'}` }, h('i', { style: `width:${w.front.p}%` }))));
    } else if (w.status === 'active') {
      const t = WR.pickTarget(w, 'att', x);
      occ.append(h('p', { class: 'small muted' }, t !== null ? `다음 전투는 ${landName(t)}에서 벌어져요 (진행도 0%).` : '싸울 땅이 남지 않았어요.'));
    }
    const held = WR.heldLands(w);
    if (held.length) {
      occ.append(h('div', { class: 'small muted' }, '임시 점령된 땅 (평화 협정을 맺어야 주인이 바뀌어요)'),
        h('div', { class: 'occ-list' }, held.map((cid) => {
          const o = w.occ[cid];
          const cap = G.nation(G.ownerOf(cid)) && G.nation(G.ownerOf(cid)).country === cid;
          return h('span', { class: `occ-chip ${o.by === my ? 'good' : 'bad'}` }, icon('flag'), `${landName(cid)}${cap ? '(수도)' : ''}`, h('small', null, ` ${name(G.ownerOf(cid))} 땅 → ${name(w[o.by])} 점령`));
        })));
    } else occ.append(h('p', { class: 'small muted' }, '아직 임시 점령된 땅이 없어요.'));
    // 공격 목표
    if (lead && ruling && w.status === 'active') {
      const list = WR.targets(w, my, x);
      const cur = WR.pickTarget(w, my, x);
      if (list.length) {
        occ.append(h('div', { class: 'aim' }, h('small', { class: 'muted' }, '우리가 이기면 노릴 땅: '),
          ...list.map((cid) => {
            const b = h('button', { class: `chip-btn${cid === cur ? ' on' : ''}`, type: 'button', 'aria-pressed': String(cid === cur) }, landName(cid), G.nation(w[WR.other(my)]) && G.nation(w[WR.other(my)]).country === cid ? ' (수도)' : '');
            b.addEventListener('click', () => G.act('warAim', { war: w.id, country: cid }));
            return b;
          })));
      }
    }
    card.append(h('h5', null, '점령 정보'), occ);

    // 최근 전투
    const b = w.battles[w.battles.length - 1];
    if (b) card.append(h('h5', null, `최근 전투 · 제${b.turn}차`), battleBox(w, b, my));

    // 외교 정보: 참전 국가, 동맹국 참전 요청, 평화 협정, 휴전
    const dip = h('div', { class: 'dip' });
    if (w.status === 'ceasefire' && w.mediation) {
      dip.append(h('div', { class: 'alert' }, icon('peace'), h('span', null, `휴전 중이에요. ${Math.round((w.ceaseTurns * ((G.S.war && G.S.war.turnMs) || 120000)) / 60000)}분 안에 협정을 맺지 않으면 중재안대로 끝나요: `, h('b', null, WR.treatyText(w, w.mediation.kind, w.mediation.terms, x)))));
    }
    if (lead && ruling) {
      const allies = G.alliesOf(me).map((a) => a.pid).filter((p) => G.nation(p) && !WR.sideOf(w, p));
      const sent = new Set(G.S.requests.outgoing.filter((r) => r.type === 'call' && r.war === w.id).map((r) => r.to));
      if (allies.length) {
        dip.append(h('div', { class: 'small muted' }, '동맹국에 참전 요청하기 (참전하면 전투력의 70%로 함께 싸워요)'));
        for (const a of allies) {
          const ru = G.player(a);
          const enemyAlly = G.allied(a, w[WR.other(my)]);
          dip.append(h('div', { class: 'tr-row' }, G.flagEl(a), h('div', { class: 'tr-text' }, h('b', null, name(a)), h('small', null, `전투력 ${fmt(WR.fightPower(G.stats(a), G.milOf(a), true))} (참전 시)`)),
            enemyAlly ? h('small', { class: 'reason' }, '상대 나라와도 동맹이에요')
              : sent.has(a) ? h('span', { class: 'pending' }, '요청 보냄')
                : !ru || !ru.online ? h('small', { class: 'muted' }, '군주가 접속 중일 때')
                  : G.actBtn('참전 요청', 'warCall', { war: w.id, pid: a }, { cls: 'primary small', done: () => G.toast(`${name(a)}에 참전을 요청했어요`) })));
        }
      } else dip.append(h('p', { class: 'small muted' }, '참전을 요청할 동맹국이 없어요. 외교 관리에서 동맹을 맺을 수 있어요.'));
    }
    // 협정
    const mineOffer = w.offers.find((o) => o.from === my);
    const theirs = w.offers.filter((o) => o.from !== my);
    for (const o of theirs) {
      dip.append(h('div', { class: 'offer in' },
        h('div', null, icon('peace'), h('b', null, ` ${name(w[o.from])}의 제안 · ${WR.TREATY[o.kind].name}`), h('small', { class: 'muted' }, ` ${Math.max(0, Math.ceil((o.expiresAt - G.serverNow()) / 60000))}분 남음`)),
        h('p', null, WR.treatyText(w, o.kind, o.terms, x)),
        lead && ruling ? h('div', { class: 'row-end' },
          G.actBtn('거절', 'peaceAnswer', { war: w.id, offer: o.id, accept: false }, { cls: 'ghost small' }),
          acceptBtn(w, o)) : h('small', { class: 'muted' }, '앞장선 나라의 군주가 답해요')));
    }
    if (mineOffer) dip.append(h('div', { class: 'offer out' }, icon('peace'), h('b', null, ` 우리가 보낸 제안 · ${WR.TREATY[mineOffer.kind].name}`), h('small', { class: 'pending' }, ' 상대의 답을 기다리는 중'),
      h('p', null, WR.treatyText(w, mineOffer.kind, mineOffer.terms, x))));
    if (lead && ruling && w.status !== 'ended') {
      dip.append(h('div', { class: 'row-end' }, h('button', { class: 'primary small', type: 'button', onclick: () => openPeace(w.id) }, icon('peace'), mineOffer ? '다른 협정 제안하기' : '평화 협정 제안하기')));
    }
    if (!lead && my) {
      dip.append(h('p', { class: 'small muted' }, `동맹국으로 참전했어요. 협정은 ${name(w[my])} 군주가 맺어요.`),
        ruling ? G.actBtn('전쟁에서 빠지기', 'warLeave', { war: w.id }, { cls: 'ghost small danger', confirm: { title: '전쟁에서 빠지기', text: '전쟁에서 빠지면 국가 불안정이 조금 생겨요. 빠질까요?', ok: '빠지기', danger: true } }) : null);
    }
    card.append(h('h5', null, '외교 정보'), dip);

    // 전쟁 활동 기록
    const all = w.log.slice().reverse();
    const open = showLog.has(w.id);
    const list = h('ol', { class: 'war-log' }, (open ? all : all.slice(0, 6)).map((l) => h('li', { class: `wl-${l.type}` }, h('time', null, shortTime(l.at)), h('span', null, l.text))));
    card.append(h('h5', null, '전쟁 활동 기록'), list);
    if (all.length > 6) card.append(h('button', { class: 'ghost small', type: 'button', onclick: () => { open ? showLog.delete(w.id) : showLog.add(w.id); rerender(); } }, open ? '접기' : `기록 ${all.length - 6}개 더 보기`));
    return card;
  }

  // 수락 버튼: 땅이나 자원이 넘어가는 협정은 한 번 더 물어봐요
  function acceptBtn(w, o) {
    const text = WR.treatyText(w, o.kind, o.terms, X());
    return G.actBtn('수락하고 전쟁 끝내기', 'peaceAnswer', { war: w.id, offer: o.id, accept: true }, { cls: 'primary small', icon: 'peace',
      confirm: { title: `${WR.TREATY[o.kind].name} 수락`, text: `${text} 이대로 전쟁을 끝낼까요?`, ok: '수락하기' },
      done: () => G.toast('평화 협정을 맺었어요. 전쟁이 끝났어요.', 'good') });
  }

  // 전투 결과 한 칸 (전쟁 탭과 알림 카드가 함께 써요)
  function battleBox(w, b, my) {
    const holder = WR.other(b.assault);
    const won = b.win === my;
    const prog = b.occupied != null ? `${landName(b.occupied)} 임시 점령!` : b.liberated != null ? `${landName(b.liberated)} 되찾음` : b.front ? `${landName(b.front.cid)} ${name(w[b.front.by])} 점령 ${b.front.p}%` : '진행도 없음';
    return h('div', { class: `battle-box ${my ? (won ? 'won' : 'lost') : ''}` },
      h('div', { class: 'bb-top' }, h('b', null, my ? (won ? '승리!' : '패배') : `${name(w[b.win])} 승리`), h('small', { class: 'muted' }, `${landName(b.cid)}에서 · ${dateTime(b.at)}`)),
      h('div', { class: 'bb-score' },
        h('div', null, h('small', null, `공격 · ${name(w[b.assault])}`), h('b', null, fmt(b.a)), h('small', { class: 'muted' }, `전투력 ${fmt(b.aPow)}${b.far < 1 ? ` (원정 ×${b.far})` : ''}`)),
        h('span', { class: 'bb-vs' }, ':'),
        h('div', null, h('small', null, `수비 · ${name(w[holder])}`), h('b', null, fmt(b.d)), h('small', { class: 'muted' }, `전투력 ${fmt(b.dPow - (b.guard || 0))} + 수비 ${fmt(b.guard || 0)}`))),
      h('div', { class: 'small' }, `점령 진행도: ${prog} · 전쟁 진행: 전투 ${b.turn} / ${WR.WAR.maxTurns}`),
      b.loot && Object.keys(b.loot).length ? h('div', { class: 'small muted' }, `약탈: ${Object.entries(b.loot).map(([k, v]) => `${RES_KO[k]} ${v}`).join(' · ')}`) : null);
  }

  // ---- 전쟁 선포할 나라 고르기 ----
  function declareSection(pid) {
    const sec = h('section', { class: 'card' }, h('h4', null, icon('war'), '전쟁 선포'),
      h('p', { class: 'muted' }, `전쟁을 선포하면 ${turnText(G.S.war && G.S.war.turnMs)}마다 전투가 벌어져요. 선포하면 외교력이 ${-WR.WAR.aggressorMerit} 줄고(침략 악명), 두 나라의 무역 협정이 끊겨요. ${R.STAGES[WR.WAR.minStage].name}부터 전쟁할 수 있고, 마을은 공격받지 않아요.`));
    const others = Object.keys(G.S.nations).filter((p) => p !== pid);
    if (!others.length) sec.append(h('p', { class: 'muted' }, '아직 다른 나라가 없어요.'));
    others.sort((a, b) => G.stats(b).score - G.stats(a).score);
    for (const o of others) {
      const n = G.nation(o), s = G.stats(o);
      const chk = WR.declareCheck(info(pid), info(o), 'plunder', X());
      const rel = relation(pid, o);
      sec.append(h('div', { class: 'tr-row' }, G.flagEl(o),
        h('div', { class: 'tr-text' }, h('b', null, n.name, rel.tag ? h('span', { class: `rel-tag ${rel.cls}` }, rel.tag) : null),
          h('small', null, `${R.STAGES[n.stage].name} · 땅 ${G.landsOf(o).length}개 · 군사력 ${fmt(s.military)} · 경제력 ${fmt(s.econ)}`)),
        WR.enemies(wars(), pid, o) ? h('span', { class: 'pending' }, '전쟁 중')
          : chk.locked ? h('small', { class: 'reason' }, chk.reason)
            : h('button', { class: 'ghost small danger', type: 'button', onclick: () => openDeclare(o) }, icon('war'), '선포 준비')));
    }
    return sec;
  }
  function relation(a, b) {
    if (WR.enemies(wars(), a, b)) return { tag: '전쟁 중', cls: 'bad', text: '전쟁 중' };
    if (G.allied(a, b)) return { tag: '동맹', cls: 'good', text: '동맹국' };
    const parts = [];
    if (G.nation(a).routes.includes(b)) parts.push('무역 협정 중');
    const lastAt = (G.milOf(a).lastAttacked || {})[b];
    if (lastAt && G.serverNow() - lastAt < WR.WAR.revengeMs) parts.push('우리를 공격했던 나라');
    if (WR.sameSide(wars(), a, b)) parts.push('함께 싸우는 중');
    return { tag: parts[0] === '무역 협정 중' ? '무역' : '', cls: '', text: parts.length ? parts.join(' · ') : '특별한 관계 없음' };
  }

  // ---- 다른 나라들의 전쟁 / 지난 전쟁 ----
  function worldWars(list) {
    return h('section', { class: 'card' }, h('h4', null, icon('scroll'), '세계의 전쟁'),
      list.map((w) => h('div', { class: 'tr-row' }, G.flagEl(w.att), h('span', { class: 'vs-mini' }, 'VS'), G.flagEl(w.def),
        h('div', { class: 'tr-text' }, h('b', null, w.name), h('small', null, `전투 ${w.turn}번 · ${w.score.att}:${w.score.def}${WR.heldLands(w).length ? ` · 임시 점령 ${WR.heldLands(w).length}곳` : ''}${w.front ? ` · ${landName(w.front.cid)} ${w.front.p}%` : ''}`)),
        statusChip(w))));
  }
  function pastWars(list, pid) {
    return h('section', { class: 'card' }, h('h4', null, icon('peace'), '지난 전쟁'),
      list.map((w) => {
        const side = WR.sideOf(w, pid) || (w.att === pid ? 'att' : 'def');
        const res = !w.result ? '' : w.result.winner === null ? '비김' : w.result.winner === side ? '승리' : '패배';
        const af = w.aftermath && w.aftermath[pid];
        return h('div', { class: 'tr-row' },
          h('span', { class: `land-tag ${res === '승리' ? 'cap' : ''}` }, res || '끝'),
          h('div', { class: 'tr-text' }, h('b', null, w.name), h('small', null, `${dateTime(w.endedAt)} · ${w.result ? w.result.text : ''}${af ? ` · 후유증: 불안정 +${af.instab}${af.workers ? `, 일꾼 −${af.workers}` : ''}` : ''}`)));
      }));
  }

  // ================= 전쟁 선포 확인 창 =================
  const modal = $('warModal'), mTitle = $('warTitle'), mBody = $('warBody'), mOk = $('warOk');
  let onOk = null;
  $('warCancel').addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });
  mOk.addEventListener('click', () => { if (onOk) onOk(); });
  function closeModal() { modal.hidden = true; onOk = null; }
  function openModal(title, okText, danger) {
    mTitle.textContent = title;
    mOk.textContent = okText;
    mOk.classList.toggle('danger-fill', !!danger);
    mBody.textContent = '';
    modal.hidden = false;
  }

  function openDeclare(target) {
    const me = G.myNationPid();
    if (!me || !G.isRuler() || !G.nation(target)) return;
    let cb = null;
    openModal('전쟁 선포', '전쟁 선포하기', true);
    const draw = () => {
      mBody.textContent = '';
      const n = G.nation(target), s = G.stats(target), my = G.stats(me);
      const rel = relation(me, target);
      const x = X();
      // 첫 전투 미리보기: 상대 땅 가운데 첫 목표에서
      const fake = { att: me, def: target, cb: cb || 'plunder', sides: { att: [me], def: [target] }, occ: {}, aim: {}, front: null };
      const t = WR.pickTarget(fake, 'att', x);
      const cont = t !== null ? G.C[t].c : n && G.C[n.country].c;
      const near = G.landsOf(me).some((c) => G.C[c].c === cont);
      const port = G.C[G.nation(me).country].coastal && R.levelOf(G.nation(me), 'port') > 0;
      const far = near ? 1 : port ? WR.OVERSEAS_PORT : WR.OVERSEAS;
      const isCap = t === n.country;
      const guard = t !== null ? WR.guardOf(s, cont, isCap) : 0;
      const aPow = Math.round(WR.fightPower(my, G.milOf(me)) * far);
      const dPow = WR.fightPower(s, G.milOf(target)) + guard;
      const chance = WR.winChance(aPow, dPow);
      mBody.append(
        h('div', { class: 'dw-target' }, G.flagEl(target, 'flag-mini big'), h('div', null, h('div', { class: 'dw-name' }, n.name),
          h('div', { class: 'muted small' }, `${G.K[G.C[n.country].c].name} · ${R.STAGES[n.stage].name} · 군주 ${G.player(target) ? G.player(target).nickname : '?'}`))),
        h('div', { class: 'info-grid' },
          kv('공격 대상 국가', n.name), kv('상대 영토 수', `땅 ${G.landsOf(target).length}개`),
          kv('상대 군사력', fmt(s.military)), kv('상대 방어력', fmt(s.defense)),
          kv('상대 경제력', `${fmt(s.econ)} /분`), kv('외교 관계', rel.text),
          kv('상대 동맹국', `${G.alliesOf(target).length}개 (참전할 수 있어요)`), kv('우리 군사력', fmt(my.military))),
        h('div', { class: `dw-odds ${chance >= 0.6 ? 'good' : chance < 0.4 ? 'bad' : ''}` },
          h('div', null, h('small', null, '우리 전투력'), h('b', null, fmt(aPow)), far < 1 ? h('small', { class: 'muted' }, `다른 대륙 원정 ×${far}`) : null),
          h('div', { class: 'dw-chance' }, h('b', null, `${Math.round(chance * 100)}%`), h('small', null, '첫 전투 승리 확률 (어림)')),
          h('div', null, h('small', null, t !== null ? `상대 (${landName(t)}${isCap ? ' 수도' : ''} 수비)` : '상대 (땅이 모두 다른 전쟁 중)'), h('b', null, fmt(dPow)), h('small', { class: 'muted' }, `지형 ${WR.terrainOf(cont).name}`))),
        h('div', { class: 'label' }, '전쟁 명분'));
      const list = h('div', { class: 'cb-list', role: 'radiogroup', 'aria-label': '전쟁 명분' });
      for (const c of WR.CASUS) {
        const chk = WR.declareCheck(info(me), info(target), c.id, x);
        const why = chk.cbFail ? chk.reason : '';
        const b = h('button', { class: `cb-opt${cb === c.id ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(cb === c.id), disabled: !!why },
          h('div', { class: 'cb-top' }, h('b', null, c.name), costChips(WR.declareCost(G.nation(me), c.id), G.nation(me).res)),
          h('small', null, c.desc), h('small', { class: 'cb-eff' }, c.effect), why ? h('small', { class: 'reason' }, why) : null);
        b.addEventListener('click', () => { cb = c.id; draw(); });
        list.append(b);
      }
      mBody.append(list);
      const chk = cb ? WR.declareCheck(info(me), info(target), cb, x) : null;
      if (chk) {
        mBody.append(h('div', { class: 'row-between dw-cost' }, h('span', null, '전쟁 선포 비용'), costChips(chk.cost, G.nation(me).res)));
        if (!chk.ok) mBody.append(h('p', { class: 'reason' }, chk.reason));
      } else mBody.append(h('p', { class: 'small muted' }, '명분을 고르면 비용이 보여요.'));
      mBody.append(h('p', { class: 'small muted' }, `선포하면 외교력 ${WR.WAR.aggressorMerit}, 무역 협정이 끊기고, 전쟁 중에는 일꾼이 늘지 않아요. 전투는 ${turnText(G.S.war && G.S.war.turnMs)}마다 벌어지고, 30번 싸우면 자동으로 휴전해요.`));
      mOk.disabled = !(chk && chk.ok);
    };
    onOk = async () => {
      if (!cb) return;
      const n = G.nation(target);
      if (!(await confirmBox({ title: '정말 전쟁을 선포할까요?', text: `${josa(n.name, '에', '에')} ${WR.CB[cb].name} 명분으로 전쟁을 선포해요. 선포하면 되돌릴 수 없고, 평화 협정을 맺어야 끝나요.`, ok: '선포하기', danger: true }))) return;
      mOk.disabled = true;
      const res = await G.act('declareWar', { pid: target, cb });
      mOk.disabled = false;
      if (res) { closeModal(); G.toast(`${josa(n.name, '에', '에')} 전쟁을 선포했어요!`, 'war'); G.openTab('war'); }
    };
    draw();
  }
  const kv = (k, v) => h('div', { class: 'kv' }, h('span', null, k), h('b', null, v));

  // ================= 평화 협정 제안 창 =================
  function openPeace(warId) {
    const me = G.myNationPid();
    const w0 = wars().find((x) => x.id === warId);
    if (!w0 || !me) return;
    const my = w0.att === me ? 'att' : 'def';
    const they = WR.other(my);
    const st = { kind: 'white', lands: null, payer: they, amount: 300, food: 0, wood: 0, ore: 0, by: my, to: my };
    openModal('평화 협정 제안', '협정 제안하기', false);
    const amounts = [100, 300, 500, 1000, 2000, 5000];
    const resAmounts = [0, 100, 300, 500, 1000];
    const seg = (label, options, cur, set) => h('div', { class: 'pf-row' }, h('span', { class: 'label' }, label),
      h('div', { class: 'seg wrap', role: 'radiogroup', 'aria-label': label }, options.map(([v, t]) => {
        const b = h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === cur) }, t);
        b.addEventListener('click', () => { set(v); draw(); });
        return b;
      })));
    const termsOf = () => {
      switch (st.kind) {
        case 'cede': return { lands: st.lands || WR.heldLands(w()) };
        case 'gold': return { payer: st.payer, amount: st.amount };
        case 'res': return { payer: st.payer, food: st.food, wood: st.wood, ore: st.ore };
        case 'indep': return { to: st.to };
        case 'surrender': return { by: st.by };
        default: return {};
      }
    };
    const w = () => wars().find((x) => x.id === warId) || w0;
    const draw = () => {
      mBody.textContent = '';
      const cur = w();
      mBody.append(h('p', { class: 'muted small' }, `${cur.name} · 상대 군주(${name(cur[they])})가 수락하면 전쟁이 끝나고 내용이 바로 적용돼요. 제안은 ${Math.round(WR.WAR.offerMs / 60000)}분 동안 유효해요.`));
      const kinds = h('div', { class: 'cb-list', role: 'radiogroup', 'aria-label': '협정 종류' });
      for (const t of WR.TREATIES) {
        const b = h('button', { class: `cb-opt${st.kind === t.id ? ' on' : ''}`, type: 'button', role: 'radio', 'aria-checked': String(st.kind === t.id) }, h('b', null, t.name), h('small', null, t.desc));
        b.addEventListener('click', () => { st.kind = t.id; draw(); });
        kinds.append(b);
      }
      mBody.append(kinds);
      const box = h('div', { class: 'pf-box' });
      const who = [[they, `${name(cur[they])}이(가) 내요`], [my, '우리가 내요']];
      if (st.kind === 'cede') {
        const held = WR.heldLands(cur);
        if (!held.length) box.append(h('p', { class: 'reason' }, '임시 점령된 땅이 없어요. 먼저 전투에서 이겨 땅을 점령해야 해요.'));
        const sel = new Set(st.lands || held);
        for (const cid of held) {
          const o = cur.occ[cid];
          const b = h('button', { class: `chip-btn${sel.has(cid) ? ' on' : ''}`, type: 'button', 'aria-pressed': String(sel.has(cid)) }, `${landName(cid)} → ${name(cur[o.by])}`);
          b.addEventListener('click', () => { sel.has(cid) ? sel.delete(cid) : sel.add(cid); st.lands = [...sel]; draw(); });
          box.append(b);
        }
        if (held.length) box.append(h('p', { class: 'small muted' }, '고른 땅은 점령한 나라의 땅이 되고, 고르지 않은 땅은 돌려줘요.'));
      } else if (st.kind === 'gold') {
        box.append(seg('누가 낼까요?', who, st.payer, (v) => { st.payer = v; }), seg('금화', amounts.map((a) => [a, fmt(a)]), st.amount, (v) => { st.amount = v; }));
      } else if (st.kind === 'res') {
        box.append(seg('누가 낼까요?', who, st.payer, (v) => { st.payer = v; }));
        for (const k of ['food', 'wood', 'ore']) box.append(seg(RES_KO[k], resAmounts.map((a) => [a, a ? fmt(a) : '없음']), st[k], (v) => { st[k] = v; }));
      } else if (st.kind === 'indep') {
        box.append(seg('누구의 옛 땅을 돌려줄까요?', [[my, '우리 옛 땅을 돌려받아요'], [they, `${name(cur[they])}의 옛 땅을 돌려줘요`]], st.to, (v) => { st.to = v; }));
      } else if (st.kind === 'surrender') {
        box.append(seg('누가 항복할까요?', [[my, '우리가 항복해요'], [they, `${name(cur[they])}에 항복을 요구해요`]], st.by, (v) => { st.by = v; }));
      }
      mBody.append(box);
      const chk = WR.treatyCheck(cur, st.kind, termsOf(), X());
      if (chk.ok) {
        const win = WR.treatyWinner(cur, st.kind, chk.terms, X());
        mBody.append(h('div', { class: 'pf-preview' }, h('b', null, '협정 내용'), h('p', null, WR.treatyText(cur, st.kind, chk.terms, X())),
          h('small', { class: 'muted' }, win === null ? '비긴 전쟁으로 끝나요 (양쪽 모두 불안정 +10).' : win === my ? '우리가 이긴 전쟁으로 끝나요.' : '우리가 진 전쟁으로 끝나요 (30분 동안 보호받아요).')));
      } else mBody.append(h('p', { class: 'reason' }, chk.reason));
      mOk.disabled = !chk.ok;
    };
    onOk = async () => {
      mOk.disabled = true;
      const res = await G.act('peaceOffer', { war: warId, kind: st.kind, terms: termsOf() });
      mOk.disabled = false;
      if (res) { closeModal(); G.toast('평화 협정을 제안했어요. 상대 군주의 답을 기다려요.', 'good'); }
    };
    draw();
  }

  // ================= 알림 =================
  // 전투 결과 카드: 전투가 끝날 때마다 양쪽 사람들에게 (9초 뒤 사라져요)
  function battlePopup(b) {
    const w = wars().find((x) => x.id === b.war) || { att: b.att, def: b.def, name: b.name };
    const won = b.win === b.side;
    const card = h('div', { class: `req-card battle-card ${won ? 'won' : 'lost'}` },
      h('div', { class: 'req-title' }, icon('war'), `전투 결과 · ${b.name}`, h('small', { class: 'req-time' }, `제${b.turn}차`)),
      battleBox(w, b, b.side),
      b.cost ? h('p', { class: 'small muted' }, `우리가 지금까지 쓴 전쟁 비용: 금화 ${fmt(b.cost.gold)} · 식량 ${fmt(b.cost.food)} · 이긴 전투 ${b.score.att}:${b.score.def}`) : null,
      h('div', { class: 'req-actions' }, h('button', { class: 'ghost small', type: 'button', onclick: () => card.remove() }, '닫기'),
        h('button', { class: 'primary small', type: 'button', onclick: () => { card.remove(); G.openTab('war'); } }, '전쟁 보기')));
    const box = $('requests');
    box.querySelectorAll('.battle-card').forEach((c) => { if (c.dataset.war === String(b.war)) c.remove(); });
    card.dataset.war = String(b.war);
    box.append(card);
    G.play(won ? 'ok' : 'error');
    setTimeout(() => card.remove(), 9000);
  }

  // 평화 협정 제안 카드: 내가 앞장선 전쟁에 상대가 보낸 제안
  const offerCards = new Map();
  const laterOffers = new Set(); // '나중에'를 누른 제안 (전쟁 탭에서는 계속 보여요)
  function syncOffers() {
    const me = G.myNationPid();
    const want = new Map();
    if (me && G.isRuler()) {
      for (const w of WR.live(wars())) {
        const my = w.att === me ? 'att' : w.def === me ? 'def' : null;
        if (!my) continue;
        for (const o of w.offers) if (o.from !== my && o.expiresAt > G.serverNow() && !laterOffers.has(`${w.id}:${o.id}`)) want.set(`${w.id}:${o.id}`, { w, o });
      }
    }
    for (const [k, el] of offerCards) if (!want.has(k)) { el.remove(); offerCards.delete(k); }
    for (const [k, { w, o }] of want) {
      if (offerCards.has(k)) continue;
      const el = h('div', { class: 'req-card offer-card' },
        h('div', { class: 'req-title' }, icon('peace'), `평화 협정 제안 · ${WR.TREATY[o.kind].name}`),
        h('p', null, `${josa(name(w[o.from]), '이', '가')} 제안했어요: ${WR.treatyText(w, o.kind, o.terms, X())}`),
        h('div', { class: 'req-actions' },
          h('button', { class: 'ghost small', type: 'button', onclick: () => { laterOffers.add(k); syncOffers(); } }, '나중에'),
          G.actBtn('거절', 'peaceAnswer', { war: w.id, offer: o.id, accept: false }, { cls: 'ghost small' }),
          h('button', { class: 'ghost small', type: 'button', onclick: () => G.openTab('war') }, '전쟁 보기'),
          acceptBtn(w, o)));
      offerCards.set(k, el);
      $('requests').append(el);
      G.play('msg');
    }
  }

  // 지구본에서 다른 나라 땅을 골랐을 때: 군사 정보와 전쟁 버튼
  function detailSection(pid) {
    const me = G.myNationPid();
    const out = [];
    const s = G.stats(pid);
    out.push(h('div', { class: 'mini-stats mil' }, h('span', null, icon('sword'), `군사력 ${fmt(s.military)}`), h('span', null, icon('shield'), `방어력 ${fmt(s.defense)}`),
      h('span', null, icon('war'), `전투력 ${fmt(WR.fightPower(s, G.milOf(pid)))}`)));
    const ws = WR.warsOf(wars(), pid);
    for (const w of ws) out.push(h('p', { class: 'note war-note' }, icon('war'), ` ${w.name} · ${WR.STATUS_TEXT[w.status]} (${w.score.att}:${w.score.def})`));
    if (me && G.isRuler() && me !== pid) {
      if (WR.enemies(wars(), me, pid)) out.push(h('button', { class: 'ghost danger', type: 'button', onclick: () => G.openTab('war') }, icon('war'), '전쟁 중 · 전쟁 관리 보기'));
      else {
        const chk = WR.declareCheck(info(me), info(pid), 'plunder', X());
        if (chk.locked) out.push(h('p', { class: 'reason' }, `전쟁 선포: ${chk.reason}`));
        else out.push(h('button', { class: 'ghost danger', type: 'button', onclick: () => openDeclare(pid) }, icon('war'), '전쟁 선포 준비'));
      }
    } else if (ws.length) out.push(h('button', { class: 'ghost small', type: 'button', onclick: () => G.openTab('war') }, '전쟁 현황 보기'));
    return out;
  }

  return { renderTab, openDeclare, openPeace, battlePopup, syncOffers, detailSection, isModalOpen: () => !modal.hidden, closeModal };
}
