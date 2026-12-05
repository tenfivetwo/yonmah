// 牌の絵（一般的な麻雀牌の図柄を SVG で描く）
// viewBox は 30×40。筒子は丸、索子は竹、一索は鳥、萬子は漢数字＋赤い「萬」、字牌は漢字
(function (root) {
  'use strict';
  const BLUE = '#1d4f9c', GREEN = '#17803a', RED = '#cc2a22', BLACK = '#1b1b1b';
  const NUM = ['一', '二', '三', '四', '伍', '六', '七', '八', '九'];
  const svg = (body) => `<svg viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${body}</svg>`;

  // ───── 筒子 ─────
  function pin(x, y, r, c) {
    return `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>` +
      `<circle cx="${x}" cy="${y}" r="${r * 0.7}" fill="#fff"/>` +
      `<circle cx="${x}" cy="${y}" r="${r * 0.5}" fill="${c}"/>` +
      `<circle cx="${x}" cy="${y}" r="${r * 0.18}" fill="#fff"/>`;
  }
  function pinFace(n, red) {
    const R = red ? RED : null;
    const c = (col) => R || col;
    switch (n) {
      case 1: {
        let s = `<circle cx="15" cy="20" r="12" fill="${c(GREEN)}"/><circle cx="15" cy="20" r="10.4" fill="#fff"/>`;
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          s += `<circle cx="${(15 + Math.cos(a) * 8.6).toFixed(2)}" cy="${(20 + Math.sin(a) * 8.6).toFixed(2)}" r="1.25" fill="${c(BLUE)}"/>`;
        }
        s += `<circle cx="15" cy="20" r="6" fill="${c(RED)}"/><circle cx="15" cy="20" r="4" fill="#fff"/><circle cx="15" cy="20" r="2.6" fill="${c(RED)}"/><circle cx="15" cy="20" r="0.9" fill="#fff"/>`;
        return s;
      }
      case 2: return pin(15, 10.5, 6.8, c(GREEN)) + pin(15, 29.5, 6.8, c(BLUE));
      case 3: return pin(7.5, 8, 5.4, c(BLUE)) + pin(15, 20, 5.4, c(RED)) + pin(22.5, 32, 5.4, c(GREEN));
      case 4: return pin(8.5, 11, 5.8, c(BLUE)) + pin(21.5, 11, 5.8, c(GREEN)) + pin(8.5, 29, 5.8, c(GREEN)) + pin(21.5, 29, 5.8, c(BLUE));
      case 5: return pin(8, 9, 5.2, c(BLUE)) + pin(22, 9, 5.2, c(GREEN)) + pin(15, 20, 5.2, c(RED)) + pin(8, 31, 5.2, c(GREEN)) + pin(22, 31, 5.2, c(BLUE));
      case 6: return pin(8.5, 8, 4.8, c(GREEN)) + pin(21.5, 8, 4.8, c(GREEN)) +
        pin(8.5, 21.5, 4.8, c(RED)) + pin(21.5, 21.5, 4.8, c(RED)) + pin(8.5, 32.5, 4.8, c(RED)) + pin(21.5, 32.5, 4.8, c(RED));
      case 7: return pin(6, 5.5, 4, c(GREEN)) + pin(15, 9, 4, c(GREEN)) + pin(24, 12.5, 4, c(GREEN)) +
        pin(9, 22.5, 4.3, c(RED)) + pin(21, 22.5, 4.3, c(RED)) + pin(9, 33, 4.3, c(RED)) + pin(21, 33, 4.3, c(RED));
      case 8: {
        let s = '';
        for (const y of [5.5, 15, 25, 34.5]) s += pin(8.5, y, 4.3, c(BLUE)) + pin(21.5, y, 4.3, c(BLUE));
        return s;
      }
      case 9: {
        const cols = [BLUE, RED, GREEN];
        let s = '';
        [7.5, 20, 32.5].forEach((y, i) => { for (const x of [6, 15, 24]) s += pin(x, y, 4.2, c(cols[i])); });
        return s;
      }
    }
    return '';
  }

  // ───── 索子 ─────
  function stick(x, y, col, h = 10, rot = 0) {
    const w = 4.4;
    return `<g transform="translate(${x} ${y}) rotate(${rot})">` +
      `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="1.6" fill="${col}"/>` +
      `<rect x="${-w / 2 - 0.3}" y="-0.6" width="${w + 0.6}" height="1.2" rx="0.6" fill="${col}"/>` +
      `<rect x="-0.4" y="${-h / 2 + 1.1}" width="0.8" height="${h / 2 - 2}" fill="#fff" opacity=".75"/>` +
      `<rect x="-0.4" y="0.9" width="0.8" height="${h / 2 - 2}" fill="#fff" opacity=".75"/>` +
      '</g>';
  }
  function bird() {
    return `<g>` +
      // 尾
      `<ellipse cx="9" cy="27" rx="2.4" ry="8" transform="rotate(-40 9 27)" fill="${GREEN}"/>` +
      `<ellipse cx="10.5" cy="31" rx="2.4" ry="7.5" transform="rotate(-12 10.5 31)" fill="${BLUE}"/>` +
      `<ellipse cx="13" cy="33" rx="2.2" ry="6.5" transform="rotate(12 13 33)" fill="${GREEN}"/>` +
      `<circle cx="4.6" cy="22.5" r="1.4" fill="${RED}"/><circle cx="7.6" cy="37" r="1.4" fill="${RED}"/><circle cx="14.6" cy="38.2" r="1.3" fill="${RED}"/>` +
      // 胴と羽
      `<ellipse cx="17.5" cy="22" rx="6" ry="8.2" fill="${GREEN}"/>` +
      `<ellipse cx="16.6" cy="23.5" rx="3.4" ry="5.6" fill="${BLUE}"/>` +
      `<path d="M14.6 21 q2 1.5 4 0 M14.8 24 q1.8 1.4 3.6 0" stroke="#fff" stroke-width=".7" fill="none"/>` +
      // 首と頭
      `<ellipse cx="20.5" cy="13.5" rx="2.6" ry="4" fill="${GREEN}"/>` +
      `<circle cx="21.2" cy="9.6" r="3.4" fill="${GREEN}"/>` +
      `<path d="M19.6 6.6 q0.6 -3 2.6 -3.6 q-0.4 2.2 0.6 3.2 z" fill="${RED}"/>` +
      `<circle cx="22.2" cy="9" r="1.1" fill="#fff"/><circle cx="22.4" cy="9" r="0.55" fill="${BLACK}"/>` +
      `<path d="M24.3 9.6 L28 10.8 L24.3 11.8 z" fill="#e0901c"/>` +
      // 脚
      `<path d="M16 29.6 L14.6 35 M19.2 29.6 L20.4 35 M13 35 h3.4 M19 35 h3.4" stroke="${RED}" stroke-width="1" stroke-linecap="round"/>` +
      `</g>`;
  }
  function souFace(n, red) {
    const g = red ? RED : GREEN;
    const r = RED;
    switch (n) {
      case 1: return bird();
      case 2: return stick(15, 11, g, 13) + stick(15, 29, g, 13);
      case 3: return stick(15, 11, g, 13) + stick(9, 29, g, 13) + stick(21, 29, g, 13);
      case 4: return stick(9, 11, g, 13) + stick(21, 11, g, 13) + stick(9, 29, g, 13) + stick(21, 29, g, 13);
      case 5: return stick(7.5, 10, g, 12) + stick(22.5, 10, g, 12) + stick(15, 20, r, 12) + stick(7.5, 30, g, 12) + stick(22.5, 30, g, 12);
      case 6: return [6.5, 15, 23.5].map((x) => stick(x, 11, g, 13) + stick(x, 29, g, 13)).join('');
      case 7: return stick(15, 6.5, r, 10) + [6.5, 15, 23.5].map((x) => stick(x, 20, g, 10) + stick(x, 33, g, 10)).join('');
      case 8: {
        const xs = [5.5, 12, 18, 24.5];
        const top = [18, -18, 18, -18], bot = [-18, 18, -18, 18];
        return xs.map((x, i) => stick(x, 11, g, 13, top[i]) + stick(x, 29, g, 13, bot[i])).join('');
      }
      case 9: return [7.5, 20, 32.5].map((y) => stick(6.5, y, g, 10.5) + stick(15, y, r, 10.5) + stick(23.5, y, g, 10.5)).join('');
    }
    return '';
  }

  // ───── 萬子・字牌 ─────
  const FONT = '"Hiragino Mincho ProN","Yu Mincho","YuMincho","MS Mincho","Noto Serif JP",serif';
  function text(x, y, size, col, s, weight = 900) {
    return `<text x="${x}" y="${y}" font-size="${size}" fill="${col}" font-family='${FONT}' font-weight="${weight}" text-anchor="middle" dominant-baseline="central">${s}</text>`;
  }
  function manFace(n, red) {
    return text(15, 11, 17, red ? RED : BLACK, NUM[n - 1]) + text(15, 29, 17, RED, '萬');
  }
  function honorFace(i) {
    if (i === 4) return `<rect x="5" y="6.5" width="20" height="27" rx="2" fill="none" stroke="${BLUE}" stroke-width="2.2"/><rect x="8.3" y="9.8" width="13.4" height="20.4" rx="1" fill="none" stroke="${BLUE}" stroke-width=".8"/>`;
    const ch = ['東', '南', '西', '北', '', '發', '中'][i];
    const col = i === 5 ? GREEN : i === 6 ? RED : BLACK;
    return text(15, 20, 22, col, ch);
  }

  const cache = new Map();
  function faceSVG(kind, red) {
    const key = kind + (red ? 'r' : '');
    if (cache.has(key)) return cache.get(key);
    let body;
    if (kind < 9) body = manFace(kind + 1, red);
    else if (kind < 18) body = pinFace(kind - 8, red);
    else if (kind < 27) body = souFace(kind - 17, red);
    else body = honorFace(kind - 27);
    const s = svg(body);
    cache.set(key, s);
    return s;
  }

  root.MJTiles = { faceSVG };
})(typeof window !== 'undefined' ? window : globalThis);
