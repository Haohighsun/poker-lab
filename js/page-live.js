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

PAGES.live = {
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
      LIVE.rows = rows; LIVE.msg = `${new Date().toLocaleTimeString()}｜從${from}讀到 ${rows.length} 場${skipped ? `，${skipped} 列缺日期／Buy-in／Cash Out 所以略過` : ''}`;
    } catch (e) {
      LIVE.msg = '⚠ ' + e.message + (cfg.csv ? '（先顯示上次載入的資料）' : '');
      if (cfg.csv && !LIVE.rows.length) try { LIVE.rows = liveParse(cfg.csv).rows; } catch {}
    }
    if (current === 'live') this.draw();
  },
  render(m) {
    const cfg = S.settings.liveLog || {};
    m.innerHTML = `<h1>現場記帳</h1><p class="sub">手機用「浩 現場記帳」頁記帳 → 按「一鍵備份」下載 CSV → 在這裡按「或選 CSV 檔」選它。也可以跟 Claude 說「備份記帳」。（舊的 Google 試算表連結也還能用。）</p>
      <div class="card"><div class="row" style="align-items:flex-end">
        <label class="f" style="flex:1;min-width:min(320px,100%)">試算表 CSV 連結（「檔案 → 共用 → 發布到網路」→ 選「紀錄」、CSV）<input id="lvUrl" value="${esc(cfg.url || '')}" placeholder="https://docs.google.com/spreadsheets/d/e/…/pub?gid=…&single=true&output=csv"></label>
        <button class="btn pri" id="lvLoad">重新載入</button>
        <label class="btn">或選 CSV 檔<input type="file" id="lvFile" accept=".csv,text/csv" hidden></label></div>
        <p class="small faint" id="lvMsg"></p></div>
      <div id="lvBody"></div>`;
    $('#lvLoad').onclick = async () => { await setSetting('liveLog', { ...(S.settings.liveLog || {}), url: $('#lvUrl').value.trim() }); $('#lvMsg').textContent = '讀取中…'; this.load(); };
    $('#lvFile').onchange = e => { const f = e.target.files[0]; if (f) this.load(f); e.target.value = ''; };
    if (!LIVE.rows.length && cfg.csv) try { LIVE.rows = liveParse(cfg.csv).rows; LIVE.msg = `顯示上次載入（${(cfg.at || '').slice(0, 16).replace('T', ' ')}，${cfg.from || ''}）`; } catch {}
    this.draw();
    if (cfg.url) this.load(); // 開頁就自動抓最新
  },
  draw() {
    const msg = $('#lvMsg'); if (msg) msg.textContent = LIVE.msg; const body = $('#lvBody'); if (!body) return;
    const all = LIVE.rows;
    if (!all.length) { body.innerHTML = `<div class="card"><p class="muted">還沒有資料。貼上試算表的 CSV 連結後按「重新載入」，或選一個 CSV 檔。</p></div>`; return; }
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
      <div class="card"><h2>現金桌／錦標賽分開統計</h2><div class="xscroll"><table class="t">${head}${LIVE_TYPES.map(t => sumRow(t, liveSum(all.filter(r => r.type === t)))).join('')}${sumRow('全部', liveSum(all))}</table></div>
        <p class="small faint">時薪＝有填遊戲時長的場次損益 ÷ 時數。投報率＝損益 ÷ 總投入（總投入＝Buy-in × 買入次數）。</p></div>
      <div class="card"><h2>每月（${LIVE.type || '全部'}）</h2><div class="xscroll"><table class="t">${head}${months.map(([k, rs]) => sumRow(k, liveSum(rs))).join('')}</table></div></div>
      <div class="card"><h2>場次（新到舊）</h2><div class="xscroll"><table class="t"><tr><th>日期</th><th>遊戲類型</th><th>Buy-in × 次數</th><th>Cash Out</th><th>損益</th><th>時長</th><th>備註</th></tr>
        ${rows.slice().reverse().slice(0, 200).map(r => `<tr><td>${r.date}</td><td>${esc(r.type)}</td><td>${Math.round(r.unit).toLocaleString()}${r.k > 1 ? ` × ${r.k} = ${Math.round(r.buy).toLocaleString()}` : ''}</td><td>${Math.round(r.cash).toLocaleString()}</td><td style="color:${pnlColor(r.profit)}">${money(r.profit)}</td>${td(r.hours ? r1(r.hours) : null)}<td class="small">${esc(r.note)}</td></tr>`).join('')}</table></div></div>`;
    $$('[data-lt]', body).forEach(b => b.onclick = () => { LIVE.type = b.dataset.lt; this.draw(); });
  }
};
