// 画面と操作
(function () {
  'use strict';
  const { kindOf, toCounts } = MJ;
  const { Game, CpuAgent } = MJGame;
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // ───────── 設定 ─────────
  const KEY = 'mj4-settings';
  // ルールの選択：double ダブロン（false は頭ハネ）・pao 責任払い・nagashi 流し満貫・kiriage 切り上げ満貫
  const DEFAULTS = { length: 'hanchan', aka: true, speed: 'normal', callConfirm: true, hint: true, sound: true,
    double: false, pao: true, nagashi: true, kiriage: false };
  // 考えるふりの時間（ミリ秒・この範囲でランダム）と、鳴き・カンのあとの短い間
  const SPEED = {
    slow: { min: 2000, max: 7000, base: 900, deal: 380, wait: 1100 },
    normal: { min: 1000, max: 5000, base: 600, deal: 240, wait: 800 },
    fast: { min: 300, max: 1200, base: 250, deal: 90, wait: 400 },
  };
  const speedOpts = () => {
    const s = SPEED[settings.speed] || SPEED.normal;
    return { cpuDelay: s.base, dealMs: s.deal, waitMs: s.wait, thinkTime: () => s.min + Math.random() * (s.max - s.min) };
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let settings = Object.assign({}, DEFAULTS);
  try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* 読めなければ既定 */ }
  const saveSettings = () => { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* 保存できなくても続ける */ } };

  // ───────── 音（音のファイルは使わず、その場で合成する） ─────────
  const SFX = (() => {
    let ctx = null, noiseBuf = null;
    function ac() {
      if (!settings.sound) return null;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      if (!ctx) { try { ctx = new AC(); } catch (e) { return null; } }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    }
    function noise(c) {
      if (!noiseBuf) {
        noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 0.3), c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      return noiseBuf;
    }
    // 牌が当たる「カチッ」：短い雑音を帯域で絞り、硬い芯の音を重ねる
    function clack(c, t, o = {}) {
      const vol = o.vol ?? 0.5, freq = o.freq ?? 2400, dur = o.dur ?? 0.06, body = o.body ?? 1200;
      const src = c.createBufferSource(); src.buffer = noise(c);
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = o.q ?? 3;
      const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(bp); bp.connect(g); g.connect(c.destination);
      src.start(t); src.stop(t + dur + 0.02);
      const osc = c.createOscillator(); osc.type = 'triangle';
      osc.frequency.setValueAtTime(body, t); osc.frequency.exponentialRampToValueAtTime(body * 0.6, t + dur);
      const g2 = c.createGain(); g2.gain.setValueAtTime(vol * 0.45, t); g2.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.8);
      osc.connect(g2); g2.connect(c.destination);
      osc.start(t); osc.stop(t + dur);
    }
    function tone(c, t, f, dur, vol, type = 'sine') {
      const osc = c.createOscillator(); osc.type = type; osc.frequency.value = f;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(g); g.connect(c.destination);
      osc.start(t); osc.stop(t + dur + 0.02);
    }
    const SOUNDS = {
      discard: (c, t) => { clack(c, t, { vol: 0.55, freq: 1950, body: 980 }); clack(c, t + 0.018, { vol: 0.22, freq: 2600, dur: 0.04 }); },
      riichiDiscard: (c, t) => { clack(c, t, { vol: 0.95, freq: 1600, dur: 0.1, body: 720 }); clack(c, t + 0.02, { vol: 0.35, freq: 1950, body: 980 }); },
      draw: (c, t) => clack(c, t, { vol: 0.16, freq: 3600, dur: 0.03, body: 1800 }),
      deal: (c, t) => { for (let i = 0; i < 4; i++) clack(c, t + i * 0.035, { vol: 0.14, freq: 2700 + i * 160, dur: 0.03 }); },
      // 点棒を置く「コトッ」
      stick: (c, t) => { clack(c, t, { vol: 0.35, freq: 1100, q: 2, dur: 0.05, body: 650 }); tone(c, t, 480, 0.14, 0.3, 'triangle'); tone(c, t + 0.07, 720, 0.09, 0.12, 'triangle'); },
      call: (c, t) => { clack(c, t, { vol: 0.5 }); clack(c, t + 0.09, { vol: 0.5, freq: 2600 }); clack(c, t + 0.16, { vol: 0.35 }); },
      win: (c, t) => { [523, 659, 784, 1047].forEach((f, i) => tone(c, t + i * 0.09, f, 0.55, 0.16, 'triangle')); },
      round: (c, t) => { tone(c, t, 392, 0.6, 0.11); tone(c, t + 0.13, 587, 0.75, 0.11); },
      dice: (c, t) => { for (let i = 0; i < 7; i++) clack(c, t + i * 0.08 + Math.random() * 0.03, { vol: 0.18, freq: 1700 + Math.random() * 1600, dur: 0.03, body: 1500 }); },
    };
    return {
      play(name) {
        const c = ac();
        if (!c || !SOUNDS[name]) return;
        try { SOUNDS[name](c, c.currentTime + 0.01); } catch (e) { /* 鳴らせなくても続ける */ }
      },
      // iPhone は指で触れた瞬間に一度鳴らさないと、音が出せるようにならない
      unlock() {
        const c = ac();
        if (!c || c.state === 'running' && unlocked) return;
        try { const b = c.createBuffer(1, 1, 22050); const src = c.createBufferSource(); src.buffer = b; src.connect(c.destination); src.start(0); unlocked = true; } catch (e) { /* 何もしない */ }
      },
    };
  })();
  let unlocked = false;
  for (const ev of ['pointerdown', 'touchend', 'keydown']) document.addEventListener(ev, () => SFX.unlock(), { passive: true });

  let game = null;
  let selected = null; // スマホで1回目にタップした牌
  let lastPointer = 'mouse';
  let hoverId = null;

  // ───────── 牌 ─────────
  function tileEl(id, o = {}) {
    const t = el('div', 'tile');
    if (o.back) t.classList.add('back');
    else {
      const k = kindOf(id);
      const red = !!(game && game.isRed(id));
      t.innerHTML = MJTiles.faceSVG(k, red);
      t.title = MJ.kindName(k) + (red ? '（赤）' : '');
      if (red) t.classList.add('red');
    }
    if (o.cls) for (const c of o.cls.split(' ').filter(Boolean)) t.classList.add(c);
    if (o.yoko) { const w = el('div', 'yoko'); w.appendChild(t); return w; }
    return t;
  }

  function meldEl(m, seat) {
    const d = el('div', 'meld');
    if (m.type === 'ankan') {
      m.ids.forEach((id, i) => d.appendChild(tileEl(id, { back: i === 0 || i === 3 })));
      return d;
    }
    const rel = (m.from - seat + 4) % 4; // 1 下家 2 対面 3 上家
    const others = m.ids.filter((id) => id !== m.calledId && id !== m.addedId).sort((a, b) => a - b);
    const n = others.length + 1;
    const pos = rel === 3 ? 0 : rel === 2 ? 1 : n - 1;
    const list = others.slice();
    list.splice(pos, 0, null);
    for (const id of list) {
      if (id !== null) { d.appendChild(tileEl(id)); continue; }
      if (m.type === 'kakan') {
        const st = el('div', 'stack');
        st.appendChild(tileEl(m.addedId, { yoko: true }));
        st.appendChild(tileEl(m.calledId, { yoko: true }));
        d.appendChild(st);
      } else d.appendChild(tileEl(m.calledId, { yoko: true }));
    }
    return d;
  }

  const sortIds = (ids) => ids.slice().sort((a, b) => a - b);

  // ───────── 大きさ ─────────
  // 実際に見えている高さ（iPhone の Safari はバーの分だけ innerHeight より低いことがある）
  function viewSize() {
    const vv = window.visualViewport;
    let w = window.innerWidth, h = window.innerHeight;
    if (vv && Math.abs(vv.scale - 1) < 0.01) { w = Math.min(w, Math.round(vv.width)); h = Math.min(h, Math.round(vv.height)); }
    return { w, h };
  }
  function setSize(W, th) {
    document.documentElement.style.setProperty('--W', W + 'px');
    if (th != null) document.documentElement.style.setProperty('--th', th + 'px');
  }
  let needFit = false;
  function layout() {
    needFit = true;
    const { w: aw, h: ah } = viewSize();
    document.documentElement.style.setProperty('--appH', ah + 'px');
    const land = aw > ah * 1.15;
    document.body.classList.toggle('land', land);
    // 上下の余白（メニューの帯・iPhone の切り欠きなど）は CSS から読む
    const cs = getComputedStyle($('#app'));
    const availH = ah - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
    const availW = aw - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    let th, W, two = false;
    if (land) {
      // 横向き：手牌は高さの 12% まで。卓は残りの高さいっぱい（手牌は卓の下の帯に少し重なる）
      th = Math.max(20, Math.min(56, Math.floor((availW - 8) / 14.7), Math.floor(ah * 0.12)));
      const handH = th * 1.42 + 12;
      W = Math.floor((availH - handH) / 0.95);
      W = Math.max(200, Math.min(W, availW - 240, 1000));
    } else {
      // 縦向き：卓は幅いっぱい。手牌は横幅に合わせる。
      // 縦に余りがあるとき（スマホの縦向き）は、手牌を2段（7枚ずつ）にして牌を倍の大きさにする
      const th1 = Math.max(20, Math.min(56, Math.floor((availW - 8) / 14.7)));
      const th2 = Math.max(20, Math.min(60, Math.floor((availW - 12) / 7.75)));
      const meH2 = th2 * 1.42 * 2 + 8 + 40;
      two = th2 > th1 * 1.25 && availH - meH2 >= availW * 0.8;
      th = two ? th2 : th1;
      const meH = two ? meH2 : th * 1.42 + 38;
      W = Math.max(200, Math.min(availW, availH - meH, 1000));
    }
    document.body.classList.toggle('tworow', two);
    setSize(W, th);
  }
  // 描いたあとで手牌の下の端を測り、見えている範囲からはみ出していたら卓を縮める
  function fitCheck() {
    const row = $('#myrow');
    if (!row || !row.children.length) return;
    const { h: ah } = viewSize();
    const padB = parseFloat(getComputedStyle($('#app')).paddingBottom) || 0;
    const r = row.getBoundingClientRect();
    const tiles = row.querySelectorAll('.tile');
    let bottom = r.bottom;
    tiles.forEach((t) => { const b = t.getBoundingClientRect().bottom; if (b > bottom) bottom = b; });
    const over = bottom + (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--th')) || 40) * 0.06 - (ah - padB);
    if (over > 0.5) {
      const W = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--W'));
      const nW = Math.max(160, Math.floor(W - over / 0.945 - 2));
      if (nW < W) { setSize(nW); render(); }
    }
  }
  let relayoutTimer = null;
  function relayout() {
    layout(); render();
    // iPhone は向きを変えた直後に古い大きさを返すことがあるので、少し待ってもう一度
    clearTimeout(relayoutTimer);
    relayoutTimer = setTimeout(() => { layout(); render(); }, 350);
  }
  window.addEventListener('resize', relayout);
  window.addEventListener('orientationchange', relayout);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', relayout);

  // ───────── 卓を作る ─────────
  const ROT = [0, -90, 180, 90];
  function buildBoard() {
    const b = $('#board');
    b.innerHTML = '';
    b.appendChild(el('div', '', '')).id = 'center';
    for (let i = 0; i < 4; i++) {
      const s = el('div', 'seat');
      s.id = 'seat' + i;
      s.style.transform = `rotate(${ROT[i]}deg)`;
      s.innerHTML = '<div class="wrow"></div><div class="pond"></div><div class="ohand"><div class="otiles"></div><div class="omelds"></div></div><div class="plabel"></div><div class="rstick"></div><div class="callout"></div>';
      b.appendChild(s);
    }
    const d = el('div');
    d.id = 'dice';
    d.hidden = true;
    b.appendChild(d);
  }

  // ───────── 山 ─────────
  // 山は4人の前に17幢ずつ。並びは時計回りに あなた→上家→対面→下家、各山は持ち主から見て右端が0
  const WALL_ORDER = [0, 3, 2, 1];
  let wall = null;
  const wm = (x) => ((x % 68) + 68) % 68;
  function setupWall(g, dice) {
    const sum = dice[0] + dice[1];
    const owner = (g.dealer + sum - 1) % 4; // 親から反時計回りに数える
    const gb = WALL_ORDER.indexOf(owner) * 17 + sum; // 右から sum 幢残したところで割る
    const dead = new Set();
    for (let i = 1; i <= 7; i++) dead.add(wm(gb - i));
    wall = { cnt: new Array(68).fill(2), dead, dora: wm(gb - 3), ptr: gb, ptr0: gb, owner, sum, visible: true, revealed: false, live: false, chon: 0 };
  }
  function wallTake(kind) {
    const w = wall;
    if (!w) return;
    if (kind === 'four') { w.cnt[wm(w.ptr)] = 0; w.cnt[wm(w.ptr + 1)] = 0; w.ptr += 2; }
    else if (kind === 'chon') { w.cnt[wm(w.ptr)] = 1; w.cnt[wm(w.ptr + 2)] = 1; w.chon = 0; }
    else {
      const [off, left] = [[0, 0], [1, 1], [1, 0]][w.chon++];
      w.cnt[wm(w.ptr + off)] = left;
    }
  }
  // 配牌のあと：残り枚数とカンの数から、山のどこが残っているかを出す
  // ツモは割れ目から時計回りに取り、カンのたびに山の最後の1枚が王牌へ回る（ハイテイが1枚早まる）
  function liveCounts() {
    const g = game;
    const cnt = new Array(68).fill(0);
    for (const d of wall.dead) cnt[d] = 2;
    const seq = [wm(wall.ptr0 + 26)]; // チョンチョンで上だけ取られた幢の下の牌
    for (let i = 27; seq.length < 69; i++) seq.push(wm(wall.ptr0 + i), wm(wall.ptr0 + i));
    seq.length = 69;
    const k = g.kanCount || 0;
    const left = g.wall ? g.wall.length : 0;
    const taken = Math.max(0, 69 - left - k);
    for (let i = taken; i < 69 - k; i++) cnt[seq[i]]++;
    return cnt;
  }
  function renderWall() {
    const counts = wall && wall.live ? liveCounts() : wall && wall.cnt;
    const doraAt = new Map();
    if (wall && wall.revealed && game.dead) {
      game.doraIndicators().forEach((id, i) => doraAt.set(wm(wall.ptr0 - 3 - i), id));
    }
    for (let i = 0; i < 4; i++) {
      const row = $('#seat' + i + ' .wrow');
      if (!row) continue;
      row.innerHTML = '';
      if (!wall || !wall.visible) { row.style.display = 'none'; continue; }
      row.style.display = '';
      const wi = WALL_ORDER.indexOf(i);
      for (let r = 16; r >= 0; r--) {
        const gi = wi * 17 + r;
        const c = counts[gi];
        const st = el('div', 'st c' + c + (wall.revealed && wall.dead.has(gi) ? ' dead' : ''));
        if (c >= 1) st.appendChild(tileEl(0, { back: true, cls: 'lo' }));
        if (c === 2) {
          st.appendChild(doraAt.has(gi) ? tileEl(doraAt.get(gi), { cls: 'hi' }) : tileEl(0, { back: true, cls: 'hi' }));
        }
        row.appendChild(st);
      }
    }
  }

  // ───────── サイコロ ─────────
  const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  function diceEl(n) {
    const d = el('div', 'die');
    for (let i = 0; i < 9; i++) d.appendChild(el('span', PIPS[n].includes(i) ? ('pip' + (n === 1 ? ' one' : '')) : ''));
    return d;
  }
  async function animateDice(box, dice, ms) {
    SFX.play('dice');
    box.innerHTML = '';
    const row = el('div', 'dicerow');
    box.appendChild(row);
    const end = Date.now() + ms;
    while (Date.now() < end) {
      row.innerHTML = '';
      for (let k = 0; k < 2; k++) {
        const d = diceEl(1 + Math.floor(Math.random() * 6));
        d.style.transform = `translate(${(Math.random() - 0.5) * 14}px, ${(Math.random() - 0.5) * 14}px) rotate(${Math.random() * 360}deg)`;
        row.appendChild(d);
      }
      await sleep(70);
    }
    row.innerHTML = '';
    for (const n of dice) {
      const d = diceEl(n);
      d.style.transform = `rotate(${(Math.random() - 0.5) * 24}deg)`;
      row.appendChild(d);
    }
  }
  const seatName = (g, s) => (s === 0 ? 'あなた' : g.players[s].name);

  function render() {
    if (!game || !game.players[0].hand) return;
    renderWall();
    for (let i = 0; i < 4; i++) renderSeat(i);
    renderCenter();
    renderMe();
    // 手牌がそろったら、はみ出していないかを一度だけ確かめる
    if (needFit && $('#myhand').children.length >= 13) { needFit = false; fitCheck(); }
  }

  function renderSeat(i) {
    const p = game.players[i];
    const s = $('#seat' + i);
    // 河
    const pond = s.querySelector('.pond');
    pond.innerHTML = '';
    const vis = p.discards.filter((d) => !d.called);
    const rows = [];
    vis.forEach((d, idx) => {
      const r = Math.min(Math.floor(idx / 6), 3);
      if (!rows[r]) rows[r] = el('div', 'row');
      const last = game.lastDiscard && game.lastDiscard.id === d.id && game.lastDiscard.seat === i;
      const callme = last && human.state && human.state.mode === 'react';
      const ronme = winMark && !winMark.tsumo && winMark.loser === i && winMark.winId === d.id;
      rows[r].appendChild(tileEl(d.id, { yoko: d.riichi, cls: (last ? 'last ' : '') + (callme ? 'callme ' : '') + (ronme ? 'ronme ' : '') + (d.tsumogiri ? 'tg' : '') }));
    });
    rows.forEach((r) => r && pond.appendChild(r));
    // 手（自分以外）
    const ot = s.querySelector('.otiles'), om = s.querySelector('.omelds');
    ot.innerHTML = ''; om.innerHTML = '';
    if (i !== 0) {
      const show = p.revealed;
      const rest = p.drawn != null ? p.hand.filter((x) => x !== p.drawn) : p.hand;
      for (const id of sortIds(rest)) ot.appendChild(tileEl(id, { back: !show }));
      if (p.drawn != null && p.hand.includes(p.drawn)) ot.appendChild(tileEl(p.drawn, { back: !show, cls: 'drawn' }));
      for (const m of p.melds) om.appendChild(meldEl(m, i));
    }
    // 名札
    const lab = s.querySelector('.plabel');
    lab.className = 'plabel' + (i === game.dealer ? ' dealer' : '') + (game.inHand && game.current === i ? ' turn' : '') +
      (winMark && winMark.winner === i ? ' win' : '') + (winMark && !winMark.tsumo && winMark.loser === i ? ' lose' : '');
    lab.innerHTML = `<span class="wind">${game.seatWindName(i)}</span>` + (i ? `<span class="nm">${p.name}</span>` : '') + `<span>${p.score.toLocaleString()}</span>`;
    // リーチ棒：リーチした人の河の前に置く（置いたときは手前から滑り込む）
    const rs = s.querySelector('.rstick');
    if (p.riichi && !rs.classList.contains('on')) {
      rs.classList.add('on', 'drop');
      setTimeout(() => rs.classList.remove('drop'), 700);
    } else if (!p.riichi) rs.classList.remove('on', 'drop');
    // 一発の間は、リーチ棒の横に「一発」
    rs.classList.toggle('ipp', !!(game.inHand && p.riichi && p.ippatsu));
  }

  // 右上のドラ表示（7列）を、速さボタンの右の空きに収まる大きさにする
  function sizeDoraBox() {
    const db = $('#dorabox');
    if (db.hidden) return;
    const sp = $('#speedBtn').getBoundingClientRect();
    const { w: aw } = viewSize();
    const dbr = db.getBoundingClientRect();
    const rightGap = aw - dbr.right; // 右の余白（切り欠きの分を含む）
    const lab = db.querySelector('.lab');
    const labW = lab ? lab.getBoundingClientRect().width + 5 : 0;
    // 縦向きは速さボタンの右、横向きは卓の右が使える幅
    const land = document.body.classList.contains('land');
    const leftEdge = land ? $('#board').getBoundingClientRect().right : sp.right;
    const avail = aw - rightGap - leftEdge - 8 - 20 - labW; // 20 = 枠の内側の余白
    const max = land ? 36 : 30;
    const w = Math.max(14, Math.min(max, Math.floor(avail / 7 - 1.5)));
    db.style.setProperty('--w', w + 'px');
  }

  // オーラス：最後の局（東風戦は東4局、半荘戦は南4局）
  const isAllLast = (g) => g.round === g.lastRound && g.kyoku === 3;

  function renderCenter() {
    const c = $('#center');
    const g = game;
    c.innerHTML = '';
    // オーラスは局の名前の代わりに「オーラス」と赤く出す（真ん中が狭いので行を増やさない）
    c.appendChild(isAllLast(g) ? el('div', 'rl olast', 'オーラス') : el('div', 'rl', g.roundLabel()));
    const left = g.wall ? g.wall.length : 0;
    if (g.inHand && g.wall && !g.dealing && left === 0) {
      // 最後のツモの番は海底、そのあとの打牌は河底
      const cp = g.players[g.current];
      c.appendChild(el('div', 'sub last', cp && cp.drawn != null ? '海底' : '河底'));
    } else c.appendChild(el('div', 'sub' + (g.inHand && left <= 4 ? ' few' : ''), `残り ${left}`));
    // 本場と、前の局から持ち越した供託（リーチ中の人の棒はその人の前に出ているので除く）
    const riichiN = g.players.filter((q) => q.riichi).length;
    const carry = Math.max(0, g.sticks - riichiN);
    if (g.honba || carry) {
      const r = el('div', 'sub sticks');
      if (g.honba) r.appendChild(el('span', '', `${g.honba}本場`));
      if (carry) r.appendChild(el('span', '', `<i class="kst"></i>${carry}`));
      c.appendChild(r);
    }
    // ドラ表示牌は真ん中だと小さすぎるので、画面の右上に大きく出す（山の上でもめくられている）
    const db = $('#dorabox');
    db.innerHTML = '';
    // 本物の王牌のように7列並べる：左の2列は嶺上牌（伏せたまま）、3列目が最初のドラ表示牌、
    // カンのたびに右隣がめくれていく
    const inds = g.dead && g.wall ? g.doraIndicators() : [];
    if (inds.length) {
      db.appendChild(el('span', 'lab', 'ドラ<br>表示'));
      const row = el('div', 'dwall');
      for (let s = 0; s < 7; s++) {
        const k = s - 2;
        row.appendChild(k >= 0 && k < inds.length ? tileEl(inds[k], { cls: 'ind' }) : tileEl(null, { back: true }));
      }
      db.appendChild(row);
    }
    db.hidden = !inds.length;
    sizeDoraBox();
  }

  // ───────── 自分の手 ─────────
  function renderMe() {
    const p = game.players[0];
    const hand = $('#myhand');
    hand.innerHTML = '';
    const st = human.state;
    const turn = st && (st.mode === 'turn' || st.mode === 'riichi' || st.mode === 'kan');
    hand.classList.toggle('active', !!turn && lastPointer === 'mouse');
    const o = st ? st.o : null;
    const tenpaiKinds = (turn && settings.hint && !p.riichi) ? discardTenpaiKinds(p) : new Set();
    const callKinds = new Set();
    if (st && st.mode === 'react') {
      if (o.pon || o.kan) callKinds.add(o.kind);
      for (const c of o.chi) for (const k of c.use) callKinds.add(k);
    }
    let ids;
    if (game.dealing) ids = p.hand.slice(); // 配牌中は取った順に並べる
    else {
      const rest = p.drawn != null ? p.hand.filter((x) => x !== p.drawn) : p.hand.slice();
      ids = sortIds(rest);
      if (p.drawn != null && p.hand.includes(p.drawn)) ids.push(p.drawn);
    }
    for (const id of ids) {
      let cls = (id === p.drawn && !game.dealing) ? 'drawn' : '';
      if (turn) {
        if (st.mode === 'riichi') cls += o.riichi.includes(id) ? ' rok' : ' dis';
        else if (!o.discardable.includes(id)) cls += ' dis';
        if (tenpaiKinds.has(kindOf(id)) && st.mode !== 'riichi') cls += ' tp';
      }
      if (st && st.mode === 'react' && callKinds.has(kindOf(id))) cls += ' callable';
      if (selected === id) cls += ' sel';
      const t = tileEl(id, { cls });
      t.dataset.id = id;
      // スマホ（指）は指を離したときに選ぶ。マウスはクリック。
      // iPhone は mouseenter で画面の文字が変わると「ホバーだけ」と見なしてクリックを送らないので、
      // ホバーのヒントはマウスのときだけ（pointerenter で種類を見る）にする
      t.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || 'mouse'; });
      t.addEventListener('pointerup', (e) => {
        if ((e.pointerType || 'mouse') === 'mouse') return;
        lastPointer = e.pointerType;
        e.preventDefault();
        onTileClick(id);
      });
      t.addEventListener('click', () => { if (lastPointer === 'mouse') onTileClick(id); });
      t.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') { hoverId = id; renderHint(); } });
      t.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hoverId = null; renderHint(); } });
      hand.appendChild(t);
    }
    // ツモ牌の場所をいつも空けておき、ツモっても他の牌が動かないようにする
    if (!game.dealing && !(p.drawn != null && p.hand.includes(p.drawn))) {
      hand.appendChild(el('div', 'tile drawn ghost'));
    }
    const mm = $('#mymelds');
    mm.innerHTML = '';
    for (const m of p.melds) mm.appendChild(meldEl(m, 0));
    fitMelds();
    renderHint();
  }

  // 2段のとき、鳴いた面子を2段目の右の空きに収まる大きさにする
  function fitMelds() {
    const mm = $('#mymelds'), hand = $('#myhand');
    mm.style.removeProperty('--w');
    if (!document.body.classList.contains('tworow') || !mm.children.length) return;
    const th = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--th')) || 40;
    const hr = hand.getBoundingClientRect();
    const tiles = [...hand.children];
    const top0 = tiles.length ? tiles[0].offsetTop : 0;
    let used = 0;
    for (const t of tiles) if (t.offsetTop > top0 + 2) used = Math.max(used, t.getBoundingClientRect().right - hr.left);
    const avail = hr.width - used - 10;
    let w = th * 0.75;
    for (let k = 0; k < 3; k++) {
      mm.style.setProperty('--w', w + 'px');
      const need = mm.scrollWidth;
      if (need <= avail) break;
      w = Math.max(12, w * avail / need - 0.5);
    }
  }

  function discardTenpaiKinds(p) {
    const s = new Set();
    if (p.hand.length % 3 !== 2) return s;
    const c = toCounts(p.hand);
    const mc = p.melds.length;
    for (let k = 0; k < 34; k++) {
      if (!c[k]) continue;
      c[k]--;
      if (MJ.shanten(c, mc) === 0 && MJ.waits(c, mc).length) s.add(k);
      c[k]++;
    }
    return s;
  }

  function waitText(c, mc) {
    const w = MJ.waits(c, mc);
    if (!w.length) return '';
    const v = game.visibleCounts(0);
    return w.map((k) => `${MJ.kindName(k)}(${Math.max(0, 4 - v[k])})`).join(' ');
  }

  function renderHint() {
    const h = $('#hint');
    if (!game || !settings.hint || !game.inHand || game.dealing) { h.textContent = ''; return; }
    const p = game.players[0];
    const c = toCounts(p.hand);
    const mc = p.melds.length;
    const focus = selected != null ? selected : hoverId;
    if (p.hand.length % 3 === 2) {
      if (focus != null && p.hand.includes(focus)) {
        c[kindOf(focus)]--;
        const s = MJ.shanten(c, mc);
        const wt = s === 0 ? waitText(c, mc) : '';
        h.textContent = `${MJ.kindName(kindOf(focus))}を切ると ` + (wt ? `待ち ${wt}` : s === 0 ? 'テンパイ' : `${s}向聴`);
        return;
      }
      const s = MJ.shanten(c, mc);
      h.textContent = s < 0 ? 'あがりの形' : s === 0 ? 'テンパイ' : `${s}向聴`;
      return;
    }
    const s = MJ.shanten(c, mc);
    if (s === 0) {
      const wt = waitText(c, mc);
      h.textContent = wt ? `待ち ${wt}` + (game.isFuriten(0) ? '（フリテン）' : '') : 'テンパイ（待ちなし）';
    } else h.textContent = `${s}向聴`;
  }

  function onTileClick(id) {
    const st = human.state;
    if (!st) return;
    if (st.mode === 'riichi') {
      if (!st.o.riichi.includes(id)) return;
      if (lastPointer !== 'mouse' && selected !== id) { selected = id; render(); return; }
      selected = null;
      st.resolve({ type: 'discard', id, riichi: true });
      return;
    }
    if (st.mode !== 'turn') return;
    if (!st.o.discardable.includes(id)) return;
    if (lastPointer !== 'mouse' && selected !== id) { selected = id; render(); return; }
    selected = null;
    st.resolve({ type: 'discard', id });
  }

  // ───────── ボタン ─────────
  function setButtons(list) {
    const b = $('#buttons');
    b.innerHTML = '';
    for (const x of list) {
      if (x.show != null) {
        // 鳴ける牌（ロンできる牌）を大きく見せる
        const sh = el('div', 'callshow');
        sh.appendChild(el('span', '', x.label));
        sh.appendChild(tileEl(x.show));
        b.appendChild(sh);
        continue;
      }
      const btn = el('button', x.cls || '');
      btn.appendChild(document.createTextNode(x.label));
      if (x.tiles) {
        const tw = el('span', 'btiles');
        for (const id of x.tiles) tw.appendChild(tileEl(id, { cls: id === x.called ? 'called' : '' }));
        btn.appendChild(tw);
      }
      btn.addEventListener('click', x.onClick);
      b.appendChild(btn);
    }
  }
  function setMsg(t) { $('#msg').textContent = t; }

  // ───────── あなた（人） ─────────
  const human = {
    isHuman: true,
    state: null,
    turn(g, seat, o) {
      return new Promise((res) => {
        const p = g.players[seat];
        selected = null;
        const done = (a) => { this.state = null; selected = null; setButtons([]); res(a); render(); };
        this.state = { mode: 'turn', o, resolve: done };
        if (p.riichi && !o.tsumo && !o.ankan.length) {
          setMsg('リーチ中（自動でツモ切り）');
          setButtons([]);
          render();
          // 河を大きく見ている間・メニューの間は待つ
          const auto = () => { if (menuOpen || riverOpen) return setTimeout(auto, 200); if (this.state && this.state.o === o) done({ type: 'discard', id: p.drawn }); };
          setTimeout(auto, Math.max(450, g.opts.cpuDelay));
          return;
        }
        this.showTurnButtons(g, seat);
        render();
      });
    },
    showTurnButtons(g, seat) {
      const st = this.state;
      const o = st.o;
      const p = g.players[seat];
      const list = [];
      st.mode = 'turn';
      setMsg(o.afterCall ? '鳴いたので1枚切ってください' : '切る牌を選んでください');
      if (o.tsumo) list.push({ label: 'ツモ', cls: 'tsumo', onClick: () => st.resolve({ type: 'tsumo' }) });
      if (p.riichi) {
        // リーチ後の暗槓（待ちが変わらないときだけ選べる）
        if (o.ankan.length) {
          setMsg('リーチ中：カンできます（待ちは変わりません）');
          for (const k of o.ankan) list.push({ label: 'カン', cls: 'call', tiles: [k * 4 + 1], onClick: () => st.resolve({ type: 'ankan', kind: k }) });
        }
        list.push({ label: 'ツモ切り', cls: 'pass', onClick: () => st.resolve({ type: 'discard', id: p.drawn }) });
      } else {
        if (o.riichi.length) list.push({ label: 'リーチ', cls: 'riichi', onClick: () => {
          st.mode = 'riichi'; selected = null;
          setMsg('リーチ：切る牌を選んでください');
          setButtons([{ label: 'やめる', cls: 'pass', onClick: () => { this.showTurnButtons(g, seat); render(); } }]);
          render();
        } });
        const kans = o.ankan.map((k) => ({ type: 'ankan', kind: k })).concat(o.kakan.map((k) => ({ type: 'kakan', kind: k })));
        if (kans.length === 1) list.push({ label: 'カン', cls: 'call', onClick: () => st.resolve(kans[0]) });
        else if (kans.length > 1) {
          list.push({ label: 'カン', cls: 'call', onClick: () => {
            st.mode = 'kan';
            setButtons(kans.map((x) => ({ label: 'カン', cls: 'call', tiles: [x.kind * 4 + 1], onClick: () => st.resolve(x) }))
              .concat([{ label: 'やめる', cls: 'pass', onClick: () => { this.showTurnButtons(g, seat); render(); } }]));
            render();
          } });
        }
        if (o.kyuushu) list.push({ label: '九種九牌', cls: 'pass', onClick: () => st.resolve({ type: 'kyuushu' }) });
      }
      setButtons(list);
    },
    react(g, seat, o) {
      if (!o.ron && !settings.callConfirm) return Promise.resolve({ type: 'pass' });
      return new Promise((res) => {
        const done = (a) => { this.state = null; setButtons([]); setMsg(''); res(a); render(); };
        this.state = { mode: 'react', o, resolve: done };
        const p = g.players[seat];
        const fromName = seatName(g, o.from);
        const list = [{ show: o.id, label: o.chankan ? `${fromName}の加槓` : `${fromName}の捨て牌` }];
        const mine = (k, n) => p.hand.filter((id) => kindOf(id) === k).slice(0, n);
        // ボタンには「できあがる面子」を出し、もらう牌に印を付ける
        if (o.ron) list.push({ label: 'ロン', cls: 'ron', onClick: () => done({ type: 'ron' }) });
        if (o.pon) list.push({ label: 'ポン', cls: 'call', tiles: mine(o.kind, 2).concat([o.id]), called: o.id, onClick: () => done({ type: 'pon' }) });
        if (o.kan) list.push({ label: 'カン', cls: 'call', tiles: mine(o.kind, 3).concat([o.id]), called: o.id, onClick: () => done({ type: 'kan' }) });
        for (const c of o.chi) {
          const tiles = c.use.map((k) => p.hand.find((id) => kindOf(id) === k)).concat([o.id]).sort((a, b) => kindOf(a) - kindOf(b));
          list.push({ label: 'チー', cls: 'call', tiles, called: o.id, onClick: () => done({ type: 'chi', start: c.start }) });
        }
        list.push({ label: 'スキップ', cls: 'pass', onClick: () => done({ type: 'pass' }) });
        const can = [o.ron && 'ロン', o.pon && 'ポン', o.chi.length && 'チー', o.kan && 'カン'].filter(Boolean).join('・');
        setMsg(`${MJ.kindName(o.kind)} で ${can} できます`);
        setButtons(list);
        render();
      });
    },
  };

  // ───────── 和了の演出 ─────────
  // 「ロン」「ツモ」が和了った人の側から卓の真ん中へ動いてきて止まる。
  // ロンは、放銃した牌（河で赤く光る）から和了った人へ矢印を引き、「下家が 対面の[牌]でロン」と出す。
  // 次の局が始まるまで卓に残すので、結果の画面で「盤面を見る」を押しても確かめられる。
  const POS = ['あなた', '下家', '対面', '上家'];
  const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  let winMark = null;
  // 席 s から見た卓の点（x%, y%）を、画面の上での位置（%）に直す
  function seatPoint(s, x, y) {
    const a = ROT[s] * Math.PI / 180, dx = x - 50, dy = y - 50;
    return [50 + dx * Math.cos(a) - dy * Math.sin(a), 50 + dx * Math.sin(a) + dy * Math.cos(a)];
  }
  function clearWinFx() {
    winMark = null;
    const fx = $('#winfx');
    if (fx) fx.remove();
  }
  async function winScene(g, info) {
    clearWinFx();
    SFX.play('win');
    winMark = { winner: info.winner, loser: info.loser, winId: info.winId, tsumo: info.tsumo };
    render();
    const b = $('#board');
    const br = b.getBoundingClientRect();
    const fx = el('div');
    fx.id = 'winfx';
    if (!info.tsumo) {
      const t = b.querySelector(`#seat${info.loser} .pond .tile.ronme`);
      let from;
      if (t) {
        const r = t.getBoundingClientRect();
        from = [(r.left + r.width / 2 - br.left) / br.width * 100, (r.top + r.height / 2 - br.top) / br.height * 100];
      } else from = seatPoint(info.loser, 57, 72);
      const to = seatPoint(info.winner, 50, 91);
      const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const u = [(to[0] - from[0]) / len, (to[1] - from[1]) / len], n = [-u[1], u[0]];
      const p0 = [from[0] + u[0] * 3, from[1] + u[1] * 3];
      const p1 = [to[0] - u[0] * 3.5, to[1] - u[1] * 3.5];
      const hb = [to[0] - u[0] * 4.5, to[1] - u[1] * 4.5];
      const f = (v) => v.toFixed(2);
      fx.innerHTML = `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">` +
        `<path class="arrow" pathLength="100" d="M${f(p0[0])} ${f(p0[1])} L${f(p1[0])} ${f(p1[1])}"/>` +
        `<polygon class="head" points="${f(to[0])},${f(to[1])} ${f(hb[0] + n[0] * 2.6)},${f(hb[1] + n[1] * 2.6)} ${f(hb[0] - n[0] * 2.6)},${f(hb[1] - n[1] * 2.6)}"/></svg>`;
    }
    const word = el('div', 'word' + (info.tsumo ? ' tsumo' : ''), info.tsumo ? 'ツモ' : 'ロン');
    fx.appendChild(word);
    const ban = el('div', 'banner');
    if (info.tsumo) {
      ban.appendChild(el('span', '', `<b>${seatName(g, info.winner)}</b>が`));
      ban.appendChild(tileEl(info.winId));
      ban.appendChild(el('span', '', 'をツモ'));
    } else {
      ban.appendChild(el('span', '', `<b>${seatName(g, info.winner)}</b>が <b class="lo">${seatName(g, info.loser)}</b>の`));
      ban.appendChild(tileEl(info.winId));
      ban.appendChild(el('span', '', 'でロン'));
    }
    fx.appendChild(ban);
    b.appendChild(fx);
    // 和了った人の側（卓の外）から真ん中へ
    const [dx, dy] = DIRS[info.winner];
    const off = br.width * 0.8;
    word.animate([
      { transform: `translate(-50%, -50%) translate(${dx * off}px, ${dy * off}px) scale(.85)`, opacity: 0 },
      { transform: `translate(-50%, -50%) translate(${dx * off * 0.6}px, ${dy * off * 0.6}px) scale(.9)`, opacity: 1, offset: 0.25 },
      { transform: 'translate(-50%, -50%) scale(1.25)', opacity: 1, offset: 0.8 },
      { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
    ], { duration: 750, easing: 'ease-out', fill: 'both' });
    setTimeout(() => fx.classList.add('show'), 650);
    // 少し見せてから結果へ（卓をタップすればすぐ進む）
    await new Promise((r) => {
      const t = setTimeout(r, 2600);
      fx.addEventListener('pointerdown', () => { clearTimeout(t); r(); }, { once: true });
    });
    fx.classList.add('done', 'show');
    while (menuOpen || riverOpen) await sleep(200);
  }

  // ───────── 画面への知らせ ─────────
  const view = {
    update() { render(); },
    handStart(g) {
      clearWinFx();
      selected = null;
      setButtons([]);
      setMsg(`${g.roundLabel()} ${g.honba}本場　あなたは${g.seatWindName(0)}家`);
    },
    // 起家決め：あなたがサイコロを振る
    decideDealer(g, dice) {
      return new Promise((res) => {
        // スクロールしなくて済むよう、短く詰める（横向きは「相手」と「サイコロ」を左右に並べる）
        const c = el('div', 'dealerdlg');
        c.appendChild(el('h2', '', '親決め'));
        if (opponents.length) c.appendChild(lineupBox());
        const side = el('div', 'dside');
        side.appendChild(el('div', 'note', '目の合計を あなた→下家→対面→上家 と数えた人が最初の親'));
        const box = el('div', 'dicebox');
        const row = el('div', 'dicerow');
        row.appendChild(diceEl(1)); row.appendChild(diceEl(1));
        box.appendChild(row);
        side.appendChild(box);
        const result = el('div', 'total');
        side.appendChild(result);
        const act = el('div', 'actions');
        const btn = el('button', 'main', 'サイコロを振る');
        act.appendChild(btn);
        side.appendChild(act);
        c.appendChild(side);
        showDialog(c, []);
        btn.addEventListener('click', async function roll() {
          btn.removeEventListener('click', roll);
          btn.disabled = true;
          await animateDice(box, dice, 1100);
          const sum = dice[0] + dice[1];
          result.innerHTML = `${dice[0]}＋${dice[1]}＝${sum}<small>${seatName(g, g.startDealer)}が起家（東家）です</small>`;
          btn.textContent = '対局を始める';
          btn.disabled = false;
          btn.addEventListener('click', () => { closeDialog(); res(); });
        });
      });
    },
    // 毎局：親がサイコロを振って山を割る
    async rollDice(g, dice) {
      setupWall(g, dice);
      render();
      const box = $('#dice');
      box.innerHTML = '';
      box.appendChild(el('div', 'cap', `親：${seatName(g, g.dealer)}`));
      box.hidden = false;
      if (g.dealer === 0) {
        setMsg('あなたが親です。サイコロを振ってください');
        await new Promise((r) => setButtons([{ label: 'サイコロを振る', cls: 'riichi', onClick: () => { setButtons([]); r(); } }]));
      } else {
        setMsg(`親（${seatName(g, g.dealer)}）がサイコロを振ります`);
        await view.delay(g.opts.waitMs || 600);
      }
      await animateDice(box, dice, 900);
      box.appendChild(el('div', 'cap', `${wall.sum} → ${seatName(g, wall.owner)}の山から`));
      wall.revealed = true;
      render();
      await view.delay(g.opts.waitMs || 800);
      box.hidden = true;
      setMsg('配牌中…');
    },
    async dealStep(g, seat, ids, kind) {
      SFX.play(kind === 'four' ? 'deal' : 'draw');
      wallTake(kind);
      render();
      await view.delay(g.opts.dealMs || 200);
    },
    // 配り終えたら自分の手を並べ替え、山をたたむ
    async dealDone(g) {
      await view.delay(g.opts.waitMs ? g.opts.waitMs * 0.4 : 300);
      const before = new Map();
      document.querySelectorAll('#myhand .tile').forEach((t) => before.set(t.dataset.id, t.getBoundingClientRect()));
      render();
      document.querySelectorAll('#myhand .tile').forEach((t) => {
        const b = before.get(t.dataset.id);
        if (!b) return;
        const a = t.getBoundingClientRect();
        const dx = b.left - a.left, dy = b.top - a.top;
        if (!dx && !dy) return;
        t.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 480, easing: 'ease-in-out' });
      });
      await sleep(520);
      if (wall) wall.live = true; // ここからは対局の進み具合に合わせて山を減らす
      setMsg(`${g.roundLabel()} ${g.honba}本場　あなたは${g.seatWindName(0)}家`);
      render();
    },
    thinking(seat) {
      if (seat !== 0) setMsg(`${game.players[seat].name}が考えています…`);
    },
    // 局の始まり：「東2局 1本場」を卓の真ん中に大きく出す
    async roundIntro(g) {
      const d = el('div', 'roundintro', (isAllLast(g) ? '<div class="ol">オーラス</div>' : '') +
        `<div class="t">${g.roundLabel()}${g.honba ? `<small>${g.honba}本場</small>` : ''}</div>` +
        `<div class="s">親：${seatName(g, g.dealer)}</div>`);
      $('#board').appendChild(d);
      SFX.play('round');
      await view.delay(Math.max(900, (g.opts.waitMs || 800) * 1.5));
      d.classList.add('out');
      await sleep(320);
      d.remove();
    },
    sfx(name, seat) {
      if (name === 'draw' && seat !== 0) return; // ツモの音は自分のときだけ
      SFX.play(name);
    },
    announce(seat, text) {
      if (text === 'ポン' || text === 'チー' || text === 'カン') SFX.play('call');
      if (text === 'ロン' || text === 'ツモ') return; // 和了は winScene で大きく出す
      const c = $('#seat' + seat + ' .callout');
      if (!c) return;
      c.textContent = text;
      c.classList.remove('show');
      void c.offsetWidth;
      c.classList.add('show');
      c.onanimationend = () => c.classList.remove('show'); // 消えたら席の重なりの順を元に戻す
    },
    // メニューを開いている間は進めない
    async delay(ms) {
      await new Promise((r) => setTimeout(r, ms));
      while (menuOpen || riverOpen) await new Promise((r) => setTimeout(r, 200));
    },
    async showWin(g, info) {
      logWin(g, info);
      // コンピュータのロンは見直せるように記録する（あなたが振り込んだ局は履歴からも開けるよう保存）
      let rec = null;
      if (!info.tsumo && info.winner !== 0) {
        try {
          rec = MJReview.build(g, info, { label: info.label + honbaText(g.honba), names: [0, 1, 2, 3].map((q) => nameOf(g, q)), pts: winPoints(info).pts });
          if (info.loser === 0) handLog[handLog.length - 1].rp = saveReplay(rec);
        } catch (e) { rec = null; }
      }
      setMsg(`${info.label}　${seatName(g, info.winner)}の${info.tsumo ? 'ツモ' : 'ロン'}`);
      await winScene(g, info);
      const c = winContent(g, info);
      if (rec) {
        const b = el('button', 'rvopen', info.loser === 0 ? 'この局を見直す（なぜ当たったか）' : 'この局を見直す');
        b.addEventListener('click', () => openReview(rec));
        c.appendChild(b);
      }
      return showDialog(c, [{ label: '次へ', main: true }], { movable: true });
    },
    async showDraw(g, info) {
      logDraw(g, info);
      setMsg(`${info.label}　${info.reason}`);
      await view.delay(700);
      return showDialog(drawContent(g, info), [{ label: '次へ', main: true }], { movable: true });
    },
    async showEnd(g, info) {
      addRecord(g);
      const v = await showDialog(endContent(g, info), [{ label: '次のゲーム', main: true, value: 'next' }, { label: 'ホームに戻る', value: 'home' }], { movable: true });
      if (v === 'next') startGame();
      else showHome();
    },
  };

  // ───────── ダイアログ ─────────
  // opts.movable: つまんで動かせる・「盤面を見る」で一時的に隠せる（結果の画面）
  function showDialog(content, buttons, opts = {}) {
    return new Promise((res) => {
      const d = $('#dialog');
      d.innerHTML = '';
      d.style.transform = '';
      $('#overlay').classList.toggle('light', !!opts.movable);
      const box = el('div', 'dlg');
      if (opts.movable) {
        const grip = el('div', 'grip', '<span></span>ここをつまんで動かせます');
        makeDraggable(grip, d);
        box.appendChild(grip);
      }
      box.appendChild(content);
      const a = el('div', 'actions');
      if (opts.movable) {
        const peek = el('button', '', '盤面を見る');
        peek.addEventListener('click', () => peekBoard(true));
        a.appendChild(peek);
      }
      for (const b of buttons || []) {
        const btn = el('button', b.main ? 'main' : '', b.label);
        btn.addEventListener('click', () => { closeDialog(); res(b.value); });
        a.appendChild(btn);
      }
      if (a.children.length) box.appendChild(a);
      d.appendChild(box);
      $('#overlay').hidden = false;
    });
  }
  function closeDialog() {
    peekBoard(false);
    $('#overlay').hidden = true;
    $('#overlay').classList.remove('light');
    $('#dialog').innerHTML = '';
    $('#dialog').style.transform = '';
  }

  // 結果を隠して盤面を見る／戻る
  let peeking = false;
  function peekBoard(on) {
    peeking = on;
    $('#overlay').classList.toggle('peek', on);
    document.body.classList.toggle('peeking', on); // 盤面を見る間は「ロン」「ツモ」の文字を消して河を見せる
    let back = $('#backBtn');
    if (on && !back) {
      back = el('button', '', '結果に戻る');
      back.id = 'backBtn';
      back.addEventListener('click', () => peekBoard(false));
      document.body.appendChild(back);
    }
    if (back) back.hidden = !on;
    if (on) placeBackBtn();
  }
  // 「結果に戻る」はドラ表示を隠さないよう、縦向きは卓のすぐ下（メッセージの行）、横向きは左下に置く
  function placeBackBtn() {
    const back = $('#backBtn');
    if (!back || back.hidden) return;
    const land = document.body.classList.contains('land');
    back.classList.toggle('land', land);
    back.style.top = land ? '' : Math.round($('#board').getBoundingClientRect().bottom + 4) + 'px';
  }
  window.addEventListener('resize', () => setTimeout(placeBackBtn, 350));

  function makeDraggable(handle, target) {
    let start = null, dx = 0, dy = 0;
    handle.addEventListener('pointerdown', (e) => {
      const m = /translate\((-?[\d.]+)px, (-?[\d.]+)px\)/.exec(target.style.transform || '');
      dx = m ? +m[1] : 0; dy = m ? +m[2] : 0;
      start = { x: e.clientX - dx, y: e.clientY - dy };
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    handle.addEventListener('pointermove', (e) => {
      if (!start) return;
      // 画面の外へ出しすぎないようにする
      const lim = (v, m) => Math.max(-m, Math.min(m, v));
      const x = lim(e.clientX - start.x, window.innerWidth * 0.9);
      const y = lim(e.clientY - start.y, window.innerHeight * 0.9);
      target.style.transform = `translate(${x}px, ${y}px)`;
    });
    const end = () => { start = null; };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  function scoreTable(g, deltas) {
    // 増減前 → 増減 → 増減後（並びは増減後の点数の順）
    const t = el('table', 'sc');
    const head = el('tr', 'head');
    head.innerHTML = '<td></td><td class="num">前</td><td class="num">増減</td><td></td><td class="num">後</td>';
    t.appendChild(head);
    for (const q of g.ranking()) {
      const p = g.players[q];
      const d = deltas ? deltas[q] : 0;
      const tr = el('tr');
      if (q === 0) tr.className = 'me';
      tr.innerHTML = `<td>${g.seatWindName(q)}　${p.name}</td>` +
        `<td class="num">${(p.score - d).toLocaleString()}</td>` +
        `<td class="num ${d > 0 ? 'plus' : d < 0 ? 'minus' : ''}">${d > 0 ? '+' : ''}${d ? d.toLocaleString() : '±0'}</td>` +
        `<td class="arrow">→</td><td class="num after">${p.score.toLocaleString()}</td>`;
      t.appendChild(tr);
    }
    return t;
  }

  function handRow(ids, winId, melds, seat) {
    const h = el('div', 'hand');
    for (const id of sortIds(ids)) h.appendChild(tileEl(id));
    if (winId != null) { h.appendChild(el('div', 'gap')); h.appendChild(tileEl(winId)); }
    for (const m of melds) h.appendChild(meldEl(m, seat));
    return h;
  }

  // 和了った手を大きく出す。1列に収まらなければ「手の内｜鳴き」、さらに「手の内を2段｜鳴き」と段を増やして牌を大きくする
  function bigHand(ids, winId, melds, seat) {
    const tiles = sortIds(ids);
    const meldU = (m) => (m.type === 'ankan' ? 4 : m.type === 'minkan' ? 4.4 : 3.4) + 0.3;
    const mU = melds.reduce((a, m) => a + meldU(m), 0);
    const winU = winId != null ? 1.4 : 0;
    const avail = Math.min(560, window.innerWidth - 20) - 40; // ダイアログの内側の幅
    const half = Math.ceil(tiles.length / 2);
    const plans = [
      [{ t: tiles, win: true, m: melds, u: tiles.length + winU + mU }],
      [{ t: tiles, win: true, u: tiles.length + winU }, { m: melds, u: mU }],
      [{ t: tiles.slice(0, half), u: half }, { t: tiles.slice(half), win: true, u: tiles.length - half + winU }, { m: melds, u: mU }],
    ];
    let plan = plans[plans.length - 1], w = 0;
    for (const pl of plans) {
      const rows = pl.filter((r) => r.u > 0);
      const ww = Math.min(46, Math.floor(avail / Math.max(...rows.map((r) => r.u)) - 1));
      // 横向き（高さが足りない）は段を増やすより1列を優先する
      if (ww >= (window.innerHeight < 560 ? 28 : 34) || pl === plans[plans.length - 1]) { plan = rows; w = ww; break; }
    }
    const h = el('div', 'hand big');
    h.style.setProperty('--w', w + 'px');
    for (const r of plan) {
      const row = el('div', 'hrow');
      for (const id of r.t || []) row.appendChild(tileEl(id));
      if (r.win && winId != null) { row.appendChild(el('div', 'gap')); row.appendChild(tileEl(winId, { cls: 'agari' })); }
      for (const m of r.m || []) row.appendChild(meldEl(m, seat));
      h.appendChild(row);
    }
    // 画面に出たら実際の幅を測り、はみ出す段があれば縮める
    const fit = () => {
      if (!h.isConnected) return;
      const box = h.clientWidth;
      const widest = Math.max(...[...h.children].map((r) => r.scrollWidth));
      if (box > 0 && widest > box) {
        w = Math.max(18, Math.floor(w * box / widest) - 1);
        h.style.setProperty('--w', w + 'px');
      }
    };
    requestAnimationFrame(() => { fit(); requestAnimationFrame(fit); });
    return h;
  }

  function doraRow(label, ids) {
    const r = el('div', 'dorarow');
    r.appendChild(el('span', '', label));
    const t = el('div', 'tiles');
    for (const id of ids) t.appendChild(tileEl(id));
    r.appendChild(t);
    return r;
  }

  function winContent(g, info) {
    const c = el('div');
    const w = g.players[info.winner];
    const who = info.winner === 0 ? 'あなた' : w.name;
    const from = info.tsumo ? 'ツモ' : `ロン（${info.loser === 0 ? 'あなた' : g.players[info.loser].name}から）`;
    c.appendChild(el('h2', '', `${info.label}　${who}の${from}` + (info.multi ? '<small class="multi">ダブロン</small>' : '')));
    c.appendChild(bigHand(info.hand, info.winId, info.melds, info.winner));
    const dr = el('div');
    dr.appendChild(doraRow('ドラ表示', info.dora));
    if (info.ura) dr.appendChild(doraRow('裏ドラ表示', info.ura));
    c.appendChild(dr);
    const r = info.result;
    const y = el('div', 'yaku');
    for (const [name, han] of r.yaku) {
      y.appendChild(el('div', '', name));
      y.appendChild(el('div', 'h', r.yakuman ? (han > 1 ? `${han}倍役満` : '役満') : `${han}翻`));
    }
    c.appendChild(y);
    const { pts, head } = winPoints(info);
    const extra = [];
    if (info.honba) extra.push(`${info.honba}本場`);
    if (info.sticksTaken) extra.push(`供託${info.sticksTaken}本`);
    c.appendChild(el('div', 'total', `${head}　${pts}` + (extra.length ? `<small>＋${extra.join('・')}</small>` : '')));
    if (info.pao != null) {
      const py = w.pao ? w.pao.yaku : '役満';
      c.appendChild(el('div', 'note pao', `パオ（責任払い）：${py}を確定させる牌を鳴かせた${seatName(g, info.pao)}が、` +
        (info.tsumo ? '役満1つ分を全部払います。' : '役満1つ分の半分を払います。')));
    }
    c.appendChild(scoreTable(g, info.deltas));
    return c;
  }

  function drawContent(g, info) {
    const c = el('div');
    c.appendChild(el('h2', '', `${info.label}　${info.reason}`));
    if (info.nagashi && info.nagashi.length) {
      c.appendChild(el('div', 'note pao', `流し満貫：${info.nagashi.map((q) => seatName(g, q)).join('・')}（捨て牌がすべて么九牌。満貫のツモと同じ点数で、ノーテン罰符はなし）`));
    }
    if (info.type === 'draw') {
      for (let q = 0; q < 4; q++) {
        const p = g.players[q];
        const line = el('div', 'note', `${g.seatWindName(q)}　${p.name}：${info.tenpai[q] ? 'テンパイ' : 'ノーテン'}`);
        c.appendChild(line);
        if (info.tenpai[q]) c.appendChild(handRow(p.hand, null, p.melds, q));
      }
    } else {
      c.appendChild(el('div', 'note', '途中流局です。親が続けます。'));
    }
    c.appendChild(scoreTable(g, info.deltas));
    return c;
  }

  function endContent(g) {
    const c = el('div');
    c.appendChild(el('h2', '', '対局終了'));
    const t = el('table', 'sc');
    g.ranking().forEach((q, i) => {
      const p = g.players[q];
      const tr = el('tr');
      tr.innerHTML = `<td>${i + 1}位</td><td>${p.name}</td><td class="num">${p.score.toLocaleString()}</td>`;
      if (q === 0) tr.style.fontWeight = 'bold';
      t.appendChild(tr);
    });
    c.appendChild(t);
    const myRank = g.ranking().indexOf(0) + 1;
    c.appendChild(el('div', 'note', myRank === 1 ? 'トップです。おめでとうございます！' : `あなたは${myRank}位でした。`));
    c.appendChild(el('div', 'note small', `「次のゲーム」は同じルール（${LENGTH_LABEL[settings.length]}・${rulesSummary()}）で、相手を選び直して始めます。`));
    return c;
  }

  function seg(name, options) {
    const s = el('div', 'seg');
    for (const [val, label] of options) {
      const b = el('button', settings[name] === val ? 'on' : '', label);
      b.addEventListener('click', () => {
        settings[name] = val;
        saveSettings();
        if (name === 'speed') applySpeed();
        s.querySelectorAll('button').forEach((x) => x.classList.remove('on'));
        b.classList.add('on');
      });
      s.appendChild(b);
    }
    return s;
  }

  function settingsRows(c, inGame) {
    const row = (label, node) => { const r = el('div', 'row'); r.appendChild(el('label', 'lab', label)); r.appendChild(node); c.appendChild(r); };
    if (!inGame) {
      row('対局の長さ', seg('length', [['tonpuu', '東風戦'], ['hanchan', '半荘戦']]));
      row('赤ドラ', seg('aka', [[true, 'あり'], [false, 'なし']]));
    }
    row('コンピュータの速さ', seg('speed', [['slow', 'ゆっくり（2〜7秒）'], ['normal', 'ふつう（1〜5秒）'], ['fast', 'はやい（1秒以内）']]));
    row('鳴きの確認', seg('callConfirm', [[true, 'する'], [false, 'しない（ロンだけ聞く）']]));
    row('ヒント表示', seg('hint', [[true, 'する'], [false, 'しない']]));
    row('音', seg('sound', [[true, '出す'], [false, '出さない']]));
  }

  // ───────── ルールの選択 ─────────
  function rulesSummary() {
    return [settings.aka ? '赤あり' : '赤なし', settings.double ? 'ダブロン' : '頭ハネ', settings.pao ? 'パオあり' : 'パオなし',
      settings.nagashi ? '流し満貫あり' : '流し満貫なし', settings.kiriage ? '切り上げあり' : '切り上げなし'].join('・');
  }
  function ruleSelectDialog() {
    const c = el('div', 'rulesel');
    c.appendChild(el('h2', '', 'ルールの選択'));
    c.appendChild(el('div', 'note small', '打ち慣れたルールに合わせてください。対局の途中では変えられません。'));
    const item = (label, node, desc) => {
      const r = el('div', 'row'); r.appendChild(el('label', 'lab', label)); r.appendChild(node); c.appendChild(r);
      c.appendChild(el('div', 'desc', desc));
    };
    item('赤ドラ', seg('aka', [[true, 'あり'], [false, 'なし']]), '各色の5に1枚ずつ。持っているとドラ1つ分。');
    item('ロンが重なったら', seg('double', [[false, '頭ハネ'], [true, 'ダブロン']]), '頭ハネ：切った人から順番が近い人だけ和了。ダブロン：2人とも和了（3人なら流局）。本場と供託は近い人へ。');
    item('パオ（責任払い）', seg('pao', [[true, 'あり'], [false, 'なし']]), '大三元の3つ目・大四喜の4つ目を鳴かせた人が、ツモなら役満を全部、ほかの人からのロンなら半分払う。');
    item('流し満貫', seg('nagashi', [[true, 'あり'], [false, 'なし']]), '流局したとき、捨て牌がすべて么九牌（1・9・字牌）で、1枚も鳴かれていなければ満貫。');
    item('切り上げ満貫', seg('kiriage', [[false, 'なし'], [true, 'あり']]), '30符4翻・60符3翻（7700点・11600点）を満貫（8000点・12000点）にする。');
    return showDialog(c, [{ label: '決める', main: true }]);
  }

  // ───────── ホーム画面 ─────────
  const LENGTH_LABEL = { tonpuu: '東風戦', hanchan: '半荘戦' };
  const RKEY = 'mj4-record';
  function loadRecord() {
    try { return Object.assign({ games: 0, ranks: [0, 0, 0, 0] }, JSON.parse(localStorage.getItem(RKEY) || '{}')); } catch (e) { return { games: 0, ranks: [0, 0, 0, 0] }; }
  }
  function addRecord(g) {
    const r = loadRecord();
    r.games++;
    r.ranks[g.ranking().indexOf(0)]++;
    try { localStorage.setItem(RKEY, JSON.stringify(r)); } catch (e) { /* 保存できなくても続ける */ }
    // 対局ごとの履歴（新しい順・最大100件）
    const hist = loadHistory();
    hist.unshift({
      at: Date.now(), length: settings.length, aka: !!settings.aka,
      rank: g.ranking().indexOf(0) + 1,
      players: g.ranking().map((q) => ({ name: nameOf(g, q), score: g.players[q].score, me: q === 0 })),
      hands: handLog.slice(),
    });
    saveHistory(hist.slice(0, HMAX));
  }

  // ───────── 結果の履歴 ─────────
  const HKEY = 'mj4-history';
  const HMAX = 100;
  let handLog = []; // 今の対局の局ごとの結果
  function loadHistory() { try { const h = JSON.parse(localStorage.getItem(HKEY) || '[]'); return Array.isArray(h) ? h : []; } catch (e) { return []; } }
  function saveHistory(h) { try { localStorage.setItem(HKEY, JSON.stringify(h)); } catch (e) { /* 保存できなくても続ける */ } }
  const nameOf = (g, q) => (q === 0 ? 'あなた' : g.players[q].name);
  const honbaText = (n) => (n ? ` ${n}本場` : '');

  function winPoints(info) {
    const r = info.result, pay = info.pay;
    let pts;
    if (!info.tsumo) pts = `${pay.ron.toLocaleString()}点`;
    else if (pay.all) pts = `${pay.all.toLocaleString()}点オール`;
    else pts = `${pay.other.toLocaleString()}・${pay.dealer.toLocaleString()}点`;
    const head = r.yakuman ? r.limit : `${r.fu}符 ${r.han}翻` + (r.limit ? `　${r.limit}` : '');
    return { pts, head };
  }
  function logWin(g, info) {
    const { pts, head } = winPoints(info);
    handLog.push({
      t: 'win', label: info.label + honbaText(g.honba), tsumo: !!info.tsumo, multi: !!info.multi, pao: info.pao != null ? nameOf(g, info.pao) : null,
      w: nameOf(g, info.winner), l: info.tsumo ? null : nameOf(g, info.loser),
      wMe: info.winner === 0, lMe: info.loser === 0,
      pts, head, yaku: info.result.yaku.map(([n, h]) => (/ドラ/.test(n) && h > 1 ? n + h : n)), gain: info.deltas[info.winner],
    });
  }
  function logDraw(g, info) {
    handLog.push({
      t: info.type, label: info.label + honbaText(g.honba), reason: info.reason,
      tenpai: [0, 1, 2, 3].filter((q) => info.tenpai[q]).map((q) => nameOf(g, q)),
      nagashi: (info.nagashi || []).map((q) => nameOf(g, q)),
    });
  }

  function handLine(h) {
    const d = el('div', 'hl');
    if (h.t === 'win') {
      if (h.lMe) d.classList.add('lose');
      else if (h.wMe) d.classList.add('win');
      const what = (h.tsumo ? `<b>${h.w}</b> のツモ` : `<b>${h.l}</b> → <b>${h.w}</b> に振り込み`) + (h.multi ? '（ダブロン）' : '') + (h.pao ? `（パオ：${h.pao}）` : '');
      d.innerHTML = `<span class="lb">${h.label}</span><span class="wh">${what}</span><span class="pt">${h.pts}</span>` +
        `<small>${h.head}　${h.yaku.join('・')}</small>`;
      const rp = h.rp && loadReplay(h.rp);
      if (rp) {
        const btn = el('button', 'rvbtn', '見直す');
        btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openReview(rp); });
        d.appendChild(btn);
      }
    } else {
      const what = h.nagashi && h.nagashi.length ? `流し満貫（${h.nagashi.join('・')}）`
        : h.t === 'draw' ? `流局（テンパイ：${h.tenpai.length ? h.tenpai.join('・') : 'なし'}）` : `途中流局（${h.reason}）`;
      d.innerHTML = `<span class="lb">${h.label}</span><span class="wh">${what}</span>`;
    }
    return d;
  }

  function historyDialog() {
    const c = el('div', 'histdlg');
    c.appendChild(el('h2', '', '結果の履歴'));
    const r = loadRecord();
    const hist = loadHistory();
    if (!r.games && !hist.length) {
      c.appendChild(el('div', 'note', 'まだ記録がありません。対局を最後まで打つと、ここに残ります。'));
      return showDialog(c, [{ label: '閉じる', main: true }]);
    }
    if (r.games) {
      const avg = r.ranks.reduce((a, n, i) => a + n * (i + 1), 0) / r.games;
      c.appendChild(el('div', 'sum', `${r.games}回　` + r.ranks.map((n, i) => `${i + 1}位${n}`).join('・') + `　平均${avg.toFixed(2)}位`));
    }
    let wins = 0, deals = 0, hands = 0;
    for (const g of hist) for (const h of g.hands || []) { hands++; if (h.t === 'win' && h.wMe) wins++; if (h.t === 'win' && h.lMe) deals++; }
    if (hands) c.appendChild(el('div', 'sum', `あなたの和了 ${wins}回・振り込み ${deals}回（${hands}局のうち）`));
    c.appendChild(el('div', 'note small', '対局をタップすると、局ごとの結果（誰が誰に振り込んだか）が開きます。'));
    const list = el('div', 'hist');
    for (const g of hist) {
      const dt = new Date(g.at);
      const pad = (n) => String(n).padStart(2, '0');
      const when = `${dt.getMonth() + 1}/${dt.getDate()} ${pad(dt.getHours())}:${pad(dt.getMinutes())}`;
      const me = g.players.find((p) => p.me);
      const det = el('details', 'game');
      det.appendChild(el('summary', 'r' + g.rank,
        `<span class="dt">${when}</span><span class="ln">${LENGTH_LABEL[g.length] || ''}</span><span class="rk">${g.rank}位</span><span class="sc">${me ? me.score.toLocaleString() : ''}</span>`));
      const t = el('table', 'sc');
      g.players.forEach((p, i) => {
        const tr = el('tr');
        tr.innerHTML = `<td>${i + 1}位</td><td>${p.name}</td><td class="num">${p.score.toLocaleString()}</td>`;
        if (p.me) tr.style.fontWeight = 'bold';
        t.appendChild(tr);
      });
      det.appendChild(t);
      const hl = el('div', 'hands');
      for (const h of g.hands || []) hl.appendChild(handLine(h));
      det.appendChild(hl);
      list.appendChild(det);
    }
    c.appendChild(list);
    return showDialog(c, [{ label: '閉じる', main: true, value: 'close' }, { label: '履歴を消す', value: 'clear' }]).then((v) => {
      if (v !== 'clear') return;
      return showDialog(el('div', 'note', '成績と履歴をすべて消しますか？（元に戻せません）'),
        [{ label: '消す', main: true, value: 'yes' }, { label: 'やめる', value: 'no' }]).then((a) => {
        if (a === 'yes') { try { localStorage.removeItem(HKEY); localStorage.removeItem(RKEY); localStorage.removeItem(RPKEY); } catch (e) { /* 何もしない */ } }
        showHome();
      });
    });
  }

  function showHome() {
    closeDialog();
    let h = $('#home');
    if (!h) { h = el('div'); h.id = 'home'; document.body.appendChild(h); }
    h.innerHTML = '';
    const inner = el('div', 'hin');
    // 飾りの牌（東南西北）
    const deco = el('div', 'deco');
    [27, 28, 29, 30].forEach((k) => deco.appendChild(tileEl(k * 4)));
    inner.appendChild(deco);
    inner.appendChild(el('h1', '', '4人打ち麻雀'));
    inner.appendChild(el('div', 'sub', 'あなた＋コンピュータ3人で打つリーチ麻雀'));

    const card = el('div', 'card');
    const row = (label, node) => { const r = el('div', 'row'); r.appendChild(el('span', 'lab', label)); r.appendChild(node); card.appendChild(r); };
    row('対局の長さ', seg('length', [['tonpuu', '東風戦'], ['hanchan', '半荘戦']]));
    const rr = el('div', 'row rules');
    rr.appendChild(el('span', 'lab', 'ルール'));
    const rb = el('button', 'rulebtn', `<span>${rulesSummary()}</span><b>変える ▸</b>`);
    rb.addEventListener('click', () => ruleSelectDialog().then(showHome));
    rr.appendChild(rb);
    card.appendChild(rr);
    inner.appendChild(card);

    const go = el('button', 'go', '対局をはじめる');
    go.addEventListener('click', () => { h.hidden = true; startGame(); });
    inner.appendChild(go);

    const sub = el('div', 'subbtns');
    const btn = (label, fn) => { const b = el('button', '', label); b.addEventListener('click', fn); sub.appendChild(b); };
    btn('履歴', () => historyDialog());
    btn('ルール', () => rulesDialog());
    btn('打ち手', () => playersDialog());
    btn('設定', () => homeSettingsDialog());
    inner.appendChild(sub);

    const r = loadRecord();
    if (r.games > 0) {
      const avg = r.ranks.reduce((a, n, i) => a + n * (i + 1), 0) / r.games;
      inner.appendChild(el('div', 'record',
        `これまで ${r.games}回　` + r.ranks.map((n, i) => `${i + 1}位 ${n}`).join('・') + `　平均 ${avg.toFixed(2)}位`));
    }
    inner.appendChild(el('div', 'copy', '© 2026 tenfivetwo. All rights reserved.'));
    h.appendChild(inner);
    h.hidden = false;
    document.body.classList.add('athome');
  }

  function playersDialog() {
    const c = el('div');
    c.appendChild(el('h2', '', '打ち手の紹介'));
    c.appendChild(el('div', 'note', '8人の中から、対局ごとに3人が相手になります。座る席もばらばらです。'));
    const box = el('div', 'lineup all');
    for (const o of window.MJAI.CHARACTERS) {
      box.appendChild(el('div', 'who', `<span class="nm">${o.name}</span><span class="tt">${o.title}</span><small>${o.desc}</small>`));
    }
    c.appendChild(box);
    return showDialog(c, [{ label: '閉じる', main: true }]);
  }

  function homeSettingsDialog() {
    const c = el('div');
    c.appendChild(el('h2', '', '設定'));
    settingsRows(c, true);
    return showDialog(c, [{ label: '閉じる', main: true }]).then(() => applySpeed());
  }

  function rulesDialog() {
    const c = el('div');
    c.appendChild(el('h2', '', 'ルールと操作'));
    c.appendChild(el('h3', '', '操作'));
    c.appendChild(el('ul', '', [
      'パソコン：牌をクリックすると切ります。',
      'スマホ：牌を1回タップで持ち上げ、もう1回タップで切ります。',
      'ツモ・ロン・リーチ・ポン・チー・カンは、できるときだけボタンが出ます。',
      'ヒント表示では、切るとテンパイになる牌に黄色の点が付き、待ちと残り枚数が出ます。',
    ].map((x) => `<li>${x}</li>`).join('')));
    c.appendChild(el('h3', '', 'ルール'));
    c.appendChild(el('ul', '', [
      '持ち点25,000点。東風戦は東4局、半荘戦は南4局で終わり（延長なし）。',
      '0点未満になった人が出たら、その時点で終わり（トビ）。',
      'オーラスで親がトップのまま和了・テンパイしたら、そこで終わり。',
      '喰いタンあり・後付けあり。赤ドラは各色の5に1枚ずつ（設定で外せます）。',
      settings.double ? 'ロンが重なったときは2人とも和了（ダブロン）。3人なら流局（三家和）。本場と供託は切った人から近い人へ。'
        : 'ロンが重なったときは、切った人から順番が近い人だけが和了（頭ハネ）。',
      settings.pao ? 'パオあり：大三元の3つ目・大四喜の4つ目を鳴かせた人が責任払い（ツモは全額、他の人からのロンは半分）。' : 'パオ（責任払い）はなし。',
      settings.nagashi ? '流し満貫あり：流局時に捨て牌がすべて么九牌で鳴かれていなければ満貫（ノーテン罰符はなし）。' : '流し満貫はなし。',
      settings.kiriage ? '切り上げ満貫あり：30符4翻・60符3翻は満貫。' : '切り上げ満貫はなし（30符4翻は7700点）。',
      'リーチ後は自動でツモ切り。リーチ後の暗槓は、ツモった牌で待ちも手の形も変わらないときだけできます（カンのボタンが出ます）。',
      '途中流局：九種九牌（宣言したとき）・四風連打・四家立直・四開槓。',
      '数え役満あり。役満の重なりは足し算。ダブル役満はなし。ルールはホーム画面の「ルール」で選べます。',
      '流局のときの供託は次へ持ち越し、最後に残った分はトップが受け取ります。',
    ].map((x) => `<li>${x}</li>`).join('')));
    return showDialog(c, [{ label: '閉じる', main: true }]);
  }

  // 今回の相手（席・名前・クセ）
  let opponents = [];
  function lineupBox() {
    const box = el('div', 'lineup');
    box.appendChild(el('h3', '', '今回の相手'));
    opponents.forEach((o, i) => {
      box.appendChild(el('div', 'who', `<b>${POS[i + 1]}</b><span class="nm">${o.name}</span><span class="tt">${o.title}</span><small>${o.desc}</small>`));
    });
    return box;
  }

  let menuOpen = false;
  function menuDialog() {
    menuOpen = true;
    const c = el('div');
    c.appendChild(el('h2', '', 'メニュー'));
    if (game && opponents.length) c.appendChild(lineupBox());
    settingsRows(c, true);
    showDialog(c, [{ label: '続ける', main: true, value: 'close' }, { label: 'ルール', value: 'rules' }, { label: 'ホームに戻る', value: 'restart' }]).then((v) => {
      applySpeed();
      if (v === 'rules') rulesDialog().then(() => { menuOpen = false; });
      else if (v === 'restart') {
        showDialog(el('div', 'note', '今の対局をやめて、ホームに戻りますか？（この対局は成績に入りません）'),
          [{ label: 'ホームに戻る', main: true, value: 'yes' }, { label: 'やめない', value: 'no' }])
          .then((a) => { if (a === 'yes') location.reload(); else menuOpen = false; });
      } else menuOpen = false;
    });
  }
  $('#menuBtn').addEventListener('click', () => { if ($('#overlay').hidden && !peeking && !riverOpen) menuDialog(); });

  // ───────── 見直し（振り込んだ局をふり返る） ─────────
  // 記録は js/review.js が作る。あなたが振り込んだ局は最大20局まで保存して、履歴から開ける
  const RPKEY = 'mj4-replays';
  const RPMAX = 20;
  function loadReplays() { try { const a = JSON.parse(localStorage.getItem(RPKEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; } }
  function saveReplay(rec) {
    const key = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const list = loadReplays();
    list.unshift({ key, rec });
    for (let n = Math.min(list.length, RPMAX); n > 0; n--) {
      try { localStorage.setItem(RPKEY, JSON.stringify(list.slice(0, n))); return key; } catch (e) { /* 入りきらなければ古いものから減らす */ }
    }
    return null;
  }
  function loadReplay(key) { const x = loadReplays().find((r) => r.key === key); return x ? x.rec : null; }

  const LV_CLS = ['lv0', 'lv1', 'lv2', 'lv3'];
  let review = null; // { rec, ks, pos }
  function openReview(rec) {
    const R = MJReview;
    const ks = R.keySteps(rec);
    review = { rec, ks, pos: 0 };
    let p = $('#review');
    if (!p) { p = el('div'); p.id = 'review'; document.body.appendChild(p); }
    p.hidden = false;
    riverOpen = true; // 見直しの間も対局は止めておく
    renderReview();
  }
  function closeReview() {
    const p = $('#review');
    if (p) p.hidden = true;
    review = null;
    riverOpen = false;
  }
  window.addEventListener('resize', () => { if (review) renderReview(); });
  function rvTiles(ids, o = {}) {
    const row = el('div', 'rvt');
    for (const id of ids) row.appendChild(tileEl(id, { cls: o.mark && o.mark(id) }));
    return row;
  }
  function rvRiver(rec, seat, upto, cur) {
    const box = el('div', 'rvriver');
    const list = MJReview.river(rec, seat, upto);
    if (!list.length) box.appendChild(el('span', 'rvempty', 'まだ切っていない'));
    let row = null;
    list.forEach((d, i) => {
      if (i % 6 === 0) { row = el('div', 'row'); box.appendChild(row); }
      const cls = (d.step === cur ? 'now ' : '') + (d.tg ? 'tg ' : '') + (d.called ? 'called' : '');
      row.appendChild(tileEl(d.id, { yoko: d.ri, cls }));
    });
    return box;
  }
  function rvHand(rec, st, seat, extra) {
    const wrap = el('div', 'rvhand');
    const ids = st.h[seat].slice().sort((a, b) => a - b);
    wrap.appendChild(rvTiles(ids));
    if (extra != null) { const x = rvTiles([extra], { mark: () => 'agari' }); x.classList.add('extra'); wrap.appendChild(x); }
    if (st.m[seat].length) {
      const ms = el('div', 'rvmeldrow');
      for (const m of st.m[seat]) ms.appendChild(meldEl(m, seat));
      wrap.appendChild(ms);
    }
    return wrap;
  }
  function renderReview() {
    const R = MJReview;
    const { rec, ks, pos } = review;
    const p = $('#review');
    const { w: aw } = viewSize();
    const tw = Math.max(20, Math.min(36, Math.floor((Math.min(aw, 640) - 36) / 14.8)));
    p.style.setProperty('--w', tw + 'px');
    p.style.setProperty('--rw', Math.max(18, Math.round(tw * 0.82)) + 'px');
    p.innerHTML = '';
    const box = el('div', 'rvwrap');
    const W = rec.winner, L = rec.loser, wn = rec.names[W];
    const winK = rec.winId >> 2;
    const head = el('div', 'rvtop');
    head.appendChild(el('div', 'ttl', `見直し　${rec.label}`));
    const x = el('button', 'rvx', '閉じる');
    x.addEventListener('click', closeReview);
    head.appendChild(x);
    box.appendChild(head);
    box.appendChild(el('div', 'rvsum', `<b>${wn}</b>が <b>${rec.names[L]}</b>の<b>${MJ.kindName(winK)}</b>でロン（${rec.pts}${rec.yaku && rec.yaku.length ? '　' + rec.yaku.map(([n]) => n).join('・') : ''}）`));
    // 進める・戻す
    const nav = el('div', 'rvnav');
    const prev = el('button', '', '◀');
    const next = el('button', '', '▶');
    const range = el('input');
    range.type = 'range'; range.min = 0; range.max = ks.length - 1; range.value = pos;
    prev.disabled = pos === 0; next.disabled = pos === ks.length - 1;
    prev.addEventListener('click', () => { review.pos = Math.max(0, pos - 1); renderReview(); });
    next.addEventListener('click', () => { review.pos = Math.min(ks.length - 1, pos + 1); renderReview(); });
    range.addEventListener('input', () => { review.pos = +range.value; renderReview(); });
    nav.appendChild(prev); nav.appendChild(range); nav.appendChild(next);
    box.appendChild(nav);
    const i = ks[pos], st = rec.steps[i];
    const isFinal = pos === ks.length - 1;
    const body = el('div', 'rvbody');
    if (!isFinal) {
      const n = R.stepNotes(rec, i);
      body.appendChild(el('div', 'rvstep', `<b>${n.turn}巡目</b>　${wn}が <b>${MJ.kindName(st.id >> 2)}</b> を${st.ri ? 'リーチで' : ''}${st.tg ? 'ツモ切り' : '手出し'}`));
      body.appendChild(el('h4', '', `${wn}の手（切ったあと）<span class="sh">${n.now.shanten === 0 ? 'テンパイ' : n.now.shanten + '向聴'}</span>`));
      body.appendChild(rvHand(rec, st, W));
      body.appendChild(el('h4', '', `${wn}の河`));
      body.appendChild(rvRiver(rec, W, i, i));
      if (n.notes.length) {
        body.appendChild(el('h4', '', 'ここで分かること'));
        const ul = el('ul', 'rvnotes');
        for (const nt of n.notes) ul.appendChild(el('li', 'n-' + nt.t, nt.s));
        body.appendChild(ul);
      }
      const det = el('details', 'rvothers');
      det.appendChild(el('summary', '', 'ほかの人の河（ここまで）'));
      for (let q = 0; q < 4; q++) {
        if (q === W) continue;
        det.appendChild(el('div', 'rvlab', `${rec.winds[q]}　${rec.names[q]}`));
        det.appendChild(rvRiver(rec, q, i, -1));
      }
      body.appendChild(det);
      if (pos === 0) body.appendChild(el('div', 'rvhint', `▶ で${wn}の打牌ごとに進みます。最後はロンの場面で、${rec.names[L]}の手の牌ごとの危なさを出します。`));
    } else {
      const f = R.finalInfo(rec);
      body.appendChild(el('div', 'rvstep fin', `<b>ロン</b>　${rec.names[L]}の <b>${MJ.kindName(winK)}</b> で${wn}の和了` + (f.tenpaiTurn ? `（テンパイは${f.tenpaiTurn}巡目から）` : '')));
      body.appendChild(el('h4', '', `${wn}の手`));
      body.appendChild(rvHand(rec, st, W, rec.winId));
      body.appendChild(el('div', 'rvwait', f.now.waits.length ? `待ち：${R.waitsText(st.h[W], st.m[W].length, f.now.waits)}` : ''));
      body.appendChild(el('h4', '', `${wn}の河`));
      body.appendChild(rvRiver(rec, W, i, -1));
      body.appendChild(el('h4', '', `${rec.names[L]}が切る前の手と、${wn}に対する危なさ`));
      const handBox = el('div', 'rvdanger');
      const lvOf = new Map(f.tiles.map((t) => [t.k, t.level]));
      const ids = f.lHand.slice().sort((a, b) => a - b);
      for (const id of ids) {
        const k = id >> 2, lv = lvOf.get(k);
        const cell = el('div', 'rvdc ' + LV_CLS[lv] + (id === rec.winId ? ' hit' : ''));
        cell.appendChild(tileEl(id));
        cell.appendChild(el('span', 'chip', R.LEVEL[lv]));
        handBox.appendChild(cell);
      }
      body.appendChild(handBox);
      body.appendChild(el('div', 'rvlegend', '<span class="lv0">安全</span><span class="lv1">わりと安全</span><span class="lv2">注意</span><span class="lv3">危険</span>　（当たった牌は赤い枠）'));
      const why = el('div', 'rvwhy');
      why.appendChild(el('div', 'h', `${MJ.kindName(winK)}が危なかった理由`));
      const ul = el('ul');
      for (const r of f.ron.reasons) ul.appendChild(el('li', '', r));
      why.appendChild(ul);
      body.appendChild(why);
      body.appendChild(el('h4', '', 'まとめ'));
      const ul2 = el('ul', 'rvnotes');
      for (const l of f.lessons) ul2.appendChild(el('li', '', l));
      body.appendChild(ul2);
      const det = el('details', 'rvall');
      det.appendChild(el('summary', '', '牌ごとの理由を見る'));
      for (const t of f.tiles) {
        const row = el('div', 'rvreason');
        row.appendChild(tileEl(t.ids[0]));
        const tx = el('div', 'tx');
        tx.appendChild(el('span', 'chip ' + LV_CLS[t.level], R.LEVEL[t.level]));
        tx.appendChild(el('span', '', t.reasons.join('。')));
        row.appendChild(tx);
        det.appendChild(row);
      }
      body.appendChild(det);
      if (!f.ctx.riichi && !st.m[W].length) body.appendChild(el('div', 'rvhint', 'リーチのない相手は、テンパイかどうかが見えません。危なさは「テンパイしていたら」の目安です。'));
      body.appendChild(el('div', 'rvhint', '危なさは、スジ・壁・現物などの考え方による目安です。読みは確率の話なので、「安全」以外は当たることもあります。'));
    }
    box.appendChild(body);
    p.appendChild(box);
  }

  // ───────── 河を大きく見る ─────────
  // 卓の河をタップすると、その人の捨て牌を切った順に大きく並べる（鳴かれた牌も薄く入れる）。開いている間は対局を止める
  let riverOpen = false;
  function riverBox(seat, per) {
    const g = game, p = g.players[seat];
    const c = el('div', 'rvbox');
    const tabs = el('div', 'rvtabs');
    for (let q = 0; q < 4; q++) {
      const b = el('button', q === seat ? 'on' : '', `${POS[q]}${q ? `<small>${g.players[q].name}</small>` : ''}`);
      b.addEventListener('click', (e) => { e.stopPropagation(); showRiver(q); });
      tabs.appendChild(b);
    }
    c.appendChild(tabs);
    const n = p.discards.length, nc = p.discards.filter((d) => d.called).length;
    c.appendChild(el('div', 'rvhead', `${g.seatWindName(seat)}　${seat ? p.name : 'あなた'}　捨て牌 ${n}枚` +
      (nc ? `（鳴かれた ${nc}枚）` : '') + (p.riichi ? '　<b class="rvri">リーチ</b>' : '')));
    const list = el('div', 'rvlist');
    if (!n) list.appendChild(el('div', 'rvnone', 'まだ捨て牌はありません'));
    let row = null;
    p.discards.forEach((d, i) => {
      if (i % per === 0) { row = el('div', 'rvrow'); list.appendChild(row); }
      const cell = el('div', 'rvcell' + (d.tsumogiri ? ' tg' : '') + (d.called ? ' called' : ''));
      cell.appendChild(tileEl(d.id, { yoko: d.riichi }));
      cell.appendChild(el('span', 'rvmark', d.called ? '鳴' : d.tsumogiri ? '・' : ''));
      row.appendChild(cell);
    });
    c.appendChild(list);
    if (p.melds.length) {
      const m = el('div', 'rvmelds');
      m.appendChild(el('span', 'lab', '鳴き'));
      for (const x of p.melds) m.appendChild(meldEl(x, seat));
      c.appendChild(m);
    }
    c.appendChild(el('div', 'rvnote', '横向き＝リーチの宣言牌　・＝ツモ切り　鳴＝鳴かれた牌（卓の河にはない）'));
    const close = el('button', 'rvclose', '閉じる');
    c.appendChild(close);
    return c;
  }
  function showRiver(seat) {
    if (!game || !game.players[seat] || !game.players[seat].discards) return;
    let pop = $('#riverpop');
    if (!pop) {
      pop = el('div');
      pop.id = 'riverpop';
      pop.addEventListener('click', (e) => {
        if (e.target === pop || e.target.closest('.rvclose')) { pop.hidden = true; riverOpen = false; }
      });
      document.body.appendChild(pop);
    }
    // 1段の枚数は、縦長の画面は6枚（ふつうの河と同じ）、横長で6枚だと小さくなるときは9枚。
    // 牌の大きさは、18枚が入る段数と、タブ・見出し・注意書き・閉じる（約190px）と鳴きの段を除いた高さで決める
    const { w: aw, h: ah } = viewSize();
    const restH = ah - 190 - (game.players[seat].melds.length ? 50 : 0);
    const n = Math.max(18, game.players[seat].discards.length);
    const size = (per) => Math.max(22, Math.min(50, Math.floor((Math.min(aw - 20, 700) - 48) / (per + 0.9)),
      Math.floor((restH / Math.ceil(n / per) - 18) / 1.42)));
    const per = size(9) > size(6) + 2 ? 9 : 6;
    const w = size(per);
    pop.style.setProperty('--w', w + 'px');
    pop.style.setProperty('--per', per);
    pop.style.setProperty('--mw', Math.round(w * 0.72) + 'px');
    pop.innerHTML = '';
    pop.appendChild(riverBox(seat, per));
    pop.hidden = false;
    riverOpen = true;
  }
  $('#board').addEventListener('click', (e) => {
    const pond = e.target.closest('.pond');
    if (!pond || !game || !game.players[0].hand) return;
    if (!$('#overlay').hidden && !peeking) return;
    showRiver(+pond.parentElement.id.replace('seat', ''));
  });

  function applySpeed() { if (game) Object.assign(game.opts, speedOpts()); renderHint(); renderSpeedBtn(); }

  // 対局中でも押すたびに 速さ を切り替える（ゆっくり → ふつう → はやい）
  const SPEED_LABEL = { slow: 'ゆっくり', normal: 'ふつう', fast: 'はやい' };
  function renderSpeedBtn() { $('#speedBtn').textContent = '速さ：' + (SPEED_LABEL[settings.speed] || 'ふつう'); }
  $('#speedBtn').addEventListener('click', () => {
    const order = ['slow', 'normal', 'fast'];
    settings.speed = order[(order.indexOf(settings.speed) + 1) % order.length];
    saveSettings();
    applySpeed();
    sizeDoraBox(); // ボタンの幅が変わるので
  });
  renderSpeedBtn();

  async function startGame() {
    const h = $('#home');
    if (h) h.hidden = true;
    document.body.classList.remove('athome');
    buildBoard();
    const agents = [human, new CpuAgent(), new CpuAgent(), new CpuAgent()];
    // 相手は対局ごとに 8人から3人。座る席もばらばら
    opponents = window.MJAI.pickOpponents();
    handLog = [];
    game = new Game({
      length: settings.length, aka: settings.aka, double: settings.double, pao: settings.pao, nagashi: settings.nagashi, kiriage: settings.kiriage,
      ...speedOpts(), onSetup: window.__onSetup,
      names: ['あなた'].concat(opponents.map((o) => o.name)), styles: [null].concat(opponents.map((o) => o.style)),
    }, agents, view);
    window.__game = game; // 確認用
    layout();
    await game.run();
  }

  layout();
  buildBoard();
  showHome();
})();
