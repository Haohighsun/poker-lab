/* 浩 Poker 研究室｜現場記帳：讀 Google 試算表（發布成 CSV）或本機 CSV，畫累計損益
   欄位照承浩舊 App：日期、遊戲類型（現金桌／錦標賽）、Buy-in（單次）、買入次數（空白＝1）、Cash Out、遊戲時長（小時）、備註
   總投入＝Buy-in × 買入次數；損益＝Cash Out − 總投入 */
'use strict';

const LIVE = { rows: [], type: '', msg: '' };
const LIVE_TYPES = ['現金桌', '錦標賽'];

/* CSV → 二維陣列（支援引號、逗號、換行） */
function liveCSV(text) {
  const out = []; let row = [], cell = '', q = false;
  text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); out.push(row); }
  return out;
}
const liveNum = s => { const t = String(s ?? '').replace(/[,\s$＄元]/g, '').replace(/^NT/i, ''); if (t === '' || t === '-') return null; const n = Number(t); return Number.isFinite(n) ? n : null; };
function liveDate(s) {
  const m = String(s || '').trim().match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}
function liveType(s) {
  const t = String(s || '').trim().toUpperCase();
  if (/現金|CASH/.test(t)) return '現金桌';
  if (/錦標|MTT|TOURN|賽/.test(t)) return '錦標賽';
  return t || '（未填）';
}

