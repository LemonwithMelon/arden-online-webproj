// 세계 연대기: 게임에서 일어난 큰 사건을 시간순으로 기록해요.
// 다른 기능과 따로 움직이는 모듈이고, data/chronicle.json 에 따로 저장돼요.
import { readFileSync, writeFileSync, existsSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

// 사건 종류 (화면 아이콘은 public/chronicle.js 에서 정해요)
export const EVENT_TYPES = [
  'found',      // 국가 건국
  'rename',     // 국가 이름 변경
  'move',       // 수도 이전 (천도)
  'fall',       // 나라가 사라짐
  'merge',      // 나라 합병
  'stage',      // 도시 발전
  'tech',       // 높은 단계 기술 연구
  'citizen',    // 주민 합류
  'trade_on',   // 무역 협정 체결
  'trade_off',  // 무역 협정 종료
  'famine',     // 기근 (식량 부족)
  'flag',       // 국기 게양
  'wonder',     // 불가사의 착공·완공
  'project',    // 공동 프로젝트 참여
  'achieve',    // 업적 달성
  'ability',    // 국가 능력 (생산 가속 최고 레벨)
  'alliance',   // 동맹 체결
  'alliance_off', // 동맹 파기
  'expand',     // 영토 확장
  'land_off',   // 영지 포기
  'war_declare', // 전쟁 선포 (= 전쟁 시작)
  'war_join',   // 동맹국 참전
  'battle',     // 전투 결과
  'occupy',     // 영토 임시 점령
  'liberate',   // 점령당한 영토 되찾기
  'peace_offer', // 평화 협정 제안
  'ceasefire',  // 휴전
  'war_end',    // 전쟁 종료 (평화 협정)
  'land_change', // 영토 주인 변경 (협정으로 최종 점령)
  'world',      // 세계의 큰 변화 (새 대륙 등)
];

export function createChronicle(file, { max = 5000 } = {}) {
  let events = [];
  let seq = 0;
  if (existsSync(file)) {
    try {
      const d = JSON.parse(readFileSync(file, 'utf8'));
      if (Array.isArray(d.events)) events = d.events.filter((e) => e && Number.isInteger(e.id) && typeof e.text === 'string');
      seq = Math.max(Number(d.seq) || 0, events.length ? events[events.length - 1].id : 0);
    } catch (e) {
      console.error('chronicle.json 을 읽지 못했어요. 연대기를 새로 시작합니다.', e.message);
    }
  }

  let timer = null;
  function flush() {
    clearTimeout(timer);
    timer = null;
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file + '.tmp', JSON.stringify({ seq, events }));
      renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('연대기 저장 실패:', e.message);
    }
  }
  const save = () => { clearTimeout(timer); timer = setTimeout(flush, 500); };

  const listeners = [];
  // nations: 이 사건에 나오는 나라(군주 pid) 목록 -> 나라별 역사에 쓰여요
  function add(type, text, nations = [], extra = {}) {
    const ev = { id: ++seq, at: Date.now(), type, text, nations: [...new Set(nations.filter(Boolean))], ...extra };
    events.push(ev);
    if (events.length > max) events.splice(0, events.length - max);
    save();
    for (const fn of listeners) fn(ev);
    return ev;
  }

  // 최신 것부터 limit 개. before 보다 오래된 것만, nation 이 있으면 그 나라 사건만
  function list({ before = Infinity, nation = null, limit = 40 } = {}) {
    const out = [];
    let i = events.length - 1;
    for (; i >= 0 && out.length < limit; i--) {
      const e = events[i];
      if (e.id >= before) continue;
      if (nation && !e.nations.includes(nation)) continue;
      out.push(e);
    }
    let more = false;
    for (; i >= 0; i--) {
      const e = events[i];
      if (e.id < before && (!nation || e.nations.includes(nation))) { more = true; break; }
    }
    return { events: out, more };
  }

  return {
    add, list, flush,
    onAdd: (fn) => listeners.push(fn),
    count: () => events.length,
    countFor: (pid, type) => events.filter((e) => e.nations.includes(pid) && (!type || e.type === type)).length,
  };
}
