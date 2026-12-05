// 麻雀の計算部（画面に依存しない）
// 牌の種類 kind: 0-8 萬子1-9 / 9-17 筒子 / 18-26 索子 / 27-30 東南西北 / 31-33 白發中
// 牌そのもの id: 0-135（kind = id >> 2）。赤ドラは 16, 52, 88（各5の1枚目）
(function (root) {
  'use strict';

  const NUM = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const SUIT = ['萬', '筒', '索'];
  const HONOR = ['東', '南', '西', '北', '白', '發', '中'];
  const YAOCHU = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
  const RED_IDS = [16, 52, 88];

  const kindOf = (id) => id >> 2;
  const isHonor = (k) => k >= 27;
  const isYaochu = (k) => k >= 27 || k % 9 === 0 || k % 9 === 8;
  const isTerminal = (k) => k < 27 && (k % 9 === 0 || k % 9 === 8);
  const isDragon = (k) => k >= 31;
  const isWind = (k) => k >= 27 && k <= 30;

  function kindName(k) {
    return k < 27 ? NUM[k % 9] + SUIT[(k / 9) | 0] : HONOR[k - 27];
  }

  function toCounts(ids) {
    const c = new Array(34).fill(0);
    for (const id of ids) c[id >> 2]++;
    return c;
  }

  // ドラ表示牌 → ドラ
  function doraOf(ind) {
    if (ind < 27) return ((ind / 9) | 0) * 9 + ((ind % 9) + 1) % 9;
    if (ind < 31) return 27 + ((ind - 27 + 1) % 4);
    return 31 + ((ind - 31 + 1) % 3);
  }

  // 鳴いた面子の牌の種類（4枚または3枚）
  function meldKinds(m) {
    if (m.type === 'chi') return [m.kind, m.kind + 1, m.kind + 2];
    if (m.type === 'pon') return [m.kind, m.kind, m.kind];
    return [m.kind, m.kind, m.kind, m.kind];
  }
  const isKanType = (t) => t === 'minkan' || t === 'ankan' || t === 'kakan';

  // ───────── 向聴数 ─────────
  function shantenNormal(c, meldCount) {
    let best = 8;
    let M = meldCount, T = 0, P = 0;
    function dfs(i) {
      while (i < 34 && c[i] === 0) i++;
      if (i >= 34) {
        const t = Math.min(T, 4 - M);
        const s = 8 - 2 * M - t - P;
        if (s < best) best = s;
        return;
      }
      // これ以上どう組んでも best を下回れないなら打ち切る
      if (c[i] >= 3) { c[i] -= 3; M++; dfs(i); M--; c[i] += 3; }
      if (i < 27 && i % 9 <= 6 && c[i + 1] && c[i + 2]) {
        c[i]--; c[i + 1]--; c[i + 2]--; M++; dfs(i); M--; c[i]++; c[i + 1]++; c[i + 2]++;
      }
      if (c[i] >= 2) {
        if (!P) { c[i] -= 2; P = 1; dfs(i); P = 0; c[i] += 2; }
        c[i] -= 2; T++; dfs(i); T--; c[i] += 2;
      }
      if (i < 27) {
        if (i % 9 <= 7 && c[i + 1]) { c[i]--; c[i + 1]--; T++; dfs(i); T--; c[i]++; c[i + 1]++; }
        if (i % 9 <= 6 && c[i + 2]) { c[i]--; c[i + 2]--; T++; dfs(i); T--; c[i]++; c[i + 2]++; }
      }
      const save = c[i]; c[i] = 0; dfs(i + 1); c[i] = save;
    }
    dfs(0);
    return best;
  }

  function shantenChiitoi(c) {
    let pairs = 0, kinds = 0;
    for (let k = 0; k < 34; k++) if (c[k] > 0) { kinds++; if (c[k] >= 2) pairs++; }
    return 6 - pairs + Math.max(0, 7 - kinds);
  }

  function shantenKokushi(c) {
    let kinds = 0, pair = 0;
    for (const k of YAOCHU) if (c[k] > 0) { kinds++; if (c[k] >= 2) pair = 1; }
    return 13 - kinds - pair;
  }

  function shanten(c, meldCount) {
    let s = shantenNormal(c, meldCount);
    if (meldCount === 0) s = Math.min(s, shantenChiitoi(c), shantenKokushi(c));
    return s;
  }

  // ───────── 和了の形 ─────────
  function enumSets(c, i, sets, out, pair) {
    while (i < 34 && c[i] === 0) i++;
    if (i === 34) { out.push({ pair, sets: sets.slice() }); return; }
    if (c[i] >= 3) {
      c[i] -= 3; sets.push({ t: 'k', k: i }); enumSets(c, i, sets, out, pair); sets.pop(); c[i] += 3;
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      sets.push({ t: 's', k: i }); enumSets(c, i, sets, out, pair); sets.pop();
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  }

  // 手の内（3n+2枚）を 雀頭＋面子 に分ける全通り
  function decompose(c) {
    const out = [];
    for (let p = 0; p < 34; p++) {
      if (c[p] < 2) continue;
      c[p] -= 2;
      enumSets(c, 0, [], out, p);
      c[p] += 2;
    }
    return out;
  }

  function isChiitoi(c) {
    let pairs = 0;
    for (let k = 0; k < 34; k++) { if (c[k] === 2) pairs++; else if (c[k] !== 0) return false; }
    return pairs === 7;
  }

  function isKokushi(c) {
    let total = 0, pair = false;
    for (const k of YAOCHU) { if (c[k] === 0) return false; if (c[k] === 2) pair = true; total += c[k]; }
    return pair && total === 14;
  }

  function sum(c) { let s = 0; for (const x of c) s += x; return s; }

  function isAgari(c, meldCount) {
    if (sum(c) % 3 !== 2) return false;
    if (meldCount === 0 && (isChiitoi(c) || isKokushi(c))) return true;
    return decompose(c).length > 0;
  }

  // 13枚（3n+1）の待ち。手の内に4枚ある牌は待ちにしない
  function waits(c, meldCount) {
    const w = [];
    for (let k = 0; k < 34; k++) {
      if (c[k] >= 4) continue;
      c[k]++;
      if (isAgari(c, meldCount)) w.push(k);
      c[k]--;
    }
    return w;
  }

  // ───────── 点数 ─────────
  // kiriage：切り上げ満貫（30符4翻・60符3翻を満貫にする）
  function basePoints(han, fu, yakuman, kiriage) {
    if (yakuman) return 8000 * yakuman;
    if (han >= 13) return 8000;
    if (han >= 11) return 6000;
    if (han >= 8) return 4000;
    if (han >= 6) return 3000;
    const b = fu * Math.pow(2, han + 2);
    if (han >= 5 || b >= 2000 || (kiriage && b === 1920)) return 2000;
    return b;
  }

  function limitName(han, fu, yakuman, kiriage) {
    if (yakuman) return yakuman >= 2 ? (yakuman + '倍役満') : '役満';
    if (han >= 13) return '数え役満';
    if (han >= 11) return '三倍満';
    if (han >= 8) return '倍満';
    if (han >= 6) return '跳満';
    const b = fu * Math.pow(2, han + 2);
    if (han >= 5 || b >= 2000 || (kiriage && b === 1920)) return '満貫';
    return '';
  }

  const r100 = (x) => Math.ceil(x / 100) * 100;

  // 支払い額（本場は含まない）
  function payments(base, isDealer, tsumo) {
    if (!tsumo) return { ron: r100(base * (isDealer ? 6 : 4)) };
    if (isDealer) return { all: r100(base * 2) };
    return { dealer: r100(base * 2), other: r100(base) };
  }

  // 全部の牌（手の内＋鳴き）での条件
  function allIn(all, pred) {
    for (let k = 0; k < 34; k++) if (all[k] > 0 && !pred(k)) return false;
    return true;
  }

  function flushYaku(all, menzen) {
    let suit = -1, honors = false;
    for (let k = 0; k < 34; k++) {
      if (!all[k]) continue;
      if (k >= 27) { honors = true; continue; }
      const s = (k / 9) | 0;
      if (suit === -1) suit = s; else if (suit !== s) return null;
    }
    if (suit === -1) return null; // 字一色は別で扱う
    if (honors) return ['混一色', menzen ? 3 : 2];
    return ['清一色', menzen ? 6 : 5];
  }

  const GREEN = new Set([19, 20, 21, 23, 25, 32]);

  // 手の形によらない役満（牌の種類だけで決まるもの）
  function countYakuman(all, ym) {
    if (allIn(all, isHonor)) ym.push(['字一色', 1]);
    if (allIn(all, isTerminal)) ym.push(['清老頭', 1]);
    if (allIn(all, (k) => GREEN.has(k))) ym.push(['緑一色', 1]);
  }

  // ctx:
  //  hand: 手の内の枚数（和了牌を含む 34要素）
  //  melds: [{type:'chi'|'pon'|'minkan'|'ankan'|'kakan', kind}]
  //  win: 和了牌の種類 / tsumo: ツモか
  //  seatWind, roundWind: 27-30
  //  riichi, doubleRiichi, ippatsu, haitei, houtei, rinshan, chankan, tenhou, chiihou
  //  dora: ドラの種類の配列 / ura: 裏ドラの種類の配列 / aka: 赤ドラの枚数 / kiriage: 切り上げ満貫
  // 戻り値: 最も高い解釈 {yaku:[[名前,翻]], han, fu, yakuman, base, limit} 役なしは null
  function evaluate(ctx) {
    const c = ctx.hand.slice();
    const melds = ctx.melds || [];
    const menzen = melds.every((m) => m.type === 'ankan');
    const all = c.slice();
    for (const m of melds) for (const k of meldKinds(m)) all[k]++;

    const sit = [];
    if (ctx.doubleRiichi) sit.push(['ダブル立直', 2]);
    else if (ctx.riichi) sit.push(['立直', 1]);
    if (ctx.ippatsu) sit.push(['一発', 1]);
    if (ctx.tsumo && menzen) sit.push(['門前清自摸和', 1]);
    if (ctx.haitei) sit.push(['海底摸月', 1]);
    if (ctx.houtei) sit.push(['河底撈魚', 1]);
    if (ctx.rinshan) sit.push(['嶺上開花', 1]);
    if (ctx.chankan) sit.push(['槍槓', 1]);
    const sitYm = [];
    if (ctx.tenhou) sitYm.push(['天和', 1]);
    if (ctx.chiihou) sitYm.push(['地和', 1]);

    const cands = [];

    function finish(yaku, ym, fu) {
      if (ym.length) {
        const list = sitYm.concat(ym);
        const n = list.reduce((a, y) => a + y[1], 0);
        return { yaku: list, han: 0, fu: 0, yakuman: n, base: basePoints(0, 0, n), limit: limitName(0, 0, n) };
      }
      if (sitYm.length) {
        const n = sitYm.length;
        return { yaku: sitYm.slice(), han: 0, fu: 0, yakuman: n, base: basePoints(0, 0, n), limit: limitName(0, 0, n) };
      }
      const list = sit.concat(yaku);
      let han = list.reduce((a, y) => a + y[1], 0);
      if (han === 0) return null;
      let dora = 0;
      for (const d of ctx.dora || []) dora += all[d];
      if (dora) { list.push(['ドラ', dora]); han += dora; }
      if (ctx.aka) { list.push(['赤ドラ', ctx.aka]); han += ctx.aka; }
      if (ctx.riichi || ctx.doubleRiichi) {
        let ura = 0;
        for (const d of ctx.ura || []) ura += all[d];
        list.push(['裏ドラ', ura]); han += ura;
      }
      return { yaku: list, han, fu, yakuman: 0, base: basePoints(han, fu, 0, ctx.kiriage), limit: limitName(han, fu, 0, ctx.kiriage) };
    }

    // 国士無双
    if (melds.length === 0 && isKokushi(c)) {
      const r = finish([], [['国士無双', 1]], 0);
      if (r) cands.push(r);
    }

    // 七対子
    if (melds.length === 0 && isChiitoi(c)) {
      const yaku = [['七対子', 2]];
      const ym = [];
      if (allIn(all, isHonor)) ym.push(['字一色', 1]);
      if (allIn(all, (k) => !isYaochu(k))) yaku.push(['断幺九', 1]);
      if (allIn(all, isYaochu)) yaku.push(['混老頭', 2]);
      const f = flushYaku(all, true);
      if (f) yaku.push(f);
      const r = finish(yaku, ym, 25);
      if (r) cands.push(r);
    }

    // 通常の形
    const seat = ctx.seatWind, round = ctx.roundWind;
    const isYakuhai = (k) => k >= 31 || k === seat || k === round;
    for (const d of decompose(c)) {
      // 和了牌がどこに入ったか（待ちの形）の候補
      const waitsList = [];
      if (d.pair === ctx.win) waitsList.push({ type: 'tanki', idx: -1 });
      d.sets.forEach((s, i) => {
        if (s.t === 'k' && s.k === ctx.win) waitsList.push({ type: 'shanpon', idx: i });
        if (s.t === 's' && ctx.win >= s.k && ctx.win <= s.k + 2) {
          let type;
          if (ctx.win === s.k + 1) type = 'kanchan';
          else if (ctx.win === s.k) type = (s.k % 9 === 6) ? 'penchan' : 'ryanmen';
          else type = (s.k % 9 === 0) ? 'penchan' : 'ryanmen';
          waitsList.push({ type, idx: i });
        }
      });

      for (const w of waitsList) {
        const sets = d.sets.map((s, i) => ({
          t: s.t, k: s.k, kan: false,
          concealed: !(s.t === 'k' && w.type === 'shanpon' && w.idx === i && !ctx.tsumo),
        }));
        for (const m of melds) {
          sets.push({ t: m.type === 'chi' ? 's' : 'k', k: m.kind, kan: isKanType(m.type), concealed: m.type === 'ankan' });
        }
        const shun = sets.filter((s) => s.t === 's');
        const kous = sets.filter((s) => s.t === 'k');
        const pair = d.pair;
        const yaku = [], ym = [];

        const pinfu = menzen && shun.length === 4 && !isYakuhai(pair) && w.type === 'ryanmen';
        if (pinfu) yaku.push(['平和', 1]);
        if (allIn(all, (k) => !isYaochu(k))) yaku.push(['断幺九', 1]);
        if (menzen) {
          const cnt = {};
          for (const s of shun) cnt[s.k] = (cnt[s.k] || 0) + 1;
          let pairs = 0;
          for (const v of Object.values(cnt)) pairs += Math.floor(v / 2);
          if (pairs >= 2) yaku.push(['二盃口', 3]);
          else if (pairs === 1) yaku.push(['一盃口', 1]);
        }
        for (const s of kous) {
          if (s.k >= 31) yaku.push(['役牌 ' + kindName(s.k), 1]);
          if (s.k === seat) yaku.push(['自風 ' + kindName(s.k), 1]);
          if (s.k === round) yaku.push(['場風 ' + kindName(s.k), 1]);
        }
        const hasShun = (k) => shun.some((s) => s.k === k);
        const hasKou = (k) => kous.some((s) => s.k === k);
        for (let n = 0; n < 7; n++) {
          if (hasShun(n) && hasShun(9 + n) && hasShun(18 + n)) { yaku.push(['三色同順', menzen ? 2 : 1]); break; }
        }
        for (let su = 0; su < 3; su++) {
          if (hasShun(su * 9) && hasShun(su * 9 + 3) && hasShun(su * 9 + 6)) { yaku.push(['一気通貫', menzen ? 2 : 1]); break; }
        }
        const setYaochu = (s) => (s.t === 's' ? (s.k % 9 === 0 || s.k % 9 === 6) : isYaochu(s.k));
        if (shun.length > 0 && sets.every(setYaochu) && isYaochu(pair)) {
          if (allIn(all, (k) => !isHonor(k))) yaku.push(['純全帯幺九', menzen ? 3 : 2]);
          else yaku.push(['混全帯幺九', menzen ? 2 : 1]);
        }
        if (kous.length === 4) yaku.push(['対々和', 2]);
        const ankou = kous.filter((s) => s.concealed).length;
        if (ankou === 4) ym.push([w.type === 'tanki' ? '四暗刻単騎' : '四暗刻', 1]);
        else if (ankou === 3) yaku.push(['三暗刻', 2]);
        for (let n = 0; n < 9; n++) {
          if (hasKou(n) && hasKou(9 + n) && hasKou(18 + n)) { yaku.push(['三色同刻', 2]); break; }
        }
        const kans = sets.filter((s) => s.kan).length;
        if (kans === 4) ym.push(['四槓子', 1]);
        else if (kans === 3) yaku.push(['三槓子', 2]);
        const dragonK = kous.filter((s) => isDragon(s.k)).length;
        if (dragonK === 3) ym.push(['大三元', 1]);
        else if (dragonK === 2 && isDragon(pair)) yaku.push(['小三元', 2]);
        const windK = kous.filter((s) => isWind(s.k)).length;
        if (windK === 4) ym.push(['大四喜', 1]);
        else if (windK === 3 && isWind(pair)) ym.push(['小四喜', 1]);
        if (allIn(all, isYaochu) && !allIn(all, isHonor) && !allIn(all, isTerminal)) yaku.push(['混老頭', 2]);
        const f = flushYaku(all, menzen);
        if (f) yaku.push(f);
        countYakuman(all, ym);
        if (menzen && f && f[0] === '清一色') {
          const su = (pair / 9) | 0;
          const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
          let ok = true;
          for (let n = 0; n < 9; n++) if (c[su * 9 + n] < need[n]) ok = false;
          if (ok) ym.push(['九蓮宝燈', 1]);
        }

        // 符
        let fu;
        if (pinfu) fu = ctx.tsumo ? 20 : 30;
        else {
          fu = 20;
          if (menzen && !ctx.tsumo) fu += 10;
          if (ctx.tsumo) fu += 2;
          for (const s of kous) {
            let x = 2;
            if (isYaochu(s.k)) x *= 2;
            if (s.concealed) x *= 2;
            if (s.kan) x *= 4;
            fu += x;
          }
          if (isDragon(pair)) fu += 2;
          if (pair === seat) fu += 2;
          if (pair === round) fu += 2;
          if (w.type === 'kanchan' || w.type === 'penchan' || w.type === 'tanki') fu += 2;
          if (fu === 20) fu = 30;
          fu = Math.ceil(fu / 10) * 10;
        }
        const r = finish(yaku, ym, fu);
        if (r) { r.wait = w.type; cands.push(r); }
      }
    }

    if (!cands.length) return null;
    cands.sort((a, b) => (b.base - a.base) || (b.han - a.han) || (b.fu - a.fu));
    return cands[0];
  }

  const api = {
    NUM, SUIT, HONOR, YAOCHU, RED_IDS,
    kindOf, isHonor, isYaochu, isTerminal, isDragon, isWind, kindName, toCounts, doraOf,
    meldKinds, isKanType,
    shanten, shantenNormal, shantenChiitoi, shantenKokushi,
    decompose, isAgari, isChiitoi, isKokushi, waits,
    evaluate, basePoints, limitName, payments, r100,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MJ = api;
})(typeof window !== 'undefined' ? window : globalThis);
