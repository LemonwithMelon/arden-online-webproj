// 국가 업적과 보상(칭호, 국기 장식) 규칙 (서버와 브라우저가 함께 써요)
//
// first  : 세계에서 한 나라만 받을 수 있는 '세계 최초' 업적
// holder : 지금 1위인 나라가 들고 있는 칭호 (1위가 바뀌면 옮겨 가요)
// 그 밖  : 조건을 채운 나라는 누구나 받는 업적
// x.war: { allies, merit, wins, losses, defended, lands, atWar, peaceSince } (game/war.js 의 statsFor)
// x.geo: { conts, prov, subdiv, best } (shared/lands.js 의 geoOf), x.now: 지금 시각 (없으면 Date.now())
import { SPEED, TECHS } from './rules.js';
const DAY = 86_400_000;
const nowOf = (x) => x.now || Date.now();
const fewest = (x) => Math.min(x.n.res.food || 0, x.n.res.wood || 0, x.n.res.ore || 0);

// 국기 장식 (픽셀 그림은 public/flagdeco.js)
export const DECOS = {
  star: { name: '금별', desc: '국기 왼쪽 위에 금별' },
  'frame-silver': { name: '은테두리', desc: '국기에 은빛 테두리' },
  'frame-gold': { name: '금테두리', desc: '국기에 금빛 테두리' },
  crown: { name: '왕관', desc: '국기 위에 금 왕관' },
  laurel: { name: '월계관', desc: '국기 아래에 푸른 월계관' },
  swords: { name: '교차한 검', desc: '국기 오른쪽 위에 교차한 두 자루 검' },
  sun: { name: '아르덴의 해', desc: '국기 왼쪽 아래에 떠오르는 해' },
  shield: { name: '방패', desc: '국기 오른쪽 아래에 은빛 방패' },
  gem: { name: '지혜의 보석', desc: '국기 위 가운데에 푸른 보석' },
};

