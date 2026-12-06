// 見直し（review.js）の読みと解説を確かめる
//   node tests/test-review.js [自動対局の数]
'use strict';
const R = require('../js/review.js');
const { Game, CpuAgent } = require('../js/game.js');

let ok = 0, ng = 0;
function eq(name, got, want) {
  const a = JSON.stringify(got), b = JSON.stringify(want);
  if (a === b) ok++;
  else { ng++; console.log('NG', name, '\n  got ', a, '\n  want', b); }
}
// 牌の番号：萬子 0〜8、筒子 9〜17、索子 18〜26、字牌 27〜33。id は 種類×4＋何枚目
const id = (k, n = 0) => k * 4 + n;
const M = (n) => n - 1, P = (n) => 8 + n, S = (n) => 17 + n;

// 危険度を調べるための場面（threat の河・リーチ・見えている牌）を直接作る
function ctx(o) {
  return Object.assign({ name: 'ハカセ', riichi: false, rTile: null, tDisc: new Set(), passed: new Set(), vis: new Array(34).fill(0), melds: [], someru: null, early: [], kan4: new Map() }, o);
}

// ── 待ちの形 ──
eq('両面', R.waitShape([id(M(2)), id(M(3)), id(P(1)), id(P(2)), id(P(3)), id(S(4)), id(S(5)), id(S(6)), id(27), id(27, 1), id(28), id(28, 1), id(28, 2)], 0, M(1)).type, 'ryanmen');
eq('嵌張', R.waitShape([id(M(2)), id(M(4)), id(P(1)), id(P(2)), id(P(3)), id(S(4)), id(S(5)), id(S(6)), id(27), id(27, 1), id(28), id(28, 1), id(28, 2)], 0, M(3)).type, 'kanchan');
eq('辺張', R.waitShape([id(M(1)), id(M(2)), id(P(1)), id(P(2)), id(P(3)), id(S(4)), id(S(5)), id(S(6)), id(27), id(27, 1), id(28), id(28, 1), id(28, 2)], 0, M(3)).type, 'penchan');
eq('単騎', R.waitShape([id(M(1)), id(M(2)), id(M(3)), id(P(1)), id(P(2)), id(P(3)), id(S(4)), id(S(5)), id(S(6)), id(28), id(28, 1), id(28, 2), id(33)], 0, 33).type, 'tanki');
eq('待ちの説明', R.waitsText([id(M(2)), id(M(3)), id(P(1)), id(P(2)), id(P(3)), id(S(4)), id(S(5)), id(S(6)), id(27), id(27, 1), id(28), id(28, 1), id(28, 2)], 0, [M(1), M(4)]), '一萬・四萬 待ち（二萬・三萬 の両面）');

// ── 危険度 ──
eq('現物', R.dangerOf(ctx({ tDisc: new Set([P(5)]) }), P(5)).level, 0);
eq('リーチ後の通過牌', R.dangerOf(ctx({ riichi: true, rTile: S(9), passed: new Set([M(5)]) }), M(5)).level, 0);
eq('無筋の5は危険', R.dangerOf(ctx({}), P(5)).level, 3);
eq('両スジの5', R.dangerOf(ctx({ tDisc: new Set([P(2), P(8)]) }), P(5)).level, 1);
eq('片スジの5', R.dangerOf(ctx({ tDisc: new Set([P(2)]) }), P(5)).level, 2);
eq('スジの1', R.dangerOf(ctx({ tDisc: new Set([S(4)]) }), S(1)).level, 1);
{
  const vis = new Array(34).fill(0); vis[M(2)] = 4;
  eq('壁（二萬4枚で一萬はノーチャンス）', R.dangerOf(ctx({ vis }), M(1)).level, 1);
}
{
  const vis = new Array(34).fill(0); vis[31] = 3;
  eq('字牌3枚見え', R.dangerOf(ctx({ vis }), 31).level, 1);
  eq('字牌0枚見え', R.dangerOf(ctx({}), 32).level, 2);
}
eq('またぎスジ', R.matagi(M(5)), [M(3), M(4), M(6), M(7)]);
{
  const d = R.dangerOf(ctx({ riichi: true, rTile: M(5), tDisc: new Set([M(5), M(9)]) }), M(3)); // 3は6がスジでない＝無筋、宣言牌5のまたぎ
  eq('またぎスジは危険', [d.level, d.reasons.some((x) => /またぎ/.test(x))], [3, true]);
}
eq('裏スジ', R.urasuji(P(5)), [P(1), P(4), P(6), P(9)]);
eq('間四間', [...R.kanshiken([S(1), S(6)]).keys()].sort((a, b) => a - b), [S(2), S(5)]);

// ── 自動対局でロンが出たら記録を作り、見直しの全場面が説明できるか ──
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
(async () => {
  const N = +process.argv[2] || 6;
  let rons = 0, bad = 0, steps = 0;
  const view = {
    update() {}, announce() {}, handStart() {}, delay() { return Promise.resolve(); },
    async showDraw() {}, async showEnd() {},
    async showWin(g, info) {
      if (info.tsumo) return;
      rons++;
      try {
        const rec = JSON.parse(JSON.stringify(R.build(g, info))); // 保存して読み戻しても使えるか
        const ks = R.keySteps(rec);
        for (const i of ks) { R.stepNotes(rec, i); steps++; }
        const f = R.finalInfo(rec);
        // 和了った人の最後の手は、当たり牌で和了の形になっている
        const last = rec.steps[rec.steps.length - 1];
        if (last.id !== info.winId) { bad++; console.log('最後の打牌が当たり牌でない'); }
        const st = R.handState(last.h[rec.winner], last.m[rec.winner].length);
        if (st.shanten !== 0 || !st.waits.includes(info.winId >> 2)) { bad++; console.log('和了った人がテンパイでない', st); }
        if (!(f.ron.level >= 0 && f.ron.level <= 3) || !f.ron.reasons.length) { bad++; console.log('当たり牌の説明がない', f.ron); }
        if (f.lHand.length % 3 !== 2) { bad++; console.log('振り込んだ人の手の枚数', f.lHand.length); }
      } catch (e) { bad++; console.log('落ちた', e); }
    },
  };
  for (let i = 0; i < N; i++) {
    const g = new Game({ cpuDelay: 0, random: mulberry32(500 + i), length: 'hanchan' }, [0, 1, 2, 3].map(() => new CpuAgent()), view);
    await g.run();
  }
  eq('自動対局の見直しで問題なし', bad, 0);
  console.log(`ロン ${rons}回・場面 ${steps}`);
  console.log(`ok ${ok} / ng ${ng}`);
  process.exit(ng ? 1 : 0);
})();
