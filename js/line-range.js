/* 依下注線組範圍：依目前公牌把對手所有組合分成牌型類別（已扣公牌與 Hero 手牌），
   使用者勾選「這條下注線會有哪些牌」，再算 Hero 勝率；河牌另算「需要多少詐唬組合」。全部是精確計數。 */
'use strict';
const LINE_CATS = [
  ['nuts', '葫蘆以上'], ['flush', '同花'], ['straight', '順子'], ['set', '暗三條'], ['trips', '明三條（公對＋一張）'], ['two', '兩對'],
  ['over', '超對'], ['topG', '頂對（踢腳 T 以上）'], ['topW', '頂對（踢腳 9 以下）'], ['mid', '中低對'],
  ['fd', '同花聽牌'], ['sd', '順子聽牌（含卡順）'], ['air', '高牌空氣']
];
const LINE_CAT_NAME = Object.fromEntries(LINE_CATS);
/* 不分同花／不同花的類別名：AK、TT */
function rankClass(c1, c2) { let a = c1 >> 2, b = c2 >> 2; if (a < b) [a, b] = [b, a]; return RCHAR[a] + RCHAR[b]; }

/* 單一組合在這個牌面的類別 */
function lineCatOf(cb, board) {
  const sc = evalHand([...cb, ...board]), cat = catOf(sc);
  if (cat >= 6) return 'nuts';
  if (cat === 5) return 'flush';
  if (cat === 4) return 'straight';
  const br = board.map(c => c >> 2), cnt = {}; br.forEach(r => cnt[r] = (cnt[r] || 0) + 1);
  const top = Math.max(...br), [h1, h2] = cb.map(c => c >> 2);
  if (cat === 3) return h1 === h2 ? 'set' : 'trips';
  const hits = [h1, h2].filter((r, i, a) => cnt[r] && a.indexOf(r) === i);
  if (h1 !== h2 && hits.length === 2) return 'two';
  if (h1 === h2 && !cnt[h1]) return h1 > top ? 'over' : 'mid';
  if (hits.length === 1) {
    const r = hits[0], kick = r === h1 ? h2 : h1;
    if (r === top) return kick >= 8 ? 'topG' : 'topW'; // 8 = T
    return 'mid';
  }
  if (board.length < 5) {
    const all = [...cb, ...board], suits = [0, 0, 0, 0]; all.forEach(c => suits[c & 3]++);
    if (suits.some((n, s) => n === 4 && cb.some(c => (c & 3) === s))) return 'fd';
    let mask = 0; all.forEach(c => mask |= 1 << (c >> 2));
    let bm = 0; board.forEach(c => bm |= 1 << (c >> 2));
    for (let r = 0; r < 13; r++) if (!(mask & (1 << r)) && straightHigh(mask | (1 << r)) >= 0 && straightHigh(bm | (1 << r)) < 0) return 'sd';
  }
  return 'air';
}
/* 所有可能組合依類別分組：{cat: {cls: [[c1,c2],...]}} */
function lineGroups(hero, board) {
  const dead = new Set([...hero, ...board]), g = {};
  for (let a = 0; a < 52; a++) for (let b = a + 1; b < 52; b++) {
    if (dead.has(a) || dead.has(b)) continue;
    const cb = [b, a], k = lineCatOf(cb, board), cls = rankClass(a, b);
    ((g[k] ||= {})[cls] ||= []).push(cb);
  }
  return g;
}
const LINE_RANK_ORDER = c => -(RCHAR.indexOf(c[0]) * 13 + RCHAR.indexOf(c[1]));
function lineSelKey(hero, board) { return [...hero, ...board].join('-'); }
function lineSelected(f, g) {
  const sel = f.lineSel?.sel || {}, out = [];
  for (const k in g) for (const cls in g[k]) if (sel[k + '|' + cls]) out.push(...g[k][cls].map(cb => ({ cb, k, cls })));
  return out;
}
/* Hero 對勾選組合的勝率：轉牌、河牌窮舉，翻牌蒙地卡羅 */
function equityVsCombos(hero, board, list) {
  if (!list.length) return null;
  let win = 0, tie = 0, n = 0;
  const judge = (v, b) => { const hs = evalHand([...hero, ...b]), vs = evalHand([...v, ...b]); if (hs > vs) win++; else if (hs === vs) tie++; n++; };
  if (board.length === 5) list.forEach(x => judge(x.cb, board));
  else if (board.length === 4) list.forEach(x => { const used = new Set([...hero, ...board, ...x.cb]); for (let c = 0; c < 52; c++) if (!used.has(c)) judge(x.cb, [...board, c]); });
  else for (let it = 0; it < 30000; it++) {
    const x = list[(Math.random() * list.length) | 0], used = new Set([...hero, ...board, ...x.cb]), b = board.slice();
    while (b.length < 5) { const c = (Math.random() * 52) | 0; if (!used.has(c)) { used.add(c); b.push(c); } }
    judge(x.cb, b);
  }
  const eq = (win + tie / 2) / n;
  return { eq, win: win / n, tie: tie / n, n, exact: board.length >= 4, se: board.length >= 4 ? 0 : Math.sqrt(eq * (1 - eq) / n), combos: list.length };
}
/* 河牌：勾選範圍裡的價值／平分／詐唬，與「需要多少詐唬」 */
function riverBluffMath(hero, board, list, p) {
  const by = { value: {}, tie: {}, bluff: {} }; let v = 0, t = 0, b = 0;
  const hs = evalHand([...hero, ...board]);
  list.forEach(x => { const vs = evalHand([...x.cb, ...board]); const k = vs > hs ? 'value' : vs === hs ? 'tie' : 'bluff'; by[k][x.cls] = (by[k][x.cls] || 0) + 1; if (k === 'value') v++; else if (k === 'tie') t++; else b++; });
  return { v, t, b, by, p, need: p < 1 ? v * p / (1 - p) : Infinity };
}
const fmtCls = m => Object.entries(m).sort((a, b) => LINE_RANK_ORDER(a[0]) - LINE_RANK_ORDER(b[0])).map(([c, n]) => `${c} ${n}`).join('、');

