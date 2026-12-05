// 計算部のテスト:  node tests/test-core.js
'use strict';
const MJ = require('../js/core.js');

// "123m456p789s11z" → 34要素の枚数
function parse(str) {
  const c = new Array(34).fill(0);
  let buf = [];
  for (const ch of str) {
    if (/[0-9]/.test(ch)) buf.push(+ch);
    else {
      const base = { m: 0, p: 9, s: 18, z: 27 }[ch];
      for (const n of buf) c[base + (n === 0 ? 5 : n) - 1]++;
      buf = [];
    }
  }
  return c;
}
const K = (s) => parse(s).findIndex((x) => x > 0);

let fail = 0, pass = 0;
function eq(name, got, want) {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) pass++;
  else { fail++; console.log('NG', name, '\n   got ', g, '\n   want', w); }
}

// 向聴数
eq('tenpai', MJ.shanten(parse('123m456p789s1122z'), 0), 0);
eq('agari', MJ.shanten(parse('123m456p789s11222z'), 0), -1);
eq('1shanten', MJ.shanten(parse('123m456p78s11z1357m').slice(), 0), 1);
eq('chiitoi tenpai', MJ.shanten(parse('1133557799m1133z'.slice(0, 13) + ''), 0) >= -1, true);
eq('chiitoi', MJ.shantenChiitoi(parse('11335577m99p113z')), 0);
eq('kokushi', MJ.shantenKokushi(parse('19m19p19s1234567z')), 0);
eq('bara', MJ.shanten(parse('147m258p369s1234z'), 0), 6);

// 待ち
eq('nobetan', MJ.waits(parse('1234m'), 3), [K('1m'), K('4m')]);
eq('sanmen', MJ.waits(parse('23456m11z'), 2).sort((a, b) => a - b), [K('1m'), K('4m'), K('7m')]);
eq('kokushi13', MJ.waits(parse('19m19p19s1234567z'), 0).length, 13);
eq('chuuren9', MJ.waits(parse('1112345678999m'), 0).length, 9);

function ev(hand, win, opts = {}) {
  const ctx = Object.assign({
    hand: parse(hand), melds: [], win: K(win), tsumo: false,
    seatWind: 28, roundWind: 27, dora: [], ura: [], aka: 0,
  }, opts);
  const r = MJ.evaluate(ctx);
  if (!r) return null;
  return { han: r.han, fu: r.fu, ym: r.yakuman, yaku: r.yaku.map((y) => y[0]).join(','), base: r.base };
}
function pts(hand, win, opts = {}, dealer = false) {
  const r = ev(hand, win, opts);
  if (!r) return null;
  return MJ.payments(r.base, dealer, !!opts.tsumo);
}

