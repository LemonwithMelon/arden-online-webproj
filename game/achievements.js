// 국가 업적 (서버)
// 규칙은 shared/achievements.js 에 있어요. 업적은 군주(pid)에게 남아서 나라가 무너져도 명예는 사라지지 않아요.
// state.json 의 "achievements" 칸에 저장돼요.
import * as A from '../shared/achievements.js';

/**
 * api: {
 *   nations() -> [{ pid, name, n: 나라 살림, s: nationStats 결과, wonders: 보유 불가사의 수, joint: 혜택 받는 공동 프로젝트 수 }]
 *   record(type, text, pids, kind)
 *   josa(word, a, b)
 * }
 */
export function createAchievements(api) {
  let state = { byNation: {}, firsts: {}, holders: {} };
  const mineOf = (pid) => state.byNation[pid] || (state.byNation[pid] = { list: [], title: null, deco: null });
  const has = (pid, id) => !!state.byNation[pid] && state.byNation[pid].list.some((x) => x.id === id);
  const q = (word, a, b) => `'${word}'${api.josa(word, a, b).slice(word.length)}`; // '개척자'를 처럼 따옴표 + 조사

  function award(x, a) {
    mineOf(x.pid).list.push({ id: a.id, at: Date.now() });
    if (a.first) state.firsts[a.id] = x.pid;
    const reward = [a.title && `칭호 '${a.title}'`, a.deco && `국기 장식 '${A.DECOS[a.deco].name}'`].filter(Boolean).join(', ');
    api.record('achieve', `${a.first ? '세계 최초! ' : ''}${api.josa(x.name, '이', '가')} 업적 ${q(a.name, '을', '를')} 달성했어요${reward ? ` (보상: ${reward})` : ''}`, [x.pid], a.first ? 'good' : '');
  }

  // 모든 나라의 업적을 확인해요. 동시에 조건을 채우면 먼저 세워진 나라가 '세계 최초'를 가져가요.
  function checkAll() {
    const all = api.nations().sort((a, b) => (a.n.founded || 0) - (b.n.founded || 0));
    let changed = false;
    for (const x of all) {
      for (const a of A.ACHIEVEMENTS) {
        if (a.holder || has(x.pid, a.id) || (a.first && state.firsts[a.id])) continue;
        if (a.test(x)) { award(x, a); changed = true; }
      }
    }
    for (const a of A.ACHIEVEMENTS.filter((y) => y.holder)) {
      let best = null, bestScore = a.min ?? 0;
      for (const x of all) { const sc = a.score(x); if (sc > bestScore) { best = x; bestScore = sc; } }
      const prev = state.holders[a.id] || null;
      const now = best ? best.pid : null;
      if (prev === now) continue;
      if (now) state.holders[a.id] = now; else delete state.holders[a.id];
      changed = true;
      if (best) api.record('achieve', `칭호 ${q(a.title, '이', '가')} ${best.name}에게 돌아갔어요 (${a.name})`, [now, prev].filter(Boolean));
    }
    return changed;
  }

  function setTitle(pid, id) {
    const m = mineOf(pid);
    if (id == null || id === '') { m.title = null; return { ok: true }; }
    if (!A.rewardsOf(pid, m, state.holders).titles.some((t) => t.id === id)) return { error: '아직 얻지 못한 칭호예요.' };
    m.title = id;
    return { ok: true };
  }
  function setDeco(pid, id) {
    const m = mineOf(pid);
    if (id == null || id === '') { m.deco = null; return { ok: true }; }
    if (!A.rewardsOf(pid, m, state.holders).decos.includes(id)) return { error: '아직 얻지 못한 국기 장식이에요.' };
    m.deco = id;
    return { ok: true };
  }

  function load(data) {
    state = { byNation: {}, firsts: {}, holders: {} };
    if (!data || typeof data !== 'object') return;
    for (const [pid, m] of Object.entries(data.byNation || {})) {
      const list = Array.isArray(m && m.list) ? m.list.filter((x) => x && A.ACH[x.id] && !A.ACH[x.id].holder) : [];
      state.byNation[pid] = { list, title: typeof m.title === 'string' ? m.title : null, deco: A.DECOS[m.deco] ? m.deco : null };
    }
    for (const [id, pid] of Object.entries(data.firsts || {})) if (A.ACH[id] && A.ACH[id].first && typeof pid === 'string') state.firsts[id] = pid;
    for (const [id, pid] of Object.entries(data.holders || {})) if (A.ACH[id] && A.ACH[id].holder && typeof pid === 'string') state.holders[id] = pid;
  }

  return { checkAll, setTitle, setDeco, load, dump: () => state, publicView: () => state };
}