function lineRangeState() {
  const f = RV.f, hero = parseCards(f.heroCards), board = eqBoard();
  if (hero.length !== 2 || board.length < 3) return null;
  const key = lineSelKey(hero, board);
  if (!f.lineSel || f.lineSel.key !== key) f.lineSel = { key, sel: {} };
  const g = lineGroups(hero, board), list = lineSelected(f, g);
  const P = +f.potBB || 0, C = f.callBB === '' ? +f.betBB || 0 : +f.callBB || 0, p = C > 0 ? C / (P + C) : null;
  return { f, hero, board, g, list, p, P, C };
}
function lineRangeHTML() {
  const s = lineRangeState();
  if (!s) return '';
  const { f, hero, board, g, list, p } = s, sel = f.lineSel.sel;
  const rows = LINE_CATS.filter(([k]) => g[k]).map(([k, name]) => {
    const cls = Object.keys(g[k]).sort((a, b) => LINE_RANK_ORDER(a) - LINE_RANK_ORDER(b));
    const tot = cls.reduce((n, c) => n + g[k][c].length, 0), on = cls.filter(c => sel[k + '|' + c]).length;
    return `<tr><td style="white-space:nowrap"><label><input type="checkbox" data-lcat="${k}" ${on === cls.length ? 'checked' : ''}> <b>${name}</b></label><div class="small muted">${tot} 組${on && on < cls.length ? `｜已選 ${on} 類` : ''}</div></td>
      <td>${cls.map(c => `<button class="btn sm ${sel[k + '|' + c] ? 'pri' : ''}" data-lcls="${k}|${c}" style="margin:2px;padding:2px 7px">${c} <span class="small">${g[k][c].length}</span></button>`).join('')}</td></tr>`;
  }).join('');
  let res = '';
  if (list.length) {
    const e = equityVsCombos(hero, board, list); RV.lineEq = e;
    res += `<div class="stat" style="margin-top:10px"><div class="k">${cardsHTML(hero)} 對勾選的 ${list.length} 組（已扣阻擋牌）｜公牌 ${cardsHTML(board)}</div>
      <div class="v">${pct(e.eq)} ${e.exact ? '<span class="tag exact">窮舉精確</span>' : `<span class="small muted">±${pct(1.96 * e.se)}（95%）</span>`}</div>
      <div class="small muted">贏 ${pct(e.win)}｜平 ${pct(e.tie)}${p != null ? `｜跟注需要 ${pct(p)}：<b class="${e.eq >= p ? 'pos' : 'neg'}">${e.eq >= p ? '夠跟' : '不夠跟'}</b>` : ''}</div></div>`;
    if (board.length === 5 && p != null) {
      const r = riverBluffMath(hero, board, list, p); RV.lineRiver = r;
      res += `<h3>河牌：需要多少詐唬組合</h3><table class="t small">
        <tr><td>價值（贏 Hero）</td><td><b>${r.v} 組</b></td><td class="faint">${fmtCls(r.by.value) || '—'}</td></tr>
        <tr><td>平分（不算價值、也不算詐唬）</td><td>${r.t} 組</td><td class="faint">${fmtCls(r.by.tie) || '—'}</td></tr>
        <tr><td>勾選裡 Hero 贏的（詐唬）</td><td>${r.b} 組</td><td class="faint">${fmtCls(r.by.bluff) || '—'}</td></tr></table>
        <p><b>需要詐唬組合數 ＝ 價值 ${r.v} × ${pct(p)} ÷ (1 − ${pct(p)}) ≈ ${r1(r.need)} 組</b></p>
        <p class="small">${r.b >= r.need ? `勾選範圍裡的詐唬（${r.b} 組）已經達到 ${r1(r.need)} 組：對手這樣打的詐唬夠多，跟注不虧。` : `勾選範圍裡的詐唬只有 ${r.b} 組，少於需要的 ${r1(r.need)} 組：除非你相信對手還有更多沒勾的詐唬，否則跟注會虧。`}這條下注線還可能有哪些詐唬，回到上面把它們勾進來再看一次。</p>`;
    } else RV.lineRiver = null;
  } else { RV.lineEq = null; RV.lineRiver = null; }
  return `<div class="card" style="border-color:var(--p3)"><h2>依下注線組範圍 <span class="tag exact">組合數精確</span><span class="tag approx">勾哪些是你的判斷</span></h2>
    <p class="small muted" style="margin:0 0 6px">依目前公牌（${STREET_ZH[f.eqStreet] || ''}：${board.map(cardStr).join(' ')}）列出對手所有可能的牌，已扣掉公牌與你的手牌。想一想<b>對手走這條下注線會有哪些牌</b>，勾類別或點個別手牌，再看你對這個範圍的勝率。勾類別＝整類全選。</p>
    <div class="row small" style="margin-bottom:6px"><button class="btn sm" id="lineClear">全部清除</button><span class="muted">已勾 ${list.length} 組</span></div>
    <table class="t small">${rows}</table>${res}
    <p class="small faint">頂對的「踢腳」看另一張手牌：T 以上算好踢腳。聽牌只在翻牌、轉牌顯示；已經成牌的組合不會重複算進聽牌。</p></div>`;
}
function bindLineRange() {
  const box = $('#rvLine'); if (!box) return;
  const redraw = () => { box.innerHTML = lineRangeHTML(); bindLineRange(); };
  const s = () => RV.f.lineSel.sel;
  $$('[data-lcls]', box).forEach(b => b.onclick = () => { const k = b.dataset.lcls; if (s()[k]) delete s()[k]; else s()[k] = true; redraw(); });
  $$('[data-lcat]', box).forEach(b => b.onchange = () => {
    const st = lineRangeState(), k = b.dataset.lcat;
    Object.keys(st.g[k] || {}).forEach(c => { if (b.checked) s()[k + '|' + c] = true; else delete s()[k + '|' + c]; }); redraw();
  });
  const c = $('#lineClear', box); if (c) c.onclick = () => { RV.f.lineSel.sel = {}; redraw(); };
}
/* 給 AI／Markdown 的文字 */
function lineRangeText() {
  const s = lineRangeState(); if (!s || !s.list.length) return '';
  const byCat = {}; s.list.forEach(x => (byCat[x.k] ||= {})[x.cls] = (byCat[x.k][x.cls] || 0) + 1);
  const e = RV.lineEq || equityVsCombos(s.hero, s.board, s.list);
  const lines = [`\n## 依下注線組的對手範圍（我的判斷，組合數已扣阻擋牌）`, ...LINE_CATS.filter(([k]) => byCat[k]).map(([k, n]) => `- ${n}：${fmtCls(byCat[k])}`),
    `- 共 ${s.list.length} 組；Hero 勝率 ${pct(e.eq)}${e.exact ? '（窮舉）' : ''}${s.p != null ? `，跟注需要 ${pct(s.p)}` : ''}`];
  if (s.board.length === 5 && s.p != null) {
    const r = riverBluffMath(s.hero, s.board, s.list, s.p);
    lines.push(`- 河牌：價值 ${r.v} 組（${fmtCls(r.by.value)}）；平分 ${r.t} 組${r.t ? '（' + fmtCls(r.by.tie) + '）' : ''}；勾選裡的詐唬 ${r.b} 組`, `- 需要詐唬組合數 ＝ ${r.v} × ${pct(s.p)} ÷ (1 − ${pct(s.p)}) ≈ ${r1(r.need)} 組`);
  }
  return lines.join('\n');
}
