/* 紀錄庫（相容浩 Poker Lab 的 records 格式）、首頁總覽、設定與備份 */
'use strict';
const TYPES = {
  hand: { label: '牌局紀錄', icon: '♠' }, event: { label: '賽事與損益', icon: '◎' }, cash: { label: '現金桌場次', icon: '$' },
  ai: { label: 'AI 討論', icon: '◇' }, concept: { label: '觀念庫', icon: '◈' }, video: { label: '影片研究', icon: '▶' },
  article: { label: '文章研究', icon: '▤' }, mood: { label: '心態紀錄', icon: '♡' }, other: { label: '其他', icon: '•' }
};
const FIELD_SETS = {
  hand: [['location', '現場／平台'], ['stakes', '盲注／有效籌碼'], ['hero', 'Hero 位置／手牌'], ['villain', '對手位置／類型'], ['stage', '比賽階段／ICM'], ['result', '結果']],
  event: [['venue', '賽事／場館／平台'], ['mode', '現場或線上'], ['buyin', '總買入', 'number'], ['prize', '獎金', 'number'], ['profit', '淨損益（可直接填）', 'number'], ['rank', '名次／參賽人數'], ['mindset', '狀態／自我評分']],
  cash: [['venue', '平台／場館'], ['stakes', '盲注'], ['hours', '時長（小時）', 'number'], ['buyin', '總買入', 'number'], ['cashout', 'Cash Out', 'number'], ['profit', '淨損益（可直接填）', 'number'], ['mindset', '狀態／自我評分']],
  ai: [['question', '原始問題'], ['gto', 'GTO 基準'], ['exploit', '實戰 Exploit／玩家池'], ['related', '相關牌局或連結']],
  concept: [['category', '分類'], ['principle', '核心原則'], ['exceptions', '例外與實戰調整'], ['related', '相關牌局／文章／影片']],
  video: [['url', 'YouTube 網址'], ['source', '影片／頻道'], ['timeline', '時間軸重點'], ['depth', '適用深度／情境']],
  article: [['url', '文章網址'], ['source', '網站／作者'], ['published', '發布日期'], ['context', '適用情境／可能過時處']],
  mood: [['score', '心態分數 1–5', 'number'], ['trigger', '觸發事件'], ['response', '我怎麼處理']],
  other: []
};
function recProfit(r) {
  const f = r.fields || {};
  if (typeof f.profit === 'number' && !isNaN(f.profit)) return f.profit;
  if (r.type === 'event' && typeof f.buyin === 'number') return (f.prize || 0) - f.buyin;
  if (r.type === 'cash' && typeof f.buyin === 'number' && typeof f.cashout === 'number') return f.cashout - f.buyin;
  return null;
}
/* 比對用：欄位順序不同、只有時間不同，都算同樣內容 */
function recBody(r) {
  const sorted = (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v;
  return JSON.stringify({ ...r, updatedAt: '', prev: null }, sorted);
}
/* 存紀錄：更新舊紀錄時，把更新前的內容留在 prev（只留一版）；內容沒變就保留原本的上一版。
   prev 跟著紀錄一起同步和匯出，舊紀錄沒有這個欄位也照常使用。 */
async function putRecord(rec) {
  const { prev: ignored, ...next } = rec, old = S.records.find(r => r.id === rec.id);
  if (old) {
    const { prev: older, ...was } = old, keepPrev = recBody(old) === recBody(rec) ? older : was;
    if (keepPrev) next.prev = keepPrev;
  }
  await DB.put('records', next); S.records = await DB.all('records'); return next;
}
/* 換回上一版：現在這版變成上一版，所以可以再換回來。updatedAt 用現在時間，同步時才會以這次為準 */
async function restorePrev(id) {
  const old = S.records.find(r => r.id === id);
  return putRecord({ ...structuredClone(old.prev), id, updatedAt: new Date().toISOString() });
}
function undoPrevText(rec) { return `換回上一版「${rec.prev.title || '未命名'}」（${new Date(rec.prev.updatedAt).toLocaleString('zh-TW', { hour12: false })} 存的）？\n現在這版會留著，可以再換回來。`; }
let recType = '', recQ = '';

PAGES.records = {
  render(m) {
    m.innerHTML = `<h1>紀錄庫</h1><p class="sub">賽事損益、現金桌場次、牌局、AI 討論、觀念、影片、文章、心態。格式與「浩 Poker Lab」相容，可以直接匯入它的 JSON 備份。</p>
      <div class="row" style="margin-bottom:12px"><button class="btn pri" id="recNew">＋ 新增紀錄</button>
        <select id="recType"><option value="">全部類型</option>${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${recType === k ? 'selected' : ''}>${t.icon} ${t.label}（${S.records.filter(r => r.type === k).length}）</option>`).join('')}</select>
        <input id="recQ" placeholder="搜尋標題、內容、標籤" value="${esc(recQ)}" style="flex:1;min-width:200px"></div>
      <div class="card" id="recList"></div>
      <dialog id="recDlg"></dialog>`;
    $('#recNew').onclick = () => this.form();
    $('#recType').onchange = e => { recType = e.target.value; this.list(); };
    $('#recQ').oninput = e => { recQ = e.target.value; this.list(); };
    this.list();
  },
  list() {
    const q = recQ.toLowerCase();
    const rows = S.records.filter(r => (!recType || r.type === recType) && (!q || JSON.stringify([r.title, r.content, r.analysis, r.tags, r.review]).toLowerCase().includes(q)))
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    $('#recList').innerHTML = rows.length ? `<div class="scroll" style="max-height:680px"><table class="t"><tr><th>日期</th><th>類型</th><th>標題</th><th>損益</th><th>標籤</th></tr>${rows.map(r => { const p = recProfit(r);
      return `<tr class="click" data-id="${esc(r.id)}"><td>${esc(r.date)}</td><td>${TYPES[r.type]?.icon || '•'} ${esc(TYPES[r.type]?.label || r.type)}</td><td>${esc(r.title || '未命名')}</td><td class="${p > 0 ? 'pos' : p < 0 ? 'neg' : ''}">${p == null ? '' : (p > 0 ? '+' : '') + p}</td><td>${(r.tags || []).map(t => `<span class="tag">${esc(t)}</span>`).join('')}</td></tr>`; }).join('')}</table></div>`
      : '<p class="muted">沒有紀錄。可以新增，或到「設定與備份」匯入浩 Poker Lab 的 JSON。</p>';
    $$('#recList tr[data-id]').forEach(tr => tr.onclick = () => this.form(S.records.find(r => r.id === tr.dataset.id)));
  },
  form(rec) {
    const r = rec || { id: '', type: recType || 'event', date: today(), title: '', content: '', analysis: '', tags: [], review: '', fields: {} };
    const d = $('#recDlg');
    const fieldsHTML = t => (FIELD_SETS[t] || []).map(([k, l, ty]) => `<label class="f">${l}<input data-fk="${k}" type="${ty || 'text'}" step="any" value="${esc(r.fields?.[k] ?? '')}"></label>`).join('');
    d.innerHTML = `<h2>${rec ? '編輯紀錄' : '新增紀錄'}</h2>
      <div class="row"><label class="f">類型<select id="rfType">${Object.entries(TYPES).map(([k, t]) => `<option value="${k}" ${r.type === k ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
        <label class="f">日期<input type="date" id="rfDate" value="${esc(r.date)}"></label><label class="f" style="flex:1">標題<input id="rfTitle" value="${esc(r.title)}"></label></div>
      <div class="row" id="rfFields" style="margin-top:8px">${fieldsHTML(r.type)}</div>
      <label class="f" style="margin-top:8px">內容／原始資料<textarea id="rfContent">${esc(r.content)}</textarea></label>
      <label class="f" style="margin-top:8px">分析（AI 或自己）<textarea id="rfAnalysis">${esc(r.analysis)}</textarea></label>
      <label class="f" style="margin-top:8px">結論／下次怎麼做<textarea id="rfReview">${esc(r.review)}</textarea></label>
      <label class="f" style="margin-top:8px">標籤（逗號分隔）<input id="rfTags" value="${esc((r.tags || []).join(', '))}"></label>
      <div class="row" style="margin-top:12px"><button class="btn pri" id="rfSave">儲存</button>
        ${r.fields?.review ? '<button class="btn" id="rfOpen">在復盤工作台開啟</button>' : ''}
        ${r.prev ? '<button class="btn" id="rfUndo">復原上一版</button>' : ''}
        ${rec ? '<button class="btn danger" id="rfDel">刪除</button>' : ''}<button class="btn" id="rfClose">關閉</button></div>`;
    d.showModal();
    $('#rfType').onchange = e => { $('#rfFields').innerHTML = fieldsHTML(e.target.value); };
    $('#rfClose').onclick = () => d.close();
    if ($('#rfOpen')) $('#rfOpen').onclick = () => { d.close(); go('review', { record: r }); };
    if ($('#rfUndo')) $('#rfUndo').onclick = async () => { if (!confirm(undoPrevText(r))) return; const back = await restorePrev(r.id); d.close(); this.list(); this.form(back); toast('已換回上一版'); };
    if ($('#rfDel')) $('#rfDel').onclick = async () => { if (!confirm('刪除這筆紀錄？')) return; await DB.del('records', r.id); S.records = await DB.all('records'); d.close(); this.list(); };
    $('#rfSave').onclick = async () => {
      const fields = { ...(r.fields || {}) };
      $$('[data-fk]', d).forEach(el => fields[el.dataset.fk] = el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value.trim());
      const now = new Date().toISOString();
      const out = { ...r, id: r.id || uid(), type: $('#rfType').value, date: $('#rfDate').value, title: $('#rfTitle').value.trim(), content: $('#rfContent').value.trim(), analysis: $('#rfAnalysis').value.trim(),
        review: $('#rfReview').value.trim(), tags: $('#rfTags').value.split(/[,，]/).map(s => s.trim()).filter(Boolean), fields, createdAt: r.createdAt || now, updatedAt: now };
      await putRecord(out); d.close(); toast('已儲存'); this.list();
    };
  }
};

/* ---------- 首頁 ---------- */
function lineChart(points) {
  if (points.length < 2) return '<p class="muted small">至少要兩筆有損益的紀錄才畫得出走勢。</p>';
  const W = 700, H = 200, pad = 30; const ys = points.map(p => p.y); const min = Math.min(0, ...ys), max = Math.max(0, ...ys); const span = max - min || 1;
  const X = i => pad + i * (W - pad * 2) / (points.length - 1), Y = v => H - pad - (v - min) * (H - pad * 2) / span;
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><line x1="${pad}" x2="${W - pad}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>
    <path d="${d}" fill="none" stroke="var(--p4)" stroke-width="2.5"/>${points.map((p, i) => `<circle cx="${X(i)}" cy="${Y(p.y)}" r="3" fill="var(--p5)"><title>${esc(p.label)}｜累積 ${r1(p.y)}</title></circle>`).join('')}
    <text x="${pad}" y="14" fill="var(--muted)" font-size="12">最高 ${r1(max)}</text><text x="${pad}" y="${H - 8}" fill="var(--muted)" font-size="12">最低 ${r1(min)}</text></svg>`;
}
PAGES.home = {
  render(m) {
    const prof = S.records.map(r => ({ r, p: recProfit(r) })).filter(x => x.p != null).sort((a, b) => (a.r.date || '').localeCompare(b.r.date || ''));
    let acc = 0; const pts = prof.map(x => ({ y: acc += x.p, label: `${x.r.date} ${x.r.title}` }));
    const cash = S.hands.filter(h => h.format === 'CASH'), cashNet = cash.reduce((s, h) => s + h.heroNetBB, 0);
    const recent = S.records.slice().sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 6);
    m.innerHTML = `<h1>今天想研究哪一手？</h1><p class="sub">${APP.name}｜所有資料只存在這台電腦的瀏覽器。</p>
      <div class="grid g4">
        ${[['累積損益（紀錄庫）', prof.length ? (acc > 0 ? '+' : '') + r1(acc) : '—', `${prof.length} 筆有損益`], ['牌譜庫', S.hands.length.toLocaleString() + ' 手', cash.length ? `Cash ${r1(cashNet)}BB｜${r1(cashNet / cash.length * 100)} BB/100` : '尚未載入'],
          ['範圍表', S.ranges.length + ' 張', `${S.ranges.filter(r => r.verified !== '未驗證').length} 張已核對來源`], ['參考資料', S.refs.length + ' 項', `書卡 ${S.refs.filter(r => r.kind === 'book').length}｜截圖 ${S.refs.filter(r => r.kind === 'shot').length}`]]
          .map(([k, v, s]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="small muted">${s}</div></div>`).join('')}
      </div>
      <div class="grid g2" style="margin-top:16px">
        <div class="card"><h2>累積盈虧走勢</h2>${lineChart(pts)}<p class="small faint">來自紀錄庫的「賽事與損益」「現金桌場次」。金額單位依你輸入的為準。</p></div>
        <div class="card"><h2>快速開始</h2>
          <div class="grid" style="gap:8px">
            <button class="btn" onclick="go('review')">♠ 貼一手牌開始復盤</button>
            <button class="btn" onclick="go('hands')">▤ 載入 N8 牌譜資料夾</button>
            <button class="btn" onclick="go('ranges')">▦ 建立第一張範圍表</button>
            <button class="btn" onclick="go('refs')">❖ 索引書卡與 GTO 截圖</button>
            <button class="btn" onclick="go('settings')">⚙ 匯入浩 Poker Lab 備份</button>
          </div></div>
      </div>
      <div class="card"><h2>最近更新</h2>${recent.length ? `<table class="t">${recent.map(r => `<tr><td>${esc(r.date)}</td><td>${TYPES[r.type]?.icon || '•'} ${esc(r.title)}</td><td class="faint small">${esc((r.updatedAt || '').slice(0, 16).replace('T', ' '))}</td></tr>`).join('')}</table>` : '<p class="muted">還沒有紀錄。</p>'}</div>
      <div class="card"><h2>這個工具能做與不能做</h2>
        <p class="small"><span class="tag exact">精確</span>牌譜解析與 BB 換算、VPIP/PFR、組合數與阻擋牌、底池賠率、MDF、詐唬損益平衡點、SPR、手牌對範圍的攤牌勝率（蒙地卡羅，附誤差）。</p>
        <p class="small"><span class="tag approx">近似</span>牌面結構的概念提示（通用原則）、只看攤牌的跟注 EV。</p>
        <p class="small"><span class="tag none">需外部工具</span>翻後 GTO 頻率與多街 EV（GTO Wizard／TexasSolver）、翻前 GTO 範圍本身（從截圖或 HRC 轉錄）、ICM 獎金權益（HRC）。</p></div>`;
  }
};

/* ---------- 設定與備份 ---------- */
PAGES.settings = {
  render(m) {
    const t = S.settings.theme || { preset: 'teal' };
    m.innerHTML = `<h1>設定與備份</h1><p class="sub">儲存方式：<b>${DB.mode()}</b>。清除瀏覽器資料會一起清掉，請定期匯出備份。</p>
      <div class="card"><h2>配色主題</h2>
        <div class="row">${Object.entries(THEMES).map(([k, th]) => `<button class="btn ${!t.custom && t.preset === k ? 'pri' : ''}" data-th="${k}">${th.name}<br>${th.p.map(h => `<i style="display:inline-block;width:14px;height:14px;border-radius:3px;background:#${h};margin:4px 1px 0"></i>`).join('')}</button>`).join('')}</div>
        <h3>自訂（貼 coolors／colorhunt 網址或 4–5 個色碼）</h3>
        <div class="row"><input id="thIn" style="flex:1;min-width:280px" placeholder="例：https://coolors.co/531cb3-944bbb-aa7bc3-cc92c2-dba8ac" value="${esc(t.customSrc || '')}"><button class="btn" id="thApply">套用</button></div>
        <p class="small faint">網址只在本機解析色碼，不會連線到配色網站。第一個顏色是主色；淺色主色會自動用淺色底。</p></div>
      <div class="card"><h2>備份</h2>
        <div class="row"><button class="btn pri" id="bkAll">匯出全部（含牌譜）</button><button class="btn" id="bkLite">匯出（不含牌譜，檔案較小）</button>
          <label class="btn">匯入備份 JSON<input type="file" id="bkIn" accept=".json" hidden></label></div>
        <p class="small muted">可匯入：本工具的備份，或<b>浩 Poker Lab</b> 匯出的 JSON（它的 records 會原樣併入紀錄庫，同 id 以較新的為準）。</p>
        <div id="bkMsg"></div></div>
      ${typeof cloudCardHTML === 'function' ? cloudCardHTML() : ''}
      <div class="card"><h2>關於</h2><p class="small">${APP.name} v${APP.version}｜網路公開版，資料儲存在本機瀏覽器（IndexedDB）｜有設雲端同步才會連到你自己的 Google 試算表。</p></div>`;
    $$('[data-th]').forEach(b => b.onclick = async () => { await setSetting('theme', { preset: b.dataset.th }); applyTheme(); go('settings'); });
    $('#thApply').onclick = async () => { const p = parsePalette($('#thIn').value); if (!p) return toast('找不到 4 個以上的六碼色碼'); await setSetting('theme', { preset: 'violet', custom: p, customSrc: $('#thIn').value.trim() }); applyTheme(); go('settings'); };
    const exp = async withHands => {
      const payload = { app: APP.name, schemaVersion: APP.schema, appVersion: APP.version, exportedAt: new Date().toISOString(), records: S.records, ranges: S.ranges, refs: S.refs, hands: withHands ? S.hands : undefined, settings: { ...S.settings, n8src: undefined, n8seen: undefined, n8atlas: undefined } }; // 讀牌譜的鑰匙不放進備份檔
      download(`hao-poker-studio-backup-${today()}${withHands ? '' : '-lite'}.json`, JSON.stringify(payload), 'application/json');
    };
    $('#bkAll').onclick = () => exp(true); $('#bkLite').onclick = () => exp(false);
    $('#bkIn').onchange = async e => {
      const f = e.target.files[0]; if (!f) return;
      let data; try { data = JSON.parse(await f.text()); } catch { return toast('不是有效的 JSON'); }
      const msg = await importData(data);
      e.target.value = ''; // 讓同一個檔可以再選一次
      $('#bkMsg').innerHTML += `<div class="notice info">${new Date().toLocaleTimeString()}｜已匯入 <b>${esc(f.name)}</b>：${msg}（來源：${esc(data.app || '未知')}）。目前共有範圍 <b>${S.ranges.length}</b> 張</div>`; toast('匯入完成');
    };
    if (typeof cloudBind === 'function') cloudBind();
  }
};

/* 匯入（檔案或雲端共用）：合併進目前資料，回傳摘要文字 */
async function importData(data) {
  const valid = r => r && typeof r.id === 'string' && typeof r.type === 'string';
  const recs = (data.records || []).filter(valid);
  // 同 id 以 updatedAt 較新者為準；只寫入勝出的項目
  const winners = (cur, inc) => { const map = new Map(cur.map(x => [x.id, x])); return inc.filter(x => { const o = map.get(x.id); return !o || (x.updatedAt || '') >= (o.updatedAt || ''); }); };
  const wr = winners(S.records, recs); if (wr.length) await DB.put('records', wr);
  let msg = `紀錄 ${wr.length} 筆`;
  for (const k of ['ranges', 'refs', 'hands']) if (Array.isArray(data[k]) && data[k].length) { const w = winners(S[k], data[k].filter(x => x && typeof x.id === 'string')); if (w.length) await DB.put(k, w); msg += `、${k === 'ranges' ? '範圍' : k === 'refs' ? '參考' : '牌譜'} ${w.length} 筆`; }
  // 我的修正：逐手合併，較新的為準
  if (data.settings?.myAdj) { const cur = structuredClone(S.settings.myAdj || {}); let n = 0;
    for (const rid in data.settings.myAdj) for (const h in data.settings.myAdj[rid]) { const x = data.settings.myAdj[rid][h], o = cur[rid]?.[h]; if (!o || (x.at || '') > (o.at || '')) { (cur[rid] ||= {})[h] = x; n++; } }
    if (n) { await setSetting('myAdj', cur); msg += `、我的修正 ${n} 手`; } }
  // 其他設定：訓練成績取題數多的、現場記帳取較新的；配色等偏好只在這台瀏覽器還沒設定時才還原，不蓋掉現有的
  const SET_ZH = { trainStat: '訓練成績與錯題本', liveLog: '現場記帳', theme: '配色', trainCfg: '訓練篩選', n8src: '牌譜自動讀取', ckGoal: '練習目標' }, got = [];
  for (const [k, v] of Object.entries(data.settings || {})) {
    if (k === 'myAdj' || k === 'liveSessions' || k === 'n8seen' || k === 'n8atlas' || v == null) continue;
    const o = S.settings[k];
    const take = k === 'trainStat' ? (v.n || 0) > (o?.n || 0)
      : k === 'n8src' ? !o || (v.at || '') > (o.at || '') // 換過鑰匙，用新的那把
      : k === 'liveLog' || k === 'ckGoal' ? !o || (v.at || '') > (o.at || '')
      : o == null;
    if (take) { await setSetting(k, v); got.push(SET_ZH[k] || k); }
  }
  // 現場記帳場次：逐場合併，較新的為準（刪除是 deleted 標記，也照這個規則傳過去）
  if (data.settings?.liveSessions && typeof data.settings.liveSessions === 'object') { const cur = { ...(S.settings.liveSessions || {}) }; let n = 0;
    for (const [id, x] of Object.entries(data.settings.liveSessions)) { if (!x || typeof x !== 'object') continue; const o = cur[id]; if (!o || (x.updatedAt || '') > (o.updatedAt || '')) { cur[id] = x; n++; } }
    if (n) { await setSetting('liveSessions', cur); msg += `、現場記帳 ${n} 場`; } }
  if (got.length) { msg += `、設定：${got.join('、')}`; if (got.includes('配色')) applyTheme(); }
  await loadState();
  return msg;
}
