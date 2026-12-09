/* 牌、13x13 手牌、範圍寫法、牌力評估、蒙地卡羅勝率 —— 這裡全部是精確可驗證的計算 */
'use strict';
const RANKS = 'AKQJT98765432';           // 矩陣順序（大到小）
const RCHAR = '23456789TJQKA';           // 數值順序 0..12
const SUITS = 'cdhs';
const SUIT_SYM = { c: '♣', d: '♦', h: '♥', s: '♠' };

/* 牌 = rank*4 + suit，rank 0=2 … 12=A */
function parseCard(t) {
  t = String(t).trim().replace('10', 'T').replace('♠', 's').replace('♥', 'h').replace('♦', 'd').replace('♣', 'c');
  if (t.length !== 2) return -1;
  const r = RCHAR.indexOf(t[0].toUpperCase()), s = SUITS.indexOf(t[1].toLowerCase());
  return r < 0 || s < 0 ? -1 : r * 4 + s;
}
function parseCards(text) {
  const toks = String(text || '').replace(/10/g, 'T').match(/[2-9TJQKA][cdhs♠♥♦♣]/gi) || [];
  return toks.map(parseCard).filter(c => c >= 0);
}
const cardStr = c => RCHAR[c >> 2] + SUITS[c & 3];
function cardHTML(c) { const s = SUITS[c & 3], r = RCHAR[c >> 2]; return `<span class="pc ${s}" data-r="${r}${SUIT_SYM[s]}">${r}${SUIT_SYM[s]}</span>`; }
function cardsHTML(cs) { return `<span class="cards">${(cs || []).map(cardHTML).join('')}</span>`; }

/* 13x13 手牌類別：row i / col j（RANKS 順序），i<j 同花、i>j 不同花、i=j 對子 */
function cellName(i, j) {
  if (i === j) return RANKS[i] + RANKS[j];
  return i < j ? RANKS[i] + RANKS[j] + 's' : RANKS[j] + RANKS[i] + 'o';
}
const ALL_HANDS = []; for (let i = 0; i < 13; i++) for (let j = 0; j < 13; j++) ALL_HANDS.push(cellName(i, j));
const comboCount = h => h.length === 2 ? 6 : h[2] === 's' ? 4 : 12;

/* 兩張牌 → 類別，例：[Ah,Kd] → AKo */
function handClass(c1, c2) {
  let a = c1 >> 2, b = c2 >> 2;
  if (a < b) [a, b] = [b, a];
  const A = RCHAR[a], B = RCHAR[b];
  if (a === b) return A + B;
  return A + B + ((c1 & 3) === (c2 & 3) ? 's' : 'o');
}
/* 類別 → 所有具體組合 [[c1,c2],...] */
function classCombos(h) {
  const a = RCHAR.indexOf(h[0]), b = RCHAR.indexOf(h[1]), out = [];
  for (let s1 = 0; s1 < 4; s1++) for (let s2 = 0; s2 < 4; s2++) {
    if (a === b) { if (s2 <= s1) continue; }
    else if (h[2] === 's' ? s1 !== s2 : s1 === s2) continue;
    out.push([a * 4 + s1, b * 4 + s2]);
  }
  return out;
}

