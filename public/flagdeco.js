// 국기 장식: 32x20 칸짜리 국기 위에 픽셀로 그려요 (패널의 작은 국기와 지구본 깃발이 함께 써요)
const GOLD = '#ffcf3f', GOLD_DARK = '#b8860b', SILVER = '#e3e8f0', SILVER_DARK = '#8b95a7';

function px(ctx, pattern, x0, y0, colors) {
  pattern.forEach((row, y) => [...row].forEach((ch, x) => {
    if (colors[ch]) { ctx.fillStyle = colors[ch]; ctx.fillRect(x0 + x, y0 + y, 1, 1); }
  }));
}
const STAR = ['..o..', '.oXo.', 'oXXXo', '.oXo.', '.o.o.'];
const CROWN = ['X..X..X', 'XX.X.XX', 'XXXXXXX', 'ooooooo'];
const LAUREL = ['o.........o', 'Xo.......oX', '.Xo.....oX.', '..XXo.oXX..', '....XXX....'];
const SWORDS = ['X.....X', '.X...X.', '..X.X..', '...X...', '..X.X..', '.o...o.', 'o.....o'];
const GREEN = '#4ade80', GREEN_DARK = '#15803d';
const SUN = ['...o...', '.o.X.o.', '..XXX..', 'oXXXXXo', '..XXX..', '.o.X.o.', '...o...'];
const SHIELD = ['ddddddddd', 'dXXXoXXXd', 'dXXXoXXXd', 'dXoooooXd', 'dXXXoXXXd', 'dXXXoXXXd', '.dXXoXXd.', '..dXXXd..', '...dXd...', '....d....'];
const GEM = ['.XXX.', 'XoXoX', '.XoX.', '..X..'];

export function drawDeco(ctx, deco, w = 32, h = 20) {
  if (!deco) return;
  if (deco === 'frame-gold' || deco === 'frame-silver') {
    const [c, d] = deco === 'frame-gold' ? [GOLD, GOLD_DARK] : [SILVER, SILVER_DARK];
    ctx.fillStyle = d;
    ctx.fillRect(0, 0, w, 1); ctx.fillRect(0, h - 1, w, 1); ctx.fillRect(0, 0, 1, h); ctx.fillRect(w - 1, 0, 1, h);
    ctx.fillStyle = c;
    ctx.fillRect(1, 1, w - 2, 1); ctx.fillRect(1, h - 2, w - 2, 1); ctx.fillRect(1, 1, 1, h - 2); ctx.fillRect(w - 2, 1, 1, h - 2);
  } else if (deco === 'star') {
    px(ctx, STAR, 1, 1, { X: GOLD, o: GOLD_DARK });
  } else if (deco === 'crown') {
    px(ctx, CROWN, Math.floor(w / 2) - 3, 1, { X: GOLD, o: GOLD_DARK });
  } else if (deco === 'laurel') {
    px(ctx, LAUREL, Math.floor(w / 2) - 5, h - 6, { X: GREEN, o: GREEN_DARK });
  } else if (deco === 'swords') {
    px(ctx, SWORDS, w - 8, 1, { X: SILVER, o: GOLD_DARK });
  } else if (deco === 'sun') {
    px(ctx, SUN, 1, h - 8, { X: '#ffb020', o: '#ffe08a' });
  } else if (deco === 'shield') {
    px(ctx, SHIELD, w - 10, h - 11, { X: SILVER, o: GOLD, d: '#334155' });
  } else if (deco === 'gem') {
    px(ctx, GEM, Math.floor(w / 2) - 2, 1, { X: '#38bdf8', o: '#e0f2fe' });
  }
}
