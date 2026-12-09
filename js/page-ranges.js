/* 翻前範圍矩陣：13x13、依情境切換、塗色編輯、文字匯入、匯出範圍卡 */
'use strict';
const POSITIONS = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const SPOTS = ['RFI 開池', 'vs Open（面對開池）', '3-bet', 'vs 3-bet', '4-bet / vs 4-bet', 'BB 防守', 'SB vs BB', '隔離 Limp', '推 / 棄（Push）', '跟全下（Call Push）'];
/* 有效籌碼：精確深度（2026-11-22 起）；舊區間值仍可顯示與查詢 */
const BB_DEPTHS = ['200BB', '150BB', '100BB', '80BB', '60BB', '50BB', '40BB', '32BB', '30BB', '25BB', '20BB', '17BB', '15BB', '12BB', '10BB', '8BB', '6BB', '5BB'];
const BB_BUCKETS = ['100BB+', '60-100BB', '40-60BB', '25-40BB', '15-25BB', '10-15BB', '<10BB'];
function depthOptions(cur) {
  const used = S.ranges.map(r => r.effBB).filter(v => v && !BB_DEPTHS.includes(v));
  return [...new Set([...BB_DEPTHS, ...used, ...(cur && !BB_DEPTHS.includes(cur) ? [cur] : [])])];
}
const SOURCE_TYPES = ['GTO Wizard 截圖', 'HRC 輸出', 'Solver 輸出', '書籍（附頁碼）', '自己整理', '其他'];
const VERIFY = ['未驗證', '已核對來源', 'solver 已跑'];

const RS = { cur: null, brush: { r: 100, c: 0, a: 0 }, edit: false, painting: false, hl: null, comp: 'all' };

function blankRange(f = {}) {
  return { id: uid(), format: f.format || 'MTT', players: f.players || 8, position: f.position || 'UTG', spot: f.spot || SPOTS[0], vs: f.vs || '',
    effBB: f.effBB || '30BB', action: '', source: '', sourceType: '自己整理', verified: '未驗證', notes: '', grid: {}, ...(f.line ? { line: f.line } : {}), createdAt: new Date().toISOString(), updatedAt: '' };
}
/* 推論範圍：est-＝補洞推論，hao-＝浩CASH（前注推論）；都不是 GTO */
const isHao = r => String(r?.id || '').startsWith('hao-');
const isInfer = r => /^(est|hao)-/.test(String(r?.id || ''));
/* 合成：範圍＋我的修正（我的修正那幾手覆蓋，其餘照原範圍） */
function mergedGrid(r) {
  const m = (S.settings.myAdj || {})[r.id] || {}, g = structuredClone(r.grid || {});
  for (const h in m) g[h] = { r: +m[h].r || 0, c: +m[h].c || 0, a: +m[h].a || 0 };
  return g;
}
function cellVal(g, h) { const v = g[h] || {}; return { r: v.r || 0, c: v.c || 0, a: v.a || 0 }; }
function rangeTitle(r) { return `${r.format} ${r.players}人 ${r.position}${r.vs ? ' vs ' + r.vs : ''}｜${r.spot}｜${r.effBB}`; }
function rangeSummary(g) {
  let R = 0, C = 0, A = 0; const T = 1326;
  for (const h of ALL_HANDS) { const v = cellVal(g, h), n = comboCount(h); R += n * v.r / 100; C += n * v.c / 100; A += n * v.a / 100; }
  return { r: R / T, c: C / T, a: A / T, f: 1 - (R + C + A) / T, rc: R, cc: C, ac: A };
}
/* 給勝率計算用：取範圍中某部分的權重 */
function rangeWeights(r, comp = 'all') {
  const out = {};
  for (const h of ALL_HANDS) { const v = cellVal(r.grid, h); const w = comp === 'raise' ? v.r + v.a : comp === 'call' ? v.c : v.r + v.c + v.a; if (w > 0) out[h] = w; }
  return out;
}

