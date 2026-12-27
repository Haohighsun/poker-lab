/* 體檢分析的「範圍建議」：先選情境，再選牌面，把雙方翻前範圍放到這個牌面上算勝率，看哪一段該下、該過、該守。
   翻前範圍＝網站內建的 GTO Wizard 200BB 截圖；翻牌後的勝率、強牌比例、底池賠率、MDF 是直接算的。
   沒有 solver：每手牌該下百分之幾、用多大，這裡不給數字。 */
'use strict';
/* 情境：id、名稱、我的角色（agg＝翻前最後加注的人，def＝跟注的人）、[我的範圍, 部分]、[他的範圍, 部分]、實戰怎麼找、我翻牌後是不是最後動作 */
const CKR_G = 'gtow-cash9-200-';
const CKR_EP = ['UTG', 'UTG+1', 'UTG+2'], CKR_MP = ['LJ', 'HJ'];
const CKR_SPOTS = [
  ['btn', '我 BTN 開，BB 跟', 'agg', ['btn-rfi', 'r'], ['bb-btn3', 'c'], { t: 1, me: ['BTN'], vs: ['SB', 'BB'] }, 1],
  ['co', '我 CO 開，BB 跟', 'agg', ['co-rfi', 'r'], ['bb-co3', 'c'], { t: 1, me: ['CO'], vs: ['SB', 'BB'] }, 1],
  ['mp', '我中位開，BB 跟', 'agg', ['lj-rfi', 'r'], ['bb-lj2p5', 'c'], { t: 1, me: CKR_MP, vs: ['SB', 'BB'] }, 1],
  ['ep', '我前位開，BB 跟', 'agg', ['utg2-rfi', 'r'], ['bb-utg22p5', 'c'], { t: 1, me: CKR_EP, vs: ['SB', 'BB'] }, 1],
  ['sb', '我 SB 開，BB 跟', 'agg', ['sb-rfi', 'r'], ['bb-sb3p5', 'c'], { t: 1, me: ['SB'], vs: ['BB'] }, 0],
  ['bbbtn', '我 BB 跟，BTN 開', 'def', ['bb-btn3', 'c'], ['btn-rfi', 'r'], { t: 1, me: ['BB'], vs: ['BTN'] }, 0],
  ['bbco', '我 BB 跟，CO 開', 'def', ['bb-co3', 'c'], ['co-rfi', 'r'], { t: 1, me: ['BB'], vs: ['CO'] }, 0],
  ['bbmp', '我 BB 跟，中位開', 'def', ['bb-lj2p5', 'c'], ['lj-rfi', 'r'], { t: 1, me: ['BB'], vs: CKR_MP }, 0],
  ['bbep', '我 BB 跟，前位開', 'def', ['bb-utg22p5', 'c'], ['utg2-rfi', 'r'], { t: 1, me: ['BB'], vs: CKR_EP }, 0],
  ['bbsb', '我 BB 跟，SB 開', 'def', ['bb-sb3p5', 'c'], ['sb-rfi', 'r'], { t: 1, me: ['BB'], vs: ['SB'] }, 1],
  ['3bb', '我 BB 再加注，BTN 跟', 'agg', ['bb-btn3', 'r'], ['btn-btn3_bb16p5', 'c'], { t: 2, me: ['SB', 'BB'], vs: ['BTN', 'CO'] }, 0],
  ['3btn', '我 BTN 再加注，CO 跟', 'agg', ['btn-co3', 'r'], ['co-co3_btn10p5', 'c'], { t: 2, me: ['BTN', 'CO'], vs: ['CO', ...CKR_MP, ...CKR_EP] }, 1],
  ['c3bb', '我 BTN 開，跟 BB 再加注', 'def', ['btn-btn3_bb16p5', 'c'], ['bb-btn3', 'r'], { t: 2, me: ['BTN', 'CO'], vs: ['SB', 'BB'] }, 1],
];
const CKR_BOARDS = ['Ah 8d 3c', 'Ah Jh 6c', 'Kh 7d 2c', 'Qs Jd 8s', 'Jh 7d 4c', '9h 8h 6c', '7h 5d 2c', 'Kh 7d 7c', 'Ks 8s 3s'];
/* 勝率分四段 */
const CKR_SEG = [['a', '強牌段', 0.7], ['b', '中上段', 0.5], ['c', '中下段', 0.35], ['d', '弱牌段', 0]];
const ckrSeg = e => CKR_SEG.findIndex(s => e >= s[2]);
const CKR = { spot: 'btn', board: CKR_BOARDS[2], size: 0.33, cell: '', eq: new Map(), mine: new Map(), run: 0 };

