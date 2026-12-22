// 계정: 회원가입·로그인·로그아웃 (서버)
// 비밀번호는 그대로 저장하지 않고, 계정마다 다른 소금(salt)을 섞은 scrypt 해시만 data/accounts.json 에 남겨요.
// 로그인하면 세션 열쇠를 브라우저에 주고, 서버에는 그 열쇠의 해시만 저장해요 (30일 동안 쓰지 않으면 끝나요).
// 계정마다 플레이어 열쇠(token)가 하나 있어서, 어느 기기에서 로그인해도 같은 닉네임·나라로 들어가요.
import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const ACCOUNT = {
  idMin: 4, idMax: 16,          // 아이디: 영문 소문자·숫자·_
  pwMin: 8, pwMax: 64,          // 비밀번호 길이
  sessionDays: 30,              // 이만큼 쓰지 않으면 다시 로그인
  maxSessions: 10,              // 한 계정이 동시에 로그인해 둘 수 있는 기기 수
  failMax: 5,                   // 10분 안에 비밀번호를 이만큼 틀리면
  failWindowMs: 10 * 60_000,
  lockMs: 5 * 60_000,           // 5분 동안 그 아이디로 로그인할 수 없어요
  scrypt: { N: 16384, r: 8, p: 1 }, // 비밀번호 해시 세기
};
const ID_RE = /^[a-z0-9_]+$/;
const sha = (s) => createHash('sha256').update(s).digest('hex');
const hashPw = (pw, salt, { N, r, p }) => new Promise((res, rej) => scrypt(pw.normalize('NFC'), salt, 64, { N, r, p, maxmem: 128 * N * r * 2 }, (e, k) => (e ? rej(e) : res(k))));

export function checkId(raw) {
  const id = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (id.length < ACCOUNT.idMin || id.length > ACCOUNT.idMax) return { error: `아이디는 ${ACCOUNT.idMin}~${ACCOUNT.idMax}글자로 정해 주세요.` };
  if (!ID_RE.test(id)) return { error: '아이디는 영문 소문자, 숫자, _ 만 쓸 수 있어요.' };
  return { id };
}
export function checkPassword(pw, id) {
  if (typeof pw !== 'string' || pw.length < ACCOUNT.pwMin) return `비밀번호는 ${ACCOUNT.pwMin}글자 이상이어야 해요.`;
  if (pw.length > ACCOUNT.pwMax) return `비밀번호는 ${ACCOUNT.pwMax}글자까지 쓸 수 있어요.`;
  if (id && pw.toLowerCase().includes(id)) return '비밀번호에 아이디를 넣지 말아 주세요.';
  return '';
}

/**
 * file: data/accounts.json
 * opts: { newToken(): 새 플레이어 열쇠, signupPerHour: 한 IP에서 1시간에 만들 수 있는 계정 수 }
 */
