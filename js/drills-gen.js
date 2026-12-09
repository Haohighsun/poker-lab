/* 翻後情境練習：隨機產生「牌面判讀」題（2026-12-01，承浩：題目不夠豐富）
   情境固定：你在 BTN 開 2.5BB、BB 跟注、翻牌 BB 過牌。隨機發你的牌（BTN 開池範圍）和翻牌，
   依「牌面類型 × 你的牌力」給大約頻率。牌面基準參考 solver 整理（K72 彩虹約 87%、A94 約 66%、KK5 約 76%、
   883 約 64%、T98 約 70%、K94 單一花色約 35%），手牌層級的頻率是推論，不是 solver 原始輸出。 */
'use strict';
const GEN_OPEN = (() => { // BTN 開池範圍（簡化）
  const out = [], R = 'AKQJT98765432';
  const add = (a, b, s) => out.push(a + b + (a === b ? '' : s ? 's' : 'o'));
  for (let i = 0; i < 13; i++) add(R[i], R[i]);
  'A2 K5 Q8 J8 T8 97 86 76 65 54'.split(' ').forEach(x => { for (let j = R.indexOf(x[1]); j > R.indexOf(x[0]); j--) add(x[0], R[j], true); });
  'A8 KT QT JT'.split(' ').forEach(x => { for (let j = R.indexOf(x[1]); j > R.indexOf(x[0]); j--) add(x[0], R[j], false); });
  return [...new Set(out)];
})();
const GEN_BOARD_FREQ = { dryHigh: 85, aHigh: 66, pairedHigh: 76, pairedLow: 64, highConn: 60, lowConn: 45, lowDry: 65, midHigh: 70, mono: 35 };
const GEN_BOARD_NAME = { dryHigh: '乾燥 K／Q 高面', aHigh: 'A 高面', pairedHigh: '高對子牌面', pairedLow: '低對子牌面', highConn: '高張連接牌面', lowConn: '低張連接牌面', lowDry: '低張不連接牌面', midHigh: 'T／J 高牌面', mono: '三張同花色' };
const genRank = c => c >> 2, genSuit = c => c & 3, genStr = c => RCHAR[genRank(c)] + SUIT_SYM[SUITS[genSuit(c)]], genTok = c => RCHAR[genRank(c)] + SUITS[genSuit(c)];
function genStraightRanks(ranks) { // 能成順的點數集合（含 A 當 1）
  const set = new Set(ranks); if (set.has(12)) set.add(-1);
  for (let lo = -1; lo <= 8; lo++) { let ok = true; for (let k = 0; k < 5; k++) if (!set.has(lo + k)) { ok = false; break; } if (ok) return true; }
  return false;
}
function genBoardClass(b) {
  const rs = b.map(genRank).sort((x, y) => y - x), ss = b.map(genSuit), u = [...new Set(rs)];
  const suitMax = Math.max(...[0, 1, 2, 3].map(s => ss.filter(x => x === s).length));
  const conn = u.length === 3 && (u[0] - u[2] <= 4 || (u[0] === 12 && u[1] <= 3));
  let k;
  if (suitMax === 3) k = 'mono';
  else if (u.length < 3) { const pr = rs.find((r, i) => rs.indexOf(r) !== i); k = pr >= 8 ? 'pairedHigh' : 'pairedLow'; }
  else if (conn && rs[0] <= 7) k = 'lowConn';
  else if (conn) k = 'highConn';
  else if (rs[0] === 12) k = 'aHigh';
  else if (rs[0] >= 10) k = 'dryHigh';
  else if (rs[0] >= 8) k = 'midHigh';
  else k = 'lowDry';
  const close = u.length === 3 && (u[0] - u[1] <= 2 || u[1] - u[2] <= 2); // 有兩張靠得近
  return { k, twoTone: suitMax === 2, wet: k === 'lowConn' || k === 'highConn' || (suitMax === 2 && (conn || close)) };
}
function genHandClass(h, b) {
  const hr = h.map(genRank), br = b.map(genRank), all = [...hr, ...br], top = Math.max(...br);
  const cnt = r => all.filter(x => x === r).length;
  const suits = [0, 1, 2, 3].map(s => [...h, ...b].filter(c => genSuit(c) === s).length);
  const flushMade = suits.some(n => n >= 5), straightMade = genStraightRanks(all);
  const pair = hr[0] === hr[1];
  if (flushMade || straightMade || (pair && cnt(hr[0]) >= 3) || (!pair && br.includes(hr[0]) && br.includes(hr[1])) || hr.some(r => cnt(r) >= 3)) return { k: 'monster', t: '大牌（兩對以上）' };
  // 聽牌
  const fdSuit = [0, 1, 2, 3].find(s => suits[s] === 4 && h.some(c => genSuit(c) === s));
  let straightOuts = 0; for (let r = 0; r < 13; r++) if (!all.includes(r) && genStraightRanks([...all, r])) straightOuts++;
  const monoNut = b.every(c => genSuit(c) === genSuit(b[0])) && h.some(c => genSuit(c) === genSuit(b[0]) && genRank(c) === 12);
  if (pair && hr[0] > top) return { k: 'value', t: '超對' };
  if (br.includes(hr[0]) || br.includes(hr[1])) {
    const pr = br.includes(hr[0]) ? hr[0] : hr[1], kick = pr === hr[0] ? hr[1] : hr[0];
    if (pr === top && (kick >= 8 || pair)) return { k: 'value', t: '頂對好踢腳' };
    if (pr === top) return { k: 'medium', t: '頂對弱踢腳' };
    return { k: 'medium', t: '中對或小對' };
  }
  if (pair) return { k: 'medium', t: '口袋對子（比公牌小）' };
  if (monoNut) return { k: 'draw', t: '該花色的 A（最大同花聽牌）', mono: true };
  if (fdSuit !== undefined && straightOuts >= 1) return { k: 'draw', t: '同花聽牌＋順子聽牌' };
  if (fdSuit !== undefined) return { k: 'draw', t: '同花聽牌' };
  if (straightOuts >= 2) return { k: 'draw', t: '兩頭順聽牌' };
  return { k: 'air', t: hr.includes(12) ? 'A 高沒中' : '沒中', gut: straightOuts === 1 };
}
function genMix(bc, hc, station) {
  const dry = !bc.wet && bc.k !== 'mono';
  if (hc.k === 'monster') return bc.wet || bc.k === 'mono' ? { bbig: 60, bsmall: 20, check: 20 } : { bsmall: 65, check: 30, bbig: 5 };
  if (hc.k === 'value') return bc.k === 'mono' ? { check: 55, bsmall: 45, bbig: 0 } : bc.wet ? { bbig: 55, check: 30, bsmall: 15 } : { bsmall: 75, check: 25, bbig: 0 };
  if (hc.k === 'medium' && bc.k.startsWith('paired')) return { bsmall: 60, check: 40, bbig: 0 }; // 對子牌面小對子常下小注（與 e7 一致）
  if (hc.k === 'medium') return dry ? { check: 55, bsmall: 45, bbig: 0 } : { check: 75, bsmall: 20, bbig: 5 };
  if (hc.k === 'draw') return hc.mono ? { bsmall: 60, check: 40, bbig: 0 } : { bbig: 50, bsmall: 25, check: 25 };
  if (station) return { check: 85, bsmall: 15, bbig: 0 };
  const B = GEN_BOARD_FREQ[bc.k] - (bc.twoTone ? 10 : 0), x = Math.max(15, Math.min(80, Math.round((B - 10) / 5) * 5));
  return { bsmall: x, check: 100 - x, bbig: 0 };
}
function genWhy(bc, hc, mix, station) {
  const B = GEN_BOARD_FREQ[bc.k];
  const w = [`牌面：${GEN_BOARD_NAME[bc.k]}${bc.twoTone ? '（兩張同花）' : ''}。這類牌面加注者整體大約 ${B}% 會持續下注（依 solver 整理推估）。`];
  w.push({ monster: '你有大牌：濕的牌面下大注拿價值、不讓聽牌便宜追；乾燥牌面下小注，讓更多牌跟。',
    value: bc.k === 'mono' ? '有價值但沒有該花色，三張同花色要小心，常過牌控制底池。' : bc.wet ? '有價值又怕被追，濕的牌面下大注。' : '乾燥牌面有價值，下小注就好，讓比你差的牌跟。',
    medium: bc.k.startsWith('paired') ? '對子牌面對手很難中，小對子常用小注拿價值、讓高牌棄掉。' : '中等牌力：能贏的牌不太會跟大注、會跟的多半贏你，多過牌看攤牌。',
    draw: hc.mono ? '有該花色的 A，是單一花色牌面少數適合下注的牌。' : '強聽牌當半詐唬：對手棄你贏，被跟還有很多張補牌。',
    air: station ? '對手是跟注站，詐唬不會讓他棄牌，沒中就過牌。' : `沒中的牌要不要下注，主要看牌面：${dry(bc) ? '這個牌面對你有利，小注就能讓對手棄掉很多牌。' : '這個牌面對 BB 比較有利，多過牌。'}` }[hc.k]);
  w.push('此題為隨機產生；頻率是推論的大約值，練的是方向。');
  return w;
}
const dry = bc => !bc.wet && bc.k !== 'mono';
function drGenTexture(rnd = Math.random) {
  const cls = GEN_OPEN[(rnd() * GEN_OPEN.length) | 0], deck = [...Array(52).keys()];
  const combos = classCombos(cls), h = combos[(rnd() * combos.length) | 0].slice().sort((a, b) => b - a);
  const rest = deck.filter(c => !h.includes(c)), b = [];
  while (b.length < 3) { const c = rest.splice((rnd() * rest.length) | 0, 1)[0]; b.push(c); }
  b.sort((x, y) => y - x);
  const station = rnd() < 0.15, bc = genBoardClass(b), hc = genHandClass(h, b), mix = genMix(bc, hc, station);
  const answer = Object.entries(mix).sort((x, y) => y[1] - x[1])[0][0];
  const bs = b.map(genStr).join(''), hs = h.map(genStr).join('');
  return { id: 'g-' + h.map(genTok).join('') + b.map(genTok).join(''), stacks: ['100BB', '100BB'], pot: '約 10BB', bet: '過牌', theme: 'texture', src: 'gen',
    title: `隨機題：${GEN_BOARD_NAME[bc.k]}，你拿${hc.t}`,
    spot: 'NL2 現金桌｜你 BTN，對手 BB｜有效 100BB（隨機題）',
    read: station ? 'BB：300 手，入池 55%、加注 6%（跟注站）' : 'BB：200 手，入池 30%、加注 14%（一般）',
    hero: h.map(genTok).join(''), board: b.map(genTok).join(' '), opts: ['check', 'bsmall', 'bbig'], answer, mix,
    lines: ['翻牌前：你在 BTN 開 2.5BB，BB 跟注（底池約 10BB，含前注）。', `翻牌 ${bs}：BB 過牌。`],
    q: `你拿 ${hs}，要過牌、下小注，還是下大注？`,
    why: genWhy(bc, hc, mix, station), rule: '翻牌加注者先看牌面再決定下注頻率與大小', refs: [] };
}