// x: { n: 나라 (n.lands: 가진 땅 수, n.area: 영토 넓이 비율 합), s: nationStats 결과, wonders: 보유 불가사의 수, joint: 혜택 받는 공동 프로젝트 수 }
export const ACHIEVEMENTS = [
  { id: 'first_nation', first: true, name: '최초의 나라', desc: '세계에서 가장 먼저 나라를 세웠어요.', title: '개척자', deco: 'star',
    test: () => true },
  { id: 'first_trade', first: true, name: '첫 번째 악수', desc: '세계 최초로 다른 나라와 무역 협정을 맺었어요.', title: '평화의 사절', deco: 'frame-silver',
    test: (x) => x.n.routes.length > 0 },
  { id: 'first_wonder', first: true, name: '최초의 불가사의', desc: '세계 최초로 불가사의를 완공했어요 (공동 프로젝트 포함).', title: '위대한 건설자', deco: 'crown',
    test: (x) => x.wonders > 0 },
  { id: 'first_empire', first: true, name: '최초의 제국', desc: '세계 최초로 제국의 수도가 되었어요.', title: '황제', deco: 'frame-gold',
    test: (x) => x.n.stage >= 4 },
  { id: 'first_alliance', first: true, name: '최초의 동맹', desc: '세계 최초로 다른 나라와 동맹을 맺었어요.', title: '맹약의 군주', deco: 'laurel',
    test: (x) => (x.war?.allies || 0) > 0 },
  { id: 'first_victory', first: true, name: '최초의 승전', desc: '세계 최초로 전쟁에서 이겼어요 (평화 협정으로 이긴 쪽).', title: '승리의 군주', deco: 'swords',
    test: (x) => (x.war?.wins || 0) > 0 },
  { id: 'first_arden', first: true, name: '아르덴의 첫 깃발', desc: '세계 최초로 새 대륙 아르덴에 땅을 가졌어요 (나라를 세우거나 영토를 넓혀서).', title: '아르덴의 개척자', deco: 'sun',
    test: (x) => (x.geo?.subdiv || 0) > 0 },

  { id: 'city', name: '대도시의 꿈', desc: '도시를 대도시로 발전시켰어요.', title: '도시 설계자',
    test: (x) => x.n.stage >= 2, progress: (x) => [x.n.stage, 2, '도시 단계'] },
  { id: 'builder', name: '부지런한 건설', desc: '건물 레벨 합계 20을 넘었어요.', title: '건축가',
    test: (x) => x.s.levels >= 20, progress: (x) => [x.s.levels, 20, '건물 레벨'] },
  { id: 'scholar', name: '지식의 탑', desc: '기술 10개를 연구했어요.', title: '현자', deco: 'star',
    test: (x) => x.s.techCount >= 10, progress: (x) => [x.s.techCount, 10, '기술'] },
  { id: 'people', name: '함께하는 나라', desc: '주민 3명이 모였어요.', title: '민중의 지도자',
    test: (x) => x.s.citizens >= 3, progress: (x) => [x.s.citizens, 3, '주민'] },
  { id: 'populous', name: '번성한 나라', desc: '인구 50만을 넘었어요.', title: '번영의 군주',
    test: (x) => x.s.pop >= 50, progress: (x) => [x.s.pop, 50, '인구(만)'] },
  { id: 'trader', name: '무역 실적 1,000', desc: '무역으로 금화 1,000개를 벌었어요.', title: '상인',
    test: (x) => (x.n.totals?.trade || 0) >= 1000, progress: (x) => [x.n.totals?.trade || 0, 1000, '무역 금화'] },
  { id: 'rich', name: '황금 국고', desc: '국고에 금화 5,000개를 모았어요.', title: '부호',
    test: (x) => (x.n.res.gold || 0) >= 5000, progress: (x) => [x.n.res.gold || 0, 5000, '금화'] },
  { id: 'fortress', name: '난공불락', desc: '방어력 200을 넘었어요.', title: '수호자', deco: 'frame-silver',
    test: (x) => x.s.defense >= 200, progress: (x) => [x.s.defense, 200, '방어력'] },
  { id: 'wonder', name: '불가사의의 주인', desc: '불가사의를 하나 이상 가졌어요.', title: '경이의 주인', deco: 'crown',
    test: (x) => x.wonders > 0, progress: (x) => [x.wonders, 1, '불가사의'] },
  { id: 'together', name: '공동 번영', desc: '공동 프로젝트를 함께 완공해서 혜택을 받고 있어요.', title: '화합의 상징',
    test: (x) => x.joint > 0, progress: (x) => [x.joint, 1, '공동 프로젝트'] },
  { id: 'landlord', name: '넓어진 영토', desc: '땅 4개(수도 포함)를 가진 나라가 되었어요.', title: '대영주',
    test: (x) => (x.n.lands || 1) >= 4, progress: (x) => [x.n.lands || 1, 4, '땅'] },
  { id: 'veteran', name: '백전노장', desc: '전쟁에서 3번 이겼어요.', title: '백전노장', deco: 'swords',
    test: (x) => (x.war?.wins || 0) >= 3, progress: (x) => [x.war?.wins || 0, 3, '승전'] },
  { id: 'bulwark', name: '철벽 수비', desc: '우리 땅을 지키는 전투에서 10번 이겼어요.', title: '철벽',
    test: (x) => (x.war?.defended || 0) >= 10, progress: (x) => [x.war?.defended || 0, 10, '방어 성공'] },
  { id: 'allies3', name: '굳건한 동맹', desc: '동맹국 3개 나라와 함께하고 있어요.', title: '동맹의 중심',
    test: (x) => (x.war?.allies || 0) >= 3, progress: (x) => [x.war?.allies || 0, 3, '동맹국'] },
  { id: 'storyteller', name: '우리 나라 이야기', desc: '나라 소개를 썼어요 (국가 정보 탭).', title: '이야기꾼',
    test: (x) => !!(x.n.desc && x.n.desc.trim()) },
  { id: 'stockpile', name: '든든한 곳간', desc: '식량·목재·광물을 각각 1,500개 넘게 모았어요.', title: '살림꾼',
    test: (x) => fewest(x) >= 1500, progress: (x) => [fewest(x), 1500, '가장 적은 자원'] },
  { id: 'workforce', name: '일꾼의 나라', desc: '일꾼 20명이 함께 일하고 있어요.', title: '일꾼들의 벗',
    test: (x) => (x.n.workers || 0) >= 20, progress: (x) => [x.n.workers || 0, 20, '일꾼'] },
  { id: 'full_speed', name: '쉬지 않는 공방', desc: '생산 가속을 최고 레벨까지 올렸어요.', title: '시간의 지배자',
    test: (x) => (x.n.speed || 0) >= SPEED.length - 1, progress: (x) => [x.n.speed || 0, SPEED.length - 1, '생산 가속 레벨'] },
  { id: 'empire', name: '제국의 꿈', desc: '도시를 제국의 수도로 발전시켰어요.', title: '대제',
    test: (x) => x.n.stage >= 4, progress: (x) => [x.n.stage, 4, '도시 단계'] },
  { id: 'sage', name: '모든 지식', desc: `기술 ${TECHS.length}개를 모두 연구했어요.`, title: '박학다식', deco: 'gem',
    test: (x) => x.s.techCount >= TECHS.length, progress: (x) => [x.s.techCount, TECHS.length, '기술'] },
  { id: 'explorer', name: '두 대륙의 영주', desc: '서로 다른 두 대륙에 땅을 가졌어요 (바다 건너 영토 확장).', title: '탐험가',
    test: (x) => (x.geo?.conts || 0) >= 2, progress: (x) => [x.geo?.conts || 1, 2, '대륙'] },
  { id: 'province', name: '지방 통일', desc: '아르덴 대륙에서 한 지방의 지역을 모두 차지했어요.', title: '지방의 주인', deco: 'shield',
    test: (x) => (x.geo?.prov || 0) >= 1, progress: (x) => [x.geo?.best?.[0] || 0, x.geo?.best?.[1] || 4, '한 지방의 지역'] },
  { id: 'week_kingdom', name: '일주일 왕국', desc: '나라를 세운 지 7일이 지났어요.', title: '오랜 왕실',
    test: (x) => nowOf(x) - (x.n.founded || nowOf(x)) >= 7 * DAY, progress: (x) => [Math.max(0, Math.floor((nowOf(x) - (x.n.founded || nowOf(x))) / DAY)), 7, '일'] },

  { id: 'trade_king', holder: true, name: '최대 무역 실적', desc: '세계에서 무역으로 가장 많은 금화를 번 나라가 갖는 칭호예요. 1위가 바뀌면 옮겨 가요.', title: '무역왕', deco: 'frame-gold',
    score: (x) => x.n.totals?.trade || 0 },
  { id: 'land_king', holder: true, name: '가장 넓은 영토', desc: '땅을 2개 이상 가진 나라 가운데 영토가 가장 넓은 나라가 갖는 칭호예요.', title: '대지의 군주', deco: 'frame-silver',
    score: (x) => ((x.n.lands || 1) >= 2 ? x.n.area || 0 : 0) },
  { id: 'peace_keeper', holder: true, name: '가장 오랫동안 평화를 유지한 나라', desc: '지금 전쟁 중이 아닌 나라 가운데 가장 오래 평화를 지킨 나라가 갖는 칭호예요 (전쟁을 하면 처음부터 다시 세요).', title: '평화의 수호자', deco: 'laurel',
    score: (x) => (x.war && !x.war.atWar && x.war.peaceSince ? Date.now() - x.war.peaceSince : 0) },
  { id: 'eldest', holder: true, name: '가장 오래된 나라', desc: '지금 남아 있는 나라 가운데 가장 먼저 세워진 나라가 갖는 칭호예요.', title: '유서 깊은 왕국',
    score: (x) => -(x.n.founded || 0), min: -Infinity },
  { id: 'realm_king', holder: true, name: '가장 많은 땅', desc: '땅을 3개 이상 가진 나라 가운데 땅(수도와 영지) 수가 가장 많은 나라가 갖는 칭호예요. 같으면 먼저 세운 나라가 가져요.', title: '만방의 군주', deco: 'frame-silver',
    score: (x) => ((x.n.lands || 1) >= 3 ? x.n.lands : 0) },
];
export const ACH = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a]));

// 이 나라가 고를 수 있는 칭호와 장식
// mine: { list: [{ id, at }] }, holders: { 업적 id: pid }
export function rewardsOf(pid, mine, holders) {
  const ids = new Set((mine?.list || []).map((x) => x.id));
  for (const [id, p] of Object.entries(holders || {})) if (p === pid) ids.add(id);
  const titles = [], decos = new Set();
  for (const a of ACHIEVEMENTS) {
    if (!ids.has(a.id)) continue;
    if (a.title) titles.push({ id: a.id, title: a.title });
    if (a.deco) decos.add(a.deco);
  }
  return { titles, decos: [...decos] };
}

// 지금 보여 줄 칭호 글자 (고른 칭호가 더는 없으면 보여 주지 않아요)
export function titleText(pid, mine, holders) {
  if (!mine || !mine.title) return null;
  const r = rewardsOf(pid, mine, holders);
  const t = r.titles.find((x) => x.id === mine.title);
  return t ? t.title : null;
}
export function decoOf(pid, mine, holders) {
  if (!mine || !mine.deco) return null;
  return rewardsOf(pid, mine, holders).decos.includes(mine.deco) ? mine.deco : null;
}
