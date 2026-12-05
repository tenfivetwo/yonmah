// コンピュータ4人で自動対局して、落ちない・点数がずれないかを確かめる
//   node tests/sim.js [対局数] [ルール]
//   ルールは , 区切り：double（ダブロン）・kiriage（切り上げ満貫）・nopao・nonagashi
'use strict';
const { Game, CpuAgent } = require('../js/game.js');

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = +process.argv[2] || 20;
const R = (process.argv[3] || '').split(',');
const rules = { double: R.includes('double'), kiriage: R.includes('kiriage'), pao: !R.includes('nopao'), nagashi: !R.includes('nonagashi') };
const stats = { multi: 0, pao: 0, nagashi: 0, hands: 0, win: 0, tsumo: 0, ron: 0, draw: 0, abort: {}, yaku: {}, limit: {}, calls: 0, riichi: 0, maxHandMs: 0 };
let problems = 0;

function check(game, where) {
  const total = game.players.reduce((a, p) => a + p.score, 0) + game.sticks * 1000;
  if (total !== 100000) { problems++; console.log('点数がずれた', where, total, game.players.map((p) => p.score), game.sticks); }
}

const view = {
  update() {}, announce(seat, t) { if (t === 'ポン' || t === 'チー' || t === 'カン') stats.calls++; if (t === 'リーチ') stats.riichi++; },
  handStart() { this.t0 = Date.now(); },
  delay() { return Promise.resolve(); },
  async showWin(g, info) {
    stats.hands++; stats.win++; info.tsumo ? stats.tsumo++ : stats.ron++;
    if (info.multi) stats.multi++;
    if (info.pao != null) stats.pao++;
    for (const [name] of info.result.yaku) stats.yaku[name] = (stats.yaku[name] || 0) + 1;
    const l = info.result.limit || 'それ以下';
    stats.limit[l] = (stats.limit[l] || 0) + 1;
    const sum = info.deltas.reduce((a, b) => a + b, 0);
    if (sum !== info.sticksTaken * 1000) { problems++; console.log('支払いの合計が合わない', info.deltas, info.sticksTaken); }
    stats.maxHandMs = Math.max(stats.maxHandMs, Date.now() - this.t0);
    check(g, 'win');
  },
  async showDraw(g, info) {
    stats.hands++;
    if (info.nagashi && info.nagashi.length) stats.nagashi++;
    if (info.type === 'draw') stats.draw++; else stats.abort[info.reason] = (stats.abort[info.reason] || 0) + 1;
    stats.maxHandMs = Math.max(stats.maxHandMs, Date.now() - this.t0);
    check(g, 'draw');
  },
  async showEnd(g) { check(g, 'end'); },
};

(async () => {
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const agents = [0, 1, 2, 3].map(() => new CpuAgent());
    const g = new Game({ cpuDelay: 0, random: mulberry32(1000 + i), length: i % 2 ? 'tonpuu' : 'hanchan', ...rules }, agents, view);
    try {
      await g.run();
    } catch (e) {
      problems++;
      console.log('例外', i, e.stack);
    }
  }
  const sec = (Date.now() - t0) / 1000;
  const top = Object.entries(stats.yaku).sort((a, b) => b[1] - a[1]);
  console.log(`対局 ${N} / 局 ${stats.hands} / 和了 ${stats.win}（ツモ ${stats.tsumo} ロン ${stats.ron}）/ 流局 ${stats.draw} / 途中流局`, stats.abort);
  console.log(`鳴き ${stats.calls} / 立直 ${stats.riichi} / 1局の最長 ${stats.maxHandMs}ms / 全体 ${sec}s`);
  console.log('ルール', rules, `/ ダブロンの和了 ${stats.multi} / パオ ${stats.pao} / 流し満貫 ${stats.nagashi}`);
  console.log('点数の段階', stats.limit);
  console.log('役', top.map(([k, v]) => `${k}:${v}`).join(' '));
  console.log(problems ? `問題 ${problems} 件` : '問題なし');
  process.exit(problems ? 1 : 0);
})();
