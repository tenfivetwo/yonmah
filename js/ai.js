// コンピュータの打ち方
(function (root) {
  'use strict';
  const MJ = (typeof module !== 'undefined' && module.exports) ? require('./core.js') : root.MJ;
  const { kindOf, toCounts, shanten, isYaochu, isHonor } = MJ;

  // ───── 打ち手のクセ ─────
  // call    鳴き   0 = 役牌のポンだけ / 1 = ふつう / 2 = よく鳴く（門前でも、役が遠めでも）
  // riichi  リーチ 0 = ダマが好き / 1 = ふつう（危ないときの悪い待ちはダマ） / 2 = 聴牌したらすぐ
  // defense 守り   0 = 押しが強い / 1 = ふつう / 2 = すぐ降りる
  // someru  染め手好き、yakuhai 字牌・役牌好き、tanyao 断幺九好き（0〜1）
  // vw      牌の好みをどれだけ優先するか（0 = 牌効率だけ）
  // noise   たまに2番目の牌を切る確率、think 考える時間の倍率
  // ponder  危ない牌を切る前にどれだけ迷うか（0 = 迷わない）
  const DEFAULT_STYLE = { call: 1, riichi: 1, defense: 1, someru: 0, yakuhai: 0, tanyao: 0, vw: 0, noise: 0, think: 1, ponder: 1 };
  const CHARACTERS = [
    { name: 'タケシ', title: '鳴き虫', desc: 'よく鳴いて、とにかく早く上がりたがる。考えるのも早い', style: { call: 2, tanyao: 1, vw: 1, think: 0.6, ponder: 0.3 } },
    { name: 'ミホ', title: 'リーチ一直線', desc: '聴牌したらすぐリーチ。相手のリーチにもひるまない', style: { riichi: 2, defense: 0, ponder: 0.4 } },
    { name: 'ゲン', title: '石橋', desc: '危ない牌は切らない。門前でじっくり。考えるのは長め', style: { call: 0, defense: 2, think: 1.4, ponder: 1.8 } },
    { name: 'ソメコ', title: '染め好き', desc: 'ひとつの色に寄せたがる。染めるためなら鳴く', style: { someru: 1, call: 2, vw: 1.5 } },
    { name: 'リュウ', title: '役牌番長', desc: '序盤は役牌を大事に持ち、出たらすかさずポン', style: { yakuhai: 1, vw: 1 } },
    { name: 'ハカセ', title: '長考の理論派', desc: '牌効率どおりの正統派。とにかくよく考える', style: { think: 1.8, ponder: 1.4 } },
    { name: 'ヒナ', title: 'のんびり初心者', desc: 'ときどきうっかりした牌を切る。押し引きは苦手', style: { noise: 0.2, defense: 0, think: 1.2, ponder: 1.3 } },
    { name: 'シズカ', title: 'ダマの名手', desc: 'リーチをあまりかけず、黙って待つ', style: { riichi: 0, vw: 0.5, ponder: 0.7 } },
  ];
  // オーラス（最後の局）の着順で押し引きを変える
  //  トップ：守りを固め、早く終わらせたいので鳴きやすく
  //  2・3着で上も下も離れている（この着順で十分）：降りる
  //  ラスで上との差が大きい：降りても変わらないので押す
  function situation(game, seat) {
    if (!game.ranking || game.round !== game.lastRound || game.kyoku !== 3) return null;
    const rk = game.ranking();
    const pos = rk.indexOf(seat);
    const sc = (q) => game.players[q].score;
    const me = sc(seat);
    const up = pos > 0 ? sc(rk[pos - 1]) - me : Infinity;
    const down = pos < 3 ? me - sc(rk[pos + 1]) : Infinity;
    if (pos === 0) return { defense: +1, call: +1 };
    if (pos === 3) return up > 8000 ? { defense: -1 } : null;
    if (up > 12000 && down > 8000) return { defense: +1 };
    return null;
  }
  function styleOf(game, seat) {
    const p = game.players[seat];
    const S = Object.assign({}, DEFAULT_STYLE, (p && p.style) || {});
    const sit = situation(game, seat);
    if (sit) {
      if (sit.defense) S.defense = Math.max(0, Math.min(2, S.defense + sit.defense));
      if (sit.call) S.call = Math.min(2, S.call + sit.call);
    }
    return S;
  }
  // 対局ごとに3人を選び、座る席もばらばらにする（席1〜3の順に並べて返す）
  function pickOpponents(rnd = Math.random) {
    const a = CHARACTERS.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, 3);
  }
  // いちばん多い色（萬子0・筒子1・索子2）とその枚数（鳴いた牌も数える）
  function mainSuit(p) {
    const n = [0, 0, 0];
    const all = p.hand.map(kindOf).concat(p.melds.flatMap((m) => MJ.meldKinds(m)));
    for (const k of all) if (k < 27) n[(k / 9) | 0]++;
    const su = n.indexOf(Math.max(...n));
    return { su, n: n[su] };
  }

  // 牌を残す価値（小さいほど先に切る）
  function tileValue(game, seat, c, id, S = DEFAULT_STYLE, ms = null) {
    const k = kindOf(id);
    let v;
    if (isHonor(k)) {
      const yakuhai = k >= 31 || k === game.seatWind(seat) || k === game.roundWindKind;
      if (c[k] >= 2) v = yakuhai ? 8 + 2 * S.yakuhai : 4 - 1.5 * S.tanyao;
      else v = yakuhai ? 1.5 + 4 * S.yakuhai : 0.5 + 1.5 * S.yakuhai;
      v -= 0.4 * S.tanyao;
      if (ms && ms.n >= 5) v += 1.5 * S.someru;
    } else {
      const n = k % 9;
      v = (n === 0 || n === 8) ? 2 - 1.5 * S.tanyao : (n === 1 || n === 7) ? 2.6 - 0.4 * S.tanyao : 3;
      if (ms && ms.n >= 5) v += (((k / 9) | 0) === ms.su ? 1.5 : -3) * S.someru;
      // まわりに牌があるほど残す
      for (const d of [-2, -1, 1, 2]) {
        const m = k + d;
        if (m >= 0 && ((m / 9) | 0) === ((k / 9) | 0) && c[m]) v += Math.abs(d) === 1 ? 1 : 0.5;
      }
      if (c[k] >= 2) v += 1;
    }
    for (const d of game.doraKinds()) if (d === k) v += 3;
    if (game.isRed(id)) v += 2;
    return v;
  }

  // 有効牌の枚数（見えていない枚数で数える）
  function ukeire(c, mc, s, visible) {
    let n = 0;
    for (let t = 0; t < 34; t++) {
      if (c[t] >= 4) continue;
      c[t]++;
      if (shanten(c, mc) < s) n += Math.max(0, 4 - visible[t]);
      c[t]--;
    }
    return n;
  }

  // 鳴いている人の手を読む：染め手（someru に色）・トイトイ
  function readOpen(game, p) {
    const open = p.melds.filter((m) => m.type !== 'ankan');
    if (!open.length) return {};
    const out = {};
    const kinds = p.melds.flatMap((m) => MJ.meldKinds(m));
    const suits = new Set(kinds.filter((k) => k < 27).map((k) => (k / 9) | 0));
    if (p.melds.length >= 2 && suits.size === 1) {
      const su = [...suits][0];
      const ds = p.discards.map((d) => kindOf(d.id));
      const inSuit = ds.filter((k) => k < 27 && ((k / 9) | 0) === su).length;
      // その色をほとんど切っていない
      if (ds.length >= 4 && (inSuit <= 1 || inSuit / ds.length < 0.15)) out.someru = su;
    }
    if (p.melds.length >= 2 && p.melds.every((m) => m.type !== 'chi')) out.toitoi = true;
    return out;
  }

  // 他家の立直・3副露・染め手・トイトイを脅威とみる
  function threats(game, seat) {
    const list = [];
    for (const p of game.players) {
      if (p.seat === seat) continue;
      if (p.riichi) { list.push({ seat: p.seat, w: 1 }); continue; }
      const r = readOpen(game, p);
      const n = p.melds.length;
      if (r.someru != null) list.push({ seat: p.seat, w: n >= 3 ? 0.9 : 0.6, someru: r.someru, toitoi: !!r.toitoi });
      else if (r.toitoi && n >= 3) list.push({ seat: p.seat, w: 0.8, toitoi: true });
      else if (n >= 3) list.push({ seat: p.seat, w: 0.6 });
    }
    return list;
  }

  // 脅威 t に対する牌の危なさ
  function dangerFor(game, k, t) {
    const d = danger(game, k, t.seat);
    if (!d) return 0;
    const visible = game.visibleCounts(-1);
    if (t.someru != null) {
      // 染め手：ほかの色はほぼ通る。その色と字牌が危ない
      if (k < 27 && ((k / 9) | 0) !== t.someru) return 0.2;
      return Math.max(d, isHonor(k) ? 3.5 : 6);
    }
    if (t.toitoi) {
      // トイトイ：スジは関係ない。見えている枚数が少ない牌（重なっていそうな牌）が危ない
      if (visible[k] >= 3) return 0.3;
      if (visible[k] === 2) return 2;
      return isYaochu(k) ? 5 : 4;
    }
    return d;
  }

  // 牌の危なさ（0 = 安全）
  function danger(game, k, tseat) {
    const tp = game.players[tseat];
    const safe = game.safeKindsAgainst(tseat);
    if (safe.has(k)) return 0;
    const visible = game.visibleCounts(-1);
    if (isHonor(k)) {
      const yakuhai = k >= 31 || k === game.seatWind(tseat) || k === game.roundWindKind;
      if (visible[k] >= 3) return 0.3;
      if (visible[k] === 2) return 1.5;
      return yakuhai ? 4 : 3;
    }
    const n = k % 9, base = k - n;
    const g = (m) => safe.has(base + m);
    if (n === 0) return g(3) ? 1 : 3.5;
    if (n === 8) return g(5) ? 1 : 3.5;
    if (n === 1) return g(4) ? 2 : 5;
    if (n === 7) return g(4) ? 2 : 5;
    if (n === 2) return g(5) ? 2.5 : 6;
    if (n === 6) return g(3) ? 2.5 : 6;
    const a = g(n - 3), b = g(n + 3);
    void tp;
    return a && b ? 2.5 : (a || b) ? 4.5 : 8;
  }

  function evalDiscards(game, seat, ids) {
    const p = game.players[seat];
    const c = toCounts(p.hand);
    const mc = p.melds.length;
    const visible = game.visibleCounts(seat);
    const S = styleOf(game, seat);
    const ms = S.someru ? mainSuit(p) : null;
    const seen = new Map();
    const out = [];
    for (const id of ids) {
      const k = kindOf(id);
      let e = seen.get(k);
      if (!e) {
        c[k]--;
        const s = shanten(c, mc);
        const u = s <= 3 ? ukeire(c, mc, s, visible) : 0;
        c[k]++;
        e = { s, u };
        seen.set(k, e);
      }
      out.push({ id, k, s: e.s, u: e.u, v: tileValue(game, seat, c, id, S, ms) });
    }
    return out;
  }

  function chooseDiscard(game, seat, ids) {
    const list = evalDiscards(game, seat, ids);
    const S = styleOf(game, seat);
    const rnd = game.rnd || Math.random;
    const th = threats(game, seat);
    const best = Math.min(...list.map((x) => x.s));
    let defend = false;
    if (th.length) {
      const maxU = Math.max(...list.filter((x) => x.s === best).map((x) => x.u));
      if (S.defense >= 2) defend = best >= 1;
      else if (S.defense <= 0) defend = best >= 3 || (best >= 2 && th.length >= 2);
      else if (best >= 2) defend = true;
      else if (best === 1 && (maxU < 10 || th.length >= 2)) defend = true;
    }
    // 牌の好み（vw）が強い打ち手は、受け入れが少し減っても好きな形を残す
    const key = (x) => x.u - x.v * S.vw;
    // 染め好き：寄せる色がはっきりしたら、他の色の数牌は向聴が1つ戻っても切る
    // 役牌番長：役牌は1枚でも、向聴が1つ進むくらいでは手放さない
    const p = game.players[seat];
    const early = game.wall && game.wall.length > 30;
    for (const x of list) x.s2 = x.s;
    if (!defend && early && S.someru) {
      const ms = mainSuit(p);
      const honors = p.hand.filter((id) => kindOf(id) >= 27).length;
      if (ms.n + honors >= 8) for (const x of list) if (x.k < 27 && ((x.k / 9) | 0) !== ms.su) x.s2 = x.s - 1;
    }
    if (!defend && S.yakuhai && game.wall && game.wall.length > 44) {
      for (const x of list) {
        const yk = x.k >= 31 || x.k === game.seatWind(seat) || x.k === game.roundWindKind;
        // まだ場に1枚までしか出ていない（重なる見込みがある）役牌だけ
        const out = game.players.reduce((a, q) => a + q.discards.filter((d) => kindOf(d.id) === x.k).length, 0);
        if (yk && out <= 1) x.s2 = x.s + 1;
      }
    }
    if (defend) {
      for (const x of list) x.d = th.reduce((a, t) => a + t.w * dangerFor(game, x.k, t), 0);
      list.sort((a, b) => (a.d - b.d) || (a.s - b.s) || (key(b) - key(a)) || (a.v - b.v));
    } else {
      list.sort((a, b) => (a.s2 - b.s2) || (key(b) - key(a)) || (a.v - b.v));
    }
    // うっかり：ときどき2番目の牌を切る
    if (S.noise && list.length > 1 && rnd() < S.noise) return list[1].id;
    return list[0].id;
  }

  function chooseTurn(game, seat, o) {
    const p = game.players[seat];
    if (o.tsumo) return { type: 'tsumo' };
    if (o.kyuushu) {
      const c = toCounts(p.hand);
      const kinds = MJ.YAOCHU.filter((k) => c[k] > 0).length;
      if (kinds < 11) return { type: 'kyuushu' };
    }
    // リーチ後でも、待ちが変わらない暗槓はする（ドラが増え、嶺上牌でツモの機会も増える）
    if (p.riichi && o.ankan.length) return { type: 'ankan', kind: o.ankan[0] };
    if (p.riichi) return { type: 'discard', id: p.drawn };
    const th = threats(game, seat);
    const c = toCounts(p.hand);
    const mc = p.melds.length;
    const cur = shanten(c, mc);
    // 暗槓・加槓（向聴が悪くならず、危なくないとき）
    if (!th.length) {
      for (const k of o.ankan) {
        c[k] -= 4;
        const s = shanten(c, mc + 1);
        c[k] += 4;
        if (s <= cur) return { type: 'ankan', kind: k };
      }
      for (const k of o.kakan) {
        c[k] -= 1;
        const s = shanten(c, mc);
        c[k] += 1;
        if (s <= cur) return { type: 'kakan', kind: k };
      }
    }
    // 立直
    if (o.riichi.length) {
      const visible = game.visibleCounts(seat);
      let best = null;
      for (const id of o.riichi) {
        const k = kindOf(id);
        c[k]--;
        const w = MJ.waits(c, mc);
        const left = w.reduce((a, t) => a + Math.max(0, 4 - visible[t]), 0);
        c[k]++;
        const dsum = th.reduce((a, t) => a + dangerFor(game, k, t), 0);
        const score = left * 2 - dsum;
        if (left > 0 && (!best || score > best.score)) best = { id, score };
      }
      const S = styleOf(game, seat);
      const rnd = game.rnd || Math.random;
      let go = !!best;
      if (best && S.riichi <= 0) {
        // ダマが好き：その局で一度ダマと決めたら変えない
        const hk = `${game.round}-${game.kyoku}-${game.honba}`;
        if (p.damaHand !== hk && rnd() < 0.35) go = true;
        else { go = false; p.damaHand = hk; }
      }
      else if (best && S.riichi === 1) go = !(th.length && best.score < 4); // 危ないときの悪い待ちはダマ
      if (go) return { type: 'discard', id: best.id, riichi: true };
      if (best) return { type: 'discard', id: best.id }; // ダマで聴牌を取る
    }
    return { type: 'discard', id: chooseDiscard(game, seat, o.discardable) };
  }

  // 鳴いたあとの向聴（いちばん良い打牌をしたとき）
  function shantenAfterCall(c, mc, remove) {
    for (const k of remove) c[k]--;
    let best = 99;
    for (let k = 0; k < 34; k++) {
      if (!c[k]) continue;
      c[k]--;
      const s = shanten(c, mc + 1);
      c[k]++;
      if (s < best) best = s;
    }
    for (const k of remove) c[k]++;
    return best;
  }

  // 鳴いても役がつきそうか
  function yakuRoute(game, seat, c, newMeldKinds) {
    const p = game.players[seat];
    const S = styleOf(game, seat);
    const loose = S.call >= 2 ? 1 : 0;
    const isYakuhai = (k) => k >= 31 || k === game.seatWind(seat) || k === game.roundWindKind;
    const meldKinds = p.melds.flatMap((m) => MJ.meldKinds(m)).concat(newMeldKinds);
    // すでに役牌を鳴いている／役牌の対子・暗刻がある
    if (p.melds.some((m) => m.type !== 'chi' && isYakuhai(m.kind))) return true;
    if (newMeldKinds.length === 3 && newMeldKinds[0] === newMeldKinds[1] && isYakuhai(newMeldKinds[0])) return true;
    for (let k = 27; k < 34; k++) if (isYakuhai(k) && c[k] >= 3) return true;
    // 断幺九
    if (meldKinds.every((k) => !isYaochu(k))) {
      let y = 0;
      for (let k = 0; k < 34; k++) if (isYaochu(k)) y += c[k];
      if (y <= 1 + loose + Math.round(S.tanyao)) return true;
    }
    // 混一色・清一色
    for (let su = 0; su < 3; su++) {
      const inSuit = (k) => isHonor(k) || ((k / 9) | 0) === su;
      if (!meldKinds.every(inSuit)) continue;
      let off = 0;
      for (let k = 0; k < 27; k++) if (!inSuit(k)) off += c[k];
      if (off <= 1 + loose + 2 * Math.round(S.someru)) return true;
    }
    return false;
  }

  function chooseReaction(game, seat, o) {
    if (o.ron) return { type: 'ron' };
    const p = game.players[seat];
    if (p.riichi) return { type: 'pass' };
    const c = toCounts(p.hand);
    const mc = p.melds.length;
    const cur = shanten(c, mc);
    const th = threats(game, seat);
    const S = styleOf(game, seat);
    if (th.length && cur >= (S.defense <= 0 ? 2 : 1)) return { type: 'pass' };
    const k = o.kind;
    const isYakuhai = (x) => x >= 31 || x === game.seatWind(seat) || x === game.roundWindKind;
    // よく鳴く打ち手は、門前で聴牌が近くても鳴く
    const menzen = S.call >= 2 ? false : p.melds.every((m) => m.type === 'ankan');

    if (o.pon) {
      const s = shantenAfterCall(c, mc, [k, k]);
      if (isYakuhai(k) && s <= cur) return { type: 'pon' };
      if (S.call >= 1 && !(menzen && cur <= 1) && s < cur) {
        c[k] -= 2;
        const ok = yakuRoute(game, seat, c, [k, k, k]);
        c[k] += 2;
        if (ok) return { type: 'pon' };
      }
    }
    if (S.call >= 1 && o.chi && o.chi.length && !(menzen && cur <= 1)) {
      let best = null;
      for (const opt of o.chi) {
        const s = shantenAfterCall(c, mc, opt.use);
        if (s >= cur) continue;
        for (const u of opt.use) c[u]--;
        const ok = yakuRoute(game, seat, c, [opt.start, opt.start + 1, opt.start + 2]);
        for (const u of opt.use) c[u]++;
        if (ok && (!best || s < best.s)) best = { s, opt };
      }
      if (best) return { type: 'chi', start: best.opt.start };
    }
    return { type: 'pass' };
  }

  // 考えるふりの時間の倍率（決めた打牌に合わせる）
  function thinkFactor(game, seat, o, act) {
    const S = styleOf(game, seat);
    const p = game.players[seat];
    if (!act) return 1;
    if (act.type === 'tsumo') return 0.6;
    if (act.type !== 'discard') return 1;
    let f = 1;
    const k = kindOf(act.id);
    const th = threats(game, seat);
    if (th.length) {
      const d = th.reduce((a, t) => a + t.w * dangerFor(game, k, t), 0);
      // 危ない牌ほど長く迷う。安全な牌ならすぐ切る
      if (d >= 3) f *= 1 + Math.min(2.5, d / 3) * S.ponder;
      else if (d < 0.5) f *= 0.7;
    } else if (act.id === p.drawn && isHonor(k) && game.wall && game.wall.length > 50) {
      f *= 0.5; // 序盤のいらない字牌のツモ切り
    }
    if (act.riichi) f *= 1.3;
    return f;
  }

  const api = { chooseTurn, chooseReaction, chooseDiscard, danger, dangerFor, threats, readOpen, situation, thinkFactor, CHARACTERS, DEFAULT_STYLE, pickOpponents, styleOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MJAI = api;
})(typeof window !== 'undefined' ? window : globalThis);