export function createAccounts(file, opts) {
  let accounts = {};            // 아이디 -> { salt, hash, N, r, p, token, createdAt, lastLogin, sessions: [{ h, exp }] }
  const byToken = new Map();    // 플레이어 열쇠 -> 아이디
  const bySession = new Map();  // 세션 해시 -> 아이디
  const fails = new Map();      // 아이디 -> { n, first, lockUntil }
  const signups = new Map();    // IP -> [만든 시각...]
  let timer = null;
  const sessionMs = ACCOUNT.sessionDays * 24 * 3600_000;

  function index() {
    byToken.clear(); bySession.clear();
    for (const [id, a] of Object.entries(accounts)) {
      byToken.set(a.token, id);
      for (const s of a.sessions) bySession.set(s.h, id);
    }
  }
  function load() {
    if (!existsSync(file)) return;
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      const now = Date.now();
      for (const [id, a] of Object.entries(d.accounts || {})) {
        const pow2 = Number.isInteger(a.N) && a.N >= 1024 && a.N <= 1048576 && (a.N & (a.N - 1)) === 0;
        if (checkId(id).id !== id || !a || typeof a.salt !== 'string' || typeof a.hash !== 'string' || !pow2 || typeof a.token !== 'string') continue;
        if (byToken.has(a.token)) continue;
        accounts[id] = {
          salt: a.salt, hash: a.hash, N: a.N, r: Number(a.r) || 8, p: Number(a.p) || 1, token: a.token,
          createdAt: Number(a.createdAt) || now, lastLogin: Number(a.lastLogin) || 0,
          sessions: (Array.isArray(a.sessions) ? a.sessions : []).filter((s) => s && typeof s.h === 'string' && s.exp > now).slice(-ACCOUNT.maxSessions),
        };
        byToken.set(a.token, id);
      }
      index();
    } catch (e) {
      console.error('accounts.json 을 읽지 못했어요:', e.message);
    }
  }
  function writeNow() {
    clearTimeout(timer); timer = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify({ version: 1, accounts }));
      renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('계정 저장 실패:', e.message);
    }
  }
  const save = () => { if (!timer) timer = setTimeout(writeNow, 500); };

  function newSession(id) {
    const key = randomBytes(24).toString('base64url');
    const a = accounts[id];
    a.sessions.push({ h: sha(key), exp: Date.now() + sessionMs });
    while (a.sessions.length > ACCOUNT.maxSessions) bySession.delete(a.sessions.shift().h);
    bySession.set(sha(key), id);
    a.lastLogin = Date.now();
    save();
    return key;
  }

  // 회원가입: { id, token, session } 또는 { error }
  // link: 이 브라우저에서 예전에 쓰던 플레이어 열쇠 (아직 계정이 없을 때만 이어 붙여요)
  async function signup(rawId, pw, { ip = '', link = null, canLink = () => false } = {}) {
    const c = checkId(rawId);
    if (c.error) return c;
    const why = checkPassword(pw, c.id);
    if (why) return { error: why };
    if (accounts[c.id]) return { error: '이미 있는 아이디예요. 다른 아이디를 골라 주세요.' };
    const now = Date.now();
    const recent = (signups.get(ip) || []).filter((t) => now - t < 3600_000);
    if (recent.length >= (opts.signupPerHour || 20)) return { error: '이 인터넷 주소에서 계정을 너무 많이 만들었어요. 잠시 뒤에 다시 해 주세요.' };
    const salt = randomBytes(16).toString('hex');
    const prm = ACCOUNT.scrypt;
    const key = await hashPw(pw, salt, prm);
    if (accounts[c.id]) return { error: '이미 있는 아이디예요. 다른 아이디를 골라 주세요.' }; // 해시를 만드는 동안 누가 먼저 만들었을 때
    const linked = typeof link === 'string' && !byToken.has(link) && canLink(link);
    const token = linked ? link : opts.newToken();
    accounts[c.id] = { salt, hash: key.toString('hex'), ...prm, token, createdAt: now, lastLogin: now, sessions: [] };
    byToken.set(token, c.id);
    recent.push(now); signups.set(ip, recent);
    return { id: c.id, token, linked, session: newSession(c.id) };
  }

  // 로그인: { id, token, session } 또는 { error }. 아이디가 없는지 비밀번호가 틀렸는지는 알려 주지 않아요.
  async function login(rawId, pw) {
    const id = typeof rawId === 'string' ? rawId.trim().toLowerCase() : '';
    const now = Date.now();
    const f = fails.get(id);
    if (f && f.lockUntil > now) return { error: `비밀번호를 여러 번 틀려서 ${Math.ceil((f.lockUntil - now) / 60000)}분 동안 로그인할 수 없어요.` };
    const a = accounts[id];
    const bad = { error: '아이디 또는 비밀번호가 맞지 않아요.' };
    if (typeof pw !== 'string' || pw.length > ACCOUNT.pwMax * 4) return bad;
    // 없는 아이디여도 같은 시간이 걸리게 해시를 한 번 만들어요
    const key = await hashPw(pw, a ? a.salt : 'no-such-account', a || ACCOUNT.scrypt);
    const want = a ? Buffer.from(a.hash, 'hex') : null;
    if (!a || want.length !== key.length || !timingSafeEqual(key, want)) {
      if (a) {
        const g = f && now - f.first < ACCOUNT.failWindowMs ? f : { n: 0, first: now, lockUntil: 0 };
        g.n += 1;
        if (g.n >= ACCOUNT.failMax) { g.lockUntil = now + ACCOUNT.lockMs; g.n = 0; g.first = now; }
        fails.set(id, g);
      }
      return bad;
    }
    fails.delete(id);
    return { id, token: a.token, session: newSession(id) };
  }

  // 세션 열쇠 → { id, token } (쓸 때마다 30일 연장)
  function resolve(key) {
    if (typeof key !== 'string' || key.length < 16 || key.length > 64) return null;
    const h = sha(key);
    const id = bySession.get(h);
    const a = id && accounts[id];
    if (!a) return null;
    const s = a.sessions.find((x) => x.h === h);
    if (!s || s.exp < Date.now()) { bySession.delete(h); if (s) a.sessions = a.sessions.filter((x) => x !== s); return null; }
    if (s.exp - Date.now() < sessionMs - 3600_000) { s.exp = Date.now() + sessionMs; save(); }
    return { id, token: a.token };
  }
  function logout(key) {
    if (typeof key !== 'string') return;
    const h = sha(key);
    const id = bySession.get(h);
    if (!id) return;
    bySession.delete(h);
    accounts[id].sessions = accounts[id].sessions.filter((x) => x.h !== h);
    save();
  }

  load();
  return {
    signup, login, resolve, logout, flush: writeNow,
    idOf: (token) => byToken.get(token) || null,
    hasToken: (token) => byToken.has(token),
    count: () => Object.keys(accounts).length,
  };
}
