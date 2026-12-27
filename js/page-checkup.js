/* 體檢分析：像評估選手一樣看整體打法——各街下注、跟注的比例，跟同桌對手比、跟自己前幾個月比、分牌面看。
   數字從牌譜庫的全部手牌直接算，不是挑出來的手，所以不會因為挑牌而偏。
   對照的是「同桌對手平均」，不是 GTO；差很多只代表習慣不同，值得回頭看，不代表一定打錯。 */
'use strict';
const CK_BIG = 0.66;                 // 底池 66% 以上算大注
const CK_MIN = 30;                   // 少於這麼多次就不下判斷
const CK = { format: 'CASH', view: 'all', cache: null, adv: null };
const CK_VIEWS = [['all', '全部情況'], ['hu', '兩人底池'], ['multi', '三人以上'], ['ip', '有位置（最後動作）'], ['oop', '沒位置']];
/* 選手卡：id、名稱、說明 */
const CK_BIO = [['vpip', '入池', '翻牌前主動放錢的比例（VPIP）'], ['pfr', '翻前加注', '翻牌前加注的比例（PFR）'], ['b3', '再加注', '前面有一個人加注時，你再加注的比例（3-bet）'], ['wtsd', '看到攤牌', '看到翻牌後，一路到攤牌的比例（WTSD）'], ['wsd', '攤牌贏', '攤牌時有拿到底池的比例（W$SD）']];
/* 對應的情境練習主題 */
const CK_DRILL = { f_cbet: 'texture', f_big: 'texture', f_call_s: 'turn', f_call_b: 'turn', t_call_s: 'turn', t_call_b: 'turn', r_call_s: 'active', r_call_b: 'active' };
/* id、名稱、分組、偏少／偏多時怎麼看（通用原則，不是 solver 結論） */
const CK_ITEMS = [
  ['f_cbet', '翻牌續打', '下注', '翻牌前你有加注，翻牌輪到你、前面沒人下注時，你下注的比例', '翻前加注後，翻牌常常就停手。先看哪種牌面掉最多，挑那種牌面多打小注。', '幾乎每次都續打，對手可以放心跟你。沒中又沒聽牌時多過牌。'],
  ['f_big', '翻牌大注', '下注', '翻牌下注時，尺寸在底池 66% 以上的比例', '翻牌幾乎只下小注。好牌遇到聽牌多的牌面，可以試著下大一點。', '翻牌太常下大注，先想清楚誰會用更差的牌跟。'],
  ['t_bet', '轉牌主動下注', '下注', '轉牌輪到你、前面沒人下注時，你下注的比例', '轉牌過牌偏多，對手可以免費看河牌。', '轉牌下注偏多，先想好河牌要不要繼續。'],
  ['t_big', '轉牌大注', '下注', '轉牌下注時，尺寸在底池 66% 以上的比例', '轉牌下注多半偏小。拿到好牌時，想想要不要下大一點。', '轉牌太常下大注，先想清楚誰會用更差的牌跟。'],
  ['r_bet', '河牌主動下注', '下注', '河牌輪到你、前面沒人下注時，你下注的比例', '河牌過牌偏多，有些好牌可能少拿一注。', '河牌下注偏多，先說出誰會用更差的牌跟。'],
  ['r_big', '河牌大注', '下注', '河牌下注時，尺寸在底池 66% 以上的比例', '河牌好牌可以想想要不要下大一點。', '河牌太常下大注，先說出誰會跟、誰會棄。'],
  ['f_call_s', '翻牌跟小中注', '跟注', '翻牌遇到底池 66% 以下的下注或加注，你跟的比例', '翻牌太容易被小注趕走。', '翻牌跟得寬。沒成對也沒好聽牌，先想好轉牌再被打要不要跟。'],
  ['f_call_b', '翻牌跟大注', '跟注', '翻牌遇到底池 66% 以上的下注或加注，你跟的比例', '翻牌遇到大注很快就棄。', '翻牌跟大注偏多，跟之前先想好轉牌怎麼辦。'],
  ['t_call_s', '轉牌跟小中注', '跟注', '轉牌遇到底池 66% 以下的下注或加注，你跟的比例', '轉牌太容易被小注趕走。', '轉牌跟得寬，先想好河牌被全下跟不跟。'],
  ['t_call_b', '轉牌跟大注', '跟注', '轉牌遇到底池 66% 以上的下注或加注，你跟的比例', '轉牌遇到大注很快就棄。', '轉牌跟大注偏多，先想好河牌被全下跟不跟。'],
  ['r_call_s', '河牌跟小中注', '跟注', '河牌遇到底池 66% 以下的下注或加注，你跟的比例', '河牌太容易被小注趕走。', '河牌跟得寬，先說出你贏得了他哪些牌。'],
  ['r_call_b', '河牌跟大注', '跟注', '河牌遇到底池 66% 以上的下注或加注，你跟的比例', '河牌遇到大注很快就棄。', '河牌跟大注偏多，先說出你贏得了他哪些牌。'],
];
const CK_BOARDS = [['A', 'A 高'], ['KQ', 'K、Q 高'], ['J', 'J 以下'], ['pair', '公牌有對'], ['two', '兩張同花'], ['mono', '三張以上同花'], ['rain', '沒有同花聽牌']];
const CK_HEAT = [['f_cbet', '翻牌續打'], ['f_big', '翻牌大注'], ['f_call_s', '翻牌跟小中注'], ['t_bet', '轉牌下注'], ['t_big', '轉牌大注'], ['t_call_b', '轉牌跟大注'], ['r_bet', '河牌下注']];