/* 範圍寫法解析："77+, ATs+, KQo, A5s-A2s, T9s:50" → {AKs:100,...} */
function expandToken(tok) {
  tok = tok.trim().toUpperCase().replace(/S$/, 's').replace(/O$/, 'o');
  let freq = 100;
  const m = tok.match(/^(.+?):(\d+(?:\.\d+)?)$/); if (m) { tok = m[1].trim(); freq = +m[2]; }
  tok = tok.replace(/S(?=$|\+|-)/g, 's').replace(/O(?=$|\+|-)/g, 'o');
  const out = [];
  const ri = c => RANKS.indexOf(c);
  const fix = t => t.length === 2 || t.length === 3 ? t : null;
  if (tok.includes('-')) {
    const [x, y] = tok.split('-').map(fix); if (!x || !y) return [];
    if (x[0] === x[1] && y[0] === y[1]) { // 99-55
      const lo = Math.min(ri(x[0]), ri(y[0])), hi = Math.max(ri(x[0]), ri(y[0]));
      for (let k = lo; k <= hi; k++) out.push(RANKS[k] + RANKS[k]);
    } else if (x[0] === y[0]) { // A5s-A2s
      const t = x[2] || '';
      const lo = Math.min(ri(x[1]), ri(y[1])), hi = Math.max(ri(x[1]), ri(y[1]));
      for (let k = lo; k <= hi; k++) if (k > ri(x[0])) out.push(x[0] + RANKS[k] + t);
    }
  } else if (tok.endsWith('+')) {
    const t = tok.slice(0, -1);
    if (t[0] === t[1]) { for (let k = 0; k <= ri(t[0]); k++) out.push(RANKS[k] + RANKS[k]); }
    else { const suf = t[2] || ''; for (let k = ri(t[0]) + 1; k <= ri(t[1]); k++) out.push(t[0] + RANKS[k] + suf); }
  } else if (tok.length === 2 && tok[0] !== tok[1]) { out.push(tok + 's', tok + 'o'); }
  else out.push(tok);
  return out.filter(h => ALL_HANDS.includes(h)).map(h => [h, freq]);
}
function parseRange(text) {
  const res = {};
  String(text || '').split(/[,，\s]+/).filter(Boolean).forEach(tok => expandToken(tok).forEach(([h, f]) => res[h] = f));
  return res;
}
/* {hand:freq} → 簡寫文字（先求正確，不追求最短） */
function formatRange(map) {
  return ALL_HANDS.filter(h => map[h] > 0).map(h => map[h] >= 100 ? h : `${h}:${r1(map[h])}`).join(',');
}

/* ---------- 7 張牌評估：分數越大越好 ---------- */
function straightHigh(mask) {
  for (let h = 12; h >= 4; h--) if (((mask >> (h - 4)) & 31) === 31) return h;
  if ((mask & 0b1000000001111) === 0b1000000001111) return 3; // A-5
  return -1;
}
function topBits(mask, n) { const out = []; for (let r = 12; r >= 0 && out.length < n; r--) if (mask & (1 << r)) out.push(r); return out; }
const score = (cat, ks) => { let v = cat; for (let i = 0; i < 5; i++) v = v * 16 + (ks[i] ?? 0); return v; };
function evalHand(cards) {
  const cnt = new Array(13).fill(0), smask = [0, 0, 0, 0], scnt = [0, 0, 0, 0];
  let mask = 0;
  for (const c of cards) { const r = c >> 2, s = c & 3; cnt[r]++; mask |= 1 << r; smask[s] |= 1 << r; scnt[s]++; }
  for (let s = 0; s < 4; s++) if (scnt[s] >= 5) {
    const sh = straightHigh(smask[s]);
    if (sh >= 0) return score(8, [sh]);
    return score(5, topBits(smask[s], 5));
  }
  const quads = [], trips = [], pairs = [];
  for (let r = 12; r >= 0; r--) { if (cnt[r] === 4) quads.push(r); else if (cnt[r] === 3) trips.push(r); else if (cnt[r] === 2) pairs.push(r); }
  if (quads.length) return score(7, [quads[0], ...topBits(mask & ~(1 << quads[0]), 1)]);
  if (trips.length && (pairs.length || trips.length > 1)) return score(6, [trips[0], trips.length > 1 ? Math.max(trips[1], pairs[0] ?? -1) : pairs[0]]);
  const sh = straightHigh(mask); if (sh >= 0) return score(4, [sh]);
  if (trips.length) return score(3, [trips[0], ...topBits(mask & ~(1 << trips[0]), 2)]);
  if (pairs.length >= 2) return score(2, [pairs[0], pairs[1], ...topBits(mask & ~(1 << pairs[0]) & ~(1 << pairs[1]), 1)]);
  if (pairs.length) return score(1, [pairs[0], ...topBits(mask & ~(1 << pairs[0]), 3)]);
  return score(0, topBits(mask, 5));
}
const CAT_NAME = ['高牌', '一對', '兩對', '三條', '順子', '同花', '葫蘆', '四條', '同花順'];
const catOf = sc => Math.floor(sc / 16 ** 5);

