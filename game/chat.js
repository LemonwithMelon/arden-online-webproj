// 채팅: 전체 채팅(모두)과 우리 나라 채팅(같은 나라 군주·주민끼리)
// 다른 기능과 따로 움직이는 모듈이고, data/chat.json 에 따로 저장돼요.
// 나라 채팅은 그 나라 사람에게만 보내요. 다른 나라 사람은 기록도 받을 수 없어요.
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const CHAT = {
  maxLen: 200,       // 한 번에 보낼 수 있는 글자 수
  worldKeep: 150,    // 전체 채팅 기록을 이만큼 남겨요
  nationKeep: 100,   // 나라마다 이만큼 남겨요
  historySend: 60,   // 처음 들어오면 최근 이만큼 보여 줘요
  burst: 5,          // 연달아 보낼 수 있는 수
  perSec: 0.8,       // 1초마다 다시 차오르는 수 (꾸준히는 1.25초에 한 번)
  repeatMs: 4000,    // 같은 말을 이 시간 안에 다시 보내면 막아요
};

// 보이지 않는 글자를 지우고 공백을 하나로 줄여요
export function cleanText(raw) {
  if (typeof raw !== 'string') return '';
  const s = raw.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...s].slice(0, CHAT.maxLen).join('');
}

/**
 * api: {
 *   senderOf(token) -> { pid, nick, color, role: 'ruler'|'citizen'|null, nation: 나라(군주) pid 또는 null, nationName } 또는 null
 * }
 */
export function createChat(file, api) {
  let world = [];
  let nations = {};   // 나라 pid -> 메시지 목록
  let seq = 0;
  const buckets = new Map(); // 토큰 -> { n, t, last, lastAt }
  let timer = null;

  function load() {
    if (!existsSync(file)) return;
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      const ok = (m) => m && typeof m.text === 'string' && typeof m.nick === 'string' && Number.isFinite(m.at) && Number.isInteger(m.id);
      world = (Array.isArray(d.world) ? d.world.filter(ok) : []).slice(-CHAT.worldKeep);
      nations = {};
      for (const [pid, list] of Object.entries(d.nations || {})) if (Array.isArray(list)) nations[pid] = list.filter(ok).slice(-CHAT.nationKeep);
      seq = Math.max(Number.isInteger(d.seq) ? d.seq : 0, ...world.map((m) => m.id), ...Object.values(nations).flat().map((m) => m.id), 0);
    } catch (e) {
      console.error('chat.json 을 읽지 못했어요. 채팅 기록은 새로 시작해요.', e.message);
    }
  }
  function writeNow() {
    clearTimeout(timer); timer = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify({ seq, world, nations }));
      renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('채팅 저장 실패:', e.message);
    }
  }
  const save = () => { if (!timer) timer = setTimeout(writeNow, 2000); };

  // 너무 빨리 보내는지 (토큰마다 따로 세요)
  function allowed(token, text, now) {
    let b = buckets.get(token);
    if (!b) { b = { n: CHAT.burst, t: now, last: '', lastAt: 0 }; buckets.set(token, b); }
    b.n = Math.min(CHAT.burst, b.n + ((now - b.t) / 1000) * CHAT.perSec);
    b.t = now;
    if (b.n < 1) return '채팅을 너무 빨리 보내고 있어요. 잠깐 쉬었다가 보내 주세요.';
    if (text === b.last && now - b.lastAt < CHAT.repeatMs) return '같은 말을 너무 빨리 다시 보냈어요.';
    b.n -= 1;
    b.last = text; b.lastAt = now;
    return '';
  }

  // 보내기: { msg } 또는 { error }
  function send(token, ch, raw) {
    const who = api.senderOf(token);
    if (!who) return { error: '먼저 닉네임을 정해 주세요.' };
    if (ch !== 'world' && ch !== 'nation') return { error: '채팅방이 올바르지 않아요.' };
    if (ch === 'nation' && !who.nation) return { error: '나라에 속해야 우리 나라 채팅을 쓸 수 있어요.' };
    const text = cleanText(raw);
    if (!text) return { error: '보낼 말을 적어 주세요.' };
    const now = Date.now();
    const why = allowed(token, text, now);
    if (why) return { error: why };
    const msg = { id: ++seq, ch, at: now, pid: who.pid, nick: who.nick, color: who.color, role: who.role, nation: who.nation, nationName: who.nationName, text };
    if (ch === 'world') {
      world.push(msg);
      if (world.length > CHAT.worldKeep) world.splice(0, world.length - CHAT.worldKeep);
    } else {
      const list = nations[who.nation] || (nations[who.nation] = []);
      list.push(msg);
      if (list.length > CHAT.nationKeep) list.splice(0, list.length - CHAT.nationKeep);
    }
    save();
    return { msg };
  }

  // 처음 들어왔을 때 보여 줄 기록: 전체 + 내 나라 것만
  function history(token) {
    const who = token ? api.senderOf(token) : null;
    const nation = who && who.nation ? who.nation : null;
    return {
      world: world.slice(-CHAT.historySend),
      nation: nation ? (nations[nation] || []).slice(-CHAT.historySend) : null,
      nationPid: nation,
    };
  }

  // 채팅방 청소 (관리자): 'world' 전체 채팅, 'nation' 그 나라 채팅. 지운 메시지 수를 돌려줘요
  function clear(ch, nationPid) {
    let n = 0;
    if (ch === 'world') { n = world.length; world = []; }
    else if (ch === 'nation' && nationPid && nations[nationPid]) { n = nations[nationPid].length; delete nations[nationPid]; }
    writeNow(); // 바로 저장해요
    return n;
  }

  function nationGone(pid) {
    if (nations[pid]) { delete nations[pid]; save(); }
  }
  function forget(token) { buckets.delete(token); }

  load();
  return { send, history, clear, nationGone, forget, flush: writeNow, count: () => world.length + Object.values(nations).reduce((a, l) => a + l.length, 0) };
}
