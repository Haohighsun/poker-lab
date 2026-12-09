/* 我的範圍表：GTO／浩CASH（前注推論）＋我的修正 合成一張矩陣，每格標明來源（2026-11-24） */
'use strict';
const MR = { g: '', id: '', hl: null };
const MR_SPOT = s => { const i = SPOTS.indexOf(s); return i < 0 ? 99 : i; };
const mrSame = (a, b) => Math.abs(a.r - b.r) < 0.5 && Math.abs(a.c - b.c) < 0.5 && Math.abs(a.a - b.a) < 0.5;
const mrFreqText = v => ['a', 'r', 'c'].filter(k => v[k] > 0).map(k => `${ADJ_NAME[k]} ${r1(v[k])}%`).join('／') || '棄牌 100%';
function mrRanges() {
  return S.ranges.filter(r => r.grid && navGroup(r) === MR.g)
    .sort((a, b) => MR_SPOT(a.spot) - MR_SPOT(b.spot) || POSITIONS.indexOf(a.position) - POSITIONS.indexOf(b.position) || (a.line || []).length - (b.line || []).length || (a.action || '').localeCompare(b.action || ''));
}
/* 每格的來源標記：adj＝我的修正、inf＝浩CASH 推論改過（和 GTO 不同）、''＝跟來源一樣 */
function mrMark(r, base, h) {
  if (myAdjGet(r.id, h)) return 'adj';
  if (base && !mrSame(cellVal(base.grid, h), cellVal(r.grid, h))) return 'inf';
  return '';
}
PAGES.myrange = {
  render(m) {
    const groups = [...new Set(S.ranges.filter(r => r.grid).map(navGroup))].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true }));
    if (!groups.includes(MR.g)) MR.g = groups.find(g => g.startsWith('浩CASH')) || groups[0] || '';
    const rs = mrRanges(); let r = rs.find(x => x.id === MR.id) || rs[0];
    if (!r) { m.innerHTML = `<h1>我的範圍表</h1><div class="card"><p class="muted">還沒有範圍。到「設定與備份」匯入 N8\\GTO截圖 的範圍 JSON（含「浩CASH範圍_前注推論.json」）。</p></div>`; return; }
    MR.id = r.id;
    const base = r.baseId ? S.ranges.find(x => x.id === r.baseId) : null, g = mergedGrid(r), adj = myAdjAll()[r.id] || {};
    const marks = Object.fromEntries(ALL_HANDS.map(h => [h, mrMark(r, base, h)]));
    const nInf = Object.values(marks).filter(x => x === 'inf').length, nAdj = Object.keys(adj).length;
    const w = gr => 1 - rangeSummary(gr).f;
    const kind = isHao(r) ? '<span class="tag approx">浩CASH範圍：前注推論，不是 GTO</span>' : String(r.id).startsWith('est-') ? '<span class="tag approx">推論範圍，不是 GTO</span>' : `<span class="tag exact">${esc(r.sourceType)}</span>`;
    m.innerHTML = `
      <h1>我的範圍表</h1>
      <p class="sub">把來源範圍和「我的修正」合成一張。每一格都標明是哪裡來的，不會把推論或修正當成 GTO。</p>
      <div class="card"><div class="row" style="align-items:flex-end">
        <label class="f">資料組<select id="mrG">${groups.map(x => { const [f, n, d] = x.split('|'); return `<option value="${esc(x)}" ${x === MR.g ? 'selected' : ''}>${esc(f)} ${n}人 ${esc(d)}</option>`; }).join('')}</select></label>
        <label class="f" style="flex:1;min-width:260px">範圍<select id="mrR">${rs.map(x => `<option value="${esc(x.id)}" ${x.id === r.id ? 'selected' : ''}>${esc(x.position)}｜${esc(x.spot)}｜${esc(x.action || '')}${myAdjAll()[x.id] && Object.keys(myAdjAll()[x.id]).length ? '　✎' : ''}</option>`).join('')}</select></label>
        <button class="btn sm" id="mrOpen">在範圍矩陣打開</button><button class="btn sm" id="mrTrain">用這張練習</button><button class="btn sm pri" id="mrCopy">📋 複製給 AI</button>
      </div></div>
      <div class="matrix-wrap">
        <div>
          <div class="legend"><span><i style="background:var(--raise)"></i>Raise</span><span><i style="background:var(--allin)"></i>All-in</span><span><i style="background:var(--call)"></i>Call</span><span><i style="background:var(--fold);border:1px solid var(--line)"></i>Fold</span>
            <span><i class="mk-key adj"></i>我的修正 ✎</span>${base ? '<span><i class="mk-key inf"></i>前注推論（和 GTO 不同）</span>' : ''}</div>
          <div class="matrix" id="mrMx">${ALL_HANDS.map(h => cellHTML(h, cellVal(g, h), h === MR.hl).replace('class="cell ', `class="cell ${marks[h] ? 'mk-' + marks[h] : ''} `)).join('')}</div>
          <div class="grid g4" style="margin-top:12px">
            ${base ? `<div class="stat"><div class="k">GTO 原始</div><div class="v">${pct(w(base.grid))}</div><div class="small muted">${esc(base.id)}</div></div>` : ''}
            <div class="stat"><div class="k">${isHao(r) ? '浩CASH（推論）' : '來源範圍'}</div><div class="v">${pct(w(r.grid))}</div><div class="small muted">${base ? `改了 ${nInf} 格` : esc(r.sourceType)}</div></div>
            <div class="stat"><div class="k">合成（含我的修正）</div><div class="v">${pct(w(g))}</div><div class="small muted">修正 ${nAdj} 手</div></div>
          </div>
        </div>
        <div>
          <div class="card"><h2 style="margin:0 0 6px">${esc(rangeTitle(r))}</h2><div class="small">${kind}</div>
            <div class="small muted" style="margin-top:6px">${esc(r.source || '')}</div>
            ${r.notes ? `<div class="notice small" style="margin-top:6px">${esc(r.notes)}</div>` : ''}</div>
          <div class="card" id="mrDetail"><h2>點一格看細節</h2><p class="small muted">會列出 GTO、推論、我的修正三層的頻率與備註，也可以直接在這裡加修正。</p></div>
          ${myAdjRangeHTML(r)}
        </div>
      </div>`;
    this.bind(r, base);
    if (MR.hl) this.detail(r, base, MR.hl);
  },
  bind(r, base) {
    $('#mrG').onchange = e => { MR.g = e.target.value; MR.id = ''; MR.hl = null; go('myrange'); };
    $('#mrR').onchange = e => { MR.id = e.target.value; MR.hl = null; go('myrange'); };
    $('#mrOpen').onclick = () => { RS.cur = structuredClone(r); go('ranges'); };
    $('#mrTrain').onclick = async () => { await setSetting('trainCfg', Object.assign(trCfg(), { g: MR.g, pos: r.position, spot: r.spot, est: isInfer(r) || trCfg().est })); TR.q = null; go('train'); };
    $('#mrCopy').onclick = () => copyText(mrAIText(r, base));
    $('#mrMx').onclick = e => { const c = e.target.closest('.cell'); if (!c) return; MR.hl = c.dataset.h; $$('#mrMx .cell.hl').forEach(x => x.classList.remove('hl')); c.classList.add('hl'); this.detail(r, base, MR.hl); };
  },
  detail(r, base, h) {
    const v = cellVal(r.grid, h), a = myAdjGet(r.id, h), row = (k, val, note) => `<tr><td>${k}</td><td><b>${esc(val)}</b></td><td class="small muted">${esc(note || '')}</td></tr>`;
    $('#mrDetail').innerHTML = `<h2>${h}　<span class="muted small">${comboCount(h)} 組合</span></h2>
      <table class="t small">
        ${base ? row('GTO 原始', mrFreqText(cellVal(base.grid, h)), base.sourceType) : ''}
        ${row(isHao(r) ? '浩CASH 推論' : '來源範圍', mrFreqText(v), base && !mrSame(cellVal(base.grid, h), v) ? '前注推論改過這格' : '')}
        ${a ? row('我的修正', myAdjShort(a), `${(a.at || '').slice(0, 10)}｜${a.note || '（沒寫備註）'}`) : ''}
      </table>
      ${myAdjForm(r, h, null)}`;
    bindMyAdj(() => go('myrange'));
    $$('[data-adjdel]').forEach(b => b.onclick = async () => { await myAdjSave(...b.dataset.adjdel.split('§'), null); go('myrange'); });
  }
};
function mrAIText(r, base) {
  const g = mergedGrid(r), pick = (gr, k) => formatRange(Object.fromEntries(ALL_HANDS.map(h => [h, cellVal(gr, h)[k]])));
  const adj = myAdjAll()[r.id] || {};
  return `我在「浩 Poker 研究室」看我的範圍表，想跟你討論。