function ckrWeights([id, part]) {
  const r = S.ranges.find(x => x.id === CKR_G + id), o = {}; if (!r) return null;
  for (const h of ALL_HANDS) { const v = cellVal(r.grid, h), w = (part === 'c' ? v.c : v.r + v.a) / 100; if (w >= 0.02) o[h] = w; }
  return o;
}
const ckrCombos = (o, b) => Object.entries(o).flatMap(([h, w]) => classCombos(h).filter(x => !b.includes(x[0]) && !b.includes(x[1])).map(x => ({ h, w, x, e: 0, n: 0 })));
/* 我的每一組牌對他整個範圍的勝率。河牌、轉牌全部算完；翻牌抽固定的一批轉牌＋河牌（同一個牌面每次結果都一樣） */
function ckrEquity(me, op, b, runs) {
  const left = []; for (let c = 0; c < 52; c++) if (!b.includes(c)) left.push(c);
  let list; if (b.length === 5) list = [[]]; else if (b.length === 4) list = left.map(c => [c]);
  else { let s = 7; const rnd = n => (s = s * 16807 % 2147483647) % n; list = []; while (list.length < runs) { const p = left[rnd(left.length)], q = left[rnd(left.length)]; if (p !== q) list.push([p, q]); } }
  for (const add of list) {
    const all = [...b, ...add], live = L => L.filter(z => { if (add.includes(z.x[0]) || add.includes(z.x[1])) return false; z.s = evalHand([z.x[0], z.x[1], ...all]); return true; });
    const A = live(me), B = live(op);
    for (const m of A) { const [p, q] = m.x; let e = 0, n = 0; for (const y of B) { if (y.x[0] === p || y.x[0] === q || y.x[1] === p || y.x[1] === q) continue; n += y.w; e += m.s > y.s ? y.w : m.s === y.s ? y.w / 2 : 0; } m.e += e; m.n += n; }
  }
}
/* 整個情境＋牌面的結果 */
function ckrRead(sp, bt) {
  const key = sp[0] + '|' + bt; if (CKR.eq.has(key)) return CKR.eq.get(key);
  const b = parseCards(bt), W = ckrWeights(sp[3]), V = ckrWeights(sp[4]); if (!W || !V) return null;
  const me = ckrCombos(W, b), op = ckrCombos(V, b); if (!me.length || !op.length) return null; ckrEquity(me, op, b, 250);
  const tot = me.reduce((t, m) => t + m.w, 0), cell = {}; let e = 0, n = 0;
  for (const m of me) {
    e += m.e * m.w; n += m.n * m.w; const k = ckClass(m.x, b), c = cell[m.h] ??= { h: m.h, w: 0, e: 0, n: 0, dr: 0, k: 0 };
    c.w += m.w; c.e += m.e; c.n += m.n; if (k === 2) c.dr += m.w; c.k += m.w;
  }
  const list = Object.values(cell).filter(c => c.n).map(c => ({ ...c, eq: c.e / c.n })).sort((x, y) => y.eq - x.eq);
  const nut = L => { const t = L.reduce((p, m) => p + m.w, 0); return L.filter(m => ckClass(m.x, b) >= 6).reduce((p, m) => p + m.w, 0) / t; };
  const d = { list, tot, eq: e / n, nutMe: nut(me), nutOp: nut(op), seg: CKR_SEG.map((_, i) => list.filter(c => ckrSeg(c.eq) === i)) };
  CKR.eq.set(key, d); return d;
}
/* 手牌清單縮寫：99–22、KTs–K8s、AK */
function ckrShort(hs) {
  const set = new Set(hs), out = [], R = RANKS;
  const run = (names, join) => { let s = -1; for (let i = 0; i <= names.length; i++) { const on = i < names.length && set.has(names[i]); if (on && s < 0) s = i; if (!on && s >= 0) { out.push(i - 1 === s ? names[s] : `${names[s]}–${names[i - 1]}`); s = -1; } } };
  run([...R].map(r => r + r)); for (let i = 0; i < 12; i++) for (const t of ['s', 'o']) run([...R].slice(i + 1).map(r => R[i] + r + t));
  return out.join('、');
}
/* 誰占優勢的一句話（算出來的）＋怎麼打（通用原則） */
function ckrPlan(sp, d) {
  const e = d.eq - 0.5, nt = d.nutMe - d.nutOp, who = e > 0.02 ? '你的範圍勝率較高' : e < -0.02 ? '他的範圍勝率較高' : '兩邊勝率差不多', nw = nt > 0.015 ? '最強的牌你比較多' : nt < -0.015 ? '最強的牌他比較多' : '最強的牌兩邊差不多';
  const agg = sp[2] === 'agg';
  const how = agg
    ? (nt > 0.015 ? (e > -0.02 ? '可以常下注。強牌段配好聽牌，有本錢用大尺寸。' : '強牌段配好聽牌下注，可以用大尺寸；中段多過牌。')
      : nt < -0.015 ? '多過牌。只拿強牌段和好聽牌下注，尺寸別放大，被加注就要小心。'
      : e > 0.02 ? '適合常下小注，不急著放大底池。' : '挑著下。強牌段和好聽牌下注，中段過牌控制底池。')
    : (nt > 0.015 ? '他下注時可以多守，強牌段和好聽牌可以加注。' : nt < -0.015 ? '以跟注為主，少加注；下一條街沒進步就要能放。' : '照賠率守，加注只用強牌段和好聽牌。');
  return { fact: `${who}，${nw}。`, how };
}
/* 牌面分組：先看有沒有對、是不是三張同花，再看最大的牌 */
const CKR_KIND = { pair: '公牌有對', mono: '三張以上同花', A: 'A 高', KQ: 'K、Q 高', J: 'J 以下' };
const ckrKind = b => { const t = ckBoard(b.slice(0, 3)); return t.includes('pair') ? 'pair' : t.includes('mono') ? 'mono' : t[0]; };
/* 實戰：同一個情境、單挑看翻牌的手，翻牌第一個決定 */
function ckrPlays(sp) {
  const f = sp[5], out = [];
  for (const h of S.hands) {
    if (h.format !== 'CASH' || !h.sawFlop || h.straddle || !f.me.includes(h.heroPos)) continue;
    const pre = h.streets[0].actions.filter(a => a.act !== 'return'), rs = pre.filter(a => a.act === 'raise'); if (rs.length !== f.t || (rs[rs.length - 1].who === 'Hero') !== (sp[2] === 'agg')) continue;
    const gone = new Set(pre.filter(a => a.act === 'fold').map(a => a.who)), live = h.seats.filter(s => !gone.has(s.name)); if (live.length !== 2 || !f.vs.includes(live.find(s => s.name !== 'Hero')?.pos)) continue;
    let bet = null, act = ''; for (const a of h.streets[1].actions) { if (a.act === 'return') continue; if (a.who === 'Hero') { if (sp[2] === 'agg' ? !bet : bet) { act = a.act; break; } if (sp[2] === 'agg') break; } else if (a.act === 'bet' || a.act === 'raise') bet = a; }
    if (act) out.push({ h, act, b: h.streets[1].board, k: ckrKind(h.streets[1].board) });
  }
  return out;
}
/* 每一手放回當時的翻牌算在哪一段；分批算，畫面不會卡 */
async function ckrMine(sp, tick) {
  const V = ckrWeights(sp[4]), P = ckrPlays(sp); if (!V) return P;
  for (let i = 0; i < P.length; i++) {
    const p = P[i], key = sp[0] + '|' + p.h.key; let e = CKR.mine.get(key);
    if (e == null) { const me = [{ x: p.h.heroCards, w: 1, e: 0, n: 0 }]; ckrEquity(me, ckrCombos(V, [...p.b, ...p.h.heroCards]), p.b, 100); e = me[0].n ? me[0].e / me[0].n : -1; CKR.mine.set(key, e); if (i % 4 === 3) { await new Promise(r => setTimeout(r)); if (!tick(i + 1, P.length)) return null; } }
    p.e = e;
  }
  return P.filter(p => p.e >= 0);
}

