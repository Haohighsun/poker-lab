/* 牌譜庫：載入 N8／GG 牌譜資料夾（只讀），統計與篩選，點一手送到復盤工作台 */
'use strict';
const HF = { format: '', pos: '', spot: '', hand: '', flop: false, sort: 'date', min: '', picked: false };

function statsByPos(hands) {
  const m = {};
  for (const h of hands) {
    const k = h.heroPos || '?'; const s = m[k] || (m[k] = { n: 0, vpip: 0, pfr: 0, net: 0 });
    s.n++; s.vpip += h.vpip ? 1 : 0; s.pfr += h.pfr ? 1 : 0; s.net += h.heroNetBB || 0;
  }
  return m;
}
async function readHandFiles(files) {
  const txt = [...files].filter(f => /\.txt$/i.test(f.name));
  let added = 0, seen = new Set(S.hands.map(h => h.key)), bad = 0;
  const batch = [];
  for (const f of txt) {
    const text = await f.text();
    if (!text.includes('Poker Hand #')) continue;
    for (const raw of splitHands(text)) {
      const h = parseHand(raw, f.webkitRelativePath || f.name);
      if (!h.id || !h.heroPos) { bad++; continue; }
      if (seen.has(h.key)) continue; seen.add(h.key); batch.push(h); added++;
    }
  }
  if (batch.length) { await DB.put('hands', batch); S.hands = await DB.all('hands'); }
  return { added, bad, files: txt.length };
}

