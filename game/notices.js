// 공지사항: 게임 소식과 업데이트 내역을 모두에게 알려요. data/notices.json 에 따로 저장돼요.
// - 아래 SEED 의 업데이트 소식은 서버를 켤 때 아직 넣지 않은 것만 한 번씩 저절로 들어가요.
//   관리자가 지운 소식은 다시 들어가지 않아요. 새 업데이트를 하면 SEED 맨 위에 하나 더 써 주세요.
// - 관리자는 게임 안의 공지 창에서 비밀번호(game/admin.js)를 넣고 새 공지를 쓰거나 지울 수 있어요.
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export const NOTICE = {
  titleMax: 40,    // 제목 글자 수
  bodyMax: 1500,   // 내용 글자 수
  bodyLines: 40,   // 내용 줄 수
  keep: 50,        // 이만큼만 남겨요 (오래된 것부터 지워요)
};

// 업데이트 소식 (key 는 한 번 정하면 바꾸지 마세요)
export const SEED = [
  {
    key: 'update-2026-12-23', at: Date.parse('2026-12-23T10:00:00+09:00'),
    title: '12월 23일 업데이트 · 새 대륙 아르덴',
    body: `새 대륙 아르덴이 바다 위로 떠올랐어요!
- 아르덴은 4개 지방(왕관 고원 · 황금 평원 · 안개 구릉 · 은빛 해안)이 18개 지역으로 잘게 나뉜 대륙이에요. 지역이 작은 대신 이웃이 많아서 영토를 넓히기 좋아요.
- 대륙 보너스는 금화·식량·목재·광물 생산 +8%예요. 영지 특산물은 금화 +3, 지형은 '성채 언덕'(방어 +10%)이에요.
- 지도에서 지방 경계는 굵은 선, 지역 경계는 가는 선으로 보여요. 오른쪽 목록도 지방마다 묶여 있어요.

나라 소개
- 군주는 나라 관리 › 국가 정보에서 우리 나라 소개 글(300글자까지)을 쓸 수 있어요.
- 지도에서 나라를 누르면 누구나 그 나라의 소개를 읽을 수 있어요.

새 업적 11개
- 세계 최초: 아르덴의 첫 깃발
- 나라 업적: 우리 나라 이야기, 든든한 곳간, 일꾼의 나라, 쉬지 않는 공방, 제국의 꿈, 모든 지식, 두 대륙의 영주, 지방 통일, 일주일 왕국
- 1위 칭호: 가장 많은 땅
- 새 국기 장식: 아르덴의 해, 방패, 지혜의 보석

그 밖에
- 공지사항이 생겼어요. 새 소식은 위쪽 '공지' 버튼에서 언제든 다시 볼 수 있어요.
- 관리자가 채팅방을 깨끗하게 청소할 수 있게 되었어요.`,
  },
  {
    key: 'update-2026-12-22', at: Date.parse('2026-12-22T12:00:00+09:00'),
    title: '12월 22일 업데이트 · 로그인과 회원가입',
    body: `- 이제 아이디와 비밀번호로 로그인해요. 한 번 로그인하면 30일 동안 자동으로 로그인돼요.
- 컴퓨터와 휴대폰처럼 다른 기기에서 로그인해도 같은 닉네임과 나라로 이어서 할 수 있어요.
- 닉네임은 로그인한 뒤에 정해요. 다른 사람이 쓰는 닉네임은 쓸 수 없어요.
- 비밀번호는 암호화해서 저장해요. 다른 사이트와 같은 비밀번호는 쓰지 마세요.`,
  },
  {
    key: 'update-2026-12-21', at: Date.parse('2026-12-21T18:00:00+09:00'),
    title: '12월 21일 업데이트 · 전쟁과 채팅',
    body: `- 전쟁: 명분을 골라 전쟁을 선포하고, 동맹국에 참전을 요청하고, 평화 협정으로 전쟁을 끝내요.
- 동맹: 동맹국끼리는 전쟁할 수 없고, 전쟁이 나면 함께 싸울 수 있어요.
- 영토 확장: 국력이 커지면 이웃한 빈 땅을 영지로 만들 수 있어요.
- 일꾼과 생산 가속: 국력이 커지면 일꾼이 늘어서 자원을 벌고, 생산 가속으로 생산 주기를 줄일 수 있어요.
- 채팅: 전체 채팅과 우리 나라 채팅이 생겼어요.
- 게임 이름이 '아르덴 온라인'으로 바뀌고, 버튼을 누르면 귀여운 효과음이 나요.`,
  },
];

const INVISIBLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;
// 제목: 한 줄, 공백 하나로
export function cleanTitle(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/[\r\n]+/g, ' ').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim();
}
// 내용: 줄바꿈은 남기고, 빈 줄은 하나까지
export function cleanBody(raw) {
  if (typeof raw !== 'string') return '';
  return raw.normalize('NFC').replace(/\r\n?/g, '\n').replace(INVISIBLE, ' ')
    .split('\n').map((l) => l.replace(/ {2,}/g, ' ').trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
// { title, body } 또는 { error }
export function checkNotice(rawTitle, rawBody) {
  const title = cleanTitle(rawTitle), body = cleanBody(rawBody);
  if (!title) return { error: '공지 제목을 적어 주세요.' };
  if ([...title].length > NOTICE.titleMax) return { error: `제목은 ${NOTICE.titleMax}글자까지 쓸 수 있어요.` };
  if (!body) return { error: '공지 내용을 적어 주세요.' };
  if ([...body].length > NOTICE.bodyMax) return { error: `내용은 ${NOTICE.bodyMax}글자까지 쓸 수 있어요.` };
  if (body.split('\n').length > NOTICE.bodyLines) return { error: `내용은 ${NOTICE.bodyLines}줄까지 쓸 수 있어요.` };
  return { title, body };
}

export function createNotices(file, { seed = SEED } = {}) {
  let list = [];      // [{ id, at, title, body, key? }] 오래된 것부터
  let seeded = [];    // 이미 넣은 업데이트 소식 key
  let seq = 0;

  function writeNow() {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify({ seq, seeded, list }));
      renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('공지 저장 실패:', e.message);
    }
  }

  if (existsSync(file)) {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      const ok = (n) => n && Number.isInteger(n.id) && Number.isFinite(n.at) && typeof n.title === 'string' && typeof n.body === 'string';
      list = (Array.isArray(d.list) ? d.list.filter(ok) : []).map((n) => ({ id: n.id, at: n.at, title: n.title, body: n.body, ...(typeof n.key === 'string' ? { key: n.key } : {}) }));
      seeded = Array.isArray(d.seeded) ? d.seeded.filter((k) => typeof k === 'string') : [];
      seq = Math.max(Number.isInteger(d.seq) ? d.seq : 0, ...list.map((n) => n.id), 0);
    } catch (e) {
      console.error('notices.json 을 읽지 못했어요. 공지를 새로 시작해요.', e.message);
    }
  }
  // 아직 넣지 않은 업데이트 소식 넣기 (오래된 것부터)
  let added = 0;
  for (const s of [...seed].sort((a, b) => a.at - b.at)) {
    if (seeded.includes(s.key)) continue;
    seeded.push(s.key);
    list.push({ id: ++seq, at: Math.min(s.at, Date.now()), title: s.title, body: s.body, key: s.key }); // 미래 시각은 지금으로
    added++;
  }
  const sortAndTrim = () => { list.sort((a, b) => a.at - b.at || a.id - b.id); if (list.length > NOTICE.keep) list.splice(0, list.length - NOTICE.keep); };
  sortAndTrim();
  if (added) writeNow();

  const pub = (n) => ({ id: n.id, at: n.at, title: n.title, body: n.body });
  return {
    // 최신 공지부터
    list: () => list.slice().reverse().map(pub),
    add(title, body) {
      const c = checkNotice(title, body);
      if (c.error) return c;
      const n = { id: ++seq, at: Date.now(), title: c.title, body: c.body };
      list.push(n);
      sortAndTrim();
      writeNow();
      return { notice: pub(n) };
    },
    remove(id) {
      const before = list.length;
      list = list.filter((n) => n.id !== id);
      if (list.length === before) return { error: '이미 지워진 공지예요.' };
      writeNow();
      return { ok: true };
    },
    count: () => list.length,
  };
}
