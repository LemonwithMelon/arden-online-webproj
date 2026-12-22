// 세계 불가사의와 공동 프로젝트 (서버)
// 규칙은 shared/wonders.js 에 있고, 여기서는 진행 상태를 들고 있으면서 서버 검증을 해요.
// state.json 의 "wonders" 칸에 저장돼요.
import * as W from '../shared/wonders.js';

/**
 * api: {
 *   nationOf(pid)  -> 그 군주의 나라 살림(없으면 null)
 *   nameOf(pid)    -> 나라 이름
 *   josa(word, a, b)
 *   record(type, text, pids, kind)   연대기 + 알림
 *   notifyNation(pid, text, kind)
 *   changed()      불가사의 효과가 바뀌었을 때 (나라 효과 다시 계산)
 * }
 */
export function createWonders(api) {
  let state = {};
  const blank = () => ({ status: 'open', owner: null, host: null, builtAt: 0, contributors: {}, beneficiaries: [], projects: {} });
  const entry = (id) => state[id] || (state[id] = blank());

  // 혼자 짓는 불가사의 공사 시작
  function start(id, pid) {
    const w = W.WONDER[id];
    if (!w) return { error: '없는 불가사의예요.' };
    if (w.kind !== 'solo') return { error: '공동 프로젝트는 자원을 내면 바로 참여할 수 있어요.' };
    const e = entry(id);
    if (e.status === 'built') return { error: `${api.josa(w.name, '은', '는')} 이미 ${api.nameOf(e.owner) || '다른 나라'}에서 완공했어요.` };
    if (e.projects[pid]) return { error: '이미 공사 중이에요.' };
    const n = api.nationOf(pid);
    const need = W.needCheck(w, n);
    if (!need.ok) return { error: `조건이 부족해요: ${need.checks.filter((c) => !c.ok).map((c) => c.label).join(', ')}` };
    e.projects[pid] = { res: {}, startedAt: Date.now() };
    const rivals = Object.keys(e.projects).length - 1;
    api.record('wonder', `${api.josa(api.nameOf(pid), '이', '가')} ${w.name} 공사를 시작했어요${rivals ? ` (${rivals + 1}개 나라가 경쟁 중)` : ''}`, [pid]);
    return { ok: true };
  }

  // 자원 넣기 (요청한 양이 너무 많으면 넣을 수 있는 만큼만 넣어요)
  function give(id, pid, res, amount) {
    const w = W.WONDER[id];
    if (!w) return { error: '없는 불가사의예요.' };
    if (!(res in w.cost)) return { error: '이 불가사의에는 필요 없는 자원이에요.' };
    if (!Number.isFinite(amount) || amount <= 0) return { error: '넣을 양이 올바르지 않아요.' };
    const e = entry(id);
    if (e.status === 'built') return { error: '이미 완공된 불가사의예요.' };
    const n = api.nationOf(pid);
    if (w.kind === 'solo') {
      if (!e.projects[pid]) return { error: '먼저 공사를 시작해 주세요.' };
    } else {
      const need = W.needCheck(w, n);
      if (!need.ok) return { error: `참여 조건이 부족해요: ${need.checks.filter((c) => !c.ok).map((c) => c.label).join(', ')}` };
    }
    const limit = W.giveLimit(w, e, pid, res, n.res[res]);
    const amt = Math.min(limit, Math.floor(amount));
    if (amt <= 0) {
      if ((n.res[res] || 0) < 1) return { error: `${api.josa(W.resName(res), '이', '가')} 없어요.` };
      return { error: w.kind === 'joint' ? `${api.josa(W.resName(res), '은', '는')} 한 나라가 최대 ${Math.round(w.maxShare * 100)}%까지만 낼 수 있어요.` : `${api.josa(W.resName(res), '은', '는')} 이미 다 모였어요.` };
    }
    n.res[res] -= amt;
    if (w.kind === 'solo') {
      const pr = e.projects[pid].res;
      pr[res] = (pr[res] || 0) + amt;
    } else {
      const first = !e.contributors[pid];
      if (first) e.contributors[pid] = {};
      e.contributors[pid][res] = (e.contributors[pid][res] || 0) + amt;
      if (!e.host) e.host = pid;
      if (first) api.record('project', `${api.josa(api.nameOf(pid), '이', '가')} ${w.name} 공동 건설에 참여했어요`, [pid]);
    }
    let done = false;
    if (W.isComplete(w, W.gathered(w, e, pid))) { finish(id, pid); done = true; }
    return { ok: true, given: amt, done };
  }

  function finish(id, pid) {
    const w = W.WONDER[id];
    const e = entry(id);
    e.status = 'built';
    e.builtAt = Date.now();
    if (w.kind === 'solo') {
      e.owner = pid;
      // 경쟁하던 나라들은 넣은 자원의 절반을 돌려받아요
      for (const [other, pr] of Object.entries(e.projects)) {
        if (other === pid) continue;
        const n = api.nationOf(other);
        if (n) {
          for (const [k, v] of Object.entries(pr.res)) n.res[k] = (n.res[k] || 0) + Math.floor(v * W.SOLO_REFUND);
          api.notifyNation(other, `${api.josa(api.nameOf(pid), '이', '가')} 먼저 ${api.josa(w.name, '을', '를')} 완공해서 공사가 멈췄어요. 넣은 자원의 절반을 돌려받았어요.`, 'bad');
        }
      }
      e.projects = {};
      api.record('wonder', `${api.josa(api.nameOf(pid), '이', '가')} 세계 불가사의 ${api.josa(w.name, '을', '를')} 완공했어요!`, [pid], 'good');
    } else {
      const sh = W.shares(w, e);
      e.beneficiaries = Object.keys(sh).filter((p) => sh[p] >= w.minShare);
      const names = e.beneficiaries.map((p) => api.nameOf(p)).filter(Boolean);
      api.record('wonder', `${names.length ? api.josa(names.join(', '), '이', '가') : '여러 나라가'} 힘을 모아 ${api.josa(w.name, '을', '를')} 완공했어요!`, Object.keys(e.contributors), 'good');
    }
    api.changed();
  }

  // 나라가 사라졌을 때: 혼자 가진 불가사의는 무너지고, 공사 중이던 것도 멈춰요
  function nationGone(pid) {
    let changed = false;
    for (const w of W.WONDERS) {
      const e = state[w.id];
      if (!e) continue;
      if (w.kind === 'solo') {
        if (e.status === 'built' && e.owner === pid) {
          state[w.id] = blank();
          api.record('wonder', `${api.josa(w.name, '이', '가')} 주인 나라를 잃고 무너졌어요. 이제 다시 지을 수 있어요.`, [pid]);
          changed = true;
        }
        if (e.projects && e.projects[pid]) delete e.projects[pid];
      } else if ((e.beneficiaries || []).includes(pid)) {
        e.beneficiaries = e.beneficiaries.filter((p) => p !== pid);
        changed = true;
      }
    }
    if (changed) api.changed();
  }

  const fxFor = (pid) => W.fxFor(pid, state);
  const publicView = () => state;

  function load(data) {
    state = {};
    if (!data || typeof data !== 'object') return;
    for (const w of W.WONDERS) {
      const d = data[w.id];
      if (!d || typeof d !== 'object') continue;
      const e = blank();
      e.status = d.status === 'built' ? 'built' : 'open';
      for (const k of ['owner', 'host']) if (typeof d[k] === 'string') e[k] = d[k];
      if (Number.isFinite(d.builtAt)) e.builtAt = d.builtAt;
      const cleanRes = (r) => {
        const o = {};
        for (const k of Object.keys(w.cost)) if (Number.isFinite(r && r[k]) && r[k] > 0) o[k] = Math.floor(r[k]);
        return o;
      };
      for (const [p, r] of Object.entries(d.contributors || {})) e.contributors[p] = cleanRes(r);
      if (Array.isArray(d.beneficiaries)) e.beneficiaries = d.beneficiaries.filter((p) => typeof p === 'string');
      for (const [p, pr] of Object.entries(d.projects || {})) e.projects[p] = { res: cleanRes(pr && pr.res), startedAt: Number(pr && pr.startedAt) || Date.now() };
      state[w.id] = e;
    }
  }

  return { start, give, nationGone, fxFor, publicView, load, dump: () => state, ownedBy: (pid) => W.ownedBy(pid, state) };
}
