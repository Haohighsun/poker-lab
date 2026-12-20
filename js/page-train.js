/* 翻前訓練：從已存的 GTO（與可選的推論）範圍隨機出題，作答即判分（2026-11-24） */
'use strict';
const TR = { q: null, ans: null, timer: null };
const TR_SPOTS = ['RFI 開池', 'vs Open（面對開池）', 'BB 防守', 'SB vs BB', 'vs 3-bet', '4-bet / vs 4-bet', '跟全下（Call Push）'];
const trCfg = () => Object.assign({ g: '', pos: '', spot: '', est: false, mode: 'zone', autoNext: false }, S.settings.trainCfg || {});
const trStat = () => Object.assign({ n: 0, score: 0, streak: 0, best: 0, bySpot: {}, hist: [], wrong: {} }, S.settings.trainStat || {});
const trGroup = r => `${r.format}|${r.players}|${r.effBB}`;
const trIsEst = r => /^(est|hao)-/.test(String(r.id));
const trEstTag = r => isHao(r) ? '浩CASH範圍（前注推論），不是 GTO' : '推論範圍，不是 GTO';
const trFold = v => Math.max(0, 100 - v.r - v.c - v.a);

function trPool(c = trCfg()) {
  return S.ranges.filter(r => Array.isArray(r.line) && r.grid && (!c.g || trGroup(r) === c.g) && (!c.pos || r.position === c.pos)
    && (!c.spot || r.spot === c.spot) && (c.est || !trIsEst(r) || (c.g && r.format === '浩CASH')));
}
/* 走得到這個決策點的手牌：Hero 之前行動過的話，用他上一個節點那個動作的頻率 */
function trReach(r) {
  const i = r.line.map(a => a.p).lastIndexOf(r.position);
  if (i < 0) return null;
  const prevLine = r.line.slice(0, i), act = r.line[i];
  const key = l => l.map(a => a.p + a.a + (a.a === 'r' ? a.x : '')).join(',');
  const par = S.ranges.find(x => trGroup(x) === trGroup(r) && x.position === r.position && Array.isArray(x.line) && key(x.line) === key(prevLine));
  const k = act.a === 'r' ? 'r' : act.a === 'a' ? 'a' : 'c';
  const out = new Set();
  if (par) ALL_HANDS.forEach(h => { if ((cellVal(par.grid, h)[k] || 0) > 0) out.add(h); });
  else ALL_HANDS.forEach(h => { const v = cellVal(r.grid, h); if (v.r + v.c + v.a > 0) out.add(h); });
  return out;
}
const trDom = v => { const f = trFold(v); return [['r', v.r], ['c', v.c], ['a', v.a], ['f', f]].sort((a, b) => b[1] - a[1])[0][0]; };
const TR_NB = Object.fromEntries(ALL_HANDS.map((h, n) => { const i = Math.floor(n / 13), j = n % 13, out = [];
  [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(([di, dj]) => { const a = i + di, b = j + dj; if (a >= 0 && a < 13 && b >= 0 && b < 13) out.push(ALL_HANDS[a * 13 + b]); });
  return [h, out]; }));
const trNeighbors = h => TR_NB[h];
const TR_CACHE = new Map();
/* 出題範圍：zone＝有動作的牌＋旁邊一圈；edge＝混合頻率或在邊界上的牌 */
function trCandidates(r, mode) {
  const ck = r.id + '|' + mode + '|' + (r.updatedAt || '') + '|' + S.ranges.length;
  if (!TR_CACHE.has(ck)) TR_CACHE.set(ck, trCandidates0(r, mode));
  return TR_CACHE.get(ck);
}
function trCandidates0(r, mode) {
  const reach = trReach(r), ok = h => !reach || reach.has(h);
  const dom = Object.fromEntries(ALL_HANDS.map(h => [h, trDom(cellVal(r.grid, h))]));
  const act = h => { const v = cellVal(r.grid, h); return v.r + v.c + v.a > 0; };
  return ALL_HANDS.filter(h => {
    if (!ok(h)) return false;
    const v = cellVal(r.grid, h), mx = Math.max(v.r, v.c, v.a, trFold(v));
    const border = trNeighbors(h).some(n => ok(n) && dom[n] !== dom[h]);
    if (mode === 'edge') return mx < 85 || border;
    return act(h) || trNeighbors(h).some(act);
  });
}
function trOptions(r) {
  const has = k => ALL_HANDS.some(h => (cellVal(r.grid, h)[k] || 0) > 0);
  const L = r.line, hero = r.position, opts = [];
  if (has('a')) opts.push(['a', '全下']);
  if (has('r')) opts.push(['r', !L.length ? (hero === 'SB' ? '加注' : '開池加注') : '加注']);
  if (has('c')) opts.push(['c', !L.length && hero === 'SB' ? 'Limp' : hero === 'BB' && L.length === 1 && L[0].p === 'SB' && L[0].a === 'c' ? '過牌' : '跟注']);
  opts.push(['f', '棄牌']);
  return opts;
}
function trNew() {
  const c = trCfg(); let r, h;
  if (c.mode === 'wrong') {
    const st = trStat(), keys = Object.keys(st.wrong).filter(k => S.ranges.some(x => x.id === k.split('§')[0]));
    if (!keys.length) { TR.q = null; return '錯題本是空的：先練幾題，答錯的會自動收進來。'; }
    const k = keys[(Math.random() * keys.length) | 0]; r = S.ranges.find(x => x.id === k.split('§')[0]); h = k.split('§')[1];
  } else {
    const pool = trPool(c).filter(x => trCandidates(x, c.mode).length);
    if (!pool.length) { TR.q = null; return '沒有符合條件的範圍。先到「設定與備份」匯入 GTO 範圍 JSON，或放寬篩選。'; }
    const spots = [...new Set(pool.map(x => x.spot))], sp = spots[(Math.random() * spots.length) | 0], sub = pool.filter(x => x.spot === sp);
    r = sub[(Math.random() * sub.length) | 0]; // 先平均抽情境，再抽範圍，避免 4-bet 範圍張數多就霸占題目
    const cand = trCandidates(r, c.mode), tot = cand.reduce((n, x) => n + comboCount(x), 0);
    let x = Math.random() * tot; h = cand.find(y => (x -= comboCount(y)) < 0) || cand[cand.length - 1];
  }
  const cbs = classCombos(h), cb = cbs[(Math.random() * cbs.length) | 0];
  TR.q = { rid: r.id, hand: h, cards: cb.sort((a, b) => b - a), hud: trMakeHud(r) }; TR.ans = null; return '';
}
function trLineText(r) {
  if (!r.line.length) return '前面都棄牌';
  return r.line.map((a, i) => `${a.p} ${actLabel(r.line, i)}`).join(' → ');
}
function trSeatsHTML(r) {
  const seats = seatsFor(r.players), last = new Map(); r.line.forEach((a, i) => last.set(a.p, i));
  const lastSeat = r.line.length ? Math.max(...r.line.map(a => seats.indexOf(a.p))) : -1;
  return seats.map(p => {
    const me = p === r.position, i = last.get(p);
    // 同一個人行動多次時全部列出（例：開 3BB → 加注到 30BB），不然看起來像直接加注到 30BB
    const all = r.line.map((a, j) => a.p === p ? actLabel(r.line, j) : null).filter(Boolean).join(' → ');
    const txt = me ? (i !== undefined ? `${all}，再輪到你` : '輪到你') : i !== undefined ? all : seats.indexOf(p) < Math.max(lastSeat, seats.indexOf(r.position)) ? '棄牌' : '—';
    return `<div class="tr-seat ${me ? 'me' : ''} ${i !== undefined && !me ? 'act' : ''}"><b>${p}</b><span>${esc(txt)}</span></div>`;
  }).join('');
}

/* ===== 牌桌畫面（2026-12-01，跟翻後情境練習同一套視覺）===== */
const TR_ACT = { r: 'bet', c: 'call', a: 'allin', f: 'fold' };
function trSeatState(r, p) {
  const seats = seatsFor(r.players), L = r.line, me = p === r.position;
  const acts = L.map((a, j) => a.p === p ? actLabel(L, j) : null).filter(Boolean);
  const lastSeat = L.length ? Math.max(...L.map(a => seats.indexOf(a.p))) : -1;
  if (me) return { cls: 'me', txt: acts.length ? acts.join(' → ') : '' };
  if (acts.length) return { cls: 'acted', txt: acts.join(' → ') };
  if (seats.indexOf(p) < Math.max(lastSeat, seats.indexOf(r.position))) return { cls: 'folded', txt: '棄牌' };
  return { cls: 'wait', txt: '還沒行動' };
}
function trFacing(r) { const P = trPot(r); if (!r.line.length) P.call = 0; return P; }
function trFactsHTML(r) {
  const P = trFacing(r), L = r.line, li = L.map(a => a.a !== 'c').lastIndexOf(true);
  const face = li >= 0 ? `${L[li].p} ${actLabel(L, li)}` : L.length ? `${L.map(a => a.p).join('、')} limp` : '沒人入池';
  const box = (k, v, color, sub) => `<div class="stat dr-fact" style="border-left:4px solid ${color}"><div class="k">${k}</div><div class="dr-fact-row"><div class="v" style="color:${color}">${v}</div>${sub ? `<div class="dr-stack">${sub}</div>` : ''}</div></div>`;
  return `<div class="row dr-facts">
    ${box('你的位置', esc(r.position), 'var(--good)', `<span>籌碼</span>${esc(r.effBB)}`)}
    ${box('面對', drActs(esc(face)), 'var(--bad)')}
    ${box(P.call ? '跟注需要' : '目前底池', P.call ? `${pct(P.need, 0)}` : `${r1(P.pot)}BB`, 'var(--warn)', P.call ? `<span>跟</span>${r1(P.call)}BB` : '')}
  </div>`;
}
/* 牌桌：仿 N8（2026-12-01 承浩截圖）：深色桌邊、綠色桌面、圓形頭像＋名牌（藍字籌碼）、下注籌碼放在座位前面、中央「底池」膠囊、D 鈕 */
function trBets(r) {
  const put = { SB: 0.5, BB: 1 }; let lvl = 1;
  r.line.forEach(a => { if (a.a === 'r') { lvl = +a.x; put[a.p] = lvl; } else if (a.a === 'c') put[a.p] = lvl; else if (a.a === 'a') { lvl = parseFloat(r.effBB) || lvl; put[a.p] = lvl; } });
  return put;
}
function trHudPosClass(c) {
  if (c[0] <= -0.5) return c[1] > 0.5 ? ' hud-left hud-low' : ' hud-left';
  if (c[0] >= 0.5) return c[1] > 0.5 ? ' hud-right hud-low' : ' hud-right';
  if (c[1] < -0.5) return c[0] < -0.15 ? ' hud-top-l' : c[0] > 0.15 ? ' hud-top-r' : '';
  return c[1] > 0.2 ? ' hud-below' : '';
}
function trFeltHTML(r, q) {
  const seats = seatsFor(r.players), n = seats.length, h = seats.indexOf(r.position), P = trFacing(r), bets = trBets(r);
  const pos = k => { const off = (k - h + n) % n, ang = (90 + off * 360 / n) * Math.PI / 180; return [Math.cos(ang), Math.sin(ang)]; };
  const at = (c, rx, ry) => `left:${(50 + rx * c[0]).toFixed(1)}%;top:${(50 + ry * c[1]).toFixed(1)}%`;
  const stack = p => { const eff = parseFloat(r.effBB) || 100; return r1(eff - (bets[p] || 0)); };
  let html = '';
  seats.forEach((p, k) => {
    const c = pos(k), st = trSeatState(r, p), me = st.cls === 'me', hd = !['me', 'folded'].includes(st.cls) ? trHudOf(q, p) : null;
    const status = st.cls === 'acted' || (me && st.txt) ? `<div class="n8-act">${drActs(esc(st.txt))}</div>` : st.cls === 'folded' ? '<div class="n8-act faint">棄牌</div>' : '';
    html += `<div class="trs n8-seat ${st.cls}${hd ? ' has-hud' + trHudPosClass(c) : ''}" data-pos="${p}" style="${at(c, 46, 45)}">${hd ? trHudTag(hd) : ''}
      ${me ? `<div class="tr-mycards bigcards">${cardsHTML(q.cards)}</div>` : `<div class="n8-ava">${p}</div>`}
      <div class="n8-plate">${me ? `<div class="pos">你 ${p}</div>` : ''}<div class="n8-stk">${stack(p)} BB</div>${p === 'BTN' ? '<i class="n8-dbtn">D</i>' : ''}</div>${status}</div>`;
    if (bets[p]) html += `<div class="n8-bet" style="${at(c, 25, 22)}"><i></i>${r1(bets[p])} BB</div>`;
  });
  return `<div class="n8-wrap"><div class="n8-table"><div class="n8-felt"></div>
    <div class="n8-mid"><div class="n8-pot">底池：${r1(P.pot)} BB</div>${P.call ? `<div class="n8-need">要跟 ${r1(P.call)} BB｜需要 ${pct(P.need, 0)} 勝率</div>` : r.line.length ? '' : '<div class="n8-need">前面都棄牌</div>'}<div class="n8-info">${esc(r.format)} ${r.players} 人｜有效 ${esc(r.effBB)}</div></div>
    ${html}</div></div>${trMobileHTML(r, q)}`;
}
/* 手機版牌桌（2026-12-02 承浩：手機 9 人橢圓桌全疊在一起）：改成座位清單，照位置順序由上往下，
   每個動作前面標 ①②③ 行動順序，看得出誰先開、誰加注到多少。桌機仍用橢圓桌（CSS 切換）。 */
const TR_NUM = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫';
function trMobileHTML(r, q) {
  const seats = seatsFor(r.players), P = trFacing(r), bets = trBets(r), L = r.line;
  const stack = p => { const eff = parseFloat(r.effBB) || 100; return r1(eff - (bets[p] || 0)); };
  const rows = seats.map(p => {
    const st = trSeatState(r, p), me = st.cls === 'me', hd = !['me', 'folded'].includes(st.cls) ? trHudOf(q, p) : null;
    const acts = L.map((a, j) => a.p === p ? `<span class="trm-n">${TR_NUM[j] || j + 1}</span>${drActs(esc(actLabel(L, j)))}` : null).filter(Boolean).join(' ');
    const act = acts || (st.cls === 'folded' ? '<span class="faint">棄牌</span>' : me ? '' : '<span class="faint">還沒行動</span>');
    const hud = hd ? `<div class="trm-hud"><span>入池 <b>${Math.round(hd.vpip)}%</b></span><span>加注 <b>${Math.round(hd.pfr)}%</b></span><span>搶盲 <b>${Math.round(hd.steal)}%</b></span><span>3-bet <b>${r1(hd.b3)}%</b></span></div>` : '';
    return `<div class="trm-row ${st.cls}"><div class="trm-pos">${me ? '你 ' : ''}${p}${p === 'BTN' ? ' <i class="n8-dbtn">D</i>' : ''}</div>
      <div class="trm-act">${me ? `<div class="bigcards">${cardsHTML(q.cards)}</div>${acts ? `<div>${acts}</div>` : '<div class="trm-turn">輪到你</div>'}` : act}</div>
      <div class="trm-stk">${stack(p)} BB${bets[p] ? `<small>已下 ${r1(bets[p])}</small>` : ''}</div>${hud}</div>`;
  }).join('');
  return `<div class="trm"><div class="trm-pot"><span>底池 <b>${r1(P.pot)} BB</b></span>${P.call ? `<span>要跟 <b>${r1(P.call)} BB</b></span><span>需要 <b>${pct(P.need, 0)}</b> 勝率</span>` : `<span>${L.length ? '' : '前面都棄牌'}</span>`}</div>
    <div class="trm-list">${rows}</div><div class="trm-info">${esc(r.format)} ${r.players} 人｜有效 ${esc(r.effBB)}｜①②③＝行動順序</div></div>`;
}

/* ===== 對手 HUD（2026-12-01，承浩提出：座位上像 N8 一樣顯示入池／加注／3-bet／搶盲，練習依 HUD 調整）=====
   玩家類型與比例是推論：參考 DeucesCracked「微級別玩家池偏鬆被動，VPIP 28–35%、PFR 12–18%、3-bet 多半不到 4%」。
   3-bet 門檻：Hand2Note 例子 3-bet 12% 時被 4-bet 約棄 55%（實戰繼續範圍約 5.4%）；PokerStrategy：3-bet 不到 5% 不用想 4-bet 詐唬，約 8～9% 起才有機會。 */
const TR_CONT = 0.054;
/* 玩家類型（2026-12-01 依網路資料校正，見 wiki/撲克/HUD與玩家池研究_網路資料）：
   加權平均約 VPIP 35%、PFR 15%、3BET 4.4%，符合 DeucesCracked「微級別 VPIP 28–35、PFR 12–18、3-bet 多半不到 4%」；
   緊凶 22/18 參考常見 TAG 範例，35/10 型魚參考 PokerListings。比例本身仍是推論。 */
const TR_PROFILES = [
  { k: '鬆被動', w: 30, v: 40, p: 10, b: 2, s: 20 },
  { k: '跟注站', w: 15, v: 55, p: 6, b: 1.5, s: 12 },
  { k: '緊弱', w: 15, v: 14, p: 10, b: 2.5, s: 20 },
  { k: '緊凶', w: 20, v: 22, p: 18, b: 5, s: 38 },
  { k: '鬆凶', w: 12, v: 30, p: 24, b: 9, s: 50 },
  { k: '瘋子', w: 8, v: 55, p: 38, b: 14, s: 65 },
];
/* like(t)：這個人在這手做出的動作，對各類型有多常見。做過 3-bet 的人比較可能是 3BET 高的類型（題目更像實戰） */
function trRandHud(rnd = Math.random, like = () => 1) {
  const ws = TR_PROFILES.map(t => t.w * like(t)); let x = rnd() * ws.reduce((n, w) => n + w, 0);
  const t = TR_PROFILES[ws.findIndex(w => (x -= w) < 0)] || TR_PROFILES[0];
  const j = (v, f = 0.25) => Math.max(0.5, Math.round(v * (1 + (rnd() * 2 - 1) * f) * 2) / 2);
  const vpip = j(t.v), pfr = Math.min(vpip, j(t.p));
  return { type: t.k, vpip, pfr, b3: j(t.b, 0.3), steal: Math.min(90, j(t.s)), n: 200 + ((rnd() * 400) | 0) }; // 練習模式當作已打一陣子，不顯示手數
}
function trActLike(r, p) {
  let nr = 0; const fs = [];
  r.line.forEach(a => {
    if (a.p === p) fs.push(a.a === 'c' ? t => t.v - t.p + 1 : a.a === 'a' ? t => t.b : nr === 0 ? t => t.p : t => t.b);
    if (a.a !== 'c') nr++;
  });
  return t => fs.reduce((m, f) => m * Math.max(0.5, f(t)), 1);
}
function trMakeHud(r) {
  const out = {};
  r.line.forEach(a => { if (a.p !== r.position && !out[a.p]) out[a.p] = trRandHud(Math.random, trActLike(r, a.p)); });
  if (!r.line.length && ['CO', 'BTN', 'SB'].includes(r.position)) ['SB', 'BB'].filter(p => p !== r.position).forEach(p => out[p] = trRandHud());
  return out;
}
const trHudOf = (q, p) => (q && q.hud && q.hud[p]) || null;
function trHudTag(h) { const c = (v, l) => `<div><b>${v}</b><i>${l}</i></div>`; return `<div class="tr-hud" title="N8 HUD：VPIP 入池｜PFR 加注｜ATS 搶盲｜3BET">${c(Math.round(h.vpip) + '%', 'VPIP')}${c(Math.round(h.pfr) + '%', 'PFR')}${c(Math.round(h.steal) + '%', 'ATS')}${c(r1(h.b3) + '%', '3BET')}</div>`; }
function trIsVs3b(r) { const L = r.line, i = L.map(a => a.p).indexOf(r.position); return i >= 0 && L[i].a === 'r' && L.slice(i + 1).some(a => a.a === 'r') && L.filter(a => a.a === 'r').length === 2; }
const TR_VALUE = new Set(['AA', 'KK', 'QQ', 'AKs', 'AKo']);
/* 依 HUD 的建議（作答後顯示，不影響 GTO 計分） */
function trHudAdvice(r, q) {
  const L = r.line, v = cellVal(r.grid, q.hand), act = v.r + v.c + v.a > 0;
  /* 偷盲：你在 CO／BTN／SB 開池，看後面盲注 */
  if (!L.length && ['CO', 'BTN', 'SB'].includes(r.position)) {
    const bl = ['SB', 'BB'].filter(p => p !== r.position).map(p => [p, trHudOf(q, p)]).filter(x => x[1]); if (!bl.length) return null;
    const [opp, h] = bl.reduce((m, x) => x[1].b3 > m[1].b3 ? x : m);
    const nbOpen = TR_NB[q.hand].some(n => cellVal(r.grid, n).r > 0);
    if (bl.some(x => x[1].b3 >= 9)) return { opp, h, act: v.r > 0 && v.r < 100 ? 'f' : null, why: `${opp} 3BET ${r1(h.b3)}%，常反擊偷盲：範圍邊緣（混合頻率）的開池改棄，好牌照開。` };
    if (bl.every(x => x[1].vpip <= 25 && x[1].b3 <= 5)) return { opp, h, act: !act && nbOpen ? 'r' : null, why: `盲注都偏緊（入池不到 25%、3BET 不到 5%），很少反擊：可以比範圍多偷一點，旁邊是開池的邊緣牌也可以開。研究也指出微級別面對小開池（2BB）棄得比 solver 多很多，偷盲用小尺寸。` };
    return { opp, h, act: null, why: '盲注沒有特別緊或特別愛反擊，照範圍開。' };
  }
  const ri = L.map(a => a.a === 'r').lastIndexOf(true); if (ri < 0) return null;
  const opp = L[ri].p, h = trHudOf(q, opp); if (!h || opp === r.position) return null;
  const nRaise = L.filter(a => a.a === 'r').length, heroRaised = L.some(a => a.p === r.position && a.a === 'r');
  if (trIsVs3b(r)) {
    if (TR_VALUE.has(q.hand) || !(v.r > 0)) return null;
    const x = h.b3, fold = Math.max(0, 1 - TR_CONT / (x / 100));
    const [a2, why] = x < 8 ? ['f', `不 4-bet 詐唬：3BET 只有 ${r1(x)}%，他一 3-bet 多半是 QQ+、AK，被 4-bet 估計只棄 ${pct(fold, 0)}。研究也指出微級別面對 3-bet／4-bet 跟注偏多、棄得太少。`]
      : x < 12 ? ['c', `邊緣：3BET ${r1(x)}%，被 4-bet 估計棄 ${pct(fold, 0)}，詐唬約打平；有位置跟注，沒位置棄。`]
      : ['r', `可以 4-bet 詐唬：3BET ${r1(x)}%，被 4-bet 估計棄 ${pct(fold, 0)}；先想好被 5-bet 就棄、被跟注只打一槍。`];
    return { opp, h, act: a2 === 'c' && !['BTN', 'CO'].includes(r.position) ? 'f' : a2, why };
  }
  /* 你 3-bet 後被 4-bet：微級別 4-bet／5-bet 範圍比 solver 窄很多（3,000 萬手研究） */
  if (heroRaised && nRaise >= 3) {
    if (TR_VALUE.has(q.hand)) return { opp, h, act: null, why: `${q.hand} 是價值牌，照範圍繼續。` };
    return { opp, h, act: 'f', why: `微級別玩家的 4-bet、5-bet 範圍比 solver 窄很多${h.b3 < 6 ? `，他 3BET 才 ${r1(h.b3)}% 更是如此` : ''}，多半是 QQ+、AK：JJ、TT、AQ 和詐唬牌都棄。` };
  }
  /* 面對開池（不是 BB）：俄文玩家池研究，非 BB 平跟長期虧 → 對鬆開池者 3-bet、對緊開池者棄 */
  if (ri === 0 && nRaise === 1 && !heroRaised && r.position !== 'BB' && v.c > 0) {
    if (h.pfr >= 22) return { opp, h, act: 'r', why: `他 PFR ${r1(h.pfr)}%，開池很寬：平跟在微級別長期虧（俄文玩家池研究，只有 BB 例外），範圍裡的跟注牌改 3-bet。` };
    if (h.pfr <= 14) return { opp, h, act: 'f', why: `他 PFR 只有 ${r1(h.pfr)}%，開池範圍很緊：平跟長期虧，跟注牌改棄，只留 3-bet 價值牌。` };
    return { opp, h, act: null, why: `他 PFR ${r1(h.pfr)}%，一般寬度；注意非 BB 平跟在微級別長期虧，能 3-bet 就不平跟。` };
  }
  /* 盲注面對偷盲 */
  if (ri === 0 && L.filter(a => a.p !== r.position).length === 1 && ['CO', 'BTN', 'SB'].includes(opp) && ['SB', 'BB'].includes(r.position)) {
    const st = h.steal;
    if (st >= 45) return { opp, h, act: act ? null : 'c', why: `他 ATS（搶盲）${r1(st)}%，開池範圍很寬：可以比範圍多防守、多 3-bet；範圍邊緣的棄牌可以改跟或 3-bet。` };
    if (st <= 25) return { opp, h, act: act && v.r + v.c + v.a < 100 ? 'f' : null, why: `他 ATS（搶盲）只有 ${r1(st)}%，開出來多半是好牌：範圍邊緣的防守牌（混合頻率那些）改棄。` };
    return { opp, h, act: null, why: `他 ATS（搶盲）${r1(st)}%，在正常範圍，照範圍打。` };
  }
  return null;
}
function trHudAdviceHTML(r, q, k) {
  const a = trHudAdvice(r, q); if (!a) return '';
  const nm = { r: '加注', c: '跟注', a: '全下', f: '棄牌' };
  const tail = a.act ? `　HUD 建議 <span class="act ${TR_ACT[a.act]}">${nm[a.act]}</span>，你選 <span class="act ${TR_ACT[k]}">${nm[k]}</span> ${a.act === k ? '<b class="pos">✔ 符合</b>' : '<b class="neg">✘ 不同</b>'}` : '';
  return `<div class="notice small tr-hudadv"><b>依 ${a.opp} 的 HUD（${a.h.type}｜VPIP ${Math.round(a.h.vpip)}%｜PFR ${Math.round(a.h.pfr)}%｜ATS ${Math.round(a.h.steal)}%｜3BET ${r1(a.h.b3)}%）</b>${tail}<br>${a.why}<br><span class="faint">HUD 建議是依你的紅線整理的剝削打法（推論），不影響上面 GTO 計分。</span></div>`;
}

PAGES.train = {
  render(m) {
    const c = trCfg(), st = trStat();
    if (!TR.q || !S.ranges.some(x => x.id === TR.q.rid)) TR.msg = trNew();
    const groups = [...new Set(S.ranges.filter(r => Array.isArray(r.line)).map(trGroup))].sort();
    const q = TR.q, r = q && S.ranges.find(x => x.id === q.rid);
    const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? 'selected' : ''}>${esc(l)}</option>`;
    const acc = s => s.n ? pct(s.score / s.n, 0) : '—';
    m.innerHTML = `
      <h1>翻前訓練</h1>
      <p class="sub">從你匯入的 GTO 範圍隨機出題，答完馬上看頻率。完全照 GTO 的頻率得 1 分；選到次要動作（混合頻率 20% 以上）得 0.5 分；其他算偏離。</p>
      <div class="card row" style="gap:10px;align-items:flex-end">
        <label class="f">資料組<select id="trG">${opt('', '全部', c.g)}${groups.map(g => { const [f, n, d] = g.split('|'); return opt(g, `${f} ${n}人 ${d}`, c.g); }).join('')}</select></label>
        <label class="f">你的位置<select id="trPos">${opt('', '任意', c.pos)}${POSITIONS.map(p => opt(p, p, c.pos)).join('')}</select></label>
        <label class="f">情境<select id="trSpot">${opt('', '任意', c.spot)}${TR_SPOTS.map(s => opt(s, s, c.spot)).join('')}</select></label>
        <label class="f">出題方式<select id="trMode">${opt('zone', '範圍附近（略過明顯棄牌）', c.mode)}${opt('edge', '只出邊緣牌', c.mode)}${opt('wrong', '錯題本', c.mode)}</select></label>
        <label class="row small" style="gap:4px"><input type="checkbox" id="trEst" ${c.est ? 'checked' : ''}>含推論範圍</label>
        <label class="row small" style="gap:4px"><input type="checkbox" id="trAuto" ${c.autoNext ? 'checked' : ''}>答對自動下一題（3 秒，點畫面任何地方就取消）</label>
      </div>
      <div class="tr-wrap">
        <div class="card tr-main">${q && r ? `
          <div class="small muted">${esc(rangeTitle(r))}${trIsEst(r) ? `　<span class="tag approx">${trEstTag(r)}</span>` : ''}</div>
          ${trFactsHTML(r)}
          ${trFeltHTML(r, q)}
          <div class="tr-line">行動：${trLineText(r).split(' → ').map(t => drActs(esc(t))).join(' → ')}，輪到 <b>${r.position}</b>　<span class="muted">手牌 ${q.hand}</span></div>
          <div class="tr-acts">${trOptions(r).map(([k, l], i) => `<button class="btn tra-${k} ${TR.ans ? (TR.ans.k === k ? 'picked' : '') : ''}" data-tra="${k}" ${TR.ans ? 'disabled' : ''}><span class="kbd">${i + 1}</span> ${l}</button>`).join('')}</div>
          <div id="trFb">${TR.ans ? this.feedback(r) : '<p class="small faint">鍵盤：數字鍵選動作，Enter／空白鍵下一題。</p>'}</div>`
        : `<p class="muted">${esc(TR.msg || '沒有題目')}</p>`}</div>
        <div class="card tr-side">
          <h2>成績</h2>
          <div class="row" style="gap:8px"><div class="stat" style="flex:1"><div class="k">總分</div><div class="v">${r1(st.score)} / ${st.n}</div><div class="small muted">正確率 ${acc(st)}</div></div>
            <div class="stat" style="flex:1"><div class="k">連對</div><div class="v">${st.streak}</div><div class="small muted">最佳 ${st.best}</div></div></div>
          <table class="t small" style="margin-top:8px"><tr><th>情境</th><th>題數</th><th>正確率</th></tr>
            ${Object.entries(st.bySpot).sort((a, b) => b[1].n - a[1].n).map(([k, s]) => `<tr><td>${esc(k)}</td><td>${s.n}</td><td class="${s.score / s.n >= .8 ? 'pos' : s.score / s.n < .6 ? 'neg' : ''}">${acc(s)}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">還沒有紀錄</td></tr>'}</table>
          <h3>最近 15 題</h3>
          <div class="small">${st.hist.slice(-15).reverse().map(x => `<div class="tr-hist ${x.res}"><span>${esc(x.hand)}</span><span class="faint">${esc(x.t)}</span><span>${x.res === 'ok' ? '✔' : x.res === 'half' ? '△' : '✘'}</span></div>`).join('') || '<span class="muted">—</span>'}</div>
          <h3>我的修正（${myAdjList().length} 手）</h3>
          <div class="small">${myAdjList().slice(0, 30).map(x => `<div class="tr-hist" style="grid-template-columns:40px 1fr 22px" title="${esc(x.adj.note || '')}"><span>${esc(x.hand)}</span><span class="faint">${esc(x.r ? `${x.r.effBB} ${x.r.position} ${x.r.spot}` : '（範圍已不在）')}｜${esc(myAdjShort(x.adj))}</span><button class="btn sm" style="padding:0 4px" data-adjdel="${esc(x.rid)}§${esc(x.hand)}" title="移除這筆修正">✕</button></div>`).join('') || '<span class="muted">還沒有。答題後覺得 GTO 不合實戰，可以在下方「上傳我的修正」加一點頻率並寫備註。</span>'}</div>
          <p class="small muted" style="margin-top:8px">錯題本 ${Object.keys(st.wrong).length} 題（答對一次就移出）</p>
          <button class="btn sm" id="trReset">清空成績</button>
        </div>
      </div>`;
    this.bind();
  },
  feedback(r) {
    const q = TR.q, v = cellVal(r.grid, q.hand), fr = { r: v.r, c: v.c, a: v.a, f: trFold(v) }, a = TR.ans;
    const names = Object.fromEntries(trOptions(r));
    const label = { ok: ['pos', '✔ 正確'], half: ['', '△ 半對（混合頻率）'], bad: ['neg', '✘ 偏離'] }[a.res];
    const adj = myAdjGet(r.id, q.hand), mf = adj ? myAdjFreq(adj) : null;
    const bars = trOptions(r).map(([k, l]) => `<tr${k === a.k ? ' style="background:var(--panel2)"' : ''}><td>${l}</td><td style="width:50%"><div class="meter" style="margin:3px 0"><i style="width:${fr[k]}%;background:var(--${{ r: 'raise', c: 'call', a: 'allin', f: 'faint' }[k]})"></i></div></td><td>${r1(fr[k])}%</td>${mf ? `<td><b>${r1(mf[k])}%</b></td>` : ''}</tr>`).join('');
    const head = mf ? '<tr><th>動作</th><th></th><th>GTO</th><th>我的修正</th></tr>' : '';
    const mx = ALL_HANDS.map(h => cellHTML(h, cellVal(r.grid, h), h === q.hand)).join('');
    if (a.res !== 'ok' && !a.reason) a.reason = trReason(r, q);
    const top = trOptions(r).map(([k]) => k).sort((x, y) => fr[y] - fr[x])[0];
    return `<div class="dr-vs tr-vs"><div>你選 <span class="act ${TR_ACT[a.k]}">${names[a.k]}</span></div><div>GTO 最常 <span class="act ${TR_ACT[top]}">${names[top]}</span> ${r1(fr[top])}%</div><div class="${label[0]}">${label[1]}${a.byMine ? '（依你的修正）' : ''}</div></div>
      <div class="small muted" style="margin:8px 0 2px">GTO 在 ${q.hand} 的頻率：</div>
      <table class="t small">${head}${bars}</table>
      ${trHudAdviceHTML(r, q, a.k)}
      ${r.line.length ? `<div class="notice info small"><b>前因後果</b><ol class="tr-story">${trStory(r).map(t => `<li>${esc(t)}</li>`).join('')}</ol></div>` : ''}
      ${a.reason ? `<div class="notice small"><b>為什麼</b><br>${a.reason.join('<br>')}</div>` : ''}
      ${adj ? `<div class="notice info small">我的修正（${esc(adj.at.slice(0, 10))}）：${esc(adj.note || '（沒寫備註）')}</div>` : ''}
      ${trIsEst(r) && r.notes ? `<div class="notice small">${esc(r.notes)}</div>` : ''}
      <div class="row" style="margin:8px 0"><button class="btn pri" id="trNext">下一題（Enter）</button><button class="btn" id="trAI">📋 複製這題給 AI 討論</button>${typeof flagBtnHTML === 'function' ? flagBtnHTML() : ''}<button class="btn" id="trOpen">在範圍矩陣打開這張</button></div>
      ${myAdjForm(r, q.hand, a.k)}
      <label class="f small">我的想法（選填，會一起複製）<textarea id="trNote" rows="2" placeholder="例：實戰上這手我會跟，因為對手開很寬／BB 常棄牌">${esc(TR.note || '')}</textarea></label>
      <div class="matrix tr-mx">${mx}</div>
      <div class="small muted" style="margin-top:4px"><span style="color:var(--raise)">■</span> 加注　<span style="color:var(--allin)">■</span> 全下　<span style="color:var(--call)">■</span> 跟注　白框＝這題的手牌</div>`;
  },
  async answer(k) {
    if (TR.ans || !TR.q) return;
    const r = S.ranges.find(x => x.id === TR.q.rid), v = cellVal(r.grid, TR.q.hand);
    const grade = fr => { const mx = Math.max(...Object.values(fr)); return fr[k] >= mx - 5 || fr[k] >= 60 ? 2 : fr[k] >= 20 ? 1 : 0; };
    const g0 = grade({ r: v.r, c: v.c, a: v.a, f: trFold(v) }), adj = myAdjGet(r.id, TR.q.hand), g1 = adj ? Math.max(grade(myAdjFreq(adj)), myAdjFreq(adj)[k] > 0 ? 1 : 0) : -1; // 我特別加進去的動作，再小也至少算半對
    const res = ['bad', 'half', 'ok'][Math.max(g0, g1)];
    TR.ans = { k, res, byMine: g1 > g0 };
    const st = trStat(), pts = res === 'ok' ? 1 : res === 'half' ? .5 : 0, key = r.id + '§' + TR.q.hand;
    st.n++; st.score += pts; st.streak = res === 'ok' ? st.streak + 1 : 0; st.best = Math.max(st.best, st.streak);
    const s = st.bySpot[r.spot] ||= { n: 0, score: 0 }; s.n++; s.score += pts;
    st.hist.push({ t: `${r.effBB} ${r.position} ${r.spot}`, hand: TR.q.hand, res, rid: r.id }); st.hist = st.hist.slice(-200);
    if (res === 'ok') delete st.wrong[key]; else st.wrong[key] = (st.wrong[key] || 0) + 1;
    await setSetting('trainStat', st);
    go('train');
    if (res === 'ok' && trCfg().autoNext) {
      TR.timer = setTimeout(() => { if (current === 'train' && TR.ans) this.next(); }, 3000);
      const fb = $('#trFb'); if (fb) fb.insertAdjacentHTML('afterbegin', '<div class="small muted" id="trCount">3 秒後自動下一題，點這裡或畫面任何地方取消</div>');
    }
  },
  next() { clearTimeout(TR.timer); TR.note = ''; TR.msg = trNew(); go('train'); },
  bind() {
    const self = this;
    const save = async () => {
      const c = { g: $('#trG').value, pos: $('#trPos').value, spot: $('#trSpot').value, mode: $('#trMode').value, est: $('#trEst').checked, autoNext: $('#trAuto').checked };
      await setSetting('trainCfg', c); self.next();
    };
    ['#trG', '#trPos', '#trSpot', '#trMode', '#trEst'].forEach(s => $(s).onchange = save);
    $('#trAuto').onchange = async () => { await setSetting('trainCfg', Object.assign(trCfg(), { autoNext: $('#trAuto').checked })); };
    $$('[data-tra]').forEach(b => b.onclick = () => self.answer(b.dataset.tra));
    const n = $('#trNext'); if (n) n.onclick = () => self.next();
    const ai = $('#trAI'); if (ai) ai.onclick = () => { TR.note = $('#trNote').value; copyText(trAIText()); };
    const nt = $('#trNote'); if (nt) nt.oninput = () => TR.note = nt.value;
    if (TR.ans && typeof flagBind === 'function') flagBind($('#trFb'), { page: 'train', rid: TR.q.rid, hand: TR.q.hand, mine: TR.ans.k, res: TR.ans.res },
      () => { TR.note = $('#trNote').value; return trAIText(); }, () => $('#trNote').value);
    bindMyAdj(() => go('train'));
    $$('[data-adjdel]').forEach(b => b.onclick = async () => { await myAdjSave(...b.dataset.adjdel.split('§'), null); go('train'); });
    const o = $('#trOpen'); if (o) o.onclick = () => { const r = S.ranges.find(x => x.id === TR.q.rid); RS.cur = structuredClone(r); go('ranges'); };
    $('#trReset').onclick = async () => { if (!confirm('清空翻前訓練的成績與錯題本？')) return; await setSetting('trainStat', {}); go('train'); };
    const stop = () => { if (TR.timer) { clearTimeout(TR.timer); TR.timer = null; const t = $('#trCount'); if (t) t.textContent = '已取消自動下一題，慢慢看、改修正或寫想法；好了按「下一題」。'; } };
    $('#main').onpointerdown = e => { if (current === 'train' && !e.target.closest('#trNext')) stop(); }; // 用屬性指定，重畫時不會累積
    $('#main').onfocusin = () => { if (current === 'train') stop(); };
    document.onkeydown = e => {
      if (current !== 'train' || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if ((e.key === 'Enter' || e.key === ' ') && TR.ans) { e.preventDefault(); self.next(); return; }
      const i = +e.key - 1, opts = TR.q && !TR.ans ? trOptions(S.ranges.find(x => x.id === TR.q.rid)) : [];
      if (opts[i]) { e.preventDefault(); self.answer(opts[i][0]); }
    };
  }
};

/* 複製這題給 AI：情境、手牌、GTO 頻率、相鄰手牌、範圍概況、來源，方便討論「為什麼不是跟注」 */
function trAIText() {
  const q = TR.q, r = S.ranges.find(x => x.id === q.rid), a = TR.ans; if (!r) return '';
  const opts = trOptions(r), names = Object.fromEntries(opts);
  const fmt = h => { const v = cellVal(r.grid, h), f = { r: v.r, c: v.c, a: v.a, f: trFold(v) }; return opts.filter(([k]) => f[k] > 0).map(([k, l]) => `${l} ${r1(f[k])}%`).join('／') || '棄牌 100%'; };
  const sm = rangeSummary(r.grid);
  const acted = ALL_HANDS.filter(h => { const v = cellVal(r.grid, h); return v.r + v.c + v.a > 0; });
  const reach = trReach(r);
  return `請幫我討論一題翻前訓練。我覺得實戰上的打法和這張範圍不一樣，想知道為什麼、什麼情況下可以偏離。

## 題目
- 範圍：${rangeTitle(r)}${trIsEst(r) ? `（⚠ 這張是 Claude ${trEstTag(r)}）` : ''}
- 人數 ${r.players} 人、有效籌碼 ${r.effBB}、賽制 ${r.format}
- 行動：${trLineText(r)}，輪到 ${r.position}
- 前因後果：${trStory(r).join(' ')}
- 可選動作：${opts.map(o => o[1]).join('／')}
- 我的手牌：${q.cards.map(cardStr).join(' ')}（${q.hand}）
- 範圍 id：${r.id}（討論確認後，請 Claude 依這個 id 和手牌寫進「我的修正.json」）

## 範圍給的答案
- ${q.hand}：${fmt(q.hand)}
- 我選：${a ? names[a.k] : '（未作答）'}${myAdjGet(r.id, q.hand) ? `\n- 我目前的修正：${myAdjShort(myAdjGet(r.id, q.hand))}；備註：${myAdjGet(r.id, q.hand).note || '（無）'}` : ''}${a ? `（${{ ok: '判正確', half: '判半對', bad: '判偏離' }[a.res]}）` : ''}
- 相鄰手牌：${TR_NB[q.hand].map(h => `${h} ${fmt(h)}`).join('；')}

## 這張範圍的概況
- 加注 ${pct(sm.r)}、跟注 ${pct(sm.c)}、全下 ${pct(sm.a)}、棄牌 ${pct(sm.f)}（佔全部 1326 組${reach ? '；這個節點 Hero 之前已行動，只有部分手牌走得到這裡' : ''}）
- 有動作的手牌：${formatRange(Object.fromEntries(acted.map(h => { const v = cellVal(r.grid, h); return [h, r1(v.r + v.c + v.a)]; })))}
- 來源：${r.source || '（未填）'}
${r.notes ? `- 註記：${r.notes}` : ''}

## 我的想法
${(TR.note || '').trim() || '（未填）'}

請回答：
1. 這手在這個情境為什麼是這個頻率（賠率、位置、後面還有幾個人、籌碼深度、阻擋牌）？
2. 我們是跟人打，不是跟電腦打：常見玩家池（例如 N8 微級別）在這個情境的實際範圍通常和 GTO 差在哪？什麼樣的對手或情況（開池太寬、常棄牌、跟注站、ICM、賞金）可以改成我想的打法？對手範圍要多寬才划算？
3. 有沒有可能是範圍轉錄錯誤（截圖量測或推論）？如果懷疑，請說明哪裡不合理，我回 GTO Wizard 截圖核對。
不要編造 solver 精確數字；沒有依據的請標「推論」。`.replace(/\n{3,}/g, '\n\n');
}

/* ===== 我的修正：在 GTO 範圍上，針對單一手牌存「我的頻率＋備註」，不覆蓋 GTO 原始資料 ===== */
const myAdjAll = () => S.settings.myAdj || {};
const myAdjGet = (rid, h) => (myAdjAll()[rid] || {})[h] || null;
const myAdjFreq = a => ({ r: +a.r || 0, c: +a.c || 0, a: +a.a || 0, f: Math.max(0, 100 - (+a.r || 0) - (+a.c || 0) - (+a.a || 0)) });
const ADJ_NAME = { r: '加注', c: '跟注', a: '全下', f: '棄牌' };
const myAdjShort = a => { const f = myAdjFreq(a); return ['a', 'r', 'c', 'f'].filter(k => f[k] > 0).map(k => `${ADJ_NAME[k]} ${r1(f[k])}%`).join('／'); };
function myAdjList() {
  const out = []; for (const rid in myAdjAll()) for (const h in myAdjAll()[rid]) out.push({ rid, hand: h, adj: myAdjAll()[rid][h], r: S.ranges.find(x => x.id === rid) });
  return out.sort((a, b) => (b.adj.at || '').localeCompare(a.adj.at || ''));
}
async function myAdjSave(rid, h, val) {
  const all = structuredClone(myAdjAll()), keep = {};
  for (const id in all) for (const x in all[id]) if (!(id === rid && x === h)) (keep[id] ||= {})[x] = all[id][x];
  if (val) (keep[rid] ||= {})[h] = val;
  await setSetting('myAdj', keep);
}
/* 修正表單：預填既有修正；沒有的話從 GTO 出發，你選的動作若是 0% 先給 10%（從棄牌或最大動作扣） */
function myAdjForm(r, h, chosen) {
  const opts = trOptions(r).filter(([k]) => k !== 'f'), ex = myAdjGet(r.id, h), v = cellVal(r.grid, h);
  let f = ex ? myAdjFreq(ex) : { r: v.r, c: v.c, a: v.a, f: trFold(v) };
  if (!ex && chosen && chosen !== 'f' && f[chosen] === 0) {
    const from = f.f >= 10 ? 'f' : ['r', 'c', 'a', 'f'].sort((x, y) => f[y] - f[x])[0];
    f = { ...f, [chosen]: 10, [from]: f[from] - 10 };
  }
  const gto = trOptions(r).map(([k, l]) => `${l} ${r1({ r: v.r, c: v.c, a: v.a, f: trFold(v) }[k])}%`).join('／');
  return `<details class="card" style="margin:8px 0;padding:10px"><summary><b>✏ 上傳我的修正</b> <span class="small muted">討論後覺得合理，就給這手一點頻率並寫備註。不會改到 GTO 原始資料，只是另外記一筆「我的版本」。</span></summary>
    <div class="row" style="margin-top:8px;align-items:flex-end" data-adjform="${esc(r.id)}§${esc(h)}">
      ${opts.map(([k, l]) => `<label class="f">${l} %<input type="number" min="0" max="100" step="1" style="width:80px" data-adjk="${k}" value="${r1(f[k])}"></label>`).join('')}
      <span class="small">棄牌 <b data-adjfold>${r1(f.f)}</b>%</span>
    </div>
    <label class="f" style="margin-top:6px">備註（為什麼這樣改：對手類型、玩家池、ICM…）<textarea rows="2" data-adjnote placeholder="例：N8 微級別 BB 常棄牌，CO 開池可以多加 K9o">${esc(ex ? ex.note : (TR.note || ''))}</textarea></label>
    <div class="row" style="margin-top:6px"><button class="btn pri sm" data-adjsave>儲存修正</button>${ex ? `<button class="btn sm" data-adjdel="${esc(r.id)}§${esc(h)}">移除這筆修正</button>` : ''}<span class="small muted">GTO：${esc(gto)}</span></div></details>`;
}
function bindMyAdj(after) {
  $$('[data-adjform]').forEach(box => {
    const card = box.closest('details'), [rid, h] = box.dataset.adjform.split('§');
    const sum = () => $$('[data-adjk]', box).reduce((n, i) => n + (+i.value || 0), 0);
    $$('[data-adjk]', box).forEach(i => i.oninput = () => { const fo = 100 - sum(); $('[data-adjfold]', box).textContent = r1(fo); $('[data-adjfold]', box).style.color = fo < 0 ? 'var(--raise)' : ''; });
    $('[data-adjsave]', card).onclick = async () => {
      if (sum() > 100.001) return toast('加總超過 100%');
      const val = { r: 0, c: 0, a: 0, note: $('[data-adjnote]', card).value.trim(), at: new Date().toISOString() };
      $$('[data-adjk]', box).forEach(i => val[i.dataset.adjk] = Math.max(0, +i.value || 0));
      await myAdjSave(rid, h, val); toast('已存成我的修正'); after && after();
    };
  });
}
/* 範圍矩陣頁：列出這張範圍的修正 */
function myAdjRangeHTML(r) {
  const m = r && myAdjAll()[r.id]; if (!m || !Object.keys(m).length) return '';
  return `<div class="card" style="border-color:var(--p3)"><h2 style="margin:0 0 6px">我的修正（${Object.keys(m).length} 手）<span class="tag approx">我的版本，不是 GTO</span></h2>
    <table class="t small">${Object.entries(m).map(([h, a]) => { const v = cellVal(r.grid, h); return `<tr><td><b>${h}</b></td><td class="faint">GTO：${['a', 'r', 'c'].filter(k => v[k]).map(k => ADJ_NAME[k] + ' ' + r1(v[k]) + '%').join('／') || '棄牌 100%'}</td><td>我的：${esc(myAdjShort(a))}</td><td class="small muted">${esc(a.note || '')}</td></tr>`; }).join('')}</table></div>`;
}

/* ===== 題目的「前因後果」與答錯時的原因（2026-11-24） ===== */
const trLK = L => L.map(a => a.p + a.a + (a.a === 'r' ? +a.x : '')).join(',');
function trNode(r, pos, line) { return S.ranges.find(x => trGroup(x) === trGroup(r) && x.position === pos && Array.isArray(x.line) && trLK(x.line) === trLK(line)); }
/* 某人在 line[i] 這個動作的範圍：手牌 → 權重（這個動作的頻率 × 他走到這裡的比例） */
function trActRange(r, i) {
  const L = r.line, a = L[i], node = trNode(r, a.p, L.slice(0, i)); if (!node) return null;
  const k = a.a === 'r' ? 'r' : a.a === 'a' ? 'a' : 'c';
  const j = L.slice(0, i).map(x => x.p).lastIndexOf(a.p);   // 他之前有沒有行動過
  const par = j >= 0 ? trActRange(r, j) : null;
  const out = {};
  ALL_HANDS.forEach(h => { const w = (cellVal(node.grid, h)[k] || 0) * (par ? (par[h] || 0) / 100 : 1); if (w > 0) out[h] = w; });
  return out;
}
const trShare = m => m ? Object.entries(m).reduce((n, [h, w]) => n + comboCount(h) * w / 100, 0) / 1326 : 0;
function trRangeWords(m) {
  const sh = trShare(m); if (!m) return '';
  if (sh > 0.08) return `約佔全部手牌 ${pct(sh, 0)}`;
  return `約 ${pct(sh, 1)}：${formatRange(Object.fromEntries(Object.entries(m).filter(([, w]) => w >= 25).map(([h, w]) => [h, w >= 99.5 ? 100 : Math.round(w)])))}`;
}
function trStory(r) {
  const L = r.line, out = [];
  if (!L.length) return [`前面都棄牌，輪到你在 ${r.position} 決定要不要${r.position === 'SB' ? '進池' : '開池'}。`];
  let nr = 0, prev = 1;
  L.forEach((a, i) => {
    const m = trActRange(r, i), rw = trRangeWords(m), tail = rw ? `（${rw}）` : '';
    const blind = a.p === 'SB' || a.p === 'BB';
    if (a.a === 'c') out.push(nr === 0 ? `${a.p} limp：便宜看翻牌，混了中段牌和一部分想反加的強牌${tail}。` : `${a.p} 跟注 ${prev}BB${tail}。`);
    else if (a.a === 'a') out.push(`${a.p} 全下${tail}。`);
    else {
      const x = +a.x, mult = r1(x / prev);
      if (nr === 0) out.push(L.slice(0, i).some(b => b.a === 'c') ? `${a.p} 對 limp 加注到 ${x}BB：隔離，價值牌加上一些想搶底池的牌${tail}。`
        : `${a.p} 開 ${x}BB：${['CO', 'BTN', 'SB'].includes(a.p) ? '後位偷盲，範圍寬' : '前面都棄牌，正常開池'}${tail}。`);
      else if (nr === 1) out.push(`${a.p} 3-bet 到 ${x}BB（${mult} 倍）：${blind ? '盲注反擊偷盲' : '有位置的 3-bet'}，強牌加上有 A／K 阻擋或好打的同花牌${tail}。`);
      else if (nr === 2) out.push(`${a.p} 4-bet 到 ${x}BB（3-bet 的 ${mult} 倍）：範圍表的平衡打法${tail}，含 A／K 同花的詐唬；N8 微級別實戰很少 4-bet，出現時多半只有 QQ+、AK。`);
      else out.push(`${a.p} 再加注到 ${x}BB（${mult} 倍）：幾乎只剩最強的牌${tail}。`);
      nr++; prev = x;
    }
  });
  out.push(`輪到你（${r.position}）。`);
  return out;
}
/* 底池與跟注金額（BB）：盲注＋前注（浩CASH 每人 0.5BB；MTT 約 1BB 大盲前注）＋每個人最後投入 */
function trPot(r) {
  const ante = r.format === '浩CASH' ? 0.5 * r.players : r.format === 'MTT' ? 1 : 0, put = { SB: 0.5, BB: 1 }; let lvl = 1;
  r.line.forEach(a => { if (a.a === 'r') { lvl = +a.x; put[a.p] = lvl; } else if (a.a === 'c') put[a.p] = lvl; else if (a.a === 'a') { lvl = parseFloat(r.effBB) || lvl; put[a.p] = lvl; } });
  const mine = put[r.position] || 0, call = Math.max(0, lvl - mine), pot = ante + Object.values(put).reduce((s, v) => s + v, 0);
  return { pot, call, need: call ? call / (pot + call) : 0 };
}
/* 答錯（或半對）時的原因：面對下注就算「你的牌對他這條線的勝率」vs「跟注需要的勝率」；沒面對下注就說範圍寬度與相鄰手牌 */
function trReason(r, q) {
  const L = r.line, v = cellVal(r.grid, q.hand), name = { r: '加注', c: '跟注', a: '全下', f: '棄牌' };
  const best = Object.entries({ r: v.r, c: v.c, a: v.a, f: trFold(v) }).sort((a, b) => b[1] - a[1])[0][0];
  const nb = TR_NB[q.hand].map(h => { const x = cellVal(r.grid, h); const k = Object.entries({ r: x.r, c: x.c, a: x.a, f: trFold(x) }).sort((a, b) => b[1] - a[1])[0]; return `${h} ${name[k[0]]}`; }).join('、');
  // 對手直接全下（a）也算面對下注，否則「跟全下」答錯時不會算勝率與賠率
  const li = L.some(a => a.a === 'r' || a.a === 'a') ?Math.max(...L.map((a, i) => a.a !== 'c' && a.p !== r.position ? i : -1)) : -1;
  const lines = [];
  if (li >= 0 && L[li].p !== r.position) {
    const m = trActRange(r, li), P = trPot(r), nrs = L.slice(0, li + 1).filter(a => a.a !== 'c').length;
    const e = m ? equityVsRange(q.cards, [], m, 5000) : null;
    if (m) lines.push(`${L[li].p} 這條線在範圍表裡${trRangeWords(m) ? '（' + trRangeWords(m) + '）' : ''}，${q.hand} 對它的翻牌前勝率約 <b>${e ? pct(e.eq, 0) : '—'}</b>。`);
    const ev = nrs >= 3 && L[li].a === 'r' ?equityVsRange(q.cards, [], parseRange('QQ+,AKs,AKo'), 5000) : null;
    if (ev) lines.push(`如果他像 N8 多數人一樣只拿 QQ+、AK 4-bet，${q.hand} 的勝率約 <b>${pct(ev.eq, 0)}</b>。`);
    lines.push(`你要跟 ${r1(P.call)}BB，跟完底池約 ${r1(P.pot + P.call)}BB${r.format === '浩CASH' ? '（含前注）' : ''}，需要約 <b>${pct(P.need, 0)}</b> 勝率。` +
      (e || ev ? ((ev || e).eq < P.need ? '勝率不夠，跟注長期虧。' : L[li].a === 'a' ? '勝率夠跟：對手已全下，後面沒有行動，勝率高於門檻就該跟（比賽另要考慮 ICM）。' : '勝率夠跟，但還要看位置和後面籌碼：沒位置、籌碼深時，勝率要再多一些才划算。') : ''));
    if (TR.ans?.k === 'a' || TR.ans?.k === 'r') lines.push('你選加注／全下：對手會繼續的只剩他範圍裡最強的那部分，你的牌要能贏那一段才划算。');
  } else {
    const s = rangeSummary(r.grid);
    lines.push(`這張範圍${r.line.length ? '在這裡' : ''}進池約 ${pct(1 - s.f, 0)}，${q.hand} 的答案是「${name[best]}」${v.r + v.c + v.a > 0 && trFold(v) > 0 ? '（混合頻率，在邊界上）' : ''}。`);
  }
  lines.push(`相鄰手牌：${nb}。邊界通常由高牌、同花、連接性決定。`);
  if (trIsEst(r)) lines.push('這張是推論範圍，原因細節看下方註記；覺得不合理就複製給 AI 討論。');
  return lines;
}
