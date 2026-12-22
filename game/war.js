// 군사·동맹·전쟁 (서버)
// 규칙(숫자)은 shared/war.js 에 있어요. 다른 기능과 따로 움직이는 모듈이고,
// state.json 의 "war" 칸에 저장돼요.
//
// 나라마다 사기·보급·전쟁 피로도·국가 불안정을 가지고, 전투 턴(WAR_MS)마다 바뀌어요.
// 전쟁은 전투 턴마다 한 번씩 싸워요(턴제). 이긴 쪽이 싸움터 땅의 점령 진행도를 올리고,
// 100%가 되면 그 땅은 '임시 점령'이 돼요. 평화 협정을 맺어야 땅 주인이 바뀌어요(최종 점령).
import * as WR from '../shared/war.js';

/**
 * api: {
 *   world, turnMs, josa,
 *   nations() -> [{ pid, n, s, name }]       (지금 있는 나라 모두)
 *   nationOf(pid) -> 나라 살림 | null, nameOf(pid), statsOf(pid), landsOf(pid) -> [수도, ...영지], ownerOf(cid) -> pid | null
 *   hasPort(pid): 바닷가 수도에 항구가 있는지
 *   record(type, text, pids, kind): 연대기 + 모두에게 알림, chron(type, text, pids): 연대기에만
 *   notifyNation(pid, text, kind), emitNation(pid, ev, data)
 *   transferLand(cid, toPid): 땅 주인 바꾸기 (마지막 땅이면 그 나라는 멸망)
 *   cutTrade(a, b): 두 나라의 무역로 끊기, loseWorkers(pid, 수)
 * }
 */
