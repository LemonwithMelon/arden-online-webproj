// 관리자 비밀번호 확인 (채팅 청소 /clear, 공지 쓰기·지우기)
// 비밀번호는 서버에만 있고 브라우저로 보내지 않아요. 기본값은 5959 이고,
// 서버를 켤 때 ADMIN_PASSWORD 를 정하면 바꿀 수 있어요 (예: ADMIN_PASSWORD=7777 npm start).
// 숫자 몇 자리는 하나씩 넣어 보면 맞힐 수 있어서, 여러 번 틀리면 잠깐 잠가요.
import { createHash, timingSafeEqual } from 'node:crypto';

export const ADMIN = {
  failMax: 5,               // 한 계정이 이만큼 틀리면
  windowMs: 10 * 60_000,    //   (10분 안에)
  lockMs: 15 * 60_000,      //   15분 동안 잠가요
  globalMax: 30,            // 모두 합쳐서 1시간에 이만큼 틀리면
  globalLockMs: 30 * 60_000, //   30분 동안 아무도 못 써요 (서버를 다시 켜면 풀려요)
};

const digest = (s) => createHash('sha256').update(String(s)).digest();

export function createAdmin(password = '5959') {
  const want = digest(password);
  const fails = new Map(); // 계정 -> { n, first, until }
  let global = { n: 0, first: 0, until: 0 };

  const minutes = (ms) => Math.max(1, Math.ceil(ms / 60000));

  // pw: 입력한 비밀번호, who: 누가 넣었는지 (계정 아이디) -> { ok } 또는 { error }
  function check(pw, who) {
    const now = Date.now();
    if (global.until > now) return { error: `비밀번호가 너무 많이 틀려서 ${minutes(global.until - now)}분 동안 쓸 수 없어요.`, locked: true };
    const f = fails.get(who);
    if (f && f.until > now) return { error: `비밀번호를 여러 번 틀려서 ${minutes(f.until - now)}분 동안 쓸 수 없어요.`, locked: true };
    const okType = typeof pw === 'string' && pw.length > 0 && pw.length <= 100;
    if (okType && timingSafeEqual(want, digest(pw))) { fails.delete(who); return { ok: true }; }
    // 틀렸어요
    let g = fails.get(who);
    if (!g || now - g.first > ADMIN.windowMs) g = { n: 0, first: now, until: 0 };
    g.n += 1;
    if (g.n >= ADMIN.failMax) { g.until = now + ADMIN.lockMs; g.n = 0; g.first = now; }
    fails.set(who, g);
    if (now - global.first > 60 * 60_000) global = { n: 0, first: now, until: 0 };
    global.n += 1;
    if (global.n >= ADMIN.globalMax) {
      global = { n: 0, first: now, until: now + ADMIN.globalLockMs };
      console.warn('[관리자] 비밀번호가 너무 많이 틀려서 30분 동안 관리자 기능을 잠갔어요.');
    }
    return { error: g.until > now ? `비밀번호를 여러 번 틀려서 ${minutes(ADMIN.lockMs)}분 동안 쓸 수 없어요.` : '관리자 비밀번호가 맞지 않아요.' };
  }

  // 오래된 기록 정리
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, f] of fails) if (f.until < now && now - f.first > ADMIN.windowMs) fails.delete(k);
  }, 60_000);
  timer.unref?.();

  return { check };
}