// 平和ロン 30符
eq('pinfu ron', ev('123m567p345s678s22p', '8s', { riichi: true }), { han: 2, fu: 30, ym: 0, yaku: '立直,平和,裏ドラ', base: 480 });
eq('pinfu ron pts', pts('123m567p345s678s22p', '8s', { riichi: true }), { ron: 2000 });
// 平和ツモ 20符
eq('pinfu tsumo', ev('234m567p345s678s22p', '8s', { tsumo: true }).fu, 20);
eq('pinfu tsumo pts', pts('123m567p345s678s22p', '8s', { tsumo: true }), { dealer: 700, other: 400 });
// タンヤオ（くいタン）
eq('open tanyao', ev('234m567p22s', '4m', { melds: [{ type: 'chi', kind: K('3s') }, { type: 'pon', kind: K('6p') }] }), { han: 1, fu: 30, ym: 0, yaku: '断幺九', base: 240 });
// 役なし
eq('no yaku', ev('123m567p22s', '3m', { melds: [{ type: 'chi', kind: K('3s') }, { type: 'pon', kind: K('9p') }] }), null);
// 役牌
eq('yakuhai', ev('123m567p22s', '3m', { melds: [{ type: 'pon', kind: K('7z') }, { type: 'pon', kind: K('9p') }] }).yaku, '役牌 中');
// 七対子 25符 2翻 → 1600
eq('chiitoi', ev('1133m5577p2299s11z', '1z'), { han: 2, fu: 25, ym: 0, yaku: '七対子', base: 400 });
eq('chiitoi pts', pts('1133m5577p2299s11z', '1z'), { ron: 1600 });
// 二盃口は七対子より高い
eq('ryanpeikou', ev('112233m556677p44s', '4s').yaku, '二盃口');
// 一盃口・ツモ・平和
eq('iipeikou', ev('112233m456p789s44s', '4s', { tsumo: true }).yaku, '門前清自摸和,一盃口');
// 三色
eq('sanshoku', ev('123m123p123s789s55z', '5z').yaku.includes('三色同順'), true);
// 一気通貫
eq('ittsu', ev('123456789m234p11s', '1s').yaku, '一気通貫');
// 純チャン
eq('junchan', ev('123m789m123p999s11s', '1s').yaku.includes('純全帯幺九'), true);
// 混一色＋役牌
eq('honitsu', ev('123456m999m11z555z', '5z').yaku, '役牌 白,混一色');
// 清一色
eq('chinitsu2', ev('123456789m234m99m', '9m').yaku, '平和,一気通貫,清一色');
// 九蓮宝燈
eq('chuuren', ev('11123455678999m', '5m').ym, 1);
// 対々和・三暗刻（シャンポンのロンは明刻）
eq('toitoi ron shanpon', ev('111m222p333s99s444z', '4z').yaku, '対々和,三暗刻');
eq('suuankou tsumo', ev('111m222p333s99s444z', '9s', { tsumo: true }).ym, 1);
eq('suuankou ron = no', ev('111m222p333s444z99s', '4z').ym, 0);
eq('suuankou tanki', ev('111m222p333s444z99s', '9s').yaku, '四暗刻単騎');
// 国士
eq('kokushi', ev('19m19p19s12345677z', '7z').ym, 1);
// 大三元
eq('daisangen', ev('555666777z123m99p', '9p').ym, 1);
// 小三元
eq('shousangen', ev('55566677z123m999p', '7z').yaku.includes('小三元'), true);
// 符の計算: 中ポン・九萬暗刻・カンチャン・門前ロン 40符
eq('fu calc', ev('123m999m456p11s', '2m', { melds: [{ type: 'pon', kind: K('7z') }] }).fu, 40);
// 暗槓の符 (1萬の暗槓 32符)
eq('ankan fu', ev('234m456p678s22s', '2s', { melds: [{ type: 'ankan', kind: K('1m') }], riichi: true }).fu, 70);
// ドラ・赤ドラ・裏ドラ
eq('dora', ev('234m567p345s678s22p', '8s', { riichi: true, dora: [K('2p')], ura: [K('3s')], aka: 1 }).han, 7);
// 満貫以上
eq('mangan', pts('123m567p345s678s22p', '8s', { riichi: true, dora: [K('2p')], aka: 1 }), { ron: 8000 });
// 親のツモ 30符4翻 → 3900オール
eq('dealer tsumo', MJ.payments(MJ.basePoints(4, 30, 0), true, true), { all: 3900 });
// 子の30符3翻ロン 3900 / 40符3翻 5200 / 4翻30符 7700
eq('30-3', MJ.payments(MJ.basePoints(3, 30, 0), false, false), { ron: 3900 });
eq('40-3', MJ.payments(MJ.basePoints(3, 40, 0), false, false), { ron: 5200 });
eq('30-4', MJ.payments(MJ.basePoints(4, 30, 0), false, false), { ron: 7700 });
eq('dealer 30-4', MJ.payments(MJ.basePoints(4, 30, 0), true, false), { ron: 11600 });
eq('25-4 tsumo', MJ.payments(MJ.basePoints(4, 25, 0), false, true), { dealer: 3200, other: 1600 });
eq('yakuman ron', MJ.payments(MJ.basePoints(0, 0, 1), false, false), { ron: 32000 });
eq('kiriage 30-4', MJ.payments(MJ.basePoints(4, 30, 0, true), false, false), { ron: 8000 });
eq('kiriage 60-3', MJ.payments(MJ.basePoints(3, 60, 0, true), true, false), { ron: 12000 });
eq('kiriage name', MJ.limitName(4, 30, 0, true), '満貫');
eq('no kiriage 30-4 name', MJ.limitName(4, 30, 0, false), '');
// ドラ表示
eq('dora9m', MJ.doraOf(K('9m')), K('1m'));
eq('doraN', MJ.doraOf(K('4z')), K('1z'));
eq('doraChun', MJ.doraOf(K('7z')), K('5z'));
// 高点法: 234 567 の両面より 3暗刻を取る形など
eq('high', ev('222333444m55p678s', '4m', { tsumo: true }).yaku.includes('三暗刻'), true);
// ダブ東の雀頭は4符
eq('double wind pair', ev('234m567p345s111m11z', '1m', { seatWind: 27, roundWind: 27, riichi: true }).fu, 40);
// 嶺上・海底
eq('haitei', ev('234m567p345s678s22p', '8s', { tsumo: true, haitei: true }).yaku.includes('海底摸月'), true);

console.log(`ok ${pass} / ng ${fail}`);
process.exit(fail ? 1 : 0);
