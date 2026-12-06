// 見直し（局の振り返り）：記録から、和了った人の手の育ち方・河・危険牌の理由を説明する
// 画面に依存しない。ブラウザでは window.MJReview、Node では require('./review.js')
(function (root) {
  'use strict';
  const MJ = root.MJ || require('./core.js');
  const kindOf = (id) => id >> 2;
  const NAME = (k) => MJ.kindName(k);
  const isNum = (k) => k < 27;
  const num = (k) => (k % 9) + 1; // 1〜9
  const sameSuit = (a, b) => isNum(a) && isNum(b) && Math.floor(a / 9) === Math.floor(b / 9);
  const SHAPE = { ryanmen: '両面', kanchan: '嵌張（カンチャン）', penchan: '辺張（ペンチャン）', shanpon: 'シャンポン', tanki: '単騎', chiitoi: '七対子の単騎', kokushi: '国士無双' };
  const LEVEL = ['安全', 'わりと安全', '注意', '危険'];

  function counts(ids) { const c = new Array(34).fill(0); for (const id of ids) c[kindOf(id)]++; return c; }
  const names = (ks) => ks.map(NAME).join('・');

  // ───────── 記録を作る（ロンの直後に game から） ─────────
  function build(g, info, opt = {}) {
    const steps = (g.replay || []).slice();
    const winId = info.winId != null ? info.winId : (g.lastDiscard && g.lastDiscard.id);
    const last = steps[steps.length - 1];
    // 槍槓（加槓の牌でロン）は打牌の記録がないので、最後に1つ足す
    if (!last || last.id !== winId || last.s !== info.loser) {
      steps.push({ s: info.loser, id: winId, tg: false, ri: false, kakan: true, dn: g.doraShown,
        h: g.players.map((q) => q.hand.slice()), m: g.players.map((q) => q.melds.map((x) => Object.assign({}, x, { ids: x.ids.slice() }))) });
    }
    return {
      v: 1,
      label: opt.label || info.label,
      names: opt.names || g.players.map((q) => q.name),
      winds: [0, 1, 2, 3].map((q) => g.seatWindName(q)),
      winner: info.winner, loser: info.loser, winId,
      wait: info.result.wait || null,
      yaku: info.result.yaku, limit: info.result.limit || '', han: info.result.han, fu: info.result.fu,
      pts: opt.pts || '',
      ind: [4, 6, 8, 10, 12].map((i) => g.dead[i]),
      steps,
    };
  }

  // ───────── 記録から読み出す ─────────
  // 河：steps[0..upto] のうち seat の打牌
  function river(rec, seat, upto) {
    const out = [];
    for (let i = 0; i <= upto && i < rec.steps.length; i++) {
      const st = rec.steps[i];
      if (st.s === seat && !st.kakan) out.push({ id: st.id, tg: st.tg, ri: st.ri, called: st.cb != null, step: i });
    }
    return out;
  }
  function riichiStep(rec, seat) {
    return rec.steps.findIndex((st) => st.s === seat && st.ri);
  }
  // 見直しで進める場面：和了った人の打牌ごと＋最後のロン
  function keySteps(rec) {
    const ks = [];
    rec.steps.forEach((st, i) => { if (st.s === rec.winner) ks.push(i); });
    const lastI = rec.steps.length - 1;
    if (ks[ks.length - 1] !== lastI) ks.push(lastI);
    return ks;
  }

  // 手の状態：向聴数と待ち
  function handState(ids, meldCount) {
    const c = counts(ids);
    const sh = MJ.shanten(c, meldCount);
    return { shanten: sh, waits: sh === 0 ? MJ.waits(c, meldCount) : [] };
  }
  function shantenText(sh) { return sh <= 0 ? 'テンパイ' : sh === 1 ? '1向聴（テンパイまであと1枚）' : `${sh}向聴`; }

  // 待ちの形：13枚＋k で和了るときの、いちばん分かりやすい分け方
  function waitShape(ids, meldCount, k) {
    const c = counts(ids);
    c[k]++;
    const found = [];
    if (meldCount === 0 && MJ.isKokushi(c)) return { type: 'kokushi', tiles: [] };
    for (const d of MJ.decompose(c)) {
      if (d.pair === k) found.push({ type: 'tanki', tiles: [k] });
      for (const s of d.sets) {
        if (s.t === 'k' && s.k === k) found.push({ type: 'shanpon', tiles: [k, k, d.pair, d.pair] });
        if (s.t === 's' && k >= s.k && k <= s.k + 2) {
          if (k === s.k + 1) found.push({ type: 'kanchan', tiles: [s.k, s.k + 2] });
          else if (k === s.k) found.push({ type: s.k % 9 === 6 ? 'penchan' : 'ryanmen', tiles: [s.k + 1, s.k + 2] });
          else found.push({ type: s.k % 9 === 0 ? 'penchan' : 'ryanmen', tiles: [s.k, s.k + 1] });
        }
      }
    }
    if (!found.length && meldCount === 0 && MJ.isChiitoi(c)) return { type: 'chiitoi', tiles: [k] };
    const order = ['ryanmen', 'shanpon', 'kanchan', 'penchan', 'tanki'];
    found.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
    return found[0] || null;
  }
  // 待ちの説明：「三萬・六萬 待ち（四萬五萬 の両面）」のように、同じ形をまとめる
  function waitsText(ids, meldCount, waits) {
    const groups = [];
    for (const k of waits) {
      const sh = waitShape(ids, meldCount, k);
      const key = sh ? sh.type + ':' + sh.tiles.join(',') : 'x' + k;
      let gr = groups.find((x) => x.key === key);
      if (!gr) { gr = { key, sh, ks: [] }; groups.push(gr); }
      gr.ks.push(k);
    }
    return groups.map((gr) => {
      const sh = gr.sh;
      if (!sh) return `${names(gr.ks)} 待ち`;
      if (sh.type === 'ryanmen' || sh.type === 'kanchan' || sh.type === 'penchan') return `${names(gr.ks)} 待ち（${names(sh.tiles)} の${SHAPE[sh.type]}）`;
      if (sh.type === 'shanpon') return `${names(gr.ks)} 待ち（${SHAPE.shanpon}）`;
      return `${names(gr.ks)} 待ち（${SHAPE[sh.type]}）`;
    }).join('、');
  }

  // スジ：k で和了る両面は (k+1,k+2) と (k-2,k-1)。それぞれの相手（k+3・k-3）
  function sujiSides(k) {
    if (!isNum(k)) return [];
    const n = num(k), sides = [];
    if (n <= 6) sides.push({ partner: k + 3, taatsu: [k + 1, k + 2] });
    if (n >= 4) sides.push({ partner: k - 3, taatsu: [k - 2, k - 1] });
    return sides;
  }
  // 宣言牌のまたぎスジ：宣言牌 r なら (r-2・r+1) と (r-1・r+2) の牌
  function matagi(r) {
    if (!isNum(r)) return [];
    const out = [];
    for (const d of [-2, -1, 1, 2]) { const k = r + d; if (sameSuit(k, r)) out.push(k); }
    return out;
  }
  // 裏スジ：早く切った x なら (x-4・x-1) と (x+1・x+4)
  function urasuji(x) {
    if (!isNum(x)) return [];
    const out = [];
    for (const d of [-4, -1, 1, 4]) { const k = x + d; if (sameSuit(k, x)) out.push(k); }
    return out;
  }
  // 間四間：同じ色で x と x+5 が切られていたら、x+1 と x+4
  function kanshiken(discKinds) {
    const out = new Map();
    const set = new Set(discKinds.filter(isNum));
    for (const x of set) {
      const y = x + 5;
      if (set.has(y) && sameSuit(x, y)) { out.set(x + 1, [x, y]); out.set(x + 4, [x, y]); }
    }
    return out;
  }

  // ───────── 危険度：viewer が step i で切る前に見えていることから、threat への危なさ ─────────
  function dangerContext(rec, i, viewer, threat, viewerHandIds) {
    const st = rec.steps[i];
    const tRiver = river(rec, threat, i - 1);
    const tDisc = new Set(tRiver.map((d) => kindOf(d.id)));
    const rIdx = riichiStep(rec, threat);
    const riichi = rIdx >= 0 && rIdx < i;
    const passed = new Set();
    if (riichi) for (let j = rIdx + 1; j < i; j++) passed.add(kindOf(rec.steps[j].id));
    // 見えている牌：viewer の手・河（鳴かれた牌は鳴いた面子の方で数える）・鳴いた面子・めくれたドラ表示牌
    const vis = new Array(34).fill(0);
    for (const id of viewerHandIds) vis[kindOf(id)]++;
    for (let j = 0; j < i; j++) { const s = rec.steps[j]; if (s.cb == null && !s.kakan) vis[kindOf(s.id)]++; }
    for (const ms of st.m) for (const m of ms) for (const id of m.ids) vis[kindOf(id)]++;
    for (const id of rec.ind.slice(0, st.dn)) vis[kindOf(id)]++;
    const melds = st.m[threat];
    // 染め手の気配：鳴いた面子が2つ以上ひとつの色（＋字牌）だけで、その色を切っていない
    let someru = null;
    const suits = new Set(melds.filter((m) => m.kind < 27).map((m) => Math.floor(m.kind / 9)));
    if (melds.length >= 2 && suits.size === 1) {
      const su = [...suits][0];
      if (!tRiver.some((d) => isNum(kindOf(d.id)) && Math.floor(kindOf(d.id) / 9) === su)) someru = su;
    }
    const rTile = riichi ? kindOf(rec.steps[rIdx].id) : null;
    const early = tRiver.slice(0, 6).map((d) => kindOf(d.id)).filter((k) => isNum(k) && !MJ.isYaochu(k));
    return { threat, name: rec.names[threat], riichi, rTile, tDisc, passed, vis, melds, someru, early, kan4: kanshiken([...tDisc]) };
  }

  function dangerOf(ctx, k) {
    const nm = ctx.name, reasons = [];
    if (ctx.tDisc.has(k)) return { level: 0, reasons: [`現物：${nm}が自分で切っている牌。${nm}はこの牌ではロンできない（フリテン）`] };
    if (ctx.riichi && ctx.passed.has(k)) return { level: 0, reasons: [`${nm}のリーチのあとに、ほかの人が切って通った牌。リーチした人は見逃すとロンできなくなる`] };
    let level;
    if (!isNum(k)) {
      const v = ctx.vis[k];
      if (v >= 3) { level = 1; reasons.push(`字牌で${v}枚見えている。当たるのは単騎だけ`); }
      else if (v === 2) { level = 1; reasons.push('字牌で2枚見えている。シャンポンはなく、当たるのは単騎だけ'); }
      else { level = 2; reasons.push(`字牌でまだ${v ? '1枚しか' : '1枚も'}見えていない。シャンポンや単騎に当たることがある`); }
    } else {
      const sides = sujiSides(k);
      const open = [], closed = [];
      for (const sd of sides) {
        if (ctx.tDisc.has(sd.partner)) { closed.push(`スジ（${NAME(sd.partner)}が切られているので、${names(sd.taatsu)} の両面はフリテン）`); continue; }
        const wall = sd.taatsu.find((t) => ctx.vis[t] >= 4);
        if (wall != null) { closed.push(`壁（${NAME(wall)}が4枚見えているので、${names(sd.taatsu)} の両面はない）`); continue; }
        open.push(sd);
      }
      const n = num(k);
      if (!open.length) {
        level = 1;
        reasons.push(...closed);
        reasons.push('両面では当たらない。残るのは嵌張・辺張・シャンポン・単騎');
      } else {
        reasons.push(...closed);
        const sh = open.map((o) => names(o.taatsu)).join(' と ');
        if (n >= 4 && n <= 6) {
          if (open.length === 2) { level = 3; reasons.push(`無筋の真ん中の牌（${sh} の2通りの両面に当たる）`); }
          else { level = 2; reasons.push(`片スジ：片方はスジだが、${sh} の両面にはまだ当たる`); }
        } else if (n === 3 || n === 7) { level = 3; reasons.push(`無筋（${sh} の両面に当たる。嵌張・辺張にも絡みやすい）`); }
        else { level = 2; reasons.push(`${n === 1 || n === 9 ? '端の牌' : '端に近い牌'}で無筋（${sh} の両面に当たる）`); }
      }
      // 河から読める「当たりやすい形」
      if (ctx.riichi && matagi(ctx.rTile).includes(k) && open.length) { level = Math.max(level, 3); reasons.push(`リーチ宣言牌${NAME(ctx.rTile)}のまたぎスジ（宣言牌の隣の牌を使った両面が残りやすい）`); }
      const ura = ctx.early.find((x) => urasuji(x).includes(k));
      if (ura != null && open.length) { level = Math.max(level, 3); reasons.push(`早く切った${NAME(ura)}の裏スジ（${NAME(ura)}の隣の牌を残した両面が残りやすい）`); }
      if (ctx.kan4.has(k) && open.length) { const [a, b] = ctx.kan4.get(k); level = Math.max(level, 3); reasons.push(`間四間（${NAME(a)}と${NAME(b)}が切られている形は、間の両面が残りやすい）`); }
    }
    if (ctx.someru != null && (k >= 27 || Math.floor(k / 9) === ctx.someru)) {
      level = Math.max(level, 2);
      reasons.push(`${nm}は${['萬子', '筒子', '索子'][ctx.someru]}で鳴いて、その色を切っていない（染め手の気配）。その色と字牌は危ない`);
    }
    return { level, reasons };
  }

  // ───────── 場面ごとの解説 ─────────
  function prevWinnerStep(rec, i) {
    for (let j = i - 1; j >= 0; j--) if (rec.steps[j].s === rec.winner) return j;
    return -1;
  }
  const meldName = (m) => ({ pon: 'ポン', chi: 'チー', minkan: 'カン', ankan: '暗槓', kakan: '加槓' }[m.type] || m.type);

  function stepNotes(rec, i) {
    const st = rec.steps[i], w = rec.winner, nm = rec.names[w];
    const notes = [];
    const melds = st.m[w];
    const now = handState(st.h[w], melds.length);
    const pj = prevWinnerStep(rec, i);
    const before = pj >= 0 ? handState(rec.steps[pj].h[w], rec.steps[pj].m[w].length) : null;
    const myRiver = river(rec, w, i);
    const turn = myRiver.length;
    if (st.s !== w) return { turn, now, notes };
    const k = kindOf(st.id);
    // 鳴いてから切った
    if (pj >= 0 && melds.length > rec.steps[pj].m[w].length) {
      const m = melds[melds.length - 1];
      notes.push({ t: 'call', s: `${names(MJ.meldKinds(m))} を${meldName(m)}してから切った。鳴いた面子は見えるので、残りの手を読む手がかりになる` });
    }
    // 手出しかツモ切りか
    if (st.tg) notes.push({ t: 'tg', s: before && before.shanten === 0 ? '引いた牌をそのまま切った（ツモ切り）。テンパイのあとツモ切りが続くのは、待ちが決まっている合図' : '引いた牌をそのまま切った（ツモ切り）。手の形は変わっていない' });
    else notes.push({ t: 'te', s: '手の中から切った（手出し）。引いた牌を残したので、手の形が変わった' });
    // 進み具合
    if (before && now.shanten < before.shanten) notes.push({ t: 'up', s: `${shantenText(before.shanten)} → ${shantenText(now.shanten)}。引いた牌で手が進んだ` });
    if (now.shanten === 0 && (!before || before.shanten > 0)) {
      notes.push({ t: 'tenpai', s: `ここでテンパイ。${waitsText(st.h[w], melds.length, now.waits)}` });
      // スジ引っかけ：両面でない待ちで、スジの牌を自分で切っている
      for (const wk of now.waits) {
        const sh = waitShape(st.h[w], melds.length, wk);
        if (!sh || sh.type === 'ryanmen' || !isNum(wk)) continue;
        const part = sujiSides(wk).map((x) => x.partner).find((p) => myRiver.some((d) => kindOf(d.id) === p));
        if (part != null) notes.push({ t: 'trap', s: `スジ引っかけ：${NAME(part)}を切っているので${NAME(wk)}はスジに見えるが、${SHAPE[sh.type]}で当たる` });
      }
    }
    if (st.ri) {
      const mt = matagi(k);
      let s = `リーチ。宣言牌は${NAME(k)}。`;
      if (mt.length) s += `宣言牌のまたぎスジ（${names(mt)}）は待ちになりやすい。`;
      const hit = now.waits.filter((x) => mt.includes(x));
      if (hit.length) s += `今回の待ち（${names(hit)}）もまたぎスジだった`;
      notes.push({ t: 'riichi', s });
    }
    // 牌の種類から
    if (!st.tg && !st.ri) {
      if (MJ.isYaochu(k) && turn <= 6) notes.push({ t: 'early', s: '序盤に字牌や端の牌を切るのは、真ん中の牌で面子を作るため。この人の手には真ん中の牌が残っている' });
      else if (isNum(k) && !MJ.isYaochu(k)) {
        const near = [...new Set(st.h[w].map(kindOf).filter((x) => sameSuit(x, k) && Math.abs(x - k) <= 2))].sort((a, b) => a - b);
        notes.push({ t: 'mid', s: `真ん中の牌の手出しは、手が進んで形が決まってきた合図。${near.length ? `この牌の近くの ${names(near)} は残している` : 'この色の近くの牌は持っていない'}` });
      }
    }
    // 最後の待ちとの関係（裏スジ・間四間）
    const fin = rec.steps[rec.steps.length - 1];
    const finWin = kindOf(rec.winId);
    if (!st.tg && isNum(k) && urasuji(k).includes(finWin) && turn <= 8) notes.push({ t: 'ura', s: `あとで当たる${NAME(finWin)}は、この${NAME(k)}の裏スジ` });
    const kan = kanshiken(myRiver.map((d) => kindOf(d.id)));
    if (kan.has(finWin) && kan.get(finWin).includes(k)) { const [a, b] = kan.get(finWin); notes.push({ t: 'kan4', s: `${NAME(a)}と${NAME(b)}で間四間。あとで当たる${NAME(finWin)}はその間` }); }
    if (fin && now.shanten === 0 && before && before.shanten === 0) notes.push({ t: 'wait', s: `今の待ち：${waitsText(st.h[w], melds.length, now.waits)}` });
    return { turn, now, notes };
  }

  // ───────── ロンの場面 ─────────
  function finalInfo(rec) {
    const i = rec.steps.length - 1, st = rec.steps[i], w = rec.winner, L = rec.loser;
    const winK = kindOf(rec.winId);
    const wHand = st.h[w], wMelds = st.m[w];
    const shape = waitShape(wHand, wMelds.length, winK);
    const now = handState(wHand, wMelds.length);
    // 何巡目にテンパイしたか
    let tenpaiAt = -1;
    for (const j of keySteps(rec)) {
      const s = rec.steps[j];
      if (s.s !== w) continue;
      if (handState(s.h[w], s.m[w].length).shanten === 0) { tenpaiAt = j; break; }
    }
    const tenpaiTurn = tenpaiAt >= 0 ? river(rec, w, tenpaiAt).length : null;
    // 振り込んだ人が切る前の手（14枚）と、それぞれの牌の危なさ
    const lHand = st.h[L].concat(st.kakan ? [] : [st.id]);
    const ctx = dangerContext(rec, i, L, w, lHand);
    const byKind = new Map();
    for (const id of lHand) { const k = kindOf(id); if (!byKind.has(k)) byKind.set(k, Object.assign({ k, ids: [] }, dangerOf(ctx, k))); byKind.get(k).ids.push(id); }
    const tiles = [...byKind.values()].sort((a, b) => b.level - a.level || a.k - b.k);
    const ron = byKind.get(winK) || Object.assign({ k: winK, ids: [rec.winId] }, dangerOf(ctx, winK));
    const safer = tiles.filter((t) => t.level < ron.level);
    // まとめ
    const lessons = [];
    if (shape) lessons.push(`${rec.names[w]}の待ちは ${waitsText(wHand, wMelds.length, now.waits)}。${NAME(winK)}は${SHAPE[shape.type]}で当たった`);
    if (ctx.riichi) {
      if (matagi(ctx.rTile).includes(winK)) lessons.push(`リーチ宣言牌${NAME(ctx.rTile)}のまたぎスジだった。宣言牌の隣は危ない`);
    } else if (!wMelds.length) lessons.push(`${rec.names[w]}はリーチしていない（ダマテン）。テンパイが見えにくいので、終盤の真ん中の牌の手出しや、ツモ切りが続くことに気をつける`);
    if (shape && shape.type !== 'ryanmen' && isNum(winK)) {
      const part = sujiSides(winK).map((x) => x.partner).find((p) => ctx.tDisc.has(p));
      if (part != null) lessons.push(`スジ（${NAME(part)}）でも、嵌張・辺張・シャンポン・単騎には当たる。スジは「両面に当たらない」だけ`);
    }
    if (ctx.riichi && ron.level >= 2 && safer.some((t) => t.level === 0)) lessons.push(`リーチの相手には、現物（${safer.filter((t) => t.level === 0).map((t) => NAME(t.k)).join('・')}）のような安全な牌から切るのが基本（降り）。自分の手が高くて押すときも、危ない牌かどうかを知っておく`);
    if (safer.length) lessons.push(`この手で${NAME(winK)}より安全だった牌：${safer.slice().sort((a, b) => a.level - b.level).map((t) => `${NAME(t.k)}（${LEVEL[t.level]}）`).join('・')}`);
    else lessons.push(`この手には${NAME(winK)}より安全な牌がなかった（押すか降りるかの判断が難しい場面）`);
    return { shape, now, tenpaiTurn, ctx, tiles, ron, safer, lessons, lHand };
  }

  const api = { build, river, riichiStep, keySteps, handState, shantenText, waitShape, waitsText, sujiSides, matagi, urasuji, kanshiken,
    dangerContext, dangerOf, stepNotes, finalInfo, SHAPE, LEVEL };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MJReview = api;
})(typeof window !== 'undefined' ? window : globalThis);