- 範圍：${rangeTitle(r)}｜${r.action || ''}
- 範圍 id：${r.id}${isHao(r) ? '（⚠ 浩CASH範圍＝Claude 依前注推論，不是 GTO）' : String(r.id).startsWith('est-') ? '（⚠ 推論範圍，不是 GTO）' : ''}
- 來源：${r.sourceType}｜${r.source || '（未填）'}
${base ? `- GTO 原始（${base.id}）開 ${pct(1 - rangeSummary(base.grid).f)}；這張 ${pct(1 - rangeSummary(r.grid).f)}；含我的修正 ${pct(1 - rangeSummary(g).f)}\n` : ''}- 合成後 Raise：${pick(g, 'r') || '—'}
- 合成後 Call：${pick(g, 'c') || '—'}
- 合成後 All-in：${pick(g, 'a') || '—'}
- 我的修正：${Object.entries(adj).map(([h, a]) => `${h} ${myAdjShort(a)}（${a.note || '無備註'}）`).join('；') || '無'}
${r.notes ? `- 註記：${r.notes}\n` : ''}
請幫我看：哪些格子在 N8 實戰（玩家池、前注、抽水）下不合理？要加或要減的，給「些微頻率＋理由」，我確認後再請你補進我的修正。不要編造 solver 精確數字；沒有依據的請標「推論」。`;
}