PAGES.hands = {
  render(m) {
    const all = S.hands;
    m.innerHTML = `
      <h1>牌譜庫</h1>
      <p class="sub">選擇 N8 / GG 匯出的手牌歷史資料夾或 <code>.txt</code> 文字牌譜檔。<b>只讀取，不會修改或搬動原檔</b>；解析結果存在這個瀏覽器。</p>
      ${typeof n8CardHTML === 'function' ? n8CardHTML() : ''}
      <div class="card row">
        <label class="btn pri">選擇牌譜資料夾<input type="file" id="hDir" webkitdirectory multiple hidden></label>
        <label class="btn">或選幾個 .txt 檔<input type="file" id="hFiles" accept=".txt" multiple hidden></label>
        <span class="muted small" id="hMsg">目前 ${all.length.toLocaleString()} 手</span>
        ${all.length ? '<button class="btn danger sm" id="hClear">清空牌譜庫</button>' : ''}
      </div>
      ${all.length ? `
      <div class="grid g4" id="hTop"></div>
      <div class="card"><h2>各位置數據 <span class="tag exact">從牌譜直接計算</span></h2><div id="hPos"></div>
        <p class="small faint">VPIP＝翻前主動入池（跟注或加注，不含大盲過牌）；PFR＝翻前加注。BB/100 在手數少時波動極大，樣本不足時無法拿來判斷真實勝率。</p></div>
      <div class="card">
        <div class="row">
          <label class="f">賽制<select id="hfFormat"><option value="">全部</option><option>CASH</option><option>MTT</option></select></label>
          <label class="f">Hero 位置<select id="hfPos"><option value="">全部</option>${POSITIONS.map(p => `<option>${p}</option>`).join('')}</select></label>
          <label class="f">翻前情境<select id="hfSpot"><option value="">全部</option>${['RFI', 'vs Limp', 'vs Open', 'vs 3-bet', 'vs 4-bet+', '未行動'].map(p => `<option>${p}</option>`).join('')}</select></label>
          <label class="f">手牌（例：AK、AKs、77）<input id="hfHand" style="width:110px"></label>
          <label class="f">輸贏至少（BB）<input id="hfMin" type="number" style="width:90px"></label>
          <label class="f">排序<select id="hfSort"><option value="date">時間（新到舊）</option><option value="loss">虧最多</option><option value="win">盈最多</option><option value="pot">底池最大</option></select></label>
          <label class="row small"><input type="checkbox" id="hfFlop"> 只看有看到翻牌</label>
          ${typeof n8AtlasMap === 'function' && n8AtlasMap().size ? '<label class="row small"><input type="checkbox" id="hfPicked"> 只看挑出來復盤的</label>' : ''}
        </div>
      </div>
      <div class="card"><div id="hList"></div></div>` : `<div class="notice info">還沒有匯入任何牌譜。<br>請點上方「選擇牌譜資料夾」或「或選幾個 .txt 檔」，選取 N8 / GG 匯出的手牌歷史（<code>.txt</code>）即可一次讀入並解析（圖片、PDF 等非牌譜檔會自動略過）。</div>`}`;
    const load = async files => { $('#hMsg').textContent = '讀取中…'; const r = await readHandFiles(files); toast(`新增 ${r.added} 手（讀 ${r.files} 個 txt${r.bad ? `，${r.bad} 手無法解析` : ''}）`); go('hands'); };
    $('#hDir').onchange = e => load(e.target.files);
    $('#hFiles').onchange = e => load(e.target.files);
    if (typeof n8Bind === 'function') { n8Bind(); n8Check(); }
    if (!all.length) return;
    $('#hClear').onclick = async () => { if (confirm(`清空 ${all.length} 手解析結果？（原始 txt 不受影響，可重新載入；自動讀取的最近幾個月會再讀回來）`)) { if (typeof N8 !== 'undefined' && N8.busy) await N8.busy; /* 等自動讀取告一段落再清，否則它會把清掉的檔記成讀過 */ await DB.clear('hands'); S.hands = []; await setSetting('n8seen', null); go('hands'); } };
    this.top();
    ['#hfFormat', '#hfPos', '#hfSpot', '#hfHand', '#hfMin', '#hfSort', '#hfFlop', '#hfPicked'].forEach(id => { if ($(id)) $(id).oninput = () => this.list(); });
    $('#hfFormat').value = HF.format; $('#hfPos').value = HF.pos; $('#hfSpot').value = HF.spot; $('#hfHand').value = HF.hand; $('#hfMin').value = HF.min; $('#hfSort').value = HF.sort; $('#hfFlop').checked = HF.flop; if ($('#hfPicked')) $('#hfPicked').checked = HF.picked;
    this.list();
  },
  top() {
    const all = S.hands, cash = all.filter(h => h.format === 'CASH'), mtt = all.filter(h => h.format === 'MTT');
    const net = cash.reduce((s, h) => s + h.heroNetBB, 0);
    const dates = all.map(h => h.date).sort();
    $('#hTop').innerHTML = [['總手數', all.length.toLocaleString(), `${dates[0] || ''} ～ ${dates[dates.length - 1] || ''}`], ['Cash', cash.length, `淨 ${r1(net)}BB｜${cash.length ? r1(net / cash.length * 100) : 0} BB/100`], ['MTT', mtt.length, `${new Set(mtt.map(h => h.tourney)).size} 種賽事`],
      ['VPIP / PFR', all.length ? `${pct(all.filter(h => h.vpip).length / all.length, 0)} / ${pct(all.filter(h => h.pfr).length / all.length, 0)}` : '-', '全部手牌']]
      .map(([k, v, s]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="small muted">${s}</div></div>`).join('');
    const sp = statsByPos(HF.format ? all.filter(h => h.format === HF.format) : all);
    $('#hPos').innerHTML = `<table class="t"><tr><th>位置</th><th>手數</th><th>VPIP</th><th>PFR</th><th>淨 BB</th><th>BB/100</th></tr>${POSITIONS.filter(p => sp[p]).map(p => { const s = sp[p];
      return `<tr><td>${p}</td><td>${s.n}</td><td>${pct(s.vpip / s.n, 0)}</td><td>${pct(s.pfr / s.n, 0)}</td><td class="${s.net >= 0 ? 'pos' : 'neg'}">${r1(s.net)}</td><td>${r1(s.net / s.n * 100)}</td></tr>`; }).join('')}</table>`;
  },
  list() {
    Object.assign(HF, { format: $('#hfFormat').value, pos: $('#hfPos').value, spot: $('#hfSpot').value, hand: $('#hfHand').value.trim(), min: $('#hfMin').value, sort: $('#hfSort').value, flop: $('#hfFlop').checked, picked: !!$('#hfPicked')?.checked });
    this.top();
    const q = HF.hand.toUpperCase().replace(/S$/, 's').replace(/O$/, 'o');
    let rows = S.hands.filter(h => (!HF.format || h.format === HF.format) && (!HF.pos || h.heroPos === HF.pos) && (!HF.spot || h.spot === HF.spot) && (!HF.flop || h.sawFlop)
      && (!q || h.heroClass === q || h.heroClass.slice(0, 2) === q) && (!HF.min || Math.abs(h.heroNetBB) >= +HF.min));
    const tag = h => typeof n8Tag === 'function' ? n8Tag(h.key) : '';
    if (HF.picked) rows = rows.filter(h => n8AtlasMap().has(h.key));
    const potBB = h => (h.totalPot || 0) / (h.bbVal || 1);
    rows.sort(HF.sort === 'loss' ? (a, b) => a.heroNetBB - b.heroNetBB : HF.sort === 'win' ? (a, b) => b.heroNetBB - a.heroNetBB : HF.sort === 'pot' ? (a, b) => potBB(b) - potBB(a) : (a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const shown = rows.slice(0, 300);
    const sb = (k, l) => `<button class="btn ${HF.sort === k ? 'pri' : ''}" data-sort="${k}">${l}</button>`;
    const arrow = HF.sort === 'loss' ? ' ▲虧' : HF.sort === 'win' ? ' ▼盈' : ' ⇅';
    $('#hList').innerHTML = `<div class="row" style="margin-bottom:10px">${sb('loss', '🔻 虧最多')}${sb('win', '🔺 盈最多')}${sb('pot', '💰 底池最大')}${sb('date', '🕒 最新')}
        <span class="small muted">符合 ${rows.length} 手${rows.length > 300 ? '（顯示前 300 手）' : ''}，點一列開復盤</span></div>
      <div class="scroll"><table class="t"><tr><th>日期</th><th>賽制</th><th>位置</th><th>手牌</th><th>有效BB</th><th>情境</th><th>公牌</th><th style="cursor:pointer;color:var(--p4)" id="hSortRes" title="點一下切換：虧最多／盈最多">結果BB${arrow}</th></tr>
      ${shown.map(h => `<tr class="click" data-k="${esc(h.key)}"><td>${h.date} <span class="faint">${h.time.slice(0, 5)}</span></td><td>${h.format}${h.format === 'MTT' ? ' <span class="faint small">' + esc(h.tourney.slice(0, 14)) + '</span>' : ''}</td><td>${h.heroPos}</td><td>${cardsHTML(h.heroCards)}</td><td>${r1(h.effBB)}</td><td>${h.spot} ${tag(h)}</td><td>${h.sawFlop || h.board.length ? cardsHTML(h.board) : '<span class="faint">—</span>'}</td><td class="${h.heroNetBB >= 0 ? 'pos' : 'neg'}">${h.heroNetBB > 0 ? '+' : ''}${r1(h.heroNetBB)}</td></tr>`).join('')}</table></div>
      <div class="hm-list">${shown.map(h => `<div class="hm-row click" data-k="${esc(h.key)}">
        <div class="hm-top"><span class="hm-cards">${cardsHTML(h.heroCards)}</span><b class="hm-pos">${h.heroPos}</b><span class="hm-res ${h.heroNetBB >= 0 ? 'pos' : 'neg'}">${h.heroNetBB > 0 ? '+' : ''}${r1(h.heroNetBB)} BB${h.format === 'CASH' && h.heroNet != null ? `<small>${h.heroNet < 0 ? '−' : '+'}$${Math.abs(h.heroNet).toFixed(2)}</small>` : ''}</span></div>
        <div class="hm-sub">${h.date.slice(5)} ${h.time.slice(0, 5)}｜${h.format}｜${esc(h.spot)}｜有效 ${r1(h.effBB)}BB</div>
        ${h.board.length ? `<div class="hm-board">${cardsHTML(h.board)}</div>` : ''}${tag(h) ? `<div style="margin-top:8px">${tag(h)}</div>` : ''}</div>`).join('')}</div>`;
    $$('#hList [data-k]').forEach(tr => tr.onclick = () => go('review', { handKey: tr.dataset.k }));
    if (typeof n8BindTags === 'function') n8BindTags($('#hList'));
    const setSort = k => { $('#hfSort').value = k; this.list(); };
    $$('#hList [data-sort]').forEach(b => b.onclick = () => setSort(b.dataset.sort));
    $('#hSortRes').onclick = () => setSort(HF.sort === 'loss' ? 'win' : 'loss');
  }
};