function ckBoard(b) {
  const r = b.map(c => c >> 2), hi = Math.max(...r), same = Math.max(...[0, 1, 2, 3].map(s => b.filter(c => (c & 3) === s).length));
  return [hi === 12 ? 'A' : hi >= 10 ? 'KQ' : 'J', ...(new Set(r).size < r.length ? ['pair'] : []), same >= 3 ? 'mono' : same === 2 ? 'two' : 'rain'];
}
/* 走一遍全部手牌。t[項目][me|opp][範圍] = [機會, 做了]；範圍＝all、月份、牌面。ev[項目] 記你每一次的決定，給「相關手牌」用 */
function ckScan(hands, view = 'all') {
  const t = {}, ev = {}, months = new Set();
  const add = (id, who, tags, hit) => { const w = ((t[id] ??= { me: {}, opp: {} })[who]); for (const g of tags) { const c = w[g] ??= [0, 0]; c[0]++; if (hit) c[1]++; } };
  for (const h of hands) {
    const mo = h.date.slice(0, 7); months.add(mo);
    let pfr = null; for (const a of h.streets[0]?.actions || []) if (a.act === 'raise') pfr = a.who;
    ckBio(h, mo, add);
    const out = new Set((h.streets[0]?.actions || []).filter(a => a.act === 'fold').map(a => a.who));
    for (const st of h.streets.slice(1)) {
      const live = h.seats.filter(x => !out.has(x.name)).sort((a, b) => ckOrder(a.pos) - ckOrder(b.pos)), lastName = live[live.length - 1]?.name;
      for (const a of st.actions) if (a.act === 'fold') out.add(a.who);
      const s = st.name[0], tags = ['all', mo, ...ckBoard(st.board)]; let last = null;
      for (const a of st.actions) {
        if (a.act === 'return' || !a.potBefore) continue;
        const me = a.who === 'Hero', who = me ? 'me' : 'opp';
        const inView = view === 'all' || (view === 'hu' ? live.length === 2 : view === 'multi' ? live.length > 2 : (a.who === lastName) === (view === 'ip'));
        const mark = (id, hit) => { if (!inView) return; add(id, who, tags, hit); if (me) (ev[id] ??= []).push({ key: h.key, hit, b: tags }); };
        if (!last) {
          const bet = a.act === 'bet';
          if (s !== 'f') mark(s + '_bet', bet); else if (a.who === pfr) mark('f_cbet', bet);
          if (bet) mark(s + '_big', a.amt / a.potBefore >= CK_BIG);
        } else mark(s + (last.amt / last.potBefore >= CK_BIG ? '_call_b' : '_call_s'), a.act === 'call');
        if (a.act === 'bet' || a.act === 'raise') last = a;
      }
    }
  }
  return { t, ev, months: [...months].sort(), n: hands.length, flop: hands.filter(h => h.sawFlop).length };
}
/* 翻牌後的動作順序：小盲最先，按鈕最後 */
const ckOrder = p => ['SB', 'BB', 'UTG', 'UTG+1', 'UTG+2', 'MP', 'LJ', 'HJ', 'CO', 'BTN'].indexOf(p);
function ckBio(h, mo, add) {
  const pre = (h.streets[0]?.actions || []).filter(a => a.act !== 'return'), seen = {}, foldAt = {}; let raises = 0;
  h.streets.forEach((st, i) => st.actions.forEach(a => { if (a.act === 'fold') foldAt[a.who] = i; }));
  for (const a of pre) {
    const x = seen[a.who]; if (raises === 1 && !x) add('b3', a.who === 'Hero' ? 'me' : 'opp', ['all', mo], a.act === 'raise');
    const y = x || (seen[a.who] = {}); if (a.act === 'call' || a.act === 'raise') y.v = 1; if (a.act === 'raise') { y.r = 1; raises++; }
  }
  const down = h.seats.filter(x => foldAt[x.name] == null), sd = h.streets.length > 1 && down.length > 1;
  for (const x of h.seats) {
    const who = x.name === 'Hero' ? 'me' : 'opp', y = seen[x.name], g = ['all', mo];
    if (y) { add('vpip', who, g, y.v); add('pfr', who, g, y.r); }
    if (h.streets.length > 1 && foldAt[x.name] !== 0) { const stay = sd && foldAt[x.name] == null; add('wtsd', who, g, stay); if (stay) add('wsd', who, g, (h.collected[x.name] || 0) > 0); }
  }
}
function ckData() {
  const c = CK.cache; if (c && c.src === S.hands && c.format === CK.format && c.view === CK.view) return c.d;
  const d = ckScan(S.hands.filter(h => h.format === CK.format && h.heroPos), CK.view); CK.cache = { src: S.hands, format: CK.format, view: CK.view, d }; return d;
}
/* 你和同桌比：差幾個百分點，差距是不是大到不像運氣（兩個比例的 z 值） */
function ckCmp(d, id, g = 'all') {
  const [n, x] = d.t[id]?.me[g] || [0, 0], [m, y] = d.t[id]?.opp[g] || [0, 0]; if (n < CK_MIN || m < CK_MIN) return { n, p: n ? x / n : null, q: m ? y / m : null, lv: '樣本少', z: 0 };
  const p = x / n, q = y / m, k = (x + y) / (n + m), z = (p - q) / (Math.sqrt(k * (1 - k) * (1 / n + 1 / m)) || 1), diff = Math.abs(p - q);
  const w = p < q ? '少' : '多';
  return { n, m, p, q, z, lv: Math.abs(z) >= 3 && diff >= 0.08 ? '偏' + w : Math.abs(z) >= 2.6 && diff >= 0.05 ? '略' + w : '差不多' };
}
const ckP = v => v == null ? '—' : Math.round(v * 100) + '%';
const ckCls = lv => /少$/.test(lv) && lv !== '樣本少' ? 'lo' : /多$/.test(lv) && lv !== '差不多' ? 'hi' : lv === '樣本少' ? 'na' : 'ok';
/* 每千手比同桌多做或少做幾次：差距乘上機會多不多，用來排先後 */
const ckPer = (d, c) => c.p == null || c.q == null ? 0 : Math.abs(c.p - c.q) * c.n / d.n * 1000;
/* 選手類型一句話，只講和同桌差得夠明顯的地方 */
function ckStyle(d) {
  const lv = id => ckCmp(d, id).lv, say = (id, few, many) => /^[偏略]少/.test(lv(id)) ? few : /^[偏略]多/.test(lv(id)) ? many : '';
  const pre = [say('vpip', '入池比同桌緊', '入池比同桌鬆'), say('pfr', '翻前比較被動', '翻前比較主動')].filter(Boolean), post = [say('f_cbet', '翻牌常停手', '翻牌常續打'), say('f_big', '下注偏小', '下注偏大'), say('f_call_s', '容易棄給小注', '小注跟得寬')].filter(Boolean);
  return [pre.length && pre.join('、'), post.length && post.join('、')].filter(Boolean).join('。') + (pre.length + post.length ? '。' : '');
}
/* 練習目標：訂下當時的比例，之後打的牌另外算 */
function ckGoalHTML() {
  const g = S.settings.ckGoal, it = g?.id && CK_ITEMS.find(x => x[0] === g.id); if (!it || g.format !== CK.format) return '';
  const day = g.at.slice(0, 10), after = ckScan(S.hands.filter(h => h.format === g.format && h.heroPos && h.date > day)), c = after.t[g.id]?.me.all || [0, 0], ok = c[0] >= CK_MIN;
  return `<div class="card ck-goal"><div class="row"><h2 style="margin:0">練習目標：${it[1]}</h2><button class="btn sm" id="ckGoalOff">取消目標</button></div>
    <p>${g.dir === 'lo' ? it[4] : it[5]}</p><div class="ck-gl"><span><span class="small muted">訂目標時</span><b>${ckP(g.p)}</b></span><span class="muted">→</span><span><span class="small muted">之後打的牌</span><b>${ok ? ckP(c[1] / c[0]) : '—'}</b></span><span><span class="small muted">同桌當時</span><b class="muted">${ckP(g.q)}</b></span></div>
    <p class="small muted">${esc(day)} 訂的，從隔天的牌開始算。${ok ? `已有 ${c[0]} 次機會。` : `目前 ${c[0]} 次機會，滿 ${CK_MIN} 次才顯示。`}往同桌靠近是參考，不是一定要一樣。</p></div>`;
}
/* ===== 體檢建議：哪些牌可以多下、哪些牌遇到下注要收。全部從牌譜數出來 ===== */
const CK_ST = [['f', '翻牌'], ['t', '轉牌'], ['r', '河牌']];
/* 牌力：7 兩對以上、6 超對、5 頂對、4 第二對、3 小對、2 強聽牌（同花聽牌、兩頭順）、1 卡順、0 沒中 */
const CK_PAIR = [[6, '超對'], [5, '頂對'], [4, '第二對'], [3, '小對']];
const CK_GRP = [['好牌', '頂對以上', [5, 6, 7]], ['中等', '第二對、小對', [3, 4]], ['聽牌', '同花或順子聽牌', [1, 2]], ['沒中', '沒對子也沒聽牌', [0]]];
function ckClass(hc, b) {
  const [x, y] = hc.map(c => c >> 2), cnt = q => b.filter(c => c >> 2 === q).length, br = [...new Set(b.map(c => c >> 2))].sort((p, q) => q - p), all = [...hc, ...b];
  const cat = catOf(evalHand(all)), bc = b.length >= 5 ? catOf(evalHand(b)) : Math.max(...br.map(cnt)) >= 3 ? 3 : 0;
  if ((cat >= 4 && cat > bc) || (cat === 3 && bc < 3) || (x !== y && cnt(x) && cnt(y))) return 7;
  if (x === y) return x > br[0] ? 6 : x > br[1] ? 4 : 3;
  const hit = [x, y].filter(cnt); if (hit.length) { const q = Math.max(...hit); return q === br[0] ? 5 : q === br[1] ? 4 : 3; }
  if (b.length >= 5) return 0;
  for (let k = 0; k < 4; k++) if (all.filter(c => (c & 3) === k).length === 4 && hc.some(c => (c & 3) === k)) return 2;
  const run = (set, l) => [0, 1, 2, 3, 4].every(k => set.has(l + k === -1 ? 12 : l + k)), mine = new Set(all.map(c => c >> 2)), bd = b.map(c => c >> 2); let outs = 0;
  for (let q = 0; q < 13; q++) { if (mine.has(q)) continue; const n = new Set([...mine, q]), o = new Set([...bd, q]); for (let l = -1; l <= 8; l++) if (run(n, l) && !run(o, l)) { outs++; break; } }
  return outs >= 2 ? 2 : outs;
}
/* bet[街][hu|mw]：你下小中注後，後面的人全部棄牌的次數。rate：你各種牌主動下注的比例。
   opp[街+b|s]：對手下注被跟、攤牌亮出來的牌。mine：你遇到下注時各種牌跟了幾次 */