/* ===== 行動列導覽（2026-11-23）：依 range.line（行動順序）把範圍排成樹，像 GTO Wizard 一樣點選 ===== */
const RNAV = { g: '', line: [], hero: '' };
const seatsFor = n => n === 9 ? POSITIONS : n === 8 ? POSITIONS.filter(p => p !== 'UTG+2') : ['LJ', 'HJ', 'CO', 'BTN', 'SB', 'BB'];
const navGroup = r => `${r.format}|${r.players}|${r.effBB}`;
const actKey = a => a.p + a.a + (a.a === 'r' ? a.x : '');
const lineKey = L => L.map(actKey).join(',');
function actLabel(L, i) {
  const a = L[i], before = L.slice(0, i), raised = before.some(b => b.a !== 'c');
  if (a.a === 'a') return '全下';
  if (a.a === 'c') return !raised && a.p === 'SB' ? 'limp' : '跟注';
  return (raised || before.length ? '加注到 ' : '開 ') + a.x + 'BB';
}
function navRanges() { return S.ranges.filter(r => Array.isArray(r.line) && navGroup(r) === RNAV.g); }
// 這個節點：誰有轉錄範圍（data），以及更深的行動線裡下一個行動的人與動作（kids）
function navOpts(L = RNAV.line) {
  const k = lineKey(L), n = L.length, data = new Set(), kids = new Map();
  navRanges().forEach(r => {
    if (r.line.length < n || lineKey(r.line.slice(0, n)) !== k) return;
    if (r.line.length === n) { data.add(r.position); return; }
    const a = r.line[n]; if (!kids.has(a.p)) kids.set(a.p, new Map()); kids.get(a.p).set(actKey(a), a);
  });
  return { data, kids };
}
function navNode(hero = RNAV.hero) { const k = lineKey(RNAV.line); return navRanges().find(r => r.position === hero && lineKey(r.line) === k); }
function navSyncFrom(r) { if (r && Array.isArray(r.line)) { RNAV.g = navGroup(r); RNAV.line = structuredClone(r.line); RNAV.hero = r.position; } }
function navHTML() {
  const groups = {}; S.ranges.filter(r => Array.isArray(r.line)).forEach(r => { const g = navGroup(r); groups[g] = (groups[g] || 0) + 1; });
  const keys = Object.keys(groups).sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
  if (!keys.length) return `<div class="card"><h2 style="margin:0">行動列導覽</h2><p class="small muted">還沒有帶「行動順序」的範圍。到「設定與備份」匯入 N8\\GTO截圖 裡的 GTO 範圍 JSON 後就能用。</p></div>`;
  if (!groups[RNAV.g]) { RNAV.g = keys[0]; RNAV.line = []; RNAV.hero = ''; }
  const [fmt, np] = RNAV.g.split('|'); const seats = seatsFor(+np), rs = navRanges(), k = lineKey(RNAV.line);
  const O = navOpts(), avail = new Set([...O.data, ...O.kids.keys()]);
  const lastIdx = new Map(); RNAV.line.forEach((a, i) => lastIdx.set(a.p, i));
  const chips = seats.map(p => {
    const i = lastIdx.get(p);
    const back = i !== undefined ? `<button class="btn sm" data-nback="${i}" title="回到 ${p} 這次行動之前"><b>${p}</b>　${esc(actLabel(RNAV.line, i))}</button>` : '';
    const me = avail.has(p) ? (p === RNAV.hero ? `<button class="btn sm pri" data-nhero="${p}">${back ? '' : `<b>${p}</b>　`}決策中</button>`
      : `<button class="btn sm" data-nhero="${p}" style="border-color:var(--p3)">${back ? '' : `<b>${p}</b>　`}輪到他</button>`) : '';
    if (back || me) return `<span style="display:inline-flex;gap:2px">${back}${me}</span>`;
    const lastSeat = RNAV.line.length ? Math.max(...RNAV.line.map(a => seats.indexOf(a.p))) : -1;
    return `<span class="tag" style="padding:5px 10px">${p}　${seats.indexOf(p) < lastSeat ? '棄牌' : '—'}</span>`;
  }).join('');
  const node = navNode();
  let next = '';
  const kids = O.kids.get(RNAV.hero) || new Map();
  if (node || kids.size) {
    next = kids.size ? [...kids.values()].sort((a, b) => (a.a === 'c' ? 0 : a.a === 'r' ? a.x : 1e4) - (b.a === 'c' ? 0 : b.a === 'r' ? b.x : 1e4))
      .map(a => `<button class="btn sm" data-nact="${esc(JSON.stringify(a))}">${RNAV.hero} ${esc(actLabel([...RNAV.line, a], RNAV.line.length))} →</button>`).join('')
      : '<span class="small muted">這個人之後的行動沒有轉錄（不代表 GTO 沒有這條線）。</span>';
  }
  const crumb = RNAV.line.length ? RNAV.line.map((a, i) => `${a.p} ${actLabel(RNAV.line, i)}`).join(' → ') : '前面都棄牌';
  return `<div class="card" id="navCard">
    <div class="row" style="justify-content:space-between;align-items:center">
      <h2 style="margin:0">行動列導覽</h2>
      <label class="row small">資料組 <select id="navG">${keys.map(g => { const [f, n, d] = g.split('|'); return `<option value="${esc(g)}" ${g === RNAV.g ? 'selected' : ''}>${f} ${n}人 ${d}（${groups[g]} 張）</option>`; }).join('')}</select></label>
      <button class="btn sm" id="navReset">回到開局</button>
    </div>
    <div class="small muted" style="margin:8px 0">目前行動：${esc(crumb)}${RNAV.hero ? `，輪到 <b>${RNAV.hero}</b>` : ''}${node && isHao(node) ? '　<span class="tag approx">浩CASH範圍：前注推論，不是 GTO（理由看註記）</span>' : node && String(node.id).startsWith('est-') ? '　<span class="tag approx">這張是推論範圍，不是 GTO（理由看註記）</span>' : ''}</div>
    <div class="row" style="gap:6px;flex-wrap:wrap">${chips}</div>
    ${!node && kids.size ? `<p class="small muted" style="margin-top:8px">GTO 截圖沒有轉錄 ${RNAV.hero} 在這裡的完整範圍，但後面的行動線有資料，可以直接選他的動作往下走。</p>` : ''}
    ${node || kids.size ? `<div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px"><span class="small">下一步：</span>${next}</div>`
      : `<p class="small muted" style="margin-top:10px">${avail.size ? '點上面亮起的位置，看他在這裡的範圍。' : '這條行動線之後沒有轉錄的範圍。點左邊已行動的位置往回走。'}</p>`}
  </div>`;
}
function navBind() {
  const open = () => { const n = navNode(); if (n) RS.cur = structuredClone(n); else { const [format, players, effBB] = RNAV.g.split('|'); const L = RNAV.line, me = RNAV.hero || 'UTG', agg = [...L].reverse().find(x => x.a !== 'c');
      const nr = L.reduce((n, x) => n + (x.a === 'a' ? 9 : x.a === 'r' ? 1 : 0), 0), acted = L.some(x => x.p === me);
      const spot = nr >= 9 ? '跟全下（Call Push）' : nr === 0 ? (L.length ? '隔離 Limp' : (me === 'SB' || me === 'BB' ? 'SB vs BB' : 'RFI 開池'))
        : nr === 1 ? (me === 'BB' ? 'BB 防守' : 'vs Open（面對開池）') : nr === 2 && acted ? 'vs 3-bet' : '4-bet / vs 4-bet';
      RS.cur = blankRange({ format, players: +players, effBB, position: me, spot, vs: agg ? agg.p : '', line: L.slice() }); RS.navHold = true; } go('ranges'); };
  const firstAvail = () => { const rs = navRanges(), k = lineKey(RNAV.line), seats = seatsFor(+RNAV.g.split('|')[1]);
    const O = navOpts(), av = seats.filter(p => O.data.has(p) || O.kids.has(p));
    const last = RNAV.line.length ? seats.indexOf(RNAV.line[RNAV.line.length - 1].p) : -1;
    return av.find(p => seats.indexOf(p) > last) || av[0] || ''; };
  const g = $('#navG'); if (!g) return;
  g.onchange = () => { RNAV.g = g.value; RNAV.line = []; RNAV.hero = firstAvail(); open(); };
  $('#navReset').onclick = () => { RNAV.line = []; RNAV.hero = firstAvail(); open(); };
  $$('[data-nhero]').forEach(b => b.onclick = () => { RNAV.hero = b.dataset.nhero; open(); });
  $$('[data-nback]').forEach(b => b.onclick = () => { const i = +b.dataset.nback; RNAV.hero = RNAV.line[i].p; RNAV.line = RNAV.line.slice(0, i); open(); });
  $$('[data-nact]').forEach(b => b.onclick = () => { RNAV.line = [...RNAV.line, JSON.parse(b.dataset.nact)]; RNAV.hero = firstAvail(); open(); });
}

function cellHTML(h, v, hl) {
  const tot = v.r + v.c + v.a;
  return `<div class="cell ${tot ? 'has' : 'empty'} ${hl ? 'hl' : ''}" data-h="${h}"><div class="bar">` +
    `<i style="width:${v.r}%;background:var(--raise)"></i><i style="width:${v.a}%;background:var(--allin)"></i><i style="width:${v.c}%;background:var(--call)"></i>` +
    `</div><span>${h}</span></div>`;
}

PAGES.ranges = {
  render(m, arg) {
    if (arg?.hand) RS.hl = arg.hand;
    if (arg?.rangeId) RS.cur = S.ranges.find(r => r.id === arg.rangeId) || RS.cur;
    if (!RS.cur) RS.cur = S.ranges[0] ? structuredClone(S.ranges[0]) : blankRange();
    const r = RS.cur;
    if (!RS.navHold && Array.isArray(r.line) && (lineKey(r.line) !== lineKey(RNAV.line) || r.position !== RNAV.hero || navGroup(r) !== RNAV.g)) navSyncFrom(r);
    RS.navHold = false;
    m.innerHTML = `
      <h1>翻前範圍矩陣</h1>
      <p class="sub">13x13 起手牌。顏色寬度 = 頻率。範圍只放有來源的資料；這裡<b>不會</b>自動產生 GTO 數字。</p>
      ${navHTML()}
      ${typeof myAdjRangeHTML === 'function' ? myAdjRangeHTML(r) : ''}
      <div class="card">
        <div class="row" id="rgSel">
          ${sel('format', '賽制', ['MTT', 'CASH', '浩CASH'], r.format)}
          ${sel('players', '人數', [6, 8, 9], r.players)}
          ${sel('position', '位置（Hero）', POSITIONS, r.position)}
          ${sel('spot', '情境', SPOTS, r.spot)}
          ${sel('vs', '對手位置', ['', ...POSITIONS], r.vs)}
          ${sel('effBB', '有效籌碼', depthOptions(r.effBB), r.effBB)}
          <button class="btn" id="rgFind">找這個情境</button>
          <button class="btn" id="rgNew">＋ 新範圍</button>
        </div>
        <div class="small muted" id="rgStatus" style="margin-top:8px"></div>
      </div>
      <div class="matrix-wrap">
        <div>
          <div class="legend"><span><i style="background:var(--raise)"></i>Raise</span><span><i style="background:var(--allin)"></i>All-in</span><span><i style="background:var(--call)"></i>Call</span><span><i style="background:var(--fold);border:1px solid var(--line)"></i>Fold</span></div>
          <div class="matrix" id="mx"></div>
          <div class="grid g4" style="margin-top:12px" id="rgSum"></div>
        </div>
        <div>
          <div class="card">
            <div class="row" style="justify-content:space-between"><h2 style="margin:0">${esc(rangeTitle(r))}</h2>
              <label class="row small"><input type="checkbox" id="rgEdit" ${RS.edit ? 'checked' : ''}> 編輯模式</label></div>
            <div id="rgBrush" class="${RS.edit ? '' : 'hidden'}">
              <h3>畫筆（點擊或拖曳格子）</h3>
              <div class="row">
                <label class="f">Raise %<input type="number" min="0" max="100" id="bR" value="${RS.brush.r}"></label>
                <label class="f">All-in %<input type="number" min="0" max="100" id="bA" value="${RS.brush.a}"></label>
                <label class="f">Call %<input type="number" min="0" max="100" id="bC" value="${RS.brush.c}"></label>
              </div>
              <div class="row" style="margin-top:8px">
                ${[['純 Raise', 100, 0, 0], ['純 Call', 0, 100, 0], ['純 All-in', 0, 0, 100], ['50/50 R/F', 50, 0, 0], ['R50/C50', 50, 50, 0], ['橡皮擦(Fold)', 0, 0, 0]]
                  .map(([l, a, b, c]) => `<button class="btn sm" data-br="${a},${b},${c}">${l}</button>`).join('')}
              </div>
              <h3>文字匯入（例：77+,ATs+,KQo,A5s-A2s,T9s:50）</h3>
              <div class="grid" style="grid-template-columns:1fr 1fr 1fr;gap:8px">
                <textarea id="tR" placeholder="Raise"></textarea><textarea id="tA" placeholder="All-in"></textarea><textarea id="tC" placeholder="Call"></textarea>
              </div>
              <div class="row" style="margin-top:6px"><button class="btn sm" id="tApply">套用（覆蓋這些格子）</button><button class="btn sm" id="tFill">把目前範圍寫回文字</button><button class="btn sm danger" id="tClear">全部清空</button></div>
            </div>
            <h3>來源與註記</h3>
            <div class="row">
              <label class="f">建議尺寸／行動<input id="mAction" value="${esc(r.action)}" placeholder="例：open 2.2x"></label>
              <label class="f">來源類型${selRaw('mSrcT', SOURCE_TYPES, r.sourceType)}</label>
              <label class="f">驗證狀態${selRaw('mVer', VERIFY, r.verified)}</label>
            </div>
            <label class="f" style="margin-top:8px">來源（截圖路徑、書名＋頁碼、solver 設定）<input id="mSrc" value="${esc(r.source)}"></label>
            <label class="f" style="margin-top:8px">剝削調整／註記<textarea id="mNotes">${esc(r.notes)}</textarea></label>
            <div class="row" style="margin-top:10px">
              <button class="btn pri" id="rgSave">儲存</button>
              <button class="btn" id="rgDup">另存一份</button>
              <button class="btn" id="rgMd">匯出範圍卡 .md</button>
              <button class="btn danger" id="rgDel">刪除</button>
            </div>
          </div>
          <div class="card" id="rgDetail"><h2>點一格看細節</h2><p class="muted small">顯示組合數、頻率，以及你在 N8\\02_GTO分析 的截圖筆記（需先在「本機參考資料」載入）。</p></div>
          <div class="card"><h2>已存範圍（${S.ranges.length}）</h2><div class="scroll" style="max-height:300px">${rangeList()}</div></div>
        </div>
      </div>`;
    this.bind(m); navBind(); this.draw(); this.status();
  },
  status() {
    const r = RS.cur, saved = S.ranges.find(x => x.id === r.id);
    const has = Object.keys(r.grid).length;
    $('#rgStatus').innerHTML = saved ? `已存檔：${esc(r.sourceType)}｜<span class="tag ${r.verified === '未驗證' ? 'approx' : 'exact'}">${esc(r.verified)}</span>｜更新 ${esc((r.updatedAt || '').slice(0, 10))}`
      : `<span class="tag none">尚未存檔</span> ${has ? '' : '這個情境還沒有資料。打開「編輯模式」照 GTO 截圖或書頁塗色，或貼上範圍文字。'}`;
  },
  draw() {
    const g = RS.cur.grid;
    $('#mx').innerHTML = ALL_HANDS.map(h => cellHTML(h, cellVal(g, h), h === RS.hl)).join('');
    const s = rangeSummary(g);
    $('#rgSum').innerHTML = [['Raise', s.r, s.rc], ['All-in', s.a, s.ac], ['Call', s.c, s.cc], ['Fold', s.f, 1326 * s.f]]
      .map(([k, v, n]) => `<div class="stat"><div class="k">${k}</div><div class="v">${pct(v)}</div><div class="small muted">${r1(n)} / 1326 組合</div></div>`).join('');
  },
  bind(m) {
    const self = this;
    const readSel = () => { const o = {}; $$('#rgSel select').forEach(s => o[s.dataset.k] = s.dataset.k === 'players' ? +s.value : s.value); return o; };
    $('#rgFind').onclick = () => {
      const o = readSel();
      const hit = S.ranges.find(r => ['format', 'players', 'position', 'spot', 'vs', 'effBB'].every(k => String(r[k]) === String(o[k])));
      RS.cur = hit ? structuredClone(hit) : blankRange(o); go('ranges'); toast(hit ? '找到已存範圍' : '沒有這個情境的資料，已開空白範圍');
    };
    $('#rgNew').onclick = () => { RS.cur = blankRange(readSel()); RS.edit = true; go('ranges'); };
    $('#rgEdit').onchange = e => { RS.edit = e.target.checked; $('#rgBrush').classList.toggle('hidden', !RS.edit); };
    const readBrush = () => {
      let r = +$('#bR').value || 0, a = +$('#bA').value || 0, c = +$('#bC').value || 0;
      const t = r + a + c; if (t > 100) { r = r * 100 / t; a = a * 100 / t; c = c * 100 / t; }
      RS.brush = { r, a, c };
    };
    $$('[data-br]').forEach(b => b.onclick = () => { const [r, c, a] = b.dataset.br.split(',').map(Number); $('#bR').value = r; $('#bC').value = c; $('#bA').value = a; readBrush(); });
    ['#bR', '#bA', '#bC'].forEach(id => $(id).oninput = readBrush);
    const paint = el => {
      const h = el?.dataset?.h; if (!h) return; readBrush();
      if (RS.brush.r + RS.brush.c + RS.brush.a === 0) delete RS.cur.grid[h]; else RS.cur.grid[h] = { ...RS.brush };
      el.outerHTML = cellHTML(h, cellVal(RS.cur.grid, h), h === RS.hl);
    };
    const mx = $('#mx'), tip = $('#tip');
    mx.onmousedown = e => { const c = e.target.closest('.cell'); if (!c) return; if (RS.edit) { RS.painting = true; paint(c); } else self.detail(c.dataset.h); e.preventDefault(); };
    mx.onmouseover = e => {
      const c = e.target.closest('.cell'); if (!c) return;
      if (RS.edit && RS.painting) paint(c);
      const h = c.dataset.h, v = cellVal(RS.cur.grid, h), n = comboCount(h), f = 100 - v.r - v.c - v.a;
      tip.innerHTML = `<b style="font-size:15px">${h}</b> <span class="muted">${n} 組合</span><br>` +
        `<span style="color:var(--raise)">Raise ${r1(v.r)}%</span>（${r1(n * v.r / 100)}）<br><span style="color:var(--allin)">All-in ${r1(v.a)}%</span><br>` +
        `<span style="color:var(--call)">Call ${r1(v.c)}%</span>（${r1(n * v.c / 100)}）<br><span class="muted">Fold ${r1(f)}%</span>`;
      tip.style.display = 'block';
    };
    mx.onmousemove = e => { tip.style.left = Math.min(e.clientX + 14, innerWidth - 200) + 'px'; tip.style.top = (e.clientY + 14) + 'px'; };
    mx.onmouseleave = () => { tip.style.display = 'none'; };
    document.onmouseup = () => { if (RS.painting) { RS.painting = false; self.draw(); } };
    $('#tApply').onclick = () => {
      const R = parseRange($('#tR').value), A = parseRange($('#tA').value), C = parseRange($('#tC').value);
      const hs = new Set([...Object.keys(R), ...Object.keys(A), ...Object.keys(C)]);
      hs.forEach(h => { const v = { r: R[h] || 0, a: A[h] || 0, c: C[h] || 0 }; if (v.r + v.a + v.c > 100) { const t = v.r + v.a + v.c; v.r *= 100 / t; v.a *= 100 / t; v.c *= 100 / t; } RS.cur.grid[h] = v; });
      self.draw(); toast(`已套用 ${hs.size} 種手牌`);
    };
    $('#tFill').onclick = () => {
      const pick = k => Object.fromEntries(ALL_HANDS.map(h => [h, cellVal(RS.cur.grid, h)[k]]));
      $('#tR').value = formatRange(pick('r')); $('#tA').value = formatRange(pick('a')); $('#tC').value = formatRange(pick('c'));
    };
    $('#tClear').onclick = () => { if (confirm('清空這張範圍的所有格子？（尚未存檔前可重新整理復原）')) { RS.cur.grid = {}; self.draw(); } };
    const collect = () => {
      Object.assign(RS.cur, readSel(), { action: $('#mAction').value.trim(), sourceType: $('#mSrcT').value, verified: $('#mVer').value, source: $('#mSrc').value.trim(), notes: $('#mNotes').value.trim() });
    };
    $('#rgSave').onclick = async () => {
      collect();
      if (!RS.cur.source && RS.cur.sourceType !== '自己整理' && !confirm('還沒填來源。仍要儲存嗎？')) return;
      RS.cur.updatedAt = new Date().toISOString();
      await DB.put('ranges', structuredClone(RS.cur)); S.ranges = await DB.all('ranges'); toast('已儲存範圍'); go('ranges');
    };
    $('#rgDup').onclick = () => { collect(); RS.cur = { ...structuredClone(RS.cur), id: uid(), updatedAt: '' }; toast('已複製成新範圍，調整情境後儲存'); go('ranges'); };
    $('#rgDel').onclick = async () => {
      if (!S.ranges.find(x => x.id === RS.cur.id)) { RS.cur = blankRange(); go('ranges'); return; }
      if (!confirm('刪除這張範圍？（建議先到設定頁匯出備份）')) return;
      await DB.del('ranges', RS.cur.id); S.ranges = await DB.all('ranges'); RS.cur = null; go('ranges');
    };
    $('#rgMd').onclick = () => { collect(); const md = rangeMarkdown(RS.cur); download(`${RS.cur.format}_${RS.cur.position}_${RS.cur.spot.split(/[ （]/)[0]}_${RS.cur.effBB}.md`.replace(/[\\/:*?"<>|]/g, '-'), md); };
    $$('[data-rid]').forEach(el => el.onclick = () => { RS.cur = structuredClone(S.ranges.find(r => r.id === el.dataset.rid)); go('ranges'); });
    if (RS.hl) this.detail(RS.hl);
  },
  detail(h) {
    const v = cellVal(RS.cur.grid, h), n = comboCount(h);
    const key = h.slice(0, 2);
    const shots = S.refs.filter(x => x.kind === 'shot' && (x.handKey === key || x.handKey === h));
    $('#rgDetail').innerHTML = `<h2>${h}　<span class="muted small">${n} 組合（${h.length === 2 ? '對子' : h[2] === 's' ? '同花' : '不同花'}）</span></h2>
      <div class="small">Raise ${r1(v.r)}%｜All-in ${r1(v.a)}%｜Call ${r1(v.c)}%｜Fold ${r1(100 - v.r - v.a - v.c)}%</div>
      <div class="small muted" style="margin-top:4px">這張範圍的來源：${esc(RS.cur.source || '（未填）')}｜${esc(RS.cur.verified)}</div>
      <h3>你的 GTO 截圖筆記（${key}）</h3>
      ${shots.length ? `<ul class="small">${shots.map(s => `<li>${esc(s.title)} <span class="faint">${esc(s.path)}</span></li>`).join('')}</ul>` : '<p class="small muted">沒有找到。到「本機參考資料」載入 N8 資料夾後，會依截圖所在的牌型資料夾自動對應。</p>'}
      <button class="btn sm" onclick="go('review',{hand:'${h}'})">用這手牌開復盤</button>`;
  }
};
function sel(k, label, opts, v) { return `<label class="f">${label}<select data-k="${k}">${opts.map(o => `<option ${String(o) === String(v) ? 'selected' : ''} value="${esc(o)}">${esc(o === '' ? '（不指定）' : o)}</option>`).join('')}</select></label>`; }
function selRaw(id, opts, v) { return `<select id="${id}">${opts.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`; }
function rangeList() {
  if (!S.ranges.length) return '<p class="muted small">還沒有。建議先做〈範圍表〉頁列的 10 個情境：各位置開池（MTT 25–40BB）、BB 防守、SB vs BB、隔離 limp、10／15／20BB 推棄、面對 15–25BB 全下的跟注。</p>';
  return `<table class="t">${S.ranges.slice().sort((a, b) => rangeTitle(a).localeCompare(rangeTitle(b))).map(r => { const s = rangeSummary(r.grid);
    return `<tr class="click" data-rid="${r.id}"><td>${esc(rangeTitle(r))}</td><td class="small">${pct(1 - s.f)}</td><td><span class="tag ${r.verified === '未驗證' ? 'approx' : 'exact'}">${esc(r.verified)}</span></td></tr>`; }).join('')}</table>`;
}
function rangeMarkdown(r) {
  const s = rangeSummary(r.grid); const pick = k => formatRange(Object.fromEntries(ALL_HANDS.map(h => [h, cellVal(r.grid, h)[k]])));
  const d = today();
  return `---
title: ${r.format} ${r.position} ${r.spot} ${r.effBB}
type: concept
card: range
status: seed
created: ${d}
updated: ${d}
tags: [撲克, poker/範圍表]
sources: [${r.source ? JSON.stringify(r.source) : ''}]
format: ${r.format}
players: ${r.players}
position: ${r.position}
spot: ${r.spot}
vs: ${r.vs}
eff_bb: ${r.effBB}
action: "${r.action}"
range: "${pick('r')}"
exploit: ""
verified: ${r.verified === 'solver 已跑' ? '已跑solver' : r.verified === '已核對來源' ? '已核對來源' : '未跑solver'}
---

# ${rangeTitle(r)}

> 由「浩 Poker 研究室」匯出。來源類型：${r.sourceType}；驗證：${r.verified}。

## 範圍

- **Raise**（${pct(s.r)}）：${pick('r') || '—'}
- **All-in**（${pct(s.a)}）：${pick('a') || '—'}
- **Call**（${pct(s.c)}）：${pick('c') || '—'}
- **Fold**：${pct(s.f)}

格式：\`手牌:頻率\`，沒寫頻率表示 100%。

## 來源

${r.source || '（未填，請補上截圖路徑、書名頁碼或 solver 設定）'}

## 剝削調整／註記

${r.notes || '—'}

## 相關頁面

- [[wiki/撲克/範圍表/範圍表]]
`;
}
