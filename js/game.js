// 対局の進行（画面とは view / agents を通してやり取りする）
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const MJ = isNode ? require('./core.js') : root.MJ;
  const AI = isNode ? require('./ai.js') : root.MJAI;
  const { kindOf, toCounts } = MJ;

  const WIND = ['東', '南', '西', '北'];

  const nullView = {
    update() {}, announce() {}, handStart() {},
    delay() { return Promise.resolve(); },
    showWin() { return Promise.resolve(); },
    showDraw() { return Promise.resolve(); },
    showEnd() { return Promise.resolve(); },
  };

  // リーチ後に k を暗槓してよいか（hand13 はツモ牌を除いた13枚）。
  // 待ちが同じで、どの待ちで和了っても k が刻子として使われている（手の形が変わらない）ときだけ
  function riichiKanOk(hand13, meldCount, k) {
    const c = toCounts(hand13);
    if (c[k] !== 3) return false;
    const before = MJ.waits(c, meldCount);
    c[k] -= 3;
    const after = MJ.waits(c, meldCount + 1).filter((w) => w !== k);
    c[k] += 3;
    if (!before.length || before.length !== after.length || before.some((w, i) => w !== after[i])) return false;
    for (const w of before) {
      c[w]++;
      const ds = MJ.decompose(c);
      const ok = ds.length > 0 && ds.every((d) => d.sets.some((x) => x.t === 'k' && x.k === k));
      c[w]--;
      if (!ok) return false;
    }
    return true;
  }

  class CpuAgent {
    async turn(game, seat, o) {
      const p = game.players[seat];
      // リーチ中のツモ切りは短く、それ以外は考えるふりの時間を入れる
      const quick = p.riichi && !o.tsumo;
      const act = AI.chooseTurn(game, seat, o);
      if (game.view.thinking && !quick) game.view.thinking(seat);
      // 危ない牌を切る前は長く迷う（迷い方は打ち手による）
      await game.view.delay(quick ? game.opts.cpuDelay : game.thinkMs(seat) * AI.thinkFactor(game, seat, o, act));
      return act;
    }
    async react(game, seat, o) {
      return AI.chooseReaction(game, seat, o);
    }
  }

  function shuffle(a, rnd) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  class Game {
    // ルールの選択：double ダブロン（false なら頭ハネ）、pao 責任払い、nagashi 流し満貫、kiriage 切り上げ満貫
    constructor(opts, agents, view) {
      this.opts = Object.assign({ length: 'hanchan', aka: true, double: false, pao: true, nagashi: true, kiriage: false, cpuDelay: 500, names: ['あなた', '下家', '対面', '上家'] }, opts);
      this.rnd = this.opts.random || Math.random;
      this.agents = agents;
      this.view = view || nullView;
      // styles[i]：その席の打ち手のクセ（ai.js の CHARACTERS）。なければふつう
      this.players = [0, 1, 2, 3].map((i) => ({ seat: i, name: this.opts.names[i], score: 25000, style: (this.opts.styles && this.opts.styles[i]) || null }));
      this.round = 0; // 0 東場 1 南場
      this.kyoku = 0; // 0-3
      this.honba = 0;
      this.sticks = 0;
      this.startDealer = this.opts.startDealer != null ? this.opts.startDealer : Math.floor(this.rnd() * 4);
      this.lastRound = this.opts.length === 'tonpuu' ? 0 : 1;
      this.over = false;
      this.history = [];
      this.inHand = false;
    }

    thinkMs(seat) {
      const base = this.opts.thinkTime ? this.opts.thinkTime() : this.opts.cpuDelay;
      const st = seat != null && this.players[seat].style;
      return st && st.think ? base * st.think : base;
    }

    get dealer() { return (this.startDealer + this.kyoku) % 4; }
    get roundWindKind() { return 27 + this.round; }
    seatWind(s) { return 27 + ((s - this.dealer + 4) % 4); }
    seatWindName(s) { return WIND[(s - this.dealer + 4) % 4]; }
    roundLabel() { return WIND[this.round] + (this.kyoku + 1) + '局'; }
    isRed(id) { return !!this.opts.aka && MJ.RED_IDS.includes(id); }

    doraIndicators() { return [4, 6, 8, 10, 12].slice(0, this.doraShown).map((i) => this.dead[i]); }
    uraIndicators() { return [5, 7, 9, 11, 13].slice(0, this.doraShown).map((i) => this.dead[i]); }
    doraKinds() { return this.doraIndicators().map((id) => MJ.doraOf(kindOf(id))); }

    // seat から見えている枚数（seat = -1 なら全員に見えているものだけ）
    visibleCounts(seat) {
      const v = new Array(34).fill(0);
      for (const p of this.players) {
        for (const d of p.discards) if (!d.called) v[kindOf(d.id)]++;
        for (const m of p.melds) {
          if (m.type === 'ankan') v[m.kind] += 4;
          else for (const id of m.ids) v[kindOf(id)]++;
        }
      }
      for (const id of this.doraIndicators()) v[kindOf(id)]++;
      if (seat >= 0) for (const id of this.players[seat].hand) v[kindOf(id)]++;
      return v;
    }

    // tseat に対して安全な牌（現物＋立直後に通った牌）
    safeKindsAgainst(tseat) {
      const tp = this.players[tseat];
      const s = new Set(tp.discards.map((d) => kindOf(d.id)));
      if (tp.riichi) for (let i = tp.riichiLogIdx; i < this.discardLog.length; i++) s.add(kindOf(this.discardLog[i].id));
      return s;
    }

    // ───────── 半荘の流れ ─────────
    roll() { return 1 + Math.floor(this.rnd() * 6); }

    async run() {
      // 起家決め：あなたがサイコロを振り、出目の数だけ自分から反時計回りに数えた人が起家
      if (this.opts.startDealer == null && this.view.decideDealer) {
        this.dealerDice = [this.roll(), this.roll()];
        this.startDealer = (this.dealerDice[0] + this.dealerDice[1] - 1) % 4;
        await this.view.decideDealer(this, this.dealerDice);
      }
      while (!this.over) {
        const res = await this.playHand();
        this.history.push(res);
        this.advance(res);
      }
      // 残った供託はトップへ
      const ranking = this.ranking();
      if (this.sticks) { this.players[ranking[0]].score += this.sticks * 1000; this.sticks = 0; }
      this.view.update(this);
      await this.view.showEnd(this, { ranking: this.ranking() });
      return this.ranking().map((s) => ({ seat: s, score: this.players[s].score }));
    }

    ranking() {
      const order = [0, 1, 2, 3].map((i) => (this.startDealer + i) % 4);
      return order.slice().sort((a, b) => (this.players[b].score - this.players[a].score) || (order.indexOf(a) - order.indexOf(b)));
    }

    advance(res) {
      const dealer = this.dealer;
      let renchan;
      if (res.type === 'win') renchan = (res.winners || [res.winner]).includes(dealer);
      else if (res.type === 'draw') renchan = res.tenpai[dealer];
      else renchan = true;
      if (res.type === 'win') this.honba = renchan ? this.honba + 1 : 0;
      else this.honba++;

      if (this.players.some((p) => p.score < 0)) { this.over = true; return; }
      const isLast = this.round === this.lastRound && this.kyoku === 3;
      if (renchan) {
        // オーラスで親がトップなら終わり（あがりやめ・テンパイやめ）
        if (isLast && res.type !== 'abort' && this.ranking()[0] === dealer) this.over = true;
        return;
      }
      if (isLast) { this.over = true; return; }
      this.kyoku++;
      if (this.kyoku === 4) { this.kyoku = 0; this.round++; }
    }

    // ───────── 1局 ─────────
    setupHand() {
      const tiles = shuffle([...Array(136).keys()], this.rnd);
      this.dead = tiles.splice(0, 14);
      this.wall = tiles;
      this.kanCount = 0;
      this.kanBy = [];
      this.doraShown = 1;
      this.noCalls = true;
      this.discardLog = [];
      // 見直し用の記録：打牌ごとに、その直後の4人の手・鳴き・めくれたドラの数を残す
      this.replay = [];
      this.lastDiscard = null;
      this.current = this.dealer;
      for (const p of this.players) {
        Object.assign(p, {
          hand: [], melds: [], discards: [], drawn: null,
          riichi: false, doubleRiichi: false, ippatsu: false, riichiLogIdx: -1, riichiMarkNext: false,
          furitenTemp: false, furitenRiichi: false, firstTurn: true, revealed: false, pao: null,
        });
      }
      this.handDice = [this.roll(), this.roll()];
      this.dealing = true;
      this.inHand = true;
    }

    // 配牌：4枚ずつ3回、最後に親は2枚（2枚目が最初のツモ）・子は1枚
    async dealHand() {
      const v = this.view;
      const order = [0, 1, 2, 3].map((i) => (this.dealer + i) % 4);
      for (let r = 0; r < 3; r++) {
        for (const s of order) {
          const ids = this.wall.splice(0, 4);
          this.players[s].hand.push(...ids);
          if (v.dealStep) await v.dealStep(this, s, ids, 'four');
        }
      }
      const d = this.players[this.dealer];
      const two = this.wall.splice(0, 2);
      d.hand.push(...two);
      d.drawn = two[1];
      if (v.dealStep) await v.dealStep(this, this.dealer, two, 'chon');
      for (const s of order.slice(1)) {
        const ids = this.wall.splice(0, 1);
        this.players[s].hand.push(...ids);
        if (v.dealStep) await v.dealStep(this, s, ids, 'one');
      }
      if (this.opts.onSetup) this.opts.onSetup(this); // 確認用（配牌を決めて試す）
      this.dealing = false;
      if (v.dealDone) await v.dealDone(this);
    }

    drawTile(seat) {
      const t = this.wall.shift();
      const p = this.players[seat];
      p.hand.push(t);
      p.drawn = t;
      return t;
    }

    // 槓のあと：新ドラ・嶺上牌
    doKanDraw(seat) {
      const t = this.dead[this.kanCount];
      this.kanCount++;
      this.wall.pop(); // 王牌を14枚に保つ（ハイテイが1枚早まる）
      this.doraShown = Math.min(5, this.doraShown + 1);
      const p = this.players[seat];
      p.hand.push(t);
      p.drawn = t;
      return t;
    }

    sfx(name, seat) { if (this.view.sfx) this.view.sfx(name, seat); }

    breakIppatsu() {
      for (const p of this.players) p.ippatsu = false;
    }

    evalWin(seat, winId, tsumo, flags = {}) {
      const p = this.players[seat];
      const ids = tsumo ? p.hand : p.hand.concat([winId]);
      const c = toCounts(ids);
      if (!MJ.isAgari(c, p.melds.length)) return null;
      const riichi = p.riichi;
      let aka = 0;
      for (const id of ids) if (this.isRed(id)) aka++;
      for (const m of p.melds) for (const id of m.ids) if (this.isRed(id)) aka++;
      const ctx = {
        hand: c,
        melds: p.melds.map((m) => ({ type: m.type, kind: m.kind })),
        win: kindOf(winId),
        tsumo,
        seatWind: this.seatWind(seat),
        roundWind: this.roundWindKind,
        riichi: riichi && !p.doubleRiichi,
        doubleRiichi: riichi && p.doubleRiichi,
        ippatsu: riichi && p.ippatsu,
        haitei: tsumo && this.wall.length === 0 && !flags.rinshan,
        houtei: !tsumo && this.wall.length === 0 && !flags.chankan,
        rinshan: !!flags.rinshan,
        chankan: !!flags.chankan,
        tenhou: tsumo && seat === this.dealer && p.firstTurn && this.noCalls,
        chiihou: tsumo && seat !== this.dealer && p.firstTurn && this.noCalls,
        kiriage: !!this.opts.kiriage,
        dora: this.doraKinds(),
        ura: riichi ? this.uraIndicators().map((id) => MJ.doraOf(kindOf(id))) : [],
        aka,
      };
      return MJ.evaluate(ctx);
    }

    waitsOf(seat) {
      const p = this.players[seat];
      const c = toCounts(p.hand);
      if (c.reduce((a, b) => a + b, 0) % 3 !== 1) return [];
      return MJ.waits(c, p.melds.length);
    }

    isFuriten(seat) {
      const p = this.players[seat];
      if (p.furitenTemp || p.furitenRiichi) return true;
      const own = new Set(p.discards.map((d) => kindOf(d.id)));
      return this.waitsOf(seat).some((k) => own.has(k));
    }

    turnOptions(seat, st) {
      const p = this.players[seat];
      const c = toCounts(p.hand);
      const mc = p.melds.length;
      const o = { seat, tsumo: null, riichi: [], ankan: [], kakan: [], kyuushu: false, discardable: [], mustTsumogiri: p.riichi, afterCall: !!st.afterCall };
      if (!st.afterCall) {
        if (MJ.isAgari(c, mc)) o.tsumo = this.evalWin(seat, p.drawn, true, { rinshan: st.rinshan });
        if (!p.riichi && this.wall.length > 0 && this.kanCount < 4) {
          for (let k = 0; k < 34; k++) if (c[k] === 4) o.ankan.push(k);
          for (const m of p.melds) if (m.type === 'pon' && c[m.kind] >= 1) o.kakan.push(m.kind);
        }
        // リーチ後の暗槓：ツモってきた牌で、待ちも手の形も変わらないときだけ
        if (p.riichi && p.drawn != null && this.wall.length > 0 && this.kanCount < 4) {
          const k = kindOf(p.drawn);
          if (c[k] === 4 && riichiKanOk(p.hand.filter((id) => id !== p.drawn), mc, k)) o.ankan.push(k);
        }
        if (p.firstTurn && this.noCalls && MJ.YAOCHU.filter((k) => c[k] > 0).length >= 9) o.kyuushu = true;
        const menzen = p.melds.every((m) => m.type === 'ankan');
        if (!p.riichi && menzen && p.score >= 1000 && this.wall.length >= 4) {
          const ok = new Set();
          for (let k = 0; k < 34; k++) {
            if (!c[k]) continue;
            c[k]--;
            if (MJ.shanten(c, mc) === 0 && MJ.waits(c, mc).length) ok.add(k);
            c[k]++;
          }
          o.riichi = p.hand.filter((id) => ok.has(kindOf(id)));
        }
      }
      if (p.riichi) o.discardable = [p.drawn];
      else {
        const forbid = st.forbid || [];
        o.discardable = p.hand.filter((id) => !forbid.includes(kindOf(id)));
        if (!o.discardable.length) o.discardable = p.hand.slice();
      }
      return o;
    }

    reactionOptions(seat, from, id, kakan) {
      const p = this.players[seat];
      const k = kindOf(id);
      const o = { seat, from, id, kind: k, ron: null, pon: false, kan: false, chi: [], chankan: !!kakan };
      const c = toCounts(p.hand);
      c[k]++;
      if (MJ.isAgari(c, p.melds.length) && !this.isFuriten(seat)) {
        o.ron = this.evalWin(seat, id, false, { chankan: !!kakan });
      }
      c[k]--;
      if (kakan || p.riichi || this.wall.length === 0) return o;
      if (c[k] >= 2 && p.hand.length > 2) o.pon = true;
      if (c[k] >= 3 && this.kanCount < 4) o.kan = true;
      if (seat === (from + 1) % 4 && k < 27) {
        for (let s = k - 2; s <= k; s++) {
          if (s < 0 || ((s / 9) | 0) !== ((k / 9) | 0) || s % 9 > 6) continue;
          const use = [s, s + 1, s + 2].filter((x) => x !== k);
          if (use.every((x) => c[x] > 0)) {
            // 喰い替えで切る牌がなくならないか
            const forbid = this.chiForbid(s, k);
            const rest = c.slice(); for (const u of use) rest[u]--;
            let any = false;
            for (let x = 0; x < 34; x++) if (rest[x] > 0 && !forbid.includes(x)) any = true;
            if (any) o.chi.push({ start: s, use });
          }
        }
      }
      return o;
    }

    chiForbid(start, k) {
      const f = [k];
      if (k === start && (k % 9) + 3 <= 8) f.push(k + 3);
      if (k === start + 2 && (k % 9) - 3 >= 0) f.push(k - 3);
      return f;
    }

    hasOptions(o) {
      return !!(o.ron || o.pon || o.kan || o.chi.length);
    }

    // 捨て牌（または加槓の牌）への反応を集める
    async collectReactions(from, id, kakan) {
      const order = [1, 2, 3].map((d) => (from + d) % 4);
      const opts = {};
      for (const q of order) {
        const o = this.reactionOptions(q, from, id, kakan);
        if (this.hasOptions(o)) opts[q] = o;
      }
      const ans = {};
      // コンピュータを先に決め、ロンが確定しているときは人に聞かない
      const humanSeats = order.filter((q) => opts[q] && this.agents[q].isHuman);
      for (const q of order) {
        if (!opts[q] || this.agents[q].isHuman) continue;
        ans[q] = await this.agents[q].react(this, q, opts[q]);
      }
      for (const q of humanSeats) {
        // 上家側（先の順番）のコンピュータがロンしているなら頭ハネで聞く必要がない
        const before = order.slice(0, order.indexOf(q));
        if (!this.opts.double && before.some((x) => ans[x] && ans[x].type === 'ron')) continue;
        // 鳴きしかなく、コンピュータがロンするなら聞かない
        if (!opts[q].ron && order.some((x) => ans[x] && ans[x].type === 'ron')) continue;
        this.view.update(this);
        ans[q] = await this.agents[q].react(this, q, opts[q]);
      }
      // 見逃しはフリテン
      for (const q of order) {
        if (opts[q] && opts[q].ron && !(ans[q] && ans[q].type === 'ron')) {
          const p = this.players[q];
          p.furitenTemp = true;
          if (p.riichi) p.furitenRiichi = true;
        }
      }
      const rons = order.filter((q) => ans[q] && ans[q].type === 'ron');
      if (rons.length) {
        // ダブロンなしなら頭ハネ（切った人から順番が近い人だけ）
        const seats = this.opts.double ? rons : rons.slice(0, 1);
        return { type: 'ron', seat: seats[0], seats, results: seats.map((q) => opts[q].ron) };
      }
      if (kakan) return null;
      const pk = order.find((q) => ans[q] && (ans[q].type === 'pon' || ans[q].type === 'kan'));
      if (pk != null) return { type: ans[pk].type, seat: pk };
      const ch = order.find((q) => ans[q] && ans[q].type === 'chi');
      if (ch != null) {
        const opt = opts[ch].chi.find((x) => x.start === ans[ch].start) || opts[ch].chi[0];
        return { type: 'chi', seat: ch, start: opt.start };
      }
      return null;
    }

    takeFromHand(p, kinds) {
      const taken = [];
      for (const k of kinds) {
        // 赤ドラでない牌から使う（どちらでも点数は同じ）
        let idx = p.hand.findIndex((id) => kindOf(id) === k && !this.isRed(id));
        if (idx < 0) idx = p.hand.findIndex((id) => kindOf(id) === k);
        taken.push(p.hand.splice(idx, 1)[0]);
      }
      return taken;
    }

    applyCall(call, from, id) {
      const p = this.players[call.seat];
      const fp = this.players[from];
      const k = kindOf(id);
      const d = fp.discards[fp.discards.length - 1];
      d.called = true;
      const st = this.replay && this.replay[this.replay.length - 1];
      if (st && st.id === id) st.cb = call.seat; // 見直し用：この打牌は鳴かれた
      if (d.riichi) fp.riichiMarkNext = true;
      let meld, forbid = [];
      if (call.type === 'pon') {
        meld = { type: 'pon', kind: k, ids: this.takeFromHand(p, [k, k]).concat([id]), from };
        forbid = [k];
      } else if (call.type === 'kan') {
        meld = { type: 'minkan', kind: k, ids: this.takeFromHand(p, [k, k, k]).concat([id]), from };
        this.kanBy.push(call.seat);
      } else {
        const use = [call.start, call.start + 1, call.start + 2].filter((x) => x !== k);
        meld = { type: 'chi', kind: call.start, ids: [id].concat(this.takeFromHand(p, use)), from };
        forbid = this.chiForbid(call.start, k);
      }
      meld.calledId = id;
      p.melds.push(meld);
      if (call.type !== 'chi' && !p.pao) {
        const sets = p.melds.filter((m) => m.type !== 'chi');
        if (k >= 31 && sets.filter((m) => m.kind >= 31).length === 3) p.pao = { from, yaku: '大三元' };
        if (k >= 27 && k <= 30 && sets.filter((m) => m.kind >= 27 && m.kind <= 30).length === 4) p.pao = { from, yaku: '大四喜' };
      }
      p.drawn = null;
      this.noCalls = false;
      this.breakIppatsu();
      return forbid;
    }

    async playHand() {
      this.setupHand();
      this.view.handStart(this);
      this.view.update(this);
      if (this.view.roundIntro) await this.view.roundIntro(this);
      if (this.view.rollDice) await this.view.rollDice(this, this.handDice);
      await this.dealHand();
      let cur = this.dealer;
      let needDraw = false; // 親は配牌で14枚目まで取っている
      let dealtTurn = true;
      let rinshan = false;
      let forbid = null;

      for (;;) {
        this.current = cur;
        const p = this.players[cur];
        if (needDraw) {
          if (this.wall.length === 0) return this.exhaustiveDraw();
          this.drawTile(cur);
          this.sfx('draw', cur);
          rinshan = false;
        }
        let act;
        // 自分の番（槓をしたら続けて選ぶ）
        for (;;) {
          this.view.update(this);
          const o = this.turnOptions(cur, { afterCall: !needDraw && !rinshan && !dealtTurn, rinshan, forbid });
          act = await this.agents[cur].turn(this, cur, o);
          if (act.type === 'tsumo' && o.tsumo) {
            return this.finishWin(cur, null, o.tsumo, p.drawn);
          }
          if (act.type === 'kyuushu' && o.kyuushu) {
            this.view.announce(cur, '九種九牌');
            return this.abort('九種九牌');
          }
          if (act.type === 'ankan' && o.ankan.includes(act.kind)) {
            const ids = this.takeFromHand(p, [act.kind, act.kind, act.kind, act.kind]);
            p.melds.push({ type: 'ankan', kind: act.kind, ids, from: cur });
            this.kanBy.push(cur);
            this.noCalls = false;
            this.breakIppatsu();
            this.view.announce(cur, 'カン');
            this.doKanDraw(cur);
            rinshan = true; forbid = null;
            await this.view.delay(this.opts.cpuDelay * 0.6);
            continue;
          }
          if (act.type === 'kakan' && o.kakan.includes(act.kind)) {
            const meld = p.melds.find((m) => m.type === 'pon' && m.kind === act.kind);
            const id = this.takeFromHand(p, [act.kind])[0];
            meld.type = 'kakan';
            meld.ids.push(id);
            meld.addedId = id;
            p.drawn = null;
            this.view.announce(cur, 'カン');
            this.view.update(this);
            const r = await this.collectReactions(cur, id, true);
            if (r && r.type === 'ron') return this.finishRon(r, cur, id);
            this.kanBy.push(cur);
            this.noCalls = false;
            this.breakIppatsu();
            this.doKanDraw(cur);
            rinshan = true; forbid = null;
            continue;
          }
          if (act.type === 'discard' && o.discardable.includes(act.id)) {
            if (act.riichi && !o.riichi.includes(act.id)) act.riichi = false;
            break;
          }
          // 不正な指示は先頭の打牌にする
          act = { type: 'discard', id: o.discardable[0] };
          break;
        }

        // 打牌
        dealtTurn = false;
        const id = act.id;
        const tsumogiri = id === p.drawn;
        p.hand.splice(p.hand.indexOf(id), 1);
        p.drawn = null;
        const riichiNow = !!act.riichi;
        if (p.ippatsu && !riichiNow) p.ippatsu = false;
        const showYoko = riichiNow || p.riichiMarkNext;
        if (!riichiNow) p.riichiMarkNext = false;
        p.discards.push({ id, riichi: showYoko, tsumogiri, called: false });
        this.discardLog.push({ seat: cur, id });
        this.lastDiscard = { seat: cur, id };
        this.replay.push({
          s: cur, id, tg: tsumogiri, ri: riichiNow, dn: this.doraShown,
          h: this.players.map((q) => q.hand.slice()),
          m: this.players.map((q) => q.melds.map((x) => Object.assign({}, x, { ids: x.ids.slice() }))),
        });
        p.furitenTemp = false;
        if (riichiNow) {
          p.doubleRiichi = p.firstTurn && this.noCalls;
          this.view.announce(cur, 'リーチ');
        }
        this.sfx(riichiNow ? 'riichiDiscard' : 'discard', cur);
        p.firstTurn = false;
        this.view.update(this);

        const r = await this.collectReactions(cur, id, false);
        if (r && r.type === 'ron') return this.finishRon(r, cur, id);

        if (riichiNow) {
          this.sfx('stick', cur);
          p.riichi = true;
          p.ippatsu = true;
          p.riichiLogIdx = this.discardLog.length;
          p.score -= 1000;
          this.sticks++;
        }

        // 途中流局
        if (this.discardLog.length === 4 && this.noCalls && !r) {
          const k0 = kindOf(this.discardLog[0].id);
          if (k0 >= 27 && k0 <= 30 && this.discardLog.every((d) => kindOf(d.id) === k0)) return this.abort('四風連打');
        }
        if (this.players.every((x) => x.riichi)) return this.abort('四家立直');
        if (this.kanCount === 4 && new Set(this.kanBy).size > 1 && !r) return this.abort('四開槓');

        if (r) {
          this.view.announce(r.seat, { pon: 'ポン', kan: 'カン', chi: 'チー' }[r.type]);
          forbid = this.applyCall(r, cur, id);
          cur = r.seat;
          this.players[cur].firstTurn = false;
          if (r.type === 'kan') {
            this.doKanDraw(cur);
            rinshan = true;
            forbid = null;
          } else {
            rinshan = false;
          }
          needDraw = false;
          await this.view.delay(this.opts.cpuDelay * 0.6);
          continue;
        }
        cur = (cur + 1) % 4;
        needDraw = true;
        forbid = null;
      }
    }

    // ロン（ダブロンなら1人ずつ。本場と供託は切った人から近い人が受け取る）
    async finishRon(r, loser, winId) {
      if (r.seats.length >= 3) return this.abort('三家和');
      const infos = [];
      for (let i = 0; i < r.seats.length; i++) {
        const res = await this.finishWin(r.seats[i], loser, r.results[i], winId, { first: i === 0, multi: r.seats.length > 1 });
        infos.push(res.info);
      }
      return { type: 'win', winner: r.seats[0], winners: r.seats, loser, info: infos[0], infos };
    }

    async finishWin(winner, loser, result, winId, ex = { first: true }) {
      const dealer = this.dealer;
      const isDealer = winner === dealer;
      const tsumo = loser == null;
      const pay = MJ.payments(result.base, isDealer, tsumo);
      const deltas = [0, 0, 0, 0];
      const honba = ex.first ? this.honba : 0;
      const wp0 = this.players[winner];
      // パオ：役満の1つ分は鳴かせた人の責任（ツモなら全額、他の人からのロンなら半分）
      let paoSeat = null, paoBase = 0;
      if (this.opts.pao && wp0.pao && result.yakuman && result.yaku.some(([n]) => n === wp0.pao.yaku) && wp0.pao.from !== loser) {
        paoSeat = wp0.pao.from; paoBase = 8000;
      }
      const restBase = result.base - paoBase;
      const add = (q, amt) => { deltas[q] -= amt; deltas[winner] += amt; };
      if (!tsumo) {
        if (paoSeat != null) {
          const half = MJ.payments(paoBase, isDealer, false).ron / 2;
          add(paoSeat, half);
          add(loser, half + (restBase ? MJ.payments(restBase, isDealer, false).ron : 0) + honba * 300);
        } else add(loser, pay.ron + honba * 300);
      } else if (paoSeat != null) {
        add(paoSeat, MJ.payments(paoBase, isDealer, false).ron + honba * 300);
        if (restBase) {
          const rp = MJ.payments(restBase, isDealer, true);
          for (let q = 0; q < 4; q++) if (q !== winner) add(q, isDealer ? rp.all : (q === dealer ? rp.dealer : rp.other));
        }
      } else {
        for (let q = 0; q < 4; q++) {
          if (q === winner) continue;
          add(q, (isDealer ? pay.all : (q === dealer ? pay.dealer : pay.other)) + honba * 100);
        }
      }
      const sticksTaken = ex.first ? this.sticks : 0;
      deltas[winner] += sticksTaken * 1000;
      if (ex.first) this.sticks = 0;
      for (let q = 0; q < 4; q++) this.players[q].score += deltas[q];
      const wp = this.players[winner];
      wp.revealed = true;
      this.inHand = false;
      this.view.announce(winner, tsumo ? 'ツモ' : 'ロン');
      this.view.update(this);
      const info = {
        type: 'win', winner, loser, tsumo, result, deltas, pay, sticksTaken, honba, pao: paoSeat, multi: !!ex.multi,
        hand: wp.hand.filter((id) => !(tsumo && id === winId)), winId, melds: wp.melds,
        dora: this.doraIndicators(), ura: wp.riichi ? this.uraIndicators() : null,
        label: this.roundLabel(),
      };
      await this.view.showWin(this, info);
      return { type: 'win', winner, loser, info };
    }

    async exhaustiveDraw() {
      const tenpai = this.players.map((p) => this.waitsOf(p.seat).length > 0);
      const n = tenpai.filter(Boolean).length;
      const deltas = [0, 0, 0, 0];
      // 流し満貫：捨て牌がすべて么九牌で、どれも鳴かれていない人（満貫のツモと同じ支払い。ノーテン罰符はなし）
      const nagashi = this.opts.nagashi
        ? this.players.filter((p) => p.discards.length && p.discards.every((d) => MJ.isYaochu(kindOf(d.id)) && !d.called)).map((p) => p.seat)
        : [];
      if (nagashi.length) {
        for (const w of nagashi) {
          const pay = MJ.payments(2000, w === this.dealer, true);
          for (let q = 0; q < 4; q++) {
            if (q === w) continue;
            const amt = w === this.dealer ? pay.all : (q === this.dealer ? pay.dealer : pay.other);
            deltas[q] -= amt; deltas[w] += amt;
          }
        }
      } else if (n > 0 && n < 4) {
        for (let q = 0; q < 4; q++) deltas[q] = tenpai[q] ? 3000 / n : -3000 / (4 - n);
      }
      for (let q = 0; q < 4; q++) {
        this.players[q].score += deltas[q];
        if (tenpai[q]) this.players[q].revealed = true;
      }
      this.inHand = false;
      this.view.update(this);
      await this.view.showDraw(this, { type: 'draw', reason: nagashi.length ? '流し満貫' : '流局', tenpai, nagashi, deltas, label: this.roundLabel() });
      return { type: 'draw', tenpai, nagashi };
    }

    async abort(reason) {
      this.inHand = false;
      this.view.update(this);
      await this.view.showDraw(this, { type: 'abort', reason, tenpai: [false, false, false, false], deltas: [0, 0, 0, 0], label: this.roundLabel() });
      return { type: 'abort', reason };
    }
  }

  const api = { Game, CpuAgent, WIND, nullView };
  if (isNode) module.exports = api;
  else root.MJGame = api;
})(typeof window !== 'undefined' ? window : globalThis);