/* 找標題列（有日期或時間戳記，且有 Buy-in 或買入），依欄名對應；損益自己重算 */
function liveParse(text) {
  const t = liveCSV(text); const norm = c => c.trim().replace(/[\s\-＊*]/g, '').toLowerCase();
  const has = (r, ...names) => r.some(c => names.includes(norm(c)));
  const hi = t.findIndex(r => has(r, '日期', '時間戳記', 'timestamp') && has(r, 'buyin', '買入'));
  if (hi < 0) throw new Error('找不到標題列（要有「日期」和「Buy-in」兩欄）');
  const H = t[hi].map(norm); const col = (...n) => H.findIndex(h => n.includes(h));
  const ci = { d: col('日期'), ts: col('時間戳記', 'timestamp'), t: col('遊戲類型', '賽制'), b: col('buyin', '買入'), c: col('cashout', '兌現'), h: col('遊戲時長', '時數', '時長'), n: col('備註'), k: col('買入次數', '次數') };
  const rows = []; let skipped = 0;
  for (const r of t.slice(hi + 1)) {
    if (!r.some(x => x.trim())) continue;
    const date = liveDate(r[ci.d]) || liveDate(r[ci.ts]); const unit = liveNum(r[ci.b]), cash = liveNum(r[ci.c]);
    const k = ci.k >= 0 && liveNum(r[ci.k]) > 0 ? liveNum(r[ci.k]) : 1, buy = unit == null ? null : unit * k;
    if (!date || buy == null || cash == null) { skipped++; continue; }
    const hours = ci.h >= 0 ? liveNum(r[ci.h]) : null;
    rows.push({ date, type: liveType(r[ci.t]), unit, k, buy, cash, profit: cash - buy, hours: hours > 0 ? hours : null, note: ci.n >= 0 ? (r[ci.n] || '').trim() : '' });
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return { rows, skipped };
}

/* 一般編輯網址 → CSV 匯出網址；「發布到網路」的 CSV 網址原樣使用 */
function liveURL(u) {
  u = u.trim();
  if (/\/pub\?|output=csv|format=csv/.test(u)) return u;
  const m = u.match(/\/spreadsheets\/d\/([\w-]+)/); if (!m) return u;
  const g = u.match(/[#&?]gid=(\d+)/);
  return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${g ? '&gid=' + g[1] : ''}`;
}

const money = n => (n > 0 ? '+' : '') + Math.round(n).toLocaleString();
const pnlColor = n => n >= 0 ? '#5bbf8a' : '#d9667a';
function liveSum(rows) {
  const buy = rows.reduce((s, r) => s + r.buy, 0), cash = rows.reduce((s, r) => s + r.cash, 0);
  const timed = rows.filter(r => r.hours), hrs = timed.reduce((s, r) => s + r.hours, 0);
  return { n: rows.length, buy, cash, profit: cash - buy, hrs, hourly: hrs ? timed.reduce((s, r) => s + r.profit, 0) / hrs : null,
    roi: buy ? (cash - buy) / buy : null, win: rows.length ? rows.filter(r => r.profit > 0).length / rows.length : null };
}

/* 累計損益：x 軸依日期 */
function liveLine(rows) {
  if (!rows.length) return '<p class="muted">沒有符合條件的場次。</p>';
  const W = 760, H = 260, L = 56, R = 16, T = 16, B = 28;
  const day = d => Date.parse(d + 'T00:00:00Z') / 864e5;
  const x0 = day(rows[0].date), x1 = day(rows.at(-1).date);
  let acc = 0; const pts = [{ x: x0, y: 0 }, ...rows.map((r, i) => ({ x: day(r.date) + i * 1e-4, y: acc += r.profit, r }))];
  const ys = pts.map(p => p.y); const ymin = Math.min(...ys), ymax = Math.max(...ys), span = ymax - ymin || 1;
  const X = v => L + (x1 === x0 ? (W - L - R) / 2 : (v - x0) * (W - L - R) / (x1 - x0 + 4e-4 * rows.length)), Y = v => T + (ymax - v) * (H - T - B) / span;
  const ticks = [ymin, ymin + span / 2, ymax].map(v => `<text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" fill="var(--muted)" font-size="11">${Math.round(v).toLocaleString()}</text>`).join('');
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const last = acc;
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto"><line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--line)" stroke-dasharray="4 4"/>${ticks}
    <text x="${L}" y="${H - 8}" fill="var(--muted)" font-size="11">${rows[0].date}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" fill="var(--muted)" font-size="11">${rows.at(-1).date}</text>
    <path d="${d}" fill="none" stroke="${pnlColor(last)}" stroke-width="2.4"/>
    ${pts.slice(1).map(p => `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="3" fill="${pnlColor(p.r.profit)}"><title>${esc(p.r.date)}｜${esc(p.r.type)}｜本場 ${money(p.r.profit)}｜累計 ${money(p.y)}${p.r.note ? '｜' + esc(p.r.note) : ''}</title></circle>`).join('')}</svg>`;
}

/* ---------- 場次（2026-12-09 起）：直接在網站記帳，每場一筆，存在 settings.liveSessions（id → 場次），跟著雲端同步逐筆合併 ----------
   舊的 CSV／試算表連結仍可匯入：會轉成場次（同一列內容產生同一個 id，重複匯入不會變兩筆）。刪除用 deleted 標記，其他裝置同步後也會消失。 */
function liveSessions() { return S.settings.liveSessions || {}; }
function liveCsvId(r, seen) { const k = [r.date, r.type, r.unit, r.k, r.cash, r.hours ?? '', r.note].join('|'); const n = (seen[k] = (seen[k] || 0) + 1); let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0; return 'csv-' + h.toString(36) + '-' + n; }
async function liveMergeCsv(rows) {
  const cur = { ...liveSessions() }, seen = {}; let n = 0; const now = '2000-01-01T00:00:00.000Z'; // 舊資料轉入用很早的時間，任何真正的修改或刪除都比它新
  for (const r of rows) { const id = liveCsvId(r, seen); if (cur[id]) continue;
    cur[id] = { id, date: r.date, type: r.type, buyin: r.unit, count: r.k, cashout: r.cash, hours: r.hours, note: r.note || '', updatedAt: now }; n++; }
  if (n) await setSetting('liveSessions', cur);
  return n;
}
function liveRowsAll() {
  return Object.values(liveSessions()).filter(x => x && !x.deleted && x.date && Number.isFinite(x.buyin) && Number.isFinite(x.cashout))
    .map(x => { const k = x.count > 0 ? x.count : 1, buy = x.buyin * k; return { id: x.id, date: x.date, type: x.type || '（未填）', unit: x.buyin, k, buy, cash: x.cashout, profit: x.cashout - buy, hours: x.hours > 0 ? x.hours : null, note: x.note || '' }; })
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}
async function liveMigrate() { // 第一次：把舊的 CSV 資料轉成場次
  const cfg = S.settings.liveLog || {};
  if (!S.settings.liveSessions && cfg.csv) try { await liveMergeCsv(liveParse(cfg.csv).rows); } catch {}
}

PAGES.live = {
  edit: null,
  async load(src) {
    const cfg = S.settings.liveLog || {};
    try {
      let text, from;
      if (src instanceof File) { text = await src.text(); from = '本機檔案 ' + src.name; }
      else { const url = liveURL(cfg.url || ''); if (!url) throw new Error('還沒貼試算表連結'); const r = await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), { cache: 'no-store' });
        if (!r.ok) throw new Error('讀取失敗（HTTP ' + r.status + '），試算表可能還沒發布到網路'); text = await r.text(); from = '試算表連結';
        if (/^\s*</.test(text)) throw new Error('拿到的是網頁不是 CSV：請用「發布到網路 → CSV」的連結'); }
      const { rows, skipped } = liveParse(text);
      await setSetting('liveLog', { ...cfg, csv: text, at: new Date().toISOString(), from });
      const n = await liveMergeCsv(rows);
      LIVE.msg = `${new Date().toLocaleTimeString()}｜從${from}讀到 ${rows.length} 場，新增 ${n} 場${skipped ? `，${skipped} 列缺日期／Buy-in／Cash Out 所以略過` : ''}`;
    } catch (e) { LIVE.msg = '⚠ ' + e.message; }
    if (current === 'live') this.draw();
  },
  async render(m) {
    await liveMigrate();
    const cfg = S.settings.liveLog || {};
    m.innerHTML = `<h1>現場記帳</h1><p class="sub">打完一場直接在這裡記，存好會自動同步到 Google 試算表，手機、筆電看到的是同一份。點下面場次可以修改或刪除。</p>
      <div class="card" id="lvForm"></div>
      <div id="lvBody"></div>
      <details class="card"><summary class="small muted">匯入舊資料（CSV 檔或試算表連結）</summary>
        <div class="row" style="align-items:flex-end;margin-top:8px">
        <label class="f" style="flex:1;min-width:min(320px,100%)">試算表 CSV 連結（「檔案 → 共用 → 發布到網路」→ 選「紀錄」、CSV）<input id="lvUrl" value="${esc(cfg.url || '')}" placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?gid=…&single=true&output=csv"></label>
        <button class="btn" id="lvLoad">讀取連結</button>
        <label class="btn">選 CSV 檔<input type="file" id="lvFile" accept=".csv,text/csv" hidden></label></div>
        <p class="small faint">同一場重複匯入不會變兩筆。</p></details>
      <p class="small faint" id="lvMsg"></p>`;
    $('#lvLoad').onclick = async () => { await setSetting('liveLog', { ...(S.settings.liveLog || {}), url: $('#lvUrl').value.trim() }); $('#lvMsg').textContent = '讀取中…'; this.load(); };
    $('#lvFile').onchange = e => { const f = e.target.files[0]; if (f) this.load(f); e.target.value = ''; };
    this.edit = null; this.form(); this.draw();
  },
  form() {
    const f = $('#lvForm'); if (!f) return;
    const x = this.edit ? liveSessions()[this.edit] || {} : {};
    const lastType = (() => { try { return localStorage.getItem('hps-live-type') || '錦標賽'; } catch { return '錦標賽'; } })();
    const ty = x.type || lastType;
    f.innerHTML = `<h2>${this.edit ? '修改這場' : '新增一場'}</h2>
      <div class="row" style="flex-wrap:wrap;gap:10px;align-items:flex-end">
        <label class="f">日期<input type="date" id="lvD" value="${esc(x.date || today())}"></label>
        <div class="f">類型<div class="row" style="gap:6px">${LIVE_TYPES.map(t => `<button class="btn ${t === ty ? 'pri' : ''}" data-ty="${t}">${t}</button>`).join('')}</div></div>
        <label class="f">Buy-in<input id="lvB" inputmode="decimal" value="${x.buyin ?? ''}" placeholder="1000" style="width:110px"></label>
        <label class="f">買入次數<input id="lvK" inputmode="numeric" value="${x.count || 1}" style="width:80px"></label>
        <label class="f">Cash Out<input id="lvC" inputmode="decimal" value="${x.cashout ?? ''}" placeholder="0" style="width:110px"></label>
        <label class="f">時長（小時）<input id="lvH" inputmode="decimal" value="${x.hours ?? ''}" style="width:90px"></label>
        <label class="f" style="flex:1;min-width:min(240px,100%)">備註<input id="lvN" maxlength="300" value="${esc(x.note || '')}" placeholder="選填"></label></div>
      <div class="row" style="margin-top:10px;gap:8px;align-items:center"><button class="btn pri" id="lvSave">儲存</button>
        ${this.edit ? '<button class="btn" id="lvCancel">取消修改</button><button class="btn" id="lvDel" style="color:#e0697a">刪除這場</button>' : ''}
        <b id="lvPnl"></b><span class="small muted" id="lvSaveMsg"></span></div>`;
    let type = ty;
    $$('[data-ty]', f).forEach(b => b.onclick = () => { type = b.dataset.ty; $$('[data-ty]', f).forEach(c => c.classList.toggle('pri', c === b)); });
    const num = id => { const t = $(id).value.replace(/[,\s]/g, ''); if (t === '') return null; const n = Number(t); return Number.isFinite(n) ? n : NaN; };
    const calc = () => { const b = num('#lvB'), k = Math.max(1, Math.round(num('#lvK') || 1)), c = num('#lvC'); const p = (c || 0) - (b || 0) * k;
      $('#lvPnl').textContent = b == null && c == null ? '' : `損益 ${money(p)}`; $('#lvPnl').style.color = pnlColor(p); };
    ['#lvB', '#lvK', '#lvC'].forEach(id => $(id).oninput = calc); calc();
    $('#lvSave').onclick = async () => {
      const date = $('#lvD').value, b = num('#lvB'), c = num('#lvC'), h = num('#lvH'), k = Math.max(1, Math.round(num('#lvK') || 1));
      const miss = [!date && '日期', !Number.isFinite(b) && 'Buy-in', !Number.isFinite(c) && 'Cash Out'].filter(Boolean);
      if (miss.length) { $('#lvSaveMsg').textContent = '還沒填：' + miss.join('、'); return; }
      const id = this.edit || 'lv-' + uid(), cur = { ...liveSessions() };
      cur[id] = { ...(cur[id] || {}), id, date, type, buyin: b, count: k, cashout: c, hours: Number.isFinite(h) && h > 0 ? h : null, note: $('#lvN').value.trim().slice(0, 300), updatedAt: new Date().toISOString() };
      await setSetting('liveSessions', cur); try { localStorage.setItem('hps-live-type', type); } catch {}
      toast(`已儲存：${date} ${type} ${money(c - b * k)}`); this.edit = null; this.form(); this.draw();
    };
    if (this.edit) {
      $('#lvCancel').onclick = () => { this.edit = null; this.form(); };
      let armed = false;
      $('#lvDel').onclick = async () => { if (!armed) { armed = true; $('#lvDel').textContent = '再按一次確定刪除'; return; }
        const cur = { ...liveSessions() }; cur[this.edit] = { ...cur[this.edit], deleted: true, updatedAt: new Date().toISOString() };
        await setSetting('liveSessions', cur); toast('已刪除'); this.edit = null; this.form(); this.draw(); };
    }
  },
  draw() {
    const msg = $('#lvMsg'); if (msg) msg.textContent = LIVE.msg || ''; const body = $('#lvBody'); if (!body) return;
    const all = LIVE.rows = liveRowsAll();
    if (!all.length) { body.innerHTML = `<div class="card"><p class="muted">還沒有場次。用上面的表單新增第一場。</p></div>`; return; }
    const rows = all.filter(r => !LIVE.type || r.type === LIVE.type);
    const s = liveSum(rows);
    const months = [...rows.reduce((mp, r) => mp.set(r.date.slice(0, 7), [...(mp.get(r.date.slice(0, 7)) || []), r]), new Map())].sort((a, b) => b[0].localeCompare(a[0]));
    const td = v => v == null ? '<td class="faint">—</td>' : `<td>${v}</td>`;
    const sumRow = (name, x) => `<tr><td>${esc(name)}</td><td>${x.n}</td><td>${Math.round(x.buy).toLocaleString()}</td><td>${Math.round(x.cash).toLocaleString()}</td><td style="color:${pnlColor(x.profit)}"><b>${money(x.profit)}</b></td>${td(x.hrs ? r1(x.hrs) : null)}${td(x.hourly == null ? null : money(x.hourly))}${td(x.roi == null ? null : pct(x.roi))}${td(x.win == null ? null : pct(x.win, 0))}</tr>`;
    const head = '<tr><th></th><th>場次</th><th>總投入</th><th>Cash Out</th><th>損益</th><th>時數</th><th>時薪</th><th>投報率</th><th>贏的比例</th></tr>';
    body.innerHTML = `
      <div class="row" style="margin-bottom:12px">${[['', '全部'], ...LIVE_TYPES.map(t => [t, t])].map(([k, l]) => `<button class="btn ${LIVE.type === k ? 'pri' : ''}" data-lt="${k}">${l}</button>`).join('')}</div>
      <div class="grid g4">${[['損益', money(s.profit), `${s.n} 場｜贏 ${s.win == null ? '—' : pct(s.win, 0)}`], ['時薪', s.hourly == null ? '—' : money(s.hourly), `共 ${r1(s.hrs)} 小時`],
        ['投報率', s.roi == null ? '—' : pct(s.roi), `總投入 ${Math.round(s.buy).toLocaleString()}`], ['平均每場', s.n ? money(s.profit / s.n) : '—', `Cash Out ${Math.round(s.cash).toLocaleString()}`]]
        .map(([k, v, sub]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="small muted">${sub}</div></div>`).join('')}</div>
      <div class="card" style="margin-top:16px"><h2>累計損益（${LIVE.type || '全部'}）</h2>${liveLine(rows)}</div>
      <div class="card"><h2>場次（新到舊，點一列可修改）</h2><div class="xscroll"><table class="t lv-list"><tr><th>日期</th><th><span class="wide">遊戲</span>類型</th><th>Buy-in<span class="wide"> × 次數</span></th><th>Cash Out</th><th>損益</th><th>時長</th><th>備註</th></tr>
        ${rows.slice().reverse().slice(0, 300).map(r => `<tr data-lid="${esc(r.id)}" style="cursor:pointer"><td><span class="wide">${r.date.slice(0, 5)}</span>${r.date.slice(5)}</td><td>${esc(r.type)}</td><td>${Math.round(r.unit).toLocaleString()}${r.k > 1 ? ` × ${r.k}<span class="wide"> = ${Math.round(r.buy).toLocaleString()}</span>` : ''}</td><td>${Math.round(r.cash).toLocaleString()}</td><td style="color:${pnlColor(r.profit)}">${money(r.profit)}</td>${td(r.hours ? r1(r.hours) : null)}<td class="small">${esc(r.note)}</td></tr>`).join('')}</table></div></div>
      <div class="card"><h2>每月（${LIVE.type || '全部'}）</h2><div class="xscroll"><table class="t">${head}${months.map(([k, rs]) => sumRow(k, liveSum(rs))).join('')}</table></div></div>
      <div class="card"><h2>現金桌／錦標賽分開統計</h2><div class="xscroll"><table class="t">${head}${LIVE_TYPES.map(t => sumRow(t, liveSum(all.filter(r => r.type === t)))).join('')}${sumRow('全部', liveSum(all))}</table></div>
        <p class="small faint">時薪＝有填遊戲時長的場次損益 ÷ 時數。投報率＝損益 ÷ 總投入（總投入＝Buy-in × 買入次數）。</p></div>`;
    $$('[data-lt]', body).forEach(b => b.onclick = () => { LIVE.type = b.dataset.lt; this.draw(); });
    $$('[data-lid]', body).forEach(tr => tr.onclick = () => { this.edit = tr.dataset.lid; this.form(); $('#lvForm').scrollIntoView({ behavior: 'smooth', block: 'start' }); });
  }
};