/* ---------- 勝率：hero 兩張 vs 對手範圍（{類別:權重0-100}），蒙地卡羅 ---------- */
function equityVsRange(hero, board, rangeMap, iters = 20000) {
  const dead = new Set([...hero, ...board]);
  const combos = []; let wsum = 0;
  for (const h in rangeMap) {
    const w = rangeMap[h]; if (!(w > 0)) continue;
    for (const cb of classCombos(h)) if (!dead.has(cb[0]) && !dead.has(cb[1])) { wsum += w; combos.push([cb, wsum]); }
  }
  if (!combos.length) return null;
  let win = 0, tie = 0, n = 0;
  const need = 5 - board.length;
  for (let it = 0; it < iters; it++) {
    const x = Math.random() * wsum; let lo = 0, hi = combos.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (combos[mid][1] < x) lo = mid + 1; else hi = mid; }
    const v = combos[lo][0];
    const used = new Set([...dead, v[0], v[1]]);
    const b = board.slice();
    while (b.length < 5) { const c = (Math.random() * 52) | 0; if (!used.has(c)) { used.add(c); b.push(c); } }
    const hs = evalHand([...hero, ...b]), vs = evalHand([...v, ...b]);
    if (hs > vs) win++; else if (hs === vs) tie++;
    n++;
  }
  const eq = (win + tie / 2) / n;
  return { eq, win: win / n, tie: tie / n, n, combos: combos.length, se: Math.sqrt(eq * (1 - eq) / n), runout: need };
}
/* hero 對「對手實際兩張牌」：翻牌後窮舉所有發牌（精確），翻牌前用蒙地卡羅 */
function equityVsHand(hero, vill, board, iters = 60000) {
  const used = new Set([...hero, ...vill, ...board]);
  const deck = []; for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);
  let win = 0, tie = 0, n = 0;
  const judge = b => { const hs = evalHand([...hero, ...b]), vs = evalHand([...vill, ...b]); if (hs > vs) win++; else if (hs === vs) tie++; n++; };
  const need = 5 - board.length;
  if (need === 0) judge(board);
  else if (need === 1) for (const a of deck) judge([...board, a]);
  else if (need === 2) { for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) judge([...board, deck[i], deck[j]]); }
  else {
    for (let it = 0; it < iters; it++) {
      const b = board.slice(), u = new Set(used);
      while (b.length < 5) { const c = (Math.random() * 52) | 0; if (!u.has(c)) { u.add(c); b.push(c); } }
      judge(b);
    }
  }
  const eq = (win + tie / 2) / n;
  return { eq, win: win / n, tie: tie / n, n, exact: need <= 2, se: need <= 2 ? 0 : Math.sqrt(eq * (1 - eq) / n) };
}
/* hero 對「多位對手的實際手牌」：所有攤牌手牌一起發牌，平手按並列人數平分。
   回傳 hero 的勝率與每位對手的勝率（總和為 1）；翻牌後窮舉，翻牌前蒙地卡羅。 */
function equityMulti(hero, vills, board, iters = 60000) {
  const players = [hero, ...vills];
  const used = new Set([...players.flat(), ...board]);
  const deck = []; for (let c = 0; c < 52; c++) if (!used.has(c)) deck.push(c);
  const share = new Array(players.length).fill(0); let n = 0;
  const judge = b => {
    const vals = players.map(p => evalHand([...p, ...b])), top = Math.max(...vals);
    const win = vals.map((v, i) => v === top ? i : -1).filter(i => i >= 0);
    win.forEach(i => share[i] += 1 / win.length); n++;
  };
  const need = 5 - board.length;
  if (need === 0) judge(board);
  else if (need === 1) for (const a of deck) judge([...board, a]);
  else if (need === 2) { for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) judge([...board, deck[i], deck[j]]); }
  else {
    for (let it = 0; it < iters; it++) {
      const b = board.slice(), u = new Set(used);
      while (b.length < 5) { const c = (Math.random() * 52) | 0; if (!u.has(c)) { u.add(c); b.push(c); } }
      judge(b);
    }
  }
  const eqs = share.map(x => x / n), eq = eqs[0];
  return { eq, eqs, n, exact: need <= 2, se: need <= 2 ? 0 : Math.sqrt(eq * (1 - eq) / n) };
}
/* 範圍內各牌力類別分布（翻牌後才有意義），用於「對手範圍在這個牌面有什麼」 */
function rangeBreakdown(board, rangeMap, dead) {
  const out = new Array(9).fill(0); let tot = 0;
  if (board.length < 3) return null;
  const ds = new Set([...board, ...(dead || [])]);
  for (const h in rangeMap) { const w = rangeMap[h]; if (!(w > 0)) continue;
    for (const cb of classCombos(h)) { if (ds.has(cb[0]) || ds.has(cb[1])) continue; out[catOf(evalHand([...cb, ...board]))] += w; tot += w; } }
  return tot ? out.map(v => v / tot) : null;
}