function ckAdvice() {
  const c = CK.adv; if (c && c.src === S.hands && c.format === CK.format) return c.d;
  const bet = {}, rate = {}, opp = {}, mine = {}, hit = (o, k, yes) => { const v = o[k] ??= [0, 0]; v[0]++; if (yes) v[1]++; };
  for (const h of S.hands) {
    if (h.format !== CK.format || !h.heroPos) continue;
    const out = new Set(), shown = Object.fromEntries(h.showdown.map(x => [x.name, x.cards])); let pfr = null;
    for (const a of h.streets[0]?.actions || []) { if (a.act === 'fold') out.add(a.who); if (a.act === 'raise') pfr = a.who; }
    for (const st of h.streets.slice(1)) {
      const s = st.name[0], acts = st.actions.filter(a => a.act !== 'return' && a.potBefore), cls = ckClass(h.heroCards, st.board); let last = null;
      acts.forEach((a, i) => {
        const hu = h.seats.length - out.size === 2 ? 'hu' : 'mw', big = a.amt / a.potBefore >= CK_BIG, rest = acts.slice(i + 1);
        if (a.act === 'fold') out.add(a.who);
        if (a.who === 'Hero') {
          if (last) { if (last.act === 'bet') hit(mine, s + (last.amt / last.potBefore >= CK_BIG ? 'b' : 's') + cls, a.act !== 'fold'); }
          else {
            if (s !== 'f' || pfr === 'Hero') hit(rate, s + hu + CK_GRP.findIndex(g => g[2].includes(cls)), a.act === 'bet');
            if (a.act === 'bet' && !big) { const o = bet[s + hu] ??= { n: 0, f: 0, need: 0 }, first = {}; for (const x of rest) if (x.who !== 'Hero') first[x.who] ??= x.act; o.n++; o.need += a.amt / (a.potBefore + a.amt); const v = Object.values(first); if (v.length && v.every(x => x === 'fold')) o.f++; }
          }
        } else if (a.act === 'bet' && !h.multiRun && shown[a.who]?.length === 2 && rest.some(x => x.act === 'call') && !rest.some(x => x.act === 'raise')) {
          const o = opp[s + (big ? 'b' : 's')] ??= { n: 0, need: 0, c: Array(8).fill(0) }; o.n++; o.need += a.amt / (a.potBefore + 2 * a.amt); o.c[ckClass(shown[a.who], st.board)]++;
        }
        if (a.act === 'bet' || a.act === 'raise') last = a;
      });
    }
  }
  const d = { bet, rate, opp, mine }; CK.adv = { src: S.hands, format: CK.format, d }; return d;
}
/* 比例離門檻夠不夠遠：95% 誤差範圍都在同一邊才下結論 */
const CK_ROOM = 0.1;                 // 翻牌、轉牌後面還會被下注，要多贏 10 個百分點才說「可以跟」
const ckSide = (p, need, n, room = 0) => { const e = 1.96 * Math.sqrt(Math.max(p * (1 - p), 0.01) / n); return p - e > need + room ? 'yes' : p + e < need ? 'no' : 'near'; };
function ckBetRead(A, k) { const o = A.bet[k]; if (!o || o.n < CK_MIN) return null; const p = o.f / o.n, need = o.need / o.n; return { n: o.n, p, need, v: ckSide(p, need, o.n) }; }
/* 拿某種牌跟注，贏得過對手亮出來的幾成：比你小的算贏，同一級算一半 */
function ckCallRead(A, k, cls) { const o = A.opp[k]; if (!o || o.n < CK_MIN) return null; const p = (o.c.slice(0, cls).reduce((a, b) => a + b, 0) + o.c[cls] / 2) / o.n, need = o.need / o.n; return { n: o.n, p, need, v: ckSide(p, need, o.n, k[0] === 'r' ? 0 : CK_ROOM) }; }
function ckAdviceHTML() {
  const A = ckAdvice(), more = [], less = [], rt = (k, i) => { const v = A.rate[k + i]; return v && v[0] >= CK_MIN ? v[1] / v[0] : null; };
  for (const [s, l] of CK_ST) {
    const a = ckBetRead(A, s + 'hu'), b = ckBetRead(A, s + 'mw'), air = rt(s + 'hu', 3), dr = s === 'r' ? null : rt(s + 'hu', 2);
    if (a?.v === 'yes') more.push(`<b>${l}，兩人底池：${s === 'r' ? '沒中的牌' : '聽牌和沒中的牌'}可以多下小注。</b>對手棄 ${ckP(a.p)}，打平只要 ${ckP(a.need)}（${a.n} 次）。${air == null ? '' : `你沒中時只下 ${ckP(air)}${dr == null ? '' : `、聽牌下 ${ckP(dr)}`}。`}`);
    if (b && b.p < b.need) less.push(`<b>${l}，三人以上：沒中就少下。</b>全部人都棄只有 ${ckP(b.p)}，打平要 ${ckP(b.need)}（${b.n} 次）。`);
  }
  for (const [s, l] of [...CK_ST].reverse()) for (const [z, w] of [['b', '大注'], ['s', '小中注']]) {
    const rs = CK_PAIR.map(([c, n]) => ({ c, n, r: ckCallRead(A, s + z, c) })).filter(x => x.r), no = rs.filter(x => x.r.v === 'no'), yes = rs.filter(x => x.r.v === 'yes');
    const tell = x => `${x.n}贏 ${ckP(x.r.p)}`, my = no.reduce((t, x) => { const v = A.mine[s + z + x.c] || [0, 0]; return [t[0] + v[0], t[1] + v[1]]; }, [0, 0]);
    if (no.length) less.push(`<b>${l}遇到${w}：${no.map(x => x.n).join('、')}收一點。</b>${no.map(tell).join('、')}，打平要 ${ckP(no[0].r.need)}（對手亮牌 ${no[0].r.n} 次）。${my[0] ? `你遇到 ${my[0]} 次，跟或加注 ${my[1]} 次。` : ''}`);
    if (yes.length && s === 'r') more.push(`<b>${l}遇到${w}：${yes.map(x => x.n).join('、')}可以跟。</b>${tell(yes[yes.length - 1])}，打平只要 ${ckP(yes[0].r.need)}（對手亮牌 ${yes[0].r.n} 次）。`);
  }
  const f0 = A.mine.fs0, fc = ckCmp(ckData(), 'f_call_s'); if (f0 && f0[0] >= CK_MIN && CK.view === 'all' && /多$/.test(fc.lv) && fc.lv !== '差不多') less.push(`<b>翻牌遇到小中注：先收沒中的牌。</b>沒對子也沒聽牌時，你遇到 ${f0[0]} 次，跟或加注 ${f0[1]} 次。你翻牌小注跟得比同桌多，先從這種牌收，有對子的不用急著棄。`);
  if (!more.length && !less.length) return '';
  const cell = (k, c) => { const x = ckCallRead(A, k, c); return x ? `<td class="ck-a ${x.v}"><b>${{ yes: '可以跟', no: '收一點', near: '看情況' }[x.v]}</b><span>贏 ${ckP(x.p)}</span></td>` : '<td class="ck-a"><span>樣本少</span></td>'; };
  const bcell = (k, i) => { const v = A.rate[k + i]; return `<td>${v && v[0] >= CK_MIN ? `<b>${ckP(v[1] / v[0])}</b><span>${v[0]} 次</span>` : '<span>樣本少</span>'}</td>`; };
  const col = [['fs', '翻牌小中注'], ['fb', '翻牌大注'], ['ts', '轉牌小中注'], ['tb', '轉牌大注'], ['rs', '河牌小中注'], ['rb', '河牌大注']];
  const ul = a => a.length ? `<ul>${a.map(x => `<li>${x}</li>`).join('')}</ul>` : '<p class="muted">目前沒有夠明顯的。</p>';
  return `<details class="card" id="ckAdv"><summary><h2>對手傾向</h2><span class="small muted">這群對手多常棄牌、下注後亮出什麼牌</span></summary>
    <div class="ck-ad"><section class="yes"><h3>可以多做</h3>${ul(more)}</section><section class="no"><h3>收一點</h3>${ul(less)}</section></div>
    <h3>遇到下注，這種牌能不能跟</h3><div class="scroll"><table class="ck-tb"><tr><th>遇到</th>${CK_PAIR.map(x => `<th>${x[1]}</th>`).join('')}</tr>${col.map(([k, l]) => { const x = ckCallRead(A, k, 5); return `<tr><th>${l}<span>${x ? `打平要 ${ckP(x.need)}` : ''}</span></th>${CK_PAIR.map(([c]) => cell(k, c)).join('')}</tr>`; }).join('')}</table></div>
    <h3>兩人底池，你拿這種牌主動下注的比例</h3><div class="scroll"><table class="ck-tb"><tr><th>你的牌</th>${CK_ST.map(([, l]) => `<th>${l}</th>`).join('')}</tr>${CK_GRP.map(([n, w], i) => `<tr><th>${n}<span>${w}</span></th>${CK_ST.map(([s]) => bcell(s + 'hu', i)).join('')}</tr>`).join('')}</table></div>
    <details class="small muted"><summary>怎麼算的、要注意什麼</summary><p>超對＝手上對子比公牌都大；第二對＝中了公牌第二大的牌，或手上對子大小在第一和第二張中間；翻牌的主動下注只算翻牌前你有加注的手。</p><p>「贏幾成」是拿你的牌力，去比對手下注被跟後亮出來的牌：比你小的算贏，同一級算一半，沒分踢腳。河牌最準；翻牌、轉牌只看得到打到攤牌的手，也沒算後面還會被下注、會被追上，所以要比打平多贏 10 個百分點以上才寫「可以跟」，而且只代表這一注，不是一路跟到底。</p><p>對手棄牌的比例，來自你以前挑過才下的手。每種牌都下，他們會慢慢改成多跟。這是這群對手的平均，不是 GTO，也沒跑 solver；遇到特別鬆或特別緊的人要自己調整。</p></details></details>`;
}
function ckMonths(d, id) { return d.months.map(mo => { const c = d.t[id]?.me[mo]; return { mo, n: c?.[0] || 0, p: c && c[0] >= CK_MIN ? c[1] / c[0] : null }; }); }