export function createWar(api) {
  let state = blank();
  function blank() { return { mil: {}, alliances: [], wars: [], origins: {}, seq: 0, nextTurnAt: Date.now() + api.turnMs }; }
  const J = api.josa;
  const C = api.world.countries;
  const contOf = (cid) => C[cid].c;
  const landName = (cid) => (C[cid] ? C[cid].name : '?');
  const nm = (pid) => api.nameOf(pid) || '사라진 나라';

  // 나라의 군사 상태 (없으면 새로 만들어요. 평화 기록은 나라를 세운 때부터)
  const milOf = (pid) => state.mil[pid] || (state.mil[pid] = WR.newMil((api.nationOf(pid) && api.nationOf(pid).founded) || Date.now()));
  const X = () => ({
    wars: state.wars, mil: state.mil, origins: state.origins, now: Date.now(), allied, contOf, landName,
    landsOf: (pid) => (api.nationOf(pid) ? api.landsOf(pid) : []), nationOf: api.nationOf, nameOf: api.nameOf, ownerOf: api.ownerOf,
  });
  const live = () => WR.live(state.wars);
  const warById = (id) => state.wars.find((w) => w.id === id) || null;

  // ======================================================================
  // 동맹: [군주 pid A, 군주 pid B, 맺은 시각]
  // ======================================================================
  const alliesOf = (pid) => state.alliances.filter((x) => x[0] === pid || x[1] === pid).map((x) => (x[0] === pid ? x[1] : x[0]));
  function allied(a, b) { return state.alliances.some((x) => (x[0] === a && x[1] === b) || (x[0] === b && x[1] === a)); }
  const allyBlockers = [(a, b) => (WR.enemies(state.wars, a, b) ? '전쟁 중인 나라와는 동맹할 수 없어요.' : '')];
  const breakBlockers = [(a, b) => (WR.sameSide(state.wars, a, b) ? '함께 전쟁 중일 때는 동맹을 끊을 수 없어요.' : '')];
  function allyCheck(a, b) {
    if (a === b) return { error: '자기 나라와는 동맹할 수 없어요.' };
    if (!api.nationOf(a) || !api.nationOf(b)) return { error: '나라를 찾을 수 없어요.' };
    if (allied(a, b)) return { error: '이미 동맹이에요.' };
    const block = allyBlockers.map((f) => f(a, b)).find(Boolean);
    if (block) return { error: block };
    if (alliesOf(a).length >= WR.WAR.maxAllies) return { error: `동맹은 ${WR.WAR.maxAllies}개 나라까지 맺을 수 있어요.` };
    if (alliesOf(b).length >= WR.WAR.maxAllies) return { error: '상대 나라는 동맹이 가득 찼어요.' };
    return { ok: true };
  }
  function ally(a, b) {
    const c = allyCheck(a, b);
    if (c.error) return c;
    state.alliances.push([a, b, Date.now()]);
    api.record('alliance', `${J(nm(a), '과', '와')} ${J(nm(b), '이', '가')} 동맹을 맺었어요`, [a, b], 'good');
    return { ok: true };
  }
  function unally(a, b) {
    if (!allied(a, b)) return { error: '동맹을 맺은 나라가 아니에요.' };
    const block = breakBlockers.map((f) => f(a, b)).find(Boolean);
    if (block) return { error: block };
    state.alliances = state.alliances.filter((x) => !((x[0] === a && x[1] === b) || (x[0] === b && x[1] === a)));
    api.record('alliance_off', `${J(nm(a), '과', '와')} ${nm(b)}의 동맹이 깨졌어요 (${J(nm(a), '이', '가')} 동맹을 끊었어요)`, [a, b], 'bad');
    api.notifyNation(b, `${J(nm(a), '이', '가')} 우리와의 동맹을 끊었어요.`, 'bad');
    return { ok: true };
  }

  // ======================================================================
  // 전쟁 기록 도우미
  // ======================================================================
  function log(w, type, text) {
    w.log.push({ at: Date.now(), type, text });
    if (w.log.length > 60) w.log.splice(0, w.log.length - 60);
  }
  function addCost(w, pid, cost) {
    const c = w.costs[pid] || (w.costs[pid] = { gold: 0, food: 0 });
    for (const [k, v] of Object.entries(cost)) c[k] = (c[k] || 0) + v;
  }
  const leaderSide = (w, pid) => (w.att === pid ? 'att' : w.def === pid ? 'def' : null);
  const isHeld = (cid) => live().some((w) => w.occ[cid]);
  const activeOf = (pid) => live().filter((w) => w.status === 'active' && WR.sideOf(w, pid));

  // ======================================================================
  // 전쟁 선포
  // ======================================================================
  const infoOf = (pid) => ({ pid, n: api.nationOf(pid), s: api.nationOf(pid) ? api.statsOf(pid) : null, lands: api.nationOf(pid) ? api.landsOf(pid) : [] });
  function declareCheck(a, d, cb) { return WR.declareCheck(infoOf(a), infoOf(d), cb, X()); }
  function declare(a, d, cb) {
    const chk = declareCheck(a, d, cb);
    if (!chk.ok) return { error: chk.reason };
    const now = Date.now();
    const A = api.nationOf(a);
    for (const [k, v] of Object.entries(chk.cost)) A.res[k] -= v;
    const before = state.wars.filter((w) => (w.att === a && w.def === d) || (w.att === d && w.def === a)).length;
    const name = `${before ? `제${before + 1}차 ` : ''}${nm(a)}·${nm(d)} ${WR.CB[cb].short}`;
    const w = {
      id: ++state.seq, name, cb, att: a, def: d, sides: { att: [a], def: [d] }, status: 'active',
      startedAt: now, endedAt: 0, turn: 0, ceaseTurns: 0, front: null, occ: {}, aim: { att: null, def: null },
      score: { att: 0, def: 0 }, costs: {}, loot: { gold: 0, food: 0, wood: 0, ore: 0 }, battles: [], log: [], offers: [],
      mediation: null, result: null, aftermath: {},
    };
    state.wars.push(w);
    addCost(w, a, chk.cost);
    const ma = milOf(a), md = milOf(d);
    ma.merit = (ma.merit || 0) + WR.WAR.aggressorMerit;
    md.lastAttacked = { ...(md.lastAttacked || {}), [a]: now };
    if (WR.CB[cb].morale) ma.morale = Math.min(WR.moraleMax(ma), (ma.morale ?? 100) + WR.CB[cb].morale);
    log(w, 'declare', `${J(nm(a), '이', '가')} ${nm(d)}에 전쟁을 선포했어요 (명분: ${WR.CB[cb].name})`);
    if (api.cutTrade(a, d)) log(w, 'trade', '두 나라의 무역 협정이 끊겼어요');
    api.record('war_declare', `${J(nm(a), '이', '가')} ${nm(d)}에 전쟁을 선포했어요 — ${name} (명분: ${WR.CB[cb].name})`, [a, d], 'war');
    const every = api.turnMs >= 60000 ? `${Math.round(api.turnMs / 60000)}분` : `${Math.round(api.turnMs / 1000)}초`;
    api.notifyNation(d, `${J(nm(a), '이', '가')} 우리 나라에 전쟁을 선포했어요! ${every}마다 전투가 벌어져요. 나라 관리 › 전쟁에서 동맹국에 참전을 요청해 보세요.`, 'war-me');
    api.notifyNation(a, `${nm(d)}에 전쟁을 선포했어요. ${every}마다 전투가 벌어져요.`, 'war-me');
    return { ok: true, war: w.id };
  }

  // ======================================================================
  // 전투 (전투 턴마다 전쟁 하나에 한 번)
  // ======================================================================
  function fight(w, now) {
    if (w.status !== 'active') return;
    const x = X();
    const all = [...w.sides.att, ...w.sides.def].filter((pid) => api.nationOf(pid));
    // 1) 전쟁 유지비·전쟁 피로도
    for (const pid of all) {
      const n = api.nationOf(pid), m = milOf(pid);
      const up = WR.warUpkeep(api.statsOf(pid), n);
      const g = Math.min(up.gold, Math.max(0, Math.floor(n.res.gold || 0)));
      const f = Math.min(up.food, Math.max(0, Math.floor(n.res.food || 0)));
      n.res.gold -= g; n.res.food -= f;
      addCost(w, pid, { gold: g, food: f });
      if (g < up.gold || f < up.food) {
        m.supply = Math.max(0, (m.supply ?? 100) - WR.SUPPLY.unpaid);
        m.morale = Math.max(0, (m.morale ?? 100) - WR.MORALE.unpaid);
        api.notifyNation(pid, '전쟁 비용(금화·식량)을 다 내지 못해서 보급과 사기가 떨어졌어요.', 'bad');
      }
      const lead = pid === w.att || pid === w.def;
      m.fatigue = Math.min(WR.FATIGUE.max, (m.fatigue || 0) + (lead ? WR.FATIGUE.leader : WR.FATIGUE.ally));
      m.peaceSince = now;
    }
    // 2) 싸움터: 진행 중인 점령지, 없으면 공격하는 쪽의 다음 목표
    let field = w.front ? { cid: w.front.cid, assault: w.front.by } : null;
    if (field && api.ownerOf(field.cid) !== w[WR.other(field.assault)] && !w.sides[WR.other(field.assault)].includes(api.ownerOf(field.cid))) { w.front = null; field = null; }
    if (!field) {
      const t = WR.pickTarget(w, 'att', x);
      if (t !== null) field = { cid: t, assault: 'att' };
      else { const t2 = WR.pickTarget(w, 'def', x); if (t2 !== null) field = { cid: t2, assault: 'def' }; }
    }
    w.turn += 1;
    if (!field) {
      log(w, 'battle', `제${w.turn}차 전투: 싸울 땅이 남지 않았어요`);
      return afterTurn(w);
    }
    const holder = WR.other(field.assault);
    const cont = contOf(field.cid);
    for (const pid of all) {
      const extra = WR.sideOf(w, pid) === field.assault ? WR.terrainOf(cont).drain : 0;
      const m = milOf(pid);
      m.supply = Math.max(0, (m.supply ?? 100) - WR.supplyDrain(api.nationOf(pid), extra));
    }
    // 3) 전투력: 군사력 × 사기 × 보급 × 경제력 (동맹국은 70%) + 지키는 쪽은 방어력 × 지형
    const power = (side) => w.sides[side].reduce((sum, pid) => (api.nationOf(pid) ? sum + WR.fightPower(api.statsOf(pid), milOf(pid), pid !== w[side]) : sum), 0);
    const owner = api.ownerOf(field.cid);
    const isCap = !!owner && api.landsOf(owner)[0] === field.cid;
    const guard = owner ? WR.guardOf(api.statsOf(owner), cont, isCap) : 0;
    const near = x.landsOf(w[field.assault]).some((c) => contOf(c) === cont);
    const far = near ? 1 : api.hasPort(w[field.assault]) ? WR.OVERSEAS_PORT : WR.OVERSEAS;
    const aPow = Math.round(power(field.assault) * far);
    const dPow = power(holder) + guard;
    const r = WR.resolveBattle(aPow, dPow);
    const win = r.winner === 'att' ? field.assault : holder;
    const lose = WR.other(win);
    const gain = WR.progressGain(r.margin, win === 'att' ? WR.CB[w.cb].prog : 1);
    const big = r.margin > 0.35;
    w.score[win] += 1;
    for (const pid of w.sides[win]) { const m = milOf(pid); m.morale = Math.min(WR.moraleMax(m), (m.morale ?? 100) + WR.MORALE.win); }
    for (const pid of w.sides[lose]) { const m = milOf(pid); m.morale = Math.max(0, (m.morale ?? 100) - (big ? WR.MORALE.loseBig : WR.MORALE.lose)); }
    if (win === holder) milOf(w[holder]).defended = (milOf(w[holder]).defended || 0) + 1;
    if (big) api.loseWorkers(w[lose], 1); // 크게 지면 인구(일꾼)가 줄어요

    // 4) 점령 진행도
    let what = '', occupied = null, liberated = null;
    if (w.front && w.front.by !== win) {
      w.front.p = Math.max(0, w.front.p - gain);
      if (w.front.p <= 0) { what = `${J(nm(w[win]), '이', '가')} ${landName(w.front.cid)}에서 적을 몰아냈어요`; w.front = null; } else what = `${landName(w.front.cid)} 점령 진행도가 ${w.front.p}%로 내려갔어요`;
    } else {
      const lost = WR.heldLands(w, lose).filter((cid) => w.sides[win].includes(api.ownerOf(cid)));
      if (!w.front && lost.length) {
        liberated = lost[lost.length - 1];
        delete w.occ[liberated];
        what = `${J(landName(liberated), '을', '를')} 되찾았어요`;
        api.record('liberate', `${J(nm(api.ownerOf(liberated)), '이', '가')} 임시 점령당했던 ${J(landName(liberated), '을', '를')} 되찾았어요 (${w.name})`, [w.att, w.def], 'war');
      } else {
        if (!w.front) { const t = WR.pickTarget(w, win, x); if (t !== null) w.front = { cid: t, by: win, p: 0 }; }
        if (w.front) {
          w.front.p = Math.min(100, w.front.p + gain);
          if (w.front.p >= 100) {
            occupied = w.front.cid;
            const was = api.ownerOf(occupied);
            const cap = was && api.landsOf(was)[0] === occupied;
            w.occ[occupied] = { by: win, owner: was, at: now };
            w.front = null;
            if (was) { const mw = milOf(was); mw.lastAttacked = { ...(mw.lastAttacked || {}), [w[win]]: now }; }
            what = `${cap ? '수도 ' : ''}${J(landName(occupied), '을', '를')} 임시 점령했어요`;
            api.record('occupy', `${J(nm(w[win]), '이', '가')} ${nm(was)}의 ${cap ? '수도 ' : ''}${J(landName(occupied), '을', '를')} 임시 점령했어요 (${w.name})`, [w.att, w.def], 'war');
            if (cap) api.notifyNation(was, `수도 ${J(landName(occupied), '이', '가')} 임시 점령당했어요! 모든 생산이 ${Math.round(WR.WAR.capitalPenalty * 100)}% 줄어요. 되찾거나 평화 협정을 맺어야 해요.`, 'war-me');
          } else what = `${landName(w.front.cid)} 점령 진행도 ${w.front.p}%`;
        } else what = '더 점령할 땅이 없어요';
      }
    }
    // 약탈 전쟁: 선포한 쪽이 이기면 상대 자원 일부를 가져와요
    let loot = null;
    if (WR.CB[w.cb].loot && win === 'att') {
      const A = api.nationOf(w.att), D = api.nationOf(w.def);
      if (A && D) {
        loot = {};
        for (const k of ['gold', 'food', 'wood', 'ore']) {
          const v = Math.min(WR.WAR.lootMax, Math.floor((D.res[k] || 0) * WR.WAR.lootPct));
          if (v > 0) { D.res[k] -= v; A.res[k] = (A.res[k] || 0) + v; w.loot[k] += v; loot[k] = v; }
        }
      }
    }
    const b = { turn: w.turn, at: now, cid: field.cid, assault: field.assault, aPow, dPow, a: r.a, d: r.d, win, margin: Math.round(r.margin * 100) / 100, gain, guard, far, front: w.front ? { ...w.front } : null, occupied, liberated, loot };
    w.battles.push(b);
    if (w.battles.length > 12) w.battles.splice(0, w.battles.length - 12);
    const text = `제${w.turn}차 전투 (${landName(field.cid)}): ${J(nm(w[win]), '이', '가')} 이겼어요 ${r.a.toLocaleString('ko-KR')} 대 ${r.d.toLocaleString('ko-KR')} — ${what}`;
    log(w, 'battle', text);
    api.chron('battle', `${w.name} ${text}`, [w.att, w.def]);
    for (const pid of all) api.emitNation(pid, 'war:battle', { war: w.id, name: w.name, side: WR.sideOf(w, pid), text, score: { ...w.score }, cost: w.costs[pid] || null, att: w.att, def: w.def, ...b });
    afterTurn(w);
  }

  function afterTurn(w) {
    if (w.status === 'active' && w.turn >= WR.WAR.maxTurns) ceasefire(w);
  }

  // 너무 오래 싸우면 자동 휴전: 중재안을 내고, 휴전 기간이 끝날 때까지 협정이 없으면 중재안대로 끝나요
  function ceasefire(w) {
    w.status = 'ceasefire';
    w.ceaseTurns = WR.WAR.ceasefireTurns;
    w.front = null;
    w.mediation = WR.mediationFor(w, X());
    const text = WR.treatyText(w, w.mediation.kind, w.mediation.terms, X());
    log(w, 'ceasefire', `전투가 ${w.turn}번이나 이어져서 휴전했어요. 중재안 — ${text}`);
    api.record('ceasefire', `${J(w.name, '이', '가')} 너무 길어져서 휴전했어요. 중재안 — ${text}`, [w.att, w.def], 'war');
    const left = Math.round((w.ceaseTurns * api.turnMs) / 60000);
    for (const pid of [w.att, w.def]) api.notifyNation(pid, `휴전했어요. ${left}분 안에 평화 협정을 맺지 않으면 중재안대로 전쟁이 끝나요: ${text}`, 'war-me');
  }

  // ======================================================================
  // 평화 협정
  // ======================================================================
  function offer(warId, pid, kind, terms) {
    const w = warById(warId);
    if (!w || w.status === 'ended') return { error: '이미 끝난 전쟁이에요.' };
    const side = leaderSide(w, pid);
    if (!side) return { error: '전쟁을 앞장서서 치르는 나라의 군주만 협정을 제안할 수 있어요.' };
    const chk = WR.treatyCheck(w, kind, terms, X());
    if (!chk.ok) return { error: chk.reason };
    const now = Date.now();
    w.offers = w.offers.filter((o) => o.from !== side);
    const o = { id: ++state.seq, from: side, kind, terms: chk.terms, at: now, expiresAt: now + WR.WAR.offerMs };
    w.offers.push(o);
    const text = WR.treatyText(w, kind, chk.terms, X());
    log(w, 'offer', `${J(nm(pid), '이', '가')} 평화 협정을 제안했어요 — ${text}`);
    api.chron('peace_offer', `${J(nm(pid), '이', '가')} ${nm(w[WR.other(side)])}에 평화 협정(${WR.TREATY[kind].name})을 제안했어요 (${w.name})`, [w.att, w.def]);
    api.notifyNation(w[WR.other(side)], `${J(nm(pid), '이', '가')} 평화 협정을 제안했어요: ${text}`, 'good');
    return { ok: true, offer: o.id };
  }
  function answer(warId, pid, offerId, yes) {
    const w = warById(warId);
    if (!w || w.status === 'ended') return { error: '이미 끝난 전쟁이에요.' };
    const side = leaderSide(w, pid);
    const o = w.offers.find((x) => x.id === offerId);
    if (!o || o.expiresAt < Date.now()) return { error: '이미 끝난 제안이에요.' };
    if (!side || o.from === side) return { error: '상대 나라 군주만 답할 수 있어요.' };
    w.offers = w.offers.filter((x) => x.id !== offerId);
    if (!yes) {
      log(w, 'offer', `${J(nm(pid), '이', '가')} 평화 협정(${WR.TREATY[o.kind].name})을 거절했어요`);
      api.notifyNation(w[o.from], `${J(nm(pid), '이', '가')} 평화 협정(${WR.TREATY[o.kind].name})을 거절했어요.`, 'bad');
      return { ok: true };
    }
    const chk = WR.treatyCheck(w, o.kind, o.terms, X());
    if (!chk.ok) return { error: `지금은 이 협정을 맺을 수 없어요: ${chk.reason}` };
    conclude(w, o.kind, chk.terms, 'treaty');
    return { ok: true };
  }

  // 전쟁을 끝내고 협정 내용을 적용해요
  function conclude(w, kind, terms, how) {
    const x = X();
    const now = Date.now();
    const winner = WR.treatyWinner(w, kind, terms, x);
    const text = WR.treatyText(w, kind, terms, x);
    const held = { ...w.occ };
    const indep = kind === 'indep' ? WR.indepLands(w, terms.to, x) : [];
    // 먼저 전쟁을 끝난 상태로 (땅이 넘어가다가 나라가 사라져도 꼬이지 않게)
    w.status = 'ended'; w.endedAt = now; w.offers = []; w.front = null; w.occ = {};
    w.result = { kind, terms, winner, how, text };
    // 땅 넘기기 목록
    const moves = [];
    if (kind === 'cede') for (const cid of terms.lands) if (held[cid]) moves.push([cid, w[held[cid].by]]);
    if (kind === 'surrender') for (const [cid, o] of Object.entries(held)) if (o.by !== terms.by) moves.push([Number(cid), w[o.by]]);
    for (const cid of indep) moves.push([cid, state.origins[cid]]);
    // 금화·자원 배상
    const payTo = (from, to, k, v) => {
      const A = api.nationOf(from), B = api.nationOf(to);
      if (!A || !B) return 0;
      const amt = Math.max(0, Math.min(v, Math.floor(A.res[k] || 0)));
      A.res[k] -= amt; B.res[k] = (B.res[k] || 0) + amt;
      return amt;
    };
    if (kind === 'gold') w.result.paid = { gold: payTo(w[terms.payer], w[WR.other(terms.payer)], 'gold', terms.amount) };
    if (kind === 'res') w.result.paid = Object.fromEntries(['food', 'wood', 'ore'].map((k) => [k, payTo(w[terms.payer], w[WR.other(terms.payer)], k, terms[k] || 0)]));
    if (kind === 'surrender') {
      const n = api.nationOf(w[terms.by]);
      w.result.paid = { gold: n ? payTo(w[terms.by], w[WR.other(terms.by)], 'gold', Math.floor((n.res.gold || 0) * WR.WAR.surrenderGold)) : 0 };
    }
    aftermath(w, winner);
    const how2 = how === 'mediation' ? ' (중재안)' : how === 'fall' ? '' : '';
    log(w, 'end', `전쟁이 끝났어요${how2} — ${text}`);
    api.record('war_end', `${J(w.name, '이', '가')} 끝났어요${how2} — ${text}`, [w.att, w.def], 'good');
    for (const pid of [w.att, w.def]) if (api.nationOf(pid)) api.emitNation(pid, 'war:end', { war: w.id, name: w.name, winner, side: leaderSide(w, pid), text });
    // 땅 주인 바꾸기 (이름은 바꾸기 전에 적어 둬요)
    for (const [cid, to] of moves) {
      const from = api.ownerOf(cid);
      if (!from || from === to || !api.nationOf(to)) continue;
      const fromName = nm(from), toName = nm(to);
      if (state.origins[cid] === to) delete state.origins[cid];
      else if (!state.origins[cid]) state.origins[cid] = from;
      const mf = milOf(from);
      mf.lastAttacked = { ...(mf.lastAttacked || {}), [to]: now };
      api.transferLand(cid, to);
      api.record('land_change', `${landName(cid)}의 주인이 ${fromName}에서 ${J(toName, '으로', '로')} 바뀌었어요 (${w.name})`, [from, to], 'war');
    }
    trimEnded();
  }

  // 전쟁 후유증: 국가 불안정, 인구 감소, 회복 기간, 전쟁 공로
  function aftermath(w, winner) {
    const now = Date.now();
    for (const side of ['att', 'def']) {
      for (const pid of w.sides[side]) {
        const n = api.nationOf(pid);
        if (!n) continue;
        const m = milOf(pid);
        const lead = pid === w[side];
        const res = winner === null ? 'draw' : winner === side ? 'win' : 'lose';
        const add = res === 'draw' ? WR.INSTAB.draw : res === 'win' ? (lead ? WR.INSTAB.win : WR.INSTAB.winAlly) : (lead ? WR.INSTAB.lose : WR.INSTAB.loseAlly);
        m.instab = Math.min(WR.INSTAB.max, (m.instab || 0) + add);
        m.cooldownUntil = now + WR.WAR.cooldownMs;
        if (res === 'lose' && lead) m.protectUntil = now + WR.WAR.protectMs;
        m.peaceSince = now;
        let merit = 0;
        if (res === 'win') { m.wins = (m.wins || 0) + 1; merit = lead ? WR.WAR.winMerit + (side === 'att' && WR.CB[w.cb].merit ? WR.CB[w.cb].merit : 0) : WR.WAR.allyMerit; }
        if (res === 'lose') m.losses = (m.losses || 0) + 1;
        m.merit = (m.merit || 0) + merit;
        const workers = Math.round((n.workers || 0) * WR.WAR.workerLoss[res]);
        if (workers > 0) api.loseWorkers(pid, workers);
        w.aftermath[pid] = { res, instab: add, workers, merit };
        const word = res === 'win' ? '이겼어요' : res === 'lose' ? '졌어요' : '비겼어요';
        api.notifyNation(pid, `${w.name}에서 ${word}. 전쟁 후유증: 국가 불안정 +${add}(모든 생산 −${add}%, 차츰 회복)${workers ? `, 일꾼 ${workers}명 줄었어요` : ''}${merit ? `, 외교력 +${merit}` : ''}.`, res === 'lose' ? 'bad' : 'good');
      }
    }
  }

  function trimEnded() {
    const ended = state.wars.filter((w) => w.status === 'ended');
    if (ended.length > WR.WAR.keepEnded) {
      const drop = new Set(ended.slice(0, ended.length - WR.WAR.keepEnded).map((w) => w.id));
      state.wars = state.wars.filter((w) => !drop.has(w.id));
    }
  }

  // ======================================================================
  // 동맹국 참전
  // ======================================================================
  function callCheck(warId, from, to) {
    const w = warById(warId);
    if (!w || w.status === 'ended') return { error: '이미 끝난 전쟁이에요.' };
    const side = leaderSide(w, from);
    if (!side) return { error: '전쟁을 앞장서서 치르는 나라의 군주만 참전을 요청할 수 있어요.' };
    if (!api.nationOf(to)) return { error: '나라를 찾을 수 없어요.' };
    if (!allied(from, to)) return { error: '동맹국에만 참전을 요청할 수 있어요.' };
    if (WR.sideOf(w, to)) return { error: '이미 이 전쟁에 참여하고 있어요.' };
    if (allied(to, w[WR.other(side)])) return { error: '그 나라는 상대 나라와도 동맹이라 참전할 수 없어요.' };
    return { ok: true, w, side };
  }
  function join(warId, from, to) {
    const c = callCheck(warId, from, to);
    if (c.error) return c;
    const { w, side } = c;
    w.sides[side].push(to);
    for (const e of w.sides[WR.other(side)]) api.cutTrade(to, e);
    log(w, 'join', `${J(nm(to), '이', '가')} ${nm(w[side])} 편으로 참전했어요`);
    api.record('war_join', `${J(nm(to), '이', '가')} ${nm(w[side])} 편으로 ${w.name}에 참전했어요`, [to, w.att, w.def], 'war');
    api.notifyNation(w[WR.other(side)], `${J(nm(to), '이', '가')} ${nm(w[side])} 편으로 참전했어요!`, 'war-me');
    return { ok: true };
  }
  function leave(warId, pid) {
    const w = warById(warId);
    if (!w || w.status === 'ended') return { error: '이미 끝난 전쟁이에요.' };
    const side = WR.sideOf(w, pid);
    if (!side) return { error: '이 전쟁에 참여하고 있지 않아요.' };
    if (leaderSide(w, pid)) return { error: '앞장선 나라는 빠질 수 없어요. 평화 협정으로 끝내 주세요.' };
    w.sides[side] = w.sides[side].filter((x) => x !== pid);
    const m = milOf(pid);
    m.instab = Math.min(WR.INSTAB.max, (m.instab || 0) + Math.round(WR.INSTAB.loseAlly / 2));
    m.peaceSince = Date.now();
    log(w, 'leave', `${J(nm(pid), '이', '가')} 전쟁에서 빠졌어요`);
    api.notifyNation(w[side], `${J(nm(pid), '이', '가')} 전쟁에서 빠졌어요.`, 'bad');
    return { ok: true };
  }
  function setAim(warId, pid, cid) {
    const w = warById(warId);
    if (!w || w.status !== 'active') return { error: '지금은 목표를 바꿀 수 없어요.' };
    const side = leaderSide(w, pid);
    if (!side) return { error: '앞장선 나라의 군주만 목표를 정할 수 있어요.' };
    if (!WR.targets(w, side, X()).includes(cid)) return { error: '목표로 고를 수 없는 땅이에요.' };
    w.aim[side] = cid;
    if (w.front && w.front.by === side && w.front.p === 0) w.front.cid = cid;
    log(w, 'aim', `${J(nm(pid), '이', '가')} 공격 목표를 ${J(landName(cid), '으로', '로')} 정했어요`);
    return { ok: true };
  }

  // ======================================================================
  // 전투 턴
  // ======================================================================
  function turn(now = Date.now()) {
    const fighting = new Set();
    for (const w of live()) if (w.status === 'active') for (const pid of [...w.sides.att, ...w.sides.def]) fighting.add(pid);
    for (const x of api.nations()) if (!fighting.has(x.pid)) WR.peaceTurn(milOf(x.pid), x.n);
    for (const w of live()) w.offers = w.offers.filter((o) => o.expiresAt > now);
    for (const w of live().filter((x) => x.status === 'active')) fight(w, now);
    for (const w of live().filter((x) => x.status === 'ceasefire')) {
      w.ceaseTurns -= 1;
      if (w.ceaseTurns <= 0) conclude(w, w.mediation.kind, w.mediation.terms, 'mediation');
    }
    state.nextTurnAt = now + api.turnMs;
  }

  // 생산에 붙는 효과: 피로도·불안정, 수도가 점령당하면 모든 생산 -35%
  function fxFor(pid) {
    const fx = WR.milFx(state.mil[pid]);
    const lands = api.nationOf(pid) ? api.landsOf(pid) : [];
    if (lands.length && isHeld(lands[0])) fx.prodPct = Math.round(((fx.prodPct || 0) - WR.WAR.capitalPenalty) * 1000) / 1000;
    return fx;
  }

  // 나라가 사라지면: 그 나라가 앞장선 전쟁은 끝나고(상대 편 승리), 임시 점령된 그 나라 땅은 점령한 나라가 가져가요.
  // 돌려주는 값: [[땅, 받을 나라 pid]] (서버가 땅을 비운 뒤에 넘겨요)
  function nationGone(pid) {
    const spoils = [];
    for (const w of live()) {
      const side = WR.sideOf(w, pid);
      if (!side) continue;
      if (leaderSide(w, pid)) {
        const win = WR.other(side);
        for (const [cid, o] of Object.entries(w.occ)) if (o.by === win && api.ownerOf(Number(cid)) === pid) spoils.push([Number(cid), w[win]]);
        w.sides[side] = w.sides[side].filter((x) => x !== pid);
        w.status = 'ended'; w.endedAt = Date.now(); w.offers = []; w.front = null; w.occ = {};
        const text = `${J(nm(pid), '이', '가')} 사라져서 전쟁이 끝났어요`;
        w.result = { kind: 'fall', terms: {}, winner: win, how: 'fall', text };
        aftermath(w, win);
        log(w, 'end', text);
        api.record('war_end', `${w.name} — ${text}`, [w.att, w.def], 'good');
      } else {
        w.sides[side] = w.sides[side].filter((x) => x !== pid);
        log(w, 'leave', `${J(nm(pid), '이', '가')} 사라져서 전쟁에서 빠졌어요`);
      }
    }
    delete state.mil[pid];
    for (const o of alliesOf(pid)) api.notifyNation(o, `동맹국 ${J(nm(pid), '이', '가')} 사라져서 동맹이 끝났어요.`, 'bad');
    state.alliances = state.alliances.filter((x) => x[0] !== pid && x[1] !== pid);
    for (const [cid, o] of Object.entries(state.origins)) if (o === pid) delete state.origins[cid];
    trimEnded();
    return spoils;
  }
  function nationNew(pid) { state.mil[pid] = WR.newMil(Date.now()); }

  // ======================================================================
  // 불러오기 (저장 파일이 이상해도 서버가 멈추지 않게 꼼꼼히 걸러요)
  // ======================================================================
  function load(data) {
    state = blank();
    if (!data || typeof data !== 'object') return;
    const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
    for (const [pid, m] of Object.entries(data.mil || {})) {
      if (!m || typeof m !== 'object' || !api.nationOf(pid)) continue;
      const base = WR.newMil(Date.now());
      state.mil[pid] = {
        ...base,
        morale: num(m.morale, 0, 100, 100), supply: num(m.supply, 0, 100, 100),
        fatigue: num(m.fatigue, 0, WR.FATIGUE.max, 0), instab: num(m.instab, 0, WR.INSTAB.max, 0),
        protectUntil: num(m.protectUntil, 0, Infinity, 0), cooldownUntil: num(m.cooldownUntil, 0, Infinity, 0),
        peaceSince: num(m.peaceSince, 0, Infinity, base.peaceSince), merit: num(m.merit, -1000, 100000, 0),
        wins: num(m.wins, 0, 1e6, 0), losses: num(m.losses, 0, 1e6, 0), defended: num(m.defended, 0, 1e6, 0),
        lastAttacked: m.lastAttacked && typeof m.lastAttacked === 'object' ? Object.fromEntries(Object.entries(m.lastAttacked).filter(([, v]) => Number.isFinite(v))) : {},
      };
    }
    if (Number.isFinite(data.nextTurnAt)) state.nextTurnAt = Math.min(data.nextTurnAt, Date.now() + api.turnMs);
    const seen = new Set();
    for (const x of data.alliances || []) {
      if (!Array.isArray(x) || typeof x[0] !== 'string' || typeof x[1] !== 'string' || x[0] === x[1]) continue;
      if (!api.nationOf(x[0]) || !api.nationOf(x[1])) continue;
      const key = [x[0], x[1]].sort().join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      state.alliances.push([x[0], x[1], Number.isFinite(x[2]) ? x[2] : Date.now()]);
    }
    for (const [cid, pid] of Object.entries(data.origins || {})) if (C[Number(cid)] && typeof pid === 'string' && api.nationOf(pid)) state.origins[Number(cid)] = pid;
    let seq = Number.isInteger(data.seq) ? data.seq : 0;
    for (const w of data.wars || []) {
      const c = cleanWar(w);
      if (c) { state.wars.push(c); seq = Math.max(seq, c.id, ...c.offers.map((o) => o.id)); }
    }
    state.seq = seq;
  }
  function cleanWar(w) {
    if (!w || typeof w !== 'object' || !Number.isInteger(w.id) || !WR.CB[w.cb] || !['active', 'ceasefire', 'ended'].includes(w.status)) return null;
    const ok = (p) => typeof p === 'string' && !!api.nationOf(p);
    const ended = w.status === 'ended';
    if (!ended && (!ok(w.att) || !ok(w.def))) return null; // 앞장선 나라가 없는 전쟁은 버려요
    const sides = { att: [], def: [] };
    for (const s of ['att', 'def']) for (const p of (w.sides && w.sides[s]) || []) if ((ended || ok(p)) && !sides.att.includes(p) && !sides.def.includes(p)) sides[s].push(p);
    if (!ended && (!sides.att.includes(w.att) || !sides.def.includes(w.def))) return null;
    const out = {
      id: w.id, name: typeof w.name === 'string' ? w.name.slice(0, 80) : '전쟁', cb: w.cb, att: w.att, def: w.def, sides, status: w.status,
      startedAt: Number(w.startedAt) || Date.now(), endedAt: Number(w.endedAt) || 0, turn: Math.max(0, Math.floor(Number(w.turn) || 0)),
      ceaseTurns: Math.max(0, Math.floor(Number(w.ceaseTurns) || 0)), front: null, occ: {}, aim: { att: null, def: null },
      score: { att: Math.max(0, Number(w.score?.att) || 0), def: Math.max(0, Number(w.score?.def) || 0) },
      costs: {}, loot: { gold: 0, food: 0, wood: 0, ore: 0 }, battles: Array.isArray(w.battles) ? w.battles.slice(-12) : [],
      log: Array.isArray(w.log) ? w.log.filter((l) => l && typeof l.text === 'string').slice(-60) : [], offers: [], mediation: null,
      result: w.result && typeof w.result === 'object' ? w.result : null, aftermath: w.aftermath && typeof w.aftermath === 'object' ? w.aftermath : {},
    };
    for (const [pid, c] of Object.entries(w.costs || {})) if (c && typeof c === 'object') out.costs[pid] = { gold: Number(c.gold) || 0, food: Number(c.food) || 0 };
    for (const k of Object.keys(out.loot)) out.loot[k] = Number(w.loot && w.loot[k]) || 0;
    if (!ended) {
      const sideOk = (by) => by === 'att' || by === 'def';
      // 점령지는 지금도 상대 편 나라의 땅일 때만 남겨요
      for (const [cid, o] of Object.entries(w.occ || {})) {
        const n = Number(cid);
        if (C[n] && o && sideOk(o.by) && sides[WR.other(o.by)].includes(api.ownerOf(n))) out.occ[n] = { by: o.by, owner: api.ownerOf(n), at: Number(o.at) || Date.now() };
      }
      const f = w.front;
      if (f && C[f.cid] && sideOk(f.by) && !out.occ[f.cid] && sides[WR.other(f.by)].includes(api.ownerOf(f.cid))) out.front = { cid: f.cid, by: f.by, p: Math.max(0, Math.min(99, Math.round(Number(f.p) || 0))) };
      for (const s of ['att', 'def']) if (w.aim && C[w.aim[s]]) out.aim[s] = w.aim[s];
      const now = Date.now();
      for (const o of w.offers || []) {
        if (!o || !Number.isInteger(o.id) || !sideOk(o.from) || !WR.TREATY[o.kind] || !(o.expiresAt > now)) continue;
        out.offers.push({ id: o.id, from: o.from, kind: o.kind, terms: o.terms && typeof o.terms === 'object' ? o.terms : {}, at: Number(o.at) || now, expiresAt: o.expiresAt });
      }
      if (w.mediation && WR.TREATY[w.mediation.kind]) out.mediation = { kind: w.mediation.kind, terms: w.mediation.terms || {} };
      if (out.status === 'ceasefire' && !out.mediation) out.mediation = { kind: 'white', terms: {} };
    }
    return out;
  }

  // 업적·랭킹에 쓰는 나라별 전쟁 기록
  function statsFor(pid) {
    const m = state.mil[pid] || WR.newMil(0);
    return { allies: alliesOf(pid).length, merit: m.merit || 0, wins: m.wins || 0, losses: m.losses || 0, defended: m.defended || 0,
      peaceSince: m.peaceSince || 0, atWar: WR.warsOf(state.wars, pid).length > 0, lands: api.nationOf(pid) ? api.landsOf(pid).length : 0 };
  }

  // 모두에게 보내는 전쟁 정보: 접속자가 많아도 가볍게 최근 기록만 보내요 (전체 기록은 서버에 남아요)
  function publicView() {
    const wars = state.wars.map((w) => {
      const done = w.status === 'ended';
      return { ...w, log: w.log.slice(done ? -3 : -12), battles: done ? [] : w.battles.slice(-1), costs: done ? {} : w.costs };
    });
    return { mil: state.mil, alliances: state.alliances, wars, origins: state.origins, nextTurnAt: state.nextTurnAt, turnMs: api.turnMs };
  }

  return {
    turn, fxFor, milOf, nationGone, nationNew, load, dump: () => state, publicView, nextTurnAt: () => state.nextTurnAt,
    alliesOf, allied, allyCheck, ally, unally, allyBlockers, breakBlockers, statsFor,
    declareCheck, declare, offer, answer, callCheck, join, leave, setAim, warById,
    isHeld, atWar: (pid) => activeOf(pid).length > 0, leadingWar: (pid) => WR.leading(state.wars, pid).length > 0,
    enemies: (a, b) => WR.enemies(state.wars, a, b),
    landLock: (cid) => { const x = WR.landInWar(state.wars, cid); return x ? (x.held ? '전쟁에서 임시 점령된 땅이라 지금은 할 수 없어요.' : '지금 전투가 벌어지는 땅이라 할 수 없어요.') : ''; },
  };
}