/* 169 種起手牌依「對隨機手牌的翻牌前勝率」排序（離線蒙地卡羅，每類 60,000 次，2026-11-22）。
   這是可驗證的數學排序，不是 GTO 範圍；「前 X%」是使用者的假設。 */
const HAND_RANK = 'AA,KK,QQ,JJ,TT,99,88,AKs,AQs,77,AKo,AJs,AQo,ATs,AJo,ATo,KQs,66,A9s,KJs,A8s,KTs,KQo,A7s,55,A9o,KJo,K9s,QJs,A6s,A8o,KTo,A5s,QTs,A4s,A7o,A3s,K8s,K9o,QJo,A5o,A6o,Q9s,JTs,44,A2s,QTo,K7s,A4o,K6s,K8o,Q8s,J9s,A3o,K5s,Q9o,JTo,K7o,K4s,A2o,K6o,Q7s,J8s,K3s,T9s,33,J9o,K5o,Q6s,Q8o,K2s,Q5s,T8s,K4o,J7s,Q7o,Q4s,K3o,T9o,J8o,Q3s,98s,Q6o,T7s,J6s,K2o,Q2s,22,J5s,J7o,T8o,Q5o,97s,Q4o,T6s,J4s,J3s,Q3o,J6o,98o,87s,T7o,96s,J2s,T5s,J5o,Q2o,T4s,97o,J4o,86s,76s,T6o,95s,T3s,87o,J3o,T2s,96o,85s,T5o,J2o,94s,T4o,93s,75s,86o,65s,95o,84s,T3o,76o,92s,74s,T2o,64s,85o,54s,83s,94o,82s,93o,75o,73s,65o,53s,84o,63s,92o,43s,74o,72s,64o,54o,62s,52s,83o,82o,42s,73o,53o,63o,32s,43o,52o,62o,72o,42o,32o'.split(',');
const HAND_RANK_EQ = Object.fromEntries(HAND_RANK.map((h, i) => [h, +'0.854,0.824,0.800,0.775,0.749,0.720,0.689,0.672,0.666,0.661,0.653,0.648,0.646,0.643,0.635,0.631,0.631,0.629,0.627,0.626,0.620,0.618,0.617,0.607,0.606,0.605,0.604,0.602,0.602,0.600,0.600,0.599,0.598,0.595,0.592,0.589,0.585,0.581,0.581,0.579,0.578,0.578,0.576,0.575,0.574,0.573,0.573,0.572,0.570,0.568,0.563,0.560,0.558,0.557,0.556,0.554,0.553,0.550,0.550,0.548,0.546,0.545,0.544,0.543,0.541,0.537,0.537,0.536,0.534,0.532,0.530,0.528,0.524,0.523,0.522,0.517,0.516,0.515,0.515,0.514,0.511,0.509,0.509,0.506,0.505,0.504,0.504,0.503,0.501,0.498,0.497,0.497,0.494,0.491,0.490,0.490,0.482,0.482,0.482,0.481,0.480,0.479,0.475,0.473,0.472,0.472,0.470,0.466,0.464,0.462,0.459,0.458,0.458,0.457,0.456,0.451,0.451,0.451,0.449,0.448,0.445,0.442,0.436,0.435,0.434,0.433,0.431,0.429,0.429,0.426,0.426,0.425,0.424,0.418,0.417,0.416,0.414,0.411,0.408,0.407,0.403,0.402,0.402,0.401,0.399,0.398,0.397,0.395,0.388,0.384,0.383,0.382,0.379,0.379,0.379,0.378,0.376,0.370,0.370,0.368,0.362,0.360,0.360,0.352,0.344,0.344,0.342,0.331,0.322'.split(',')[i]]));
function topPctRange(x) {
  const out = {}; let acc = 0; const lim = 1326 * x / 100;
  for (const h of HAND_RANK) { if (acc >= lim - 1e-9) break; const n = comboCount(h); const take = Math.min(n, lim - acc); out[h] = 100 * take / n; acc += take; }
  return out;
}
function rangeTopLabel(x) { const r = topPctRange(x); return formatRange(Object.fromEntries(Object.entries(r).map(([h, v]) => [h, v >= 99.5 ? 100 : v]))); }
