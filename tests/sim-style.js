// 打ち手のクセが数字に出ているかを確かめる（コンピュータ4人の自動対局）
//   node tests/sim-style.js [対局数]
// 毎局 8人から4人を選んで座らせ、打ち手ごとに 鳴き・リーチ・和了・放銃・染め手/役牌 の回数を数える
'use strict';
const { Game, CpuAgent } = require('../js/game.js');
const AI = require('../js/ai.js');

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const N = +process.argv[2] || 40;
const st = {};
for (const c of AI.CHARACTERS) st[c.name] = { hands: 0, call: 0, riichi: 0, win: 0, dealin: 0, some: 0, yakuhai: 0, tanyao: 0, games: 0, score: 0 };
let problems = 0;
let cur = null; // 今の対局の席ごとの名前

const view = {
  update() {},
  announce(seat, t) {
    const s = st[cur[seat]];
    if (t === 'ポン' || t === 'チー' || t === 'カン') s.call++;
    if (t === 'リーチ') s.riichi++;
  },
  handStart() { for (const n of cur) st[n].hands++; },
  delay() { return Promise.resolve(); },
  async showWin(g, info) {
    const s = st[cur[info.winner]];
    s.win++;
    if (!info.tsumo) st[cur[info.loser]].dealin++;
    const names = info.result.yaku.map(([n]) => n);
    if (names.some((n) => n === '混一色' || n === '清一色')) s.some++;
    if (names.some((n) => n.startsWith('役牌'))) s.yakuhai++;
    if (names.includes('断幺九')) s.tanyao++;
    const sum = info.deltas.reduce((a, b) => a + b, 0);
    if (sum !== info.sticksTaken * 1000) { problems++; console.log('支払いの合計が合わない', info.deltas); }
  },
  async showDraw() {},
  async showEnd(g) {
    const total = g.players.reduce((a, p) => a + p.score, 0) + g.sticks * 1000;
    if (total !== 100000) { problems++; console.log('点数がずれた', total); }
  },
};

(async () => {
  for (let i = 0; i < N; i++) {
    const rnd = mulberry32(5000 + i);
    // 8人から4人（席もばらばら）
    const four = AI.pickOpponents(rnd).concat(AI.pickOpponents(rnd)).filter((c, j, a) => a.indexOf(c) === j);
    while (four.length < 4) { const c = AI.CHARACTERS[Math.floor(rnd() * 8)]; if (!four.includes(c)) four.push(c); }
    const seats = four.slice(0, 4);
    cur = seats.map((c) => c.name);
    const agents = [0, 1, 2, 3].map(() => new CpuAgent());
    const g = new Game({ cpuDelay: 0, random: rnd, length: 'hanchan', names: cur, styles: seats.map((c) => c.style) }, agents, view);
    try {
      await g.run();
      g.players.forEach((p, q) => { st[cur[q]].games++; st[cur[q]].score += p.score; });
    } catch (e) {
      problems++;
      console.log('例外', i, e.stack);
    }
  }
  const pct = (a, b) => (b ? (a / b * 100).toFixed(0) + '%' : '-');
  console.log('打ち手      局数  鳴き/局 リーチ率 和了率 放銃率 染め 役牌 断幺 平均点');
  for (const c of AI.CHARACTERS) {
    const s = st[c.name];
    console.log(
      `${(c.name + '（' + c.title + '）').padEnd(12, '　')} ${String(s.hands).padStart(4)}  ` +
      `${(s.call / (s.hands || 1)).toFixed(2).padStart(6)}  ${pct(s.riichi, s.hands).padStart(6)}  ${pct(s.win, s.hands).padStart(5)}  ${pct(s.dealin, s.hands).padStart(5)}  ` +
      `${String(s.some).padStart(4)} ${String(s.yakuhai).padStart(4)} ${String(s.tanyao).padStart(4)}  ${s.games ? Math.round(s.score / s.games) : '-'}`,
    );
  }
  console.log(problems ? `問題 ${problems} 件` : '問題なし');
})();