PAGES.checkup = {
  render(m, arg) {
    this.arg = arg; const d = ckData(), it = arg?.id && CK_ITEMS.find(x => x[0] === arg.id);
    if (!S.hands.length) {
      m.innerHTML = `<h1>體檢分析</h1><p class="sub">像評估選手一樣，看你整體怎麼打、哪裡打太多或太少。</p>
        <div class="notice info">${n8On() ? '牌譜還在讀，讀完就會出現。' : '牌譜庫還沒有手牌，先到「牌譜庫」接上或載入。'}</div>
        <div class="row"><button class="btn pri" onclick="go('hands')">到牌譜庫</button> <span class="small muted" id="n8Msg">${esc(N8.msg)}</span></div>`;
      n8Check(); return;
    }
    m.innerHTML = it ? this.one(it, d, arg.g) : this.all(d);
    $$('[data-fmt]', m).forEach(b => b.onclick = () => { CK.format = b.dataset.fmt; go('checkup'); });
    if ($('#ckView')) $('#ckView').onchange = e => { CK.view = e.target.value; go('checkup'); };
    if ($('#ckGoalOff')) $('#ckGoalOff').onclick = async () => { await setSetting('ckGoal', { id: '', at: new Date().toISOString() }); go('checkup'); };
    if ($('#ckGoalOn')) $('#ckGoalOn').onclick = async () => { const c = ckCmp(d, it[0]); await setSetting('ckGoal', { id: it[0], format: CK.format, dir: ckCls(c.lv), p: c.p, q: c.q, at: new Date().toISOString() }); toast('訂好了，新牌進來會自己算'); go('checkup'); };
    if ($('#ckDrill')) $('#ckDrill').onclick = async () => { await setSetting('drillCfg', Object.assign({}, S.settings.drillCfg, { theme: CK_DRILL[it[0]] })); go('drills'); };
    if (!it) ckrBind();
    $$('[data-ck]', m).forEach(b => b.onclick = () => go('checkup', { id: b.dataset.ck, g: b.dataset.g || 'all' }));
    $$('[data-hand]', m).forEach(b => b.onclick = () => n8FindHand(b.dataset.hand) ? go('review', { handKey: b.dataset.hand }) : toast('這手的原始牌譜還沒讀到'));
    n8Check();
  },
  all(d) {
    const cmp = CK_ITEMS.map(x => ({ x, c: ckCmp(d, x[0]) })), top = cmp.filter(o => /^偏/.test(o.c.lv)).sort((a, b) => ckPer(d, b.c) - ckPer(d, a.c)).slice(0, 3), good = cmp.filter(o => o.c.lv === '差不多');
    const row = ({ x, c }) => { const k = ckCls(c.lv), a = (c.p ?? 0) * 100, b = (c.q ?? 0) * 100, tr = ckMonths(d, x[0]).slice(-4);
      return `<button class="ck-row ${k}" data-ck="${x[0]}"><span class="ck-name">${x[1]}</span>
        <span class="ck-track"><i style="left:${Math.min(a, b)}%;width:${Math.abs(a - b)}%"></i><u style="left:${b}%"></u><s style="left:${a}%"></s></span>
        <span class="ck-num"><b>${ckP(c.p)}</b> <span class="muted">/ ${ckP(c.q)}</span></span><span class="ck-lv">${c.lv}</span>
        <span class="ck-trend">${tr.map(v => `<span>${+v.mo.slice(5)}月 ${v.p == null ? '樣本少' : ckP(v.p)}</span>`).join('')}</span></button>`; };
    return `<div class="row" style="justify-content:space-between"><h1 style="margin:0">體檢分析</h1><span class="row">${[['CASH', '現金局'], ['MTT', '比賽']].map(([k, l]) => `<button class="btn sm ${CK.format === k ? 'pri' : ''}" data-fmt="${k}">${l}</button>`).join('')}</span></div>
      <p class="sub">像評估選手一樣，看你整體怎麼打。${d.n.toLocaleString()} 手，看到翻牌 ${d.flop.toLocaleString()} 手${d.months.length ? `，${esc(d.months[0])} 到 ${esc(d.months[d.months.length - 1])}` : ''}。</p>
      <div class="card ck-bio"><div class="ck-bios">${CK_BIO.map(([id, l, w]) => { const c = ckCmp(d, id); return `<div title="${w}"><span class="small muted">${l}</span><b>${ckP(c.p)}</b><span class="small muted">同桌 ${ckP(c.q)}</span></div>`; }).join('')}</div>${CK.view === 'all' && ckStyle(d) ? `<p><b>打法：</b>${ckStyle(d)}</p>` : ''}</div>
      ${ckGoalHTML()}
      <label class="row small" style="margin-bottom:14px">看哪種情況 <select id="ckView">${CK_VIEWS.map(([k, l]) => `<option value="${k}" ${CK.view === k ? 'selected' : ''}>${l}</option>`).join('')}</select><span class="muted">下面全部跟著換，同桌也用一樣的條件</span></label>
      ${top.length ? `<h2>最需要調整</h2><div class="ck-top">${top.map(({ x, c }) => `<button class="ck-card ${ckCls(c.lv)}" data-ck="${x[0]}"><span class="small muted">${x[1]}太${/少$/.test(c.lv) ? '少' : '多'}</span><b>${ckP(c.p)}</b><span class="small muted">同桌 ${ckP(c.q)}｜${c.n} 次機會</span><span class="small muted">每千手約${/少$/.test(c.lv) ? '少' : '多'} ${Math.round(ckPer(d, c))} 次</span><span class="small">${/少$/.test(c.lv) ? x[4] : x[5]}</span></button>`).join('')}</div>` : `<div class="notice info">${d.flop < 200 ? '手數還太少，先不下判斷。' : '目前沒有明顯偏離同桌的地方。'}</div>`}
      ${CK.format === 'CASH' ? ckrHTML() : ''}
      ${ckAdviceHTML()}
      ${good.length ? `<p class="small"><b>和同桌差不多：</b>${good.map(o => o.x[1]).join('、')}。</p>` : ''}
      <div class="card"><h2>各項數值</h2><div class="ck-key small muted"><span><s></s>你</span><span><u></u>同桌對手</span><span>點一項看是哪幾手</span></div>
        ${['下注', '跟注'].map(g => `<h3>${g}</h3>${cmp.filter(o => o.x[2] === g).map(row).join('')}`).join('')}</div>
      <div class="card"><h2>牌面熱圖</h2><p class="small muted">你比同桌多或少幾個百分點。點一格看手牌。</p>
        <div class="scroll"><table class="ck-heat"><tr><th>牌面</th>${CK_HEAT.map(([, l]) => `<th>${l}</th>`).join('')}</tr>${CK_BOARDS.map(([g, l]) => `<tr><th>${l}</th>${CK_HEAT.map(([id]) => { const c = ckCmp(d, id, g), v = Math.round(((c.p ?? 0) - (c.q ?? 0)) * 100), k = ckCls(c.lv);
          return `<td><button class="${k}${/^偏/.test(c.lv) ? ' x' : ''}" data-ck="${id}" data-g="${g}" title="你 ${ckP(c.p)}（${c.n} 次），同桌 ${ckP(c.q)}">${k === 'na' ? '樣本少' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v)}</button></td>`; }).join('')}</tr>`).join('')}</table></div>
        <p class="small faint">橘＝比同桌少，藍＝比同桌多，灰＝差距還不夠明顯。</p></div>
      ${this.leaks()}
      <p class="small faint">從牌譜直接計算。大注＝底池 ${CK_BIG * 100}% 以上。比的是同桌對手平均，不是 GTO，沒跑 solver；「太多、太少」是跟他們比，不代表一定打錯。少於 ${CK_MIN} 次的不下判斷。建議是通用原則，沒有估虧多少錢。</p>`;
  },
  /* Claude 挑出來看過的手裡，真的打錯的，當作漏洞的證據 */
  leaks() {
    const a = S.settings.n8atlas; if (!a) return '';
    const mtt = CK.format === 'MTT', rows = a.scenes.map(s => { const bad = s.hands.filter(x => x.v === '打錯' && a.hands[x.id] && /^TM/.test(x.id) === mtt); return { s, bad, bb: bad.reduce((t, x) => t + (+a.hands[x.id].net || 0), 0), last: bad.map(x => ckDate(a, x.id)).sort().pop() }; }).filter(r => r.bad.length).sort((x, y) => y.bad.length - x.bad.length || x.bb - y.bb);
    if (!rows.length) return '';
    return `<div class="card"><h2>可能是漏洞造成的錯</h2><p class="small muted">Claude 挑手牌看過後判斷打錯的，共 ${rows.reduce((t, r) => t + r.bad.length, 0)} 手。沒跑 solver；和上面的數字可能有關，還沒證明是同一個原因。</p>
      ${rows.map(({ s, bad, bb, last }) => `<details class="ck-leak"><summary><b>${esc(s.leak)}</b><span class="small muted">${bad.length} 手｜整手輸贏合計 ${bb > 0 ? '+' : ''}${r1(bb)}BB｜最近 ${esc(last)}</span></summary>
        <p class="small"><b>下次：</b>${esc(s.next)}</p><div class="ck-hands">${bad.map(x => ckHand(x.id)).join('')}</div></details>`).join('')}
      <p class="small faint">這些手是挑出來的，多半是輸大錢的，不能拿次數算你平常多常打錯。合計是整手的輸贏，不是那個錯本身虧的。</p></div>`;
  },
  one(it, d, g = 'all') {
    const [id, name, , what, lo, hi] = it, c = ckCmp(d, id, g), few = /少$/.test(c.lv) && c.lv !== '樣本少', bl = CK_BOARDS.find(x => x[0] === g)?.[1];
    // 偏少看「有機會但沒做」的手，其他看「做了」的手；輸最多的排前面
    const seen = new Set(), list = (d.ev[id] || []).filter(e => e.hit === !few && e.b.includes(g) && !seen.has(e.key) && seen.add(e.key)).map(e => S.hands.find(h => h.key === e.key)).filter(Boolean).sort((a, b) => a.heroNetBB - b.heroNetBB);
    const mos = ckMonths(d, id), k = ckCls(c.lv);
    return `<button class="btn sm" onclick="go('checkup')">← 回體檢分析</button><h1 style="margin-top:12px">${name}${bl ? `｜${bl}` : ''}${CK.view !== 'all' ? `｜${CK_VIEWS.find(v => v[0] === CK.view)[1]}` : ''}</h1><p class="sub">${what}。</p>
      <div class="ck-top"><div class="ck-card ${k}"><span class="small muted">你</span><b>${ckP(c.p)}</b><span class="small muted">${c.n} 次機會</span></div><div class="ck-card ok"><span class="small muted">同桌對手</span><b>${ckP(c.q)}</b><span class="small muted">${(c.m || 0).toLocaleString()} 次機會</span></div><div class="ck-card ${k}"><span class="small muted">判斷</span><b class="t">${c.lv}</b><span class="small">${k === 'lo' ? lo : k === 'hi' ? hi : k === 'na' ? `不到 ${CK_MIN} 次，先不判斷。` : '和同桌差距不夠明顯。'}</span></div></div>
      <div class="row" style="margin-bottom:16px">${g === 'all' && CK.view === 'all' && (k === 'lo' || k === 'hi') ? '<button class="btn pri" id="ckGoalOn">設成練習目標</button>' : ''}${CK_DRILL[id] ? '<button class="btn" id="ckDrill">去練相關情境</button>' : ''}</div>
      ${g === 'all' ? `<div class="card"><h2>每月變化</h2><div class="ck-mo">${mos.map(v => `<div><span class="ck-bar"><i style="height:${(v.p ?? 0) * 100}%"></i><u style="bottom:${(c.q ?? 0) * 100}%"></u></span><b>${v.p == null ? '樣本少' : ckP(v.p)}</b><span class="small muted">${v.mo}<br>${v.n} 次</span></div>`).join('')}</div><p class="small faint">橫線是同桌對手平均 ${ckP(c.q)}。</p></div>` : ''}
      <div class="card"><h2>${few ? '有機會但沒做' : '有做'}的手</h2><p class="small muted">共 ${list.length} 手，輸最多的在前面${list.length > 30 ? '，先列 30 手' : ''}。點一手用復盤工作台打開。輸錢不代表這個決定打錯。</p><div class="ck-hands">${list.slice(0, 30).map(h => ckHand(h.key, h)).join('') || '<span class="muted">沒有。</span>'}</div></div>`;
  }
};
const CK_V = { 打錯: 'none', 可討論: 'approx', 打得對: 'exact' }, CK_GC = { ok: 'exact', mid: 'approx', bad: 'none' };
function ckDate(a, id) { return (a.hands[id]?.game || '').match(/\d{4}-\d\d-\d\d(?=\s*$)/)?.[0] || ''; }
function ckHand(key, h = n8FindHand(key)) {
  if (!h) return '';
  return `<button class="ck-hand" data-hand="${esc(key)}"><span class="hm-cards">${cardsHTML(h.heroCards)}</span><b>${esc(h.heroPos)}</b><span class="small muted">${esc(h.date.slice(5))}</span><b class="ck-res ${h.heroNetBB >= 0 ? 'pos' : 'neg'}">${h.heroNetBB > 0 ? '+' : ''}${r1(h.heroNetBB)}BB</b><span class="ck-bd">${h.board.length ? cardsHTML(h.board) : ''}${claudeTag(key)}</span></button>`;
}
/* 牌譜庫和體檢分析用的小標籤：Claude 看過這手的判斷 */
function claudeTag(key) {
  const g = n8AtlasMap().get(key); return g ? `<span class="tag ${CK_V[g.x.v] || ''}" title="${esc(g.s.title)}">Claude：${esc(g.x.v)}</span>` : '';
}
/* 復盤工作台 ⑥ 裡的 Claude 逐街分析。賠率、MDF、SPR 工作台 ③ 已經有，這裡只留它沒有的估計值 */
function claudePanel(key) {
  const g = n8AtlasMap().get(key), d = g && S.settings.n8atlas.deep[key]; if (!d) return '';
  const street = p => `<div class="ck-st"><b>${esc(p.t)}</b> <span class="tag ${CK_GC[p.gc] || ''}">${esc(p.g)}</span><p>${esc(p.say)}</p>
    ${(p.st || []).filter(x => x[3] !== '精確').map(([k, v, n]) => `<p class="small"><span class="tag approx">估計</span>${esc(k)} <b>${esc(v)}</b> <span class="muted">${esc(n)}</span></p>`).join('')}
    ${p.rows ? `<div class="scroll"><table class="t small"><tr><th>他可能有</th><th>幾組</th><th>估計占比</th><th>你的勝率</th></tr>${p.rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td><td>${esc(r[2])}%</td><td>${esc(r[3])}%</td></tr>`).join('')}</table></div>` : ''}
    ${p.rng ? `<p class="small">${esc(p.rng)}</p>` : ''}${p.edge ? `<p class="small"><b>${esc(p.edge)}</b></p>` : ''}</div>`;
  return `<details class="ck-claude" id="claudePanel"><summary><b>Claude 逐街分析</b> <span class="tag ${CK_V[g.x.v] || ''}">${esc(g.x.v)}</span></summary>
    <p><b>比較好的打法：</b>${esc(d.best)}</p>${d.parts.map(street).join('')}
    <p><b>${esc(d.hd)}：</b>${esc(d.why)}</p>${d.luck ? `<p class="small muted">${esc(d.luck)}</p>` : ''}<p><b>這個對手：</b>${esc(d.read)}</p>
    ${g.x.old ? `<p><b>以前復盤怎麼看：</b>${esc(g.x.old)}</p>` : ''}${g.x.gap ? `<p class="small muted">${esc(g.x.gap)}</p>` : ''}${g.x.mine ? `<p><b>你自己的話：</b>${esc(g.x.mine)}</p>` : ''}
    <p class="small faint">Claude 看牌譜的判斷，沒跑 solver。</p><details class="small muted"><summary>範圍怎麼設、怎麼算的</summary><p style="white-space:pre-line">${esc(d.how)}</p></details></details>`;
}
