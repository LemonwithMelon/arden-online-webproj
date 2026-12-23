// 나라 주인 기록을 모두 지웁니다. 서버를 끈 상태에서 실행하세요:  npm run reset
// 계정(아이디·비밀번호)은 남겨 두어서, 다시 로그인하면 닉네임부터 새로 정해요. 공지사항(notices.json)도 남겨요.
// 계정까지 모두 지우려면:  npm run reset -- --accounts
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const DATA_DIR = process.env.DATA_DIR || join(dirname(fileURLToPath(import.meta.url)), '..', 'data');
rmSync(join(DATA_DIR, 'state.json'), { force: true });
rmSync(join(DATA_DIR, 'chronicle.json'), { force: true });
rmSync(join(DATA_DIR, 'chat.json'), { force: true });
const all = process.argv.includes('--accounts');
if (all) rmSync(join(DATA_DIR, 'accounts.json'), { force: true });
console.log('모든 나라가 다시 빈 땅이 되었어요. 불가사의·업적·전쟁·연대기·채팅도 처음부터 시작해요.');
console.log(all ? '계정도 모두 지웠어요. 모두 회원가입부터 다시 해요.' : '계정은 남겨 두었어요. 로그인하면 닉네임부터 다시 정해요.');
console.log('공지사항은 그대로 남아 있어요 (지우려면 data/notices.json 을 지우세요).');
