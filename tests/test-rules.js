// ルールの選択（パオ・流し満貫・ダブロン）の支払いを確かめる
//   node tests/test-rules.js
'use strict';
const { Game } = require('../js/game.js');
const AI = require('../js/ai.js');

let ok = 0, ng = 0;
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) ok++;
  else { ng++; console.log('NG', name, '\n  got ', a, '\n  want', b); }
}

// 局の途中の状態を作る（親は席0、本場・供託は指定）
function setup(opts = {}, honba = 0, sticks = 0) {
  const g = new Game(Object.assign({ startDealer: 0 }, opts), [null, null, null, null]);
  g.setupHand();
  g.honba = honba;
  g.sticks = sticks;
  for (const p of g.players) p.score = 25000;
  return g;
}
const scores = (g) => g.players.map((p) => p.score);
const yakuman = (name) => ({ yaku: [[name, 1]], han: 0, fu: 0, yakuman: 1, base: 8000, limit: '役満' });

(async () => {
  // ── パオ ──
  {
    // 子(1)が大三元をツモ。3つ目の三元牌を鳴かせたのは席2 → 席2が32000を全部払う
    const g = setup();
    g.players[1].pao = { from: 2, yaku: '大三元' };
    await g.finishWin(1, null, yakuman('大三元'), 0);
    eq('パオ ツモ', scores(g), [25000, 57000, -7000, 25000]);
  }
  {
    // 子(1)が大三元を席3からロン。パオは席2 → 32000を半分ずつ。本場1は放銃者
    const g = setup({}, 1, 0);
    g.players[1].pao = { from: 2, yaku: '大三元' };
    await g.finishWin(1, 3, yakuman('大三元'), 0);
    eq('パオ 他家ロン', scores(g), [25000, 57300, 9000, 8700]);
  }
  {
    // パオの人から直接ロンなら、その人が全部
    const g = setup();
    g.players[1].pao = { from: 2, yaku: '大三元' };
    await g.finishWin(1, 2, yakuman('大三元'), 0);
    eq('パオ 本人ロン', scores(g), [25000, 57000, -7000, 25000]);
  }
  {
    // パオなしのルールなら、ふつうのツモ（親16000・子8000ずつ）
    const g = setup({ pao: false });
    g.players[1].pao = { from: 2, yaku: '大三元' };
    await g.finishWin(1, null, yakuman('大三元'), 0);
    eq('パオなし ツモ', scores(g), [9000, 57000, 17000, 17000]);
  }
  {
    // 大三元＋字一色（2倍役満）をツモ。1つ分(32000)はパオ、残り1つ分はふつうのツモ
    const g = setup();
    g.players[1].pao = { from: 2, yaku: '大三元' };
    await g.finishWin(1, null, { yaku: [['大三元', 1], ['字一色', 1]], han: 0, fu: 0, yakuman: 2, base: 16000, limit: '2倍役満' }, 0);
    eq('パオ 複合', scores(g), [9000, 89000, -15000, 17000]);
  }
  {
    // 鳴いたときにパオがつくか（白・發・中の3つ目をポン）
    const g = setup();
    const p = g.players[1];
    p.melds = [{ type: 'pon', kind: 31, ids: [124, 125, 126] }, { type: 'pon', kind: 32, ids: [128, 129, 130] }];
    p.hand = [132, 133, 0, 1, 2, 3, 4];
    g.players[3].discards = [{ id: 134, riichi: false, tsumogiri: false, called: false }];
    g.applyCall({ type: 'pon', seat: 1 }, 3, 134);
    eq('パオがつく', p.pao, { from: 3, yaku: '大三元' });
  }

  // ── 流し満貫 ──
  {
    // 子(2)の捨て牌がすべて么九牌で鳴かれていない → 親4000・子2000ずつ。ノーテン罰符はなし
    const g = setup();
    const bad = [0, 4, 9 * 4, 13 * 4, 18 * 4, 22 * 4, 27 * 4 + 1, 28 * 4 + 1, 29 * 4 + 1, 30 * 4 + 1, 31 * 4 + 1, 32 * 4 + 1, 33 * 4 + 1]; // ノーテンの手
    for (const p of g.players) p.hand = bad.slice();
    g.players[2].discards = [0, 8, 9, 27].map((k) => ({ id: k * 4 + 3, called: false }));
    g.players[1].discards = [0, 5].map((k) => ({ id: k * 4 + 2, called: false }));
    g.wall = [];
    const r = await g.exhaustiveDraw();
    eq('流し満貫', [scores(g), r.nagashi], [[21000, 23000, 33000, 23000], [2]]);
  }
  {
    // 鳴かれた牌があれば流し満貫にならない
    const g = setup();
    const bad = [0, 4, 9 * 4, 13 * 4, 18 * 4, 22 * 4, 27 * 4 + 1, 28 * 4 + 1, 29 * 4 + 1, 30 * 4 + 1, 31 * 4 + 1, 32 * 4 + 1, 33 * 4 + 1];
    for (const p of g.players) p.hand = bad.slice();
    g.players[2].discards = [0, 8, 9, 27].map((k, i) => ({ id: k * 4 + 3, called: i === 1 }));
    g.wall = [];
    const r = await g.exhaustiveDraw();
    eq('流し満貫 鳴かれた', r.nagashi, []);
  }
  {
    const g = setup({ nagashi: false });
    const bad = [0, 4, 9 * 4, 13 * 4, 18 * 4, 22 * 4, 27 * 4 + 1, 28 * 4 + 1, 29 * 4 + 1, 30 * 4 + 1, 31 * 4 + 1, 32 * 4 + 1, 33 * 4 + 1];
    for (const p of g.players) p.hand = bad.slice();
    g.players[2].discards = [0, 8].map((k) => ({ id: k * 4 + 3, called: false }));
    g.wall = [];
    const r = await g.exhaustiveDraw();
    eq('流し満貫なし', r.nagashi, []);
  }

  // ── ダブロン ──
  {
    // 席3の打牌に席0(親)と席1がロン。本場2・供託1は席3から近い席0が受け取る
    const g = setup({ double: true }, 2, 1);
    const res = (base) => ({ yaku: [['立直', 1]], han: 1, fu: 30, yakuman: 0, base, limit: '' });
    const r = await g.finishRon({ seats: [0, 1], results: [res(240), res(240)] }, 3, 0);
    // 親 30符1翻 1500＋600＋1000、子 1000
    eq('ダブロン', [scores(g), r.winners], [[25000 + 1500 + 600 + 1000, 26000, 25000, 25000 - 2100 - 1000], [0, 1]]);
    g.advance(r);
    eq('ダブロン 親が入れば連荘', [g.kyoku, g.honba], [0, 3]);
  }
  {
    const g = setup({ double: true });
    const r = await g.finishRon({ seats: [0, 1, 2], results: [null, null, null] }, 3, 0);
    eq('三家和は流局', [r.type, r.reason], ['abort', '三家和']);
  }

  // ── リーチ後の暗槓 ──
  {
    // 一萬3枚＋四萬五萬（三萬・六萬待ち）に一萬をツモ → 待ちが変わらないのでカンできる
    const g = setup();
    const p = g.players[0];
    const id = (k, n) => k * 4 + n;
    p.hand = [id(0, 0), id(0, 1), id(0, 2), id(10, 0), id(11, 0), id(12, 0), id(22, 0), id(23, 0), id(24, 0), id(26, 0), id(26, 1), id(3, 0), id(4, 0), id(0, 3)];
    p.drawn = id(0, 3); p.riichi = true;
    eq('リーチ後の暗槓：待ちが同じならできる', g.turnOptions(0, {}).ankan, [0]);
    // 一萬をツモ切りでなく手の中の牌で（送り槓）はそもそも4枚目がツモ牌でないとだめ
    p.drawn = id(26, 1);
    eq('リーチ後の暗槓：ツモ牌でなければできない', g.turnOptions(0, {}).ankan, []);
  }
  {
    // 三萬3枚＋四萬（二萬・五萬・四萬待ち）に三萬をツモ → カンすると四萬単騎だけになるのでできない
    const g = setup();
    const p = g.players[0];
    const id = (k, n) => k * 4 + n;
    p.hand = [id(2, 0), id(2, 1), id(2, 2), id(3, 0), id(10, 0), id(11, 0), id(12, 0), id(22, 0), id(23, 0), id(24, 0), id(26, 0), id(26, 1), id(26, 2), id(2, 3)];
    p.drawn = id(2, 3); p.riichi = true;
    eq('リーチ後の暗槓：待ちが変わるならできない', g.turnOptions(0, {}).ankan, []);
    p.riichi = false;
    eq('リーチ前ならできる', g.turnOptions(0, {}).ankan, [2]);
  }

  // ── 読み ──
  {
    // 萬子で2つ鳴いて、萬子を1枚も切っていない人は染め手として警戒する
    const g = setup();
    const p = g.players[2];
    p.melds = [{ type: 'pon', kind: 2, ids: [8, 9, 10] }, { type: 'chi', kind: 4, ids: [16, 20, 24] }];
    p.discards = [9, 10, 18, 19, 27].map((k) => ({ id: k * 4, called: false }));
    const th = AI.threats(g, 0).find((t) => t.seat === 2);
    eq('染め手を読む', th && th.someru, 0);
    eq('染め手：ほかの色は通りやすい', AI.dangerFor(g, 22, th) < AI.dangerFor(g, 5, th), true);
  }
  {
    // ポンだけで3つ鳴いている人はトイトイとして警戒する
    const g = setup();
    const p = g.players[1];
    p.melds = [{ type: 'pon', kind: 0, ids: [0, 1, 2] }, { type: 'pon', kind: 13, ids: [52, 53, 54] }, { type: 'pon', kind: 22, ids: [88, 89, 90] }];
    p.discards = [{ id: 40, called: false }];
    const th = AI.threats(g, 0).find((t) => t.seat === 1);
    eq('トイトイを読む', !!(th && th.toitoi), true);
  }
  {
    // オーラスのトップは守りを固め、ラスで離されていれば押す
    const g = setup({ length: 'tonpuu' });
    g.kyoku = 3;
    g.players[0].score = 40000; g.players[1].score = 30000; g.players[2].score = 20000; g.players[3].score = 10000;
    eq('オーラス トップ', AI.situation(g, 0), { defense: 1, call: 1 });
    eq('オーラス ラス', AI.situation(g, 3), { defense: -1 });
    g.kyoku = 2;
    eq('オーラスでなければ何もしない', AI.situation(g, 0), null);
  }

  console.log(`ok ${ok} / ng ${ng}`);
  process.exit(ng ? 1 : 0);
})();
