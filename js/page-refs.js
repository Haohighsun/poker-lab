/* 本機參考資料：書卡、紅線卡、復盤筆記、GTO 截圖、PDF、txt 筆記 —— 只建索引，不改原檔 */
'use strict';
const HAND_KEY_RE = /^([AKQJT2-9]{2})([so])?$/i;
function fm(text) { // 讀 YAML frontmatter 的 title / sources / tags（簡易版）
  const m = text.match(/^---\n([\s\S]*?)\n---/); const o = {};
  if (!m) return o;
  for (const line of m[1].split('\n')) { const k = line.match(/^(\w+):\s*(.*)$/); if (k) o[k[1]] = k[2].trim(); }
  return o;
}
async function indexRefFiles(files) {
  const out = []; let n = 0;
  for (const f of files) {
    const p = (f.webkitRelativePath || f.name).replace(/\\/g, '/'); const parts = p.split('/'); const name = parts[parts.length - 1];
    const ext = (name.split('.').pop() || '').toLowerCase(); const base = name.replace(/\.[^.]+$/, '');
    let r = null;
    if (ext === 'md') {
      if (f.size > 2e6) continue;
      const t = (await f.text()).replace(/\r/g, ''); const y = fm(t);
      const kind = /書籍\//.test(p) ? 'book' : /紅線\//.test(p) ? 'rule' : /範圍表\//.test(p) ? 'rangecard' : /(復盤|手牌|對手|牌局日記|ai對話復盤)\//i.test(p) ? 'note' : /撲克|poker|N8/i.test(p) ? 'note' : null;
      if (!kind) continue;
      let pdf = (y.sources || '').match(/C:\/[^'"\]]+\.pdf/i)?.[0] || '';
      r = { id: p, kind, title: (y.title || base).replace(/^["']|["']$/g, ''), path: p, pdf, tags: y.tags || '', snippet: t.replace(/^---[\s\S]*?---/, '').replace(/[#>*`\[\]]/g, '').trim().slice(0, 240) };
    } else if (/^(png|jpe?g|webp)$/.test(ext) && /GTO|翻牌|手牌歷史|截圖/i.test(p)) {
      const folder = parts[parts.length - 2] || ''; const km = folder.match(HAND_KEY_RE) || base.match(/^([AKQJT2-9]{2}[so]?)/i);
      const key = km ? (km[1].toUpperCase() + (km[2] ? km[2].toLowerCase() : '')) : '';
      r = { id: p, kind: 'shot', title: base, path: p, handKey: key, area: /翻牌後/.test(p) ? '翻牌後情境' : /翻牌前/.test(p) ? '翻牌前起手牌' : '其他截圖' };
      S.files.set(p, f);
    } else if (ext === 'pdf') {
      r = { id: p, kind: 'pdf', title: base, path: p, size: f.size };
    } else if (ext === 'txt' && f.size < 3e6) {
      const t = await f.text(); if (t.includes('Poker Hand #')) continue; // 牌譜交給牌譜庫
      if (!/撲克|poker|POKER|CASH|MTT/i.test(p + t.slice(0, 400))) continue;
      r = { id: p, kind: 'txt', title: base, path: p, snippet: t.slice(0, 240) };
    }
    if (r) { out.push(r); n++; }
  }
  if (out.length) { await DB.put('refs', out); S.refs = await DB.all('refs'); }
  return n;
}
const REF_KINDS = { book: '書卡', rule: '紅線卡', rangecard: '範圍卡', note: '復盤／筆記', shot: 'GTO 截圖', pdf: 'PDF', txt: 'txt 筆記' };
let refKind = 'book', refQ = '';

PAGES.refs = {
  render(m) {
    const cnt = k => S.refs.filter(r => r.kind === k).length;
    m.innerHTML = `
      <h1>本機參考資料</h1>
      <p class="sub">把你的 Obsidian 撲克筆記、N8 截圖與書庫建成索引。<b>只讀取檔名與筆記文字，不搬動、不修改。</b>圖片預覽只在本次開啟期間有效（關閉後需重選資料夾）。</p>
      <div class="card">
        <div class="row">
          <label class="btn pri">選 Obsidian 撲克資料夾<input type="file" id="rDir1" webkitdirectory multiple hidden></label>
          <label class="btn pri">選 N8 資料夾<input type="file" id="rDir2" webkitdirectory multiple hidden></label>
          <label class="btn">選其他資料夾（如 00-POKER資料）<input type="file" id="rDir3" webkitdirectory multiple hidden></label>
          ${S.refs.length ? '<button class="btn danger sm" id="rClear">清空索引</button>' : ''}
        </div>
        <p class="small muted" style="margin-top:8px">建議：<code>C:\\承浩工作夾\\Obsidian資料庫\\wiki\\撲克</code>（書卡 75 張、紅線、復盤）＋ <code>C:\\承浩工作夾\\N8</code>（218 張翻前 GTO 截圖、書籍 PDF）。</p>
      </div>
      <div class="row" style="margin-bottom:12px">${Object.entries(REF_KINDS).map(([k, l]) => `<button class="btn ${refKind === k ? 'pri' : ''}" data-rk="${k}">${l}（${cnt(k)}）</button>`).join('')}
        <input id="rQ" placeholder="搜尋標題、路徑、手牌（例：A5、推棄、ICM）" value="${esc(refQ)}" style="flex:1;min-width:220px"></div>
      <div class="card" id="rList"></div>`;
    const load = async e => { toast('建立索引中…'); const n = await indexRefFiles(e.target.files); toast(`已索引 ${n} 個檔案`); go('refs'); };
    ['#rDir1', '#rDir2', '#rDir3'].forEach(id => $(id).onchange = load);
    if ($('#rClear')) $('#rClear').onclick = async () => { if (confirm('清空參考資料索引？（原檔不受影響）')) { await DB.clear('refs'); S.refs = []; go('refs'); } };
    $$('[data-rk]').forEach(b => b.onclick = () => { refKind = b.dataset.rk; go('refs'); });
    $('#rQ').oninput = e => { refQ = e.target.value; this.list(); };
    this.list();
  },
  list() {
    const q = refQ.trim().toLowerCase();
    const rows = S.refs.filter(r => r.kind === refKind && (!q || (r.title + r.path + (r.handKey || '') + (r.snippet || '')).toLowerCase().includes(q)));
    const el = $('#rList');
    if (!rows.length) { el.innerHTML = `<p class="muted">${S.refs.length ? '沒有符合的項目。' : '還沒有索引，先選上方資料夾。'}</p>`; return; }
    if (refKind === 'shot') {
      el.innerHTML = `<div class="small muted" style="margin-bottom:8px">${rows.length} 張。檔名就是你當時的結論；頻率數字仍需看圖，工具不會自動讀圖。</div><div class="thumbs">${rows.slice(0, 200).map(r => {
        const f = S.files.get(r.path); const src = f ? URL.createObjectURL(f) : '';
        return `<figure>${src ? `<img src="${src}" loading="lazy" data-full="${src}">` : '<div class="small faint" style="padding:30px 8px;text-align:center">重選資料夾後可預覽</div>'}<figcaption><b>${esc(r.handKey || '—')}</b> ${esc(r.title)}<br><span class="faint">${esc(r.area)}</span></figcaption></figure>`; }).join('')}</div>`;
      $$('.thumbs img').forEach(img => img.onclick = () => window.open(img.dataset.full));
      return;
    }
    el.innerHTML = `<div class="scroll" style="max-height:640px"><table class="t"><tr><th>標題</th><th>路徑</th><th></th></tr>${rows.slice(0, 500).map(r => `<tr><td><b>${esc(r.title)}</b>${r.snippet ? `<div class="small muted">${esc(r.snippet.slice(0, 140))}</div>` : ''}</td><td class="small faint">${esc(r.path)}</td>
      <td>${r.pdf ? `<a class="btn sm" href="file:///${encodeURI(r.pdf)}" target="_blank">開 PDF</a>` : ''}</td></tr>`).join('')}</table></div>
      ${refKind === 'book' ? '<p class="small faint">「開 PDF」使用書卡記錄的絕對路徑；若瀏覽器擋本機連結，請從檔案總管開啟該路徑。</p>' : ''}`;
  }
};