function ckrHTML() {
  const g = (l, r) => `<optgroup label="${l}">${CKR_SPOTS.filter(x => (x[5].t === 2 ? 2 : x[2] === 'agg' ? 0 : 1) === r).map(x => `<option value="${x[0]}">${x[1]}</option>`).join('')}</optgroup>`;
  return `<div class="card" id="ckRange"><h2>範圍建議</h2><p class="small muted">先選情境和牌面，看整個範圍哪一段該下、該過、該守。</p>
    <div class="ckr-in"><label>情境<select id="ckrSpot">${g('我加注，單次加注底池', 0)}${g('我在大盲跟注', 1)}${g('再加注底池', 2)}</select></label>
      <label>牌面<select id="ckrPick">${CKR_BOARDS.map(b => `<option value="${b}">${parseCards(b).map(c => RCHAR[c >> 2] + SUIT_SYM[SUITS[c & 3]]).join(' ')}</option>`).join('')}<option value="">自己打</option></select></label>
      <label>自己打牌面<input id="ckrBoard" placeholder="Kh 7d 2c" autocomplete="off"></label></div>
    <p class="small ckr-err" id="ckrErr" aria-live="polite"></p><div id="ckrOut"></div></div>
    <div class="card" id="ckrAll"><h2>你的範圍怎麼打</h2><p class="small muted">單次加注、兩人看翻牌。每一手放回當時的牌面，看它在你範圍的哪一段。</p><div id="ckrTot" aria-live="polite"><p class="muted">計算中</p></div></div>`;
}
/* 全部情境合計：我加注的看翻牌下不下，我在大盲跟注的看遇到下注守不守 */
async function ckrTotal() {
  const box = $('#ckrTot'), alive = () => document.body.contains(box), res = {};
  for (const role of ['agg', 'def']) {
    const seg = CKR_SEG.map(() => []); for (const sp of CKR_SPOTS.filter(x => x[2] === role && x[5].t === 1)) { const L = await ckrMine(sp, alive); if (!L) return; for (const p of L) seg[ckrSeg(p.e)].push(p); }
    res[role] = seg;
  }
  if (!alive()) return;
  const cnt = (L, f) => L.filter(f).length, bar = (p, c) => `<span class="ckr-bar"><i class="ckr-k ${c}" style="width:${p * 100}%"></i></span>`;
  const row = (L, i, f, extra) => { const n = L.length, k = cnt(L, f), p = n ? k / n : 0; return `<tr><th><i class="ckr-k ${CKR_SEG[i][0]}"></i>${CKR_SEG[i][1]}</th><td class="ckr-bt">${n >= 10 ? bar(p, CKR_SEG[i][0]) : ''}</td><td class="ckr-me"><b>${n >= 10 ? ckP(p) : '樣本少'}</b><span>${k}／${n} 手</span></td><td class="small muted">${extra(L)}</td></tr>`; };
  const A = res.agg, B = res.def, sum = X => X.reduce((t, L) => t + L.length, 0), pr = L => L.length >= 20 ? cnt(L, p => p.act === 'bet') / L.length : null, [a, b, c, z] = A.map(pr), say = [];
  if (a != null && z != null) say.push(a < 0.6 ? `強牌段只下 ${ckP(a)}，價值下得不夠。` : `強牌段下 ${ckP(a)}。`);
  if (z != null) { const f = ckBetRead(ckAdvice(), 'fhu'); say.push(`弱牌段${z < 0.25 ? '只' : ''}下 ${ckP(z)}。${z < 0.25 && f?.v === 'yes' ? `你下小中注時對手棄 ${ckP(f.p)}，打平只要 ${ckP(f.need)}，這段可以多挑幾手來下。` : ''}`); }
  const big = L => { const v = L.filter(p => p.act === 'bet').map(p => { const x = p.h.streets[1].actions.find(q => q.who === 'Hero' && q.act === 'bet'); return x.amt / x.potBefore; }); return v.length ? `平均底池 ${ckP(v.reduce((p, q) => p + q, 0) / v.length)}` : ''; };
  const rz = L => { const k = cnt(L, p => p.act === 'raise'); return k ? `其中加注 ${k} 手` : ''; };
  box.innerHTML = `${sum(A) ? `<h3>我加注後，翻牌輪到我</h3><p>${say.join('')}</p><div class="scroll"><table class="ckr-seg"><tr><th>勝率段</th><th class="ckr-bt"></th><th>下注</th><th>尺寸</th></tr>${A.map((L, i) => row(L, i, p => p.act === 'bet', big)).join('')}</table></div>` : '<p class="muted">還沒有符合的手牌。</p>'}
    ${sum(B) ? `<h3>我在大盲跟注後，翻牌遇到下注</h3><p class="small muted">共 ${sum(B)} 手${sum(B) < 100 ? '，還少，先當參考' : ''}。</p><div class="scroll"><table class="ckr-seg"><tr><th>勝率段</th><th class="ckr-bt"></th><th>沒棄牌</th><th></th></tr>${B.map((L, i) => row(L, i, p => p.act !== 'fold', rz)).join('')}</table></div>` : ''}
    <p class="small faint">勝率用網站內建的 GTO 翻前範圍當對手範圍算，你的對手通常更寬。「強、弱」是勝率，不是 solver 說一定要下或過。</p>`;
}
function ckrBind() {
  if (!$('#ckRange')) return;
  $('#ckrSpot').value = CKR.spot; $('#ckrPick').value = CKR_BOARDS.includes(CKR.board) ? CKR.board : ''; $('#ckrBoard').value = CKR.board;
  $('#ckrSpot').onchange = e => { CKR.spot = e.target.value; CKR.cell = ''; ckrDraw(); };
  $('#ckrPick').onchange = e => { if (!e.target.value) { $('#ckrBoard').focus(); return; } CKR.board = $('#ckrBoard').value = e.target.value; CKR.cell = ''; ckrDraw(); };
  $('#ckrBoard').onchange = e => {
    const cs = parseCards(e.target.value); if (cs.length < 3 || cs.length > 5 || new Set(cs).size !== cs.length) { $('#ckrErr').textContent = '牌面要 3 到 5 張，不能重複，例如 Kh 7d 2c。'; return; }
    CKR.board = e.target.value = cs.map(cardStr).join(' '); $('#ckrPick').value = CKR_BOARDS.includes(CKR.board) ? CKR.board : ''; CKR.cell = ''; ckrDraw();
  };
  ckrDraw(); ckrTotal();
}
function ckrDraw() {
  const sp = CKR_SPOTS.find(x => x[0] === CKR.spot), out = $('#ckrOut'), run = ++CKR.run; $('#ckrErr').textContent = '';
  const d = ckrRead(sp, CKR.board); if (!d) { out.innerHTML = '<p class="muted">內建範圍還沒載入，重新整理一次。</p>'; return; }
  const agg = sp[2] === 'agg', b = parseCards(CKR.board), plan = ckrPlan(sp, d), P = ckrPlays(sp), kind = ckrKind(b), same = P.filter(p => p.k === kind);
  const by = {}; for (const p of same) (by[p.h.heroClass] ??= []).push(p);
  const share = L => L.reduce((t, c) => t + c.w, 0) / d.tot, dr = c => c.dr / c.k > 0.2;
  // 守的門檻：他下 B 進 P，最少要守 P/(P+B)，不然他拿任何牌下注都賺；跟注要的勝率 B/(P+2B)
  const mdf = 1 / (1 + CKR.size), odds = CKR.size / (1 + 2 * CKR.size), keep = new Set(); if (!agg) { let t = 0; for (const c of d.list) { if (t / d.tot >= mdf) break; keep.add(c.h); t += c.w; } }
  const role = agg ? ['價值下注的主力。', '可以過牌控制底池，或小注拿價值、保護。', '多過牌。有好聽牌的可以當半詐唬。', '詐唬從這裡挑：先挑有聽牌、擋到他強牌的，其他過牌放掉。'] : ['跟注；尺寸大、牌面有聽牌時可以加注。', '跟注為主。', '小注可以跟，大注先留有聽牌的。', '多半棄牌，留好聽牌。'];
  const rows = d.seg.map((L, i) => { const D = L.filter(dr); return `<tr><th><i class="ckr-k ${CKR_SEG[i][0]}"></i>${CKR_SEG[i][1]}<span>${i === 0 ? '70% 以上' : i === 3 ? '不到 35%' : i === 1 ? '50–69%' : '35–49%'}</span></th><td><b>${ckP(share(L))}</b></td><td><p>${role[i]}</p><p class="small muted">${ckrShort(L.map(c => c.h)) || '沒有'}</p>${D.length && i >= 1 ? `<p class="small">有強聽牌（部分花色）：${ckrShort(D.map(c => c.h))}</p>` : ''}</td><td class="ckr-me" data-seg="${i}"><span class="muted">計算中</span></td></tr>`; }).join('');
  const cells = ALL_HANDS.map(h => { const c = d.list.find(x => x.h === h), my = by[h], n = my?.length; return `<button class="${c ? CKR_SEG[ckrSeg(c.eq)][0] : ''}${!agg && c && !keep.has(h) ? ' out' : ''}${CKR.cell === h ? ' on' : ''}" data-h="${h}" ${c || n ? '' : 'disabled'} aria-label="${h}${c ? ` 勝率 ${ckP(c.eq)}` : ' 不在範圍'}${n ? `，你打過 ${n} 手` : ''}"><span>${h}</span><span>${c ? Math.round(c.eq * 100) : ''}</span>${n ? `<em>${n}</em>` : ''}</button>`; }).join('');
  out.innerHTML = `<div class="ckr-top"><div>${cardsHTML(b)}</div><div><span class="small muted">範圍勝率</span><b>${ckP(d.eq)}</b><span class="small muted">他 ${ckP(1 - d.eq)}</span></div><div><span class="small muted">超對以上</span><b>${ckP(d.nutMe)}</b><span class="small muted">他 ${ckP(d.nutOp)}</span></div><div><span class="small muted">位置</span><b class="t">${sp[6] ? '最後動作' : '先動作'}</b></div></div>
    <p><b>${plan.fact}</b>原則：${plan.how}</p>
    ${agg ? '' : `<div class="ckr-def"><label>他下注 <select id="ckrSize">${[[0.33, '底池 33%'], [0.5, '底池 50%'], [0.75, '底池 75%'], [1, '一個底池']].map(([v, l]) => `<option value="${v}" ${v === CKR.size ? 'selected' : ''}>${l}</option>`).join('')}</select></label><span>跟注要贏 <b>${ckP(odds)}</b>，整個範圍至少守 <b>${ckP(mdf)}</b></span></div>
      <p class="small"><b>先守：</b>${ckrShort([...keep])}</p><p class="small"><b>先棄：</b>${ckrShort(d.list.filter(c => !keep.has(c.h)).map(c => c.h)) || '沒有'}</p>`}
    <div class="ckr-mx">${cells}</div>
    <div class="ck-key small muted">${CKR_SEG.map(([k, l]) => `<span><i class="ckr-k ${k}"></i>${l}</span>`).join('')}<span>右上角數字＝你在${CKR_KIND[kind]}打過幾手，點格子看</span>${agg ? '' : '<span>變淡＝先棄</span>'}</div>
    <div id="ckrCell"></div>
    <h3>範圍怎麼分</h3><div class="scroll"><table class="ckr-seg"><tr><th>勝率段</th><th>占範圍</th><th>怎麼打</th><th>你的實戰</th></tr>${rows}</table></div>
    <p class="small" id="ckrSum" aria-live="polite"></p>
    <details class="small muted"><summary>怎麼算的、要注意什麼</summary><p>翻前範圍是網站內建的 GTO Wizard 現金局 200BB 截圖。勝率是你的牌對他整個範圍，兩邊都打到攤牌；翻牌用固定 250 組轉牌加河牌估，誤差約 2、3 個百分點，轉牌和河牌是全部算完。「超對以上」包含兩對、三條、順子、同花。</p><p>「怎麼打」是通用原則，沒跑 solver，所以不寫每手牌該下百分之幾。${agg ? '' : '「先守、先棄」只照勝率排，沒算位置、聽牌的後續價值；他不會每手都下注，所以遇到下注時他的牌通常比整個範圍強，沒位置時可以再守少一點。'}</p><p>你的對手範圍多半比 GTO 寬，實際勝率會不一樣。實戰只算兩人看翻牌的手：我是${sp[5].me.join('、')}，對手是${sp[5].vs.join('、')}，和上面的範圍不一定完全同位置。</p></details>`;
  $$('.ckr-mx button', out).forEach(x => x.onclick = () => { CKR.cell = x.dataset.h; $$('.ckr-mx .on', out).forEach(y => y.classList.remove('on')); x.classList.add('on'); cell(); });
  if ($('#ckrSize')) $('#ckrSize').onchange = e => { CKR.size = +e.target.value; ckrDraw(); };
  const AZ = agg ? { bet: '下注', check: '過牌' } : { call: '跟注', raise: '加注', fold: '棄牌' };
  function cell() {
    const h = CKR.cell, c = d.list.find(x => x.h === h), my = by[h] || []; if (!h) return;
    $('#ckrCell').innerHTML = `<p><b>${h}</b>${c ? `：勝率 ${ckP(c.eq)}，${CKR_SEG[ckrSeg(c.eq)][1]}${dr(c) ? '，部分花色有強聽牌' : ''}` : '：不在這個翻前範圍裡'}。${my.length ? `你在${CKR_KIND[kind]}打過 ${my.length} 手：${my.map(p => AZ[p.act]).join('、')}。` : '你還沒在這種牌面打過。'}</p>${my.length ? `<div class="ck-hands">${my.map(p => ckHand(p.h.key, p.h)).join('')}</div>` : ''}`;
    $$('#ckrCell [data-hand]').forEach(x => x.onclick = () => go('review', { handKey: x.dataset.hand }));
  }
  cell();
  const alive = () => run === CKR.run && document.body.contains(out);
  ckrMine(sp, (i, n) => { if (!alive()) return false; $('#ckrSum').textContent = `正在算你的實戰 ${i}／${n}`; return true; }).then(L => {
    if (!L || !alive()) return; const act = p => agg ? p.act === 'bet' : p.act !== 'fold', st = CKR_SEG.map((_, i) => { const v = L.filter(p => ckrSeg(p.e) === i); return [v.length, v.filter(act).length]; }), w = agg ? '下' : '守';
    $$('.ckr-me', out).forEach(td => { const [n, k] = st[+td.dataset.seg]; td.innerHTML = n ? `<b>${w} ${k}／${n}</b><span>${n >= 10 ? ckP(k / n) : '樣本少'}</span>` : '<span>沒有手</span>'; });
    const T = st.reduce((t, x) => [t[0] + x[0], t[1] + x[1]], [0, 0]);
    $('#ckrSum').innerHTML = T[0] ? `<b>你的實戰：</b>這個情境共 ${T[0]} 手${agg ? '輪到你先下' : '遇到翻牌下注'}，${w}了 ${T[1]} 手（${ckP(T[1] / T[0])}）。每一手都放回當時的翻牌算在哪一段，不只上面選的這個牌面。${T[0] < CK_MIN ? '手數還少，先當參考。' : ''}` : '這個情境還沒有實戰手牌。';
  });
}
