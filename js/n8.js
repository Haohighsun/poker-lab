/* 牌譜自動進來（2026-12-27）：筆電「傳N8」把牌譜存進 Hao 的 GitHub 私人庫後，這裡自己去讀，新的手牌直接出現在牌譜庫。
   這個網站的程式是公開的，所以牌譜、鑰匙、私人庫名稱都不寫在這裡：鑰匙（只能讀那一個庫）由 Hao 在牌譜庫頁貼一次，
   存在瀏覽器，並跟著 Google 試算表同步到其他登入的裝置。
   自動讀進來的手牌標 auto，不塞進試算表的同步資料（每台自己去讀）。 */
'use strict';
const N8 = { busy: null, at: 0, msg: '', bad: false };
const N8_MONTHS = 3;                          // 只讀最近幾個月的資料夾，手機才不會越來越慢
const N8_BRANCHES = ['laptop-n8', 'main'];    // 剛傳上來的在前面那個分支，核對過的在 main
const N8_ATLAS_PATH = /\/重複手牌圖鑑\/index\.html$/;
const N8_RAW_PATH = /\/重複手牌圖鑑\/手牌原文\.txt$/;
const N8_PATH = /\/(?:N8牌譜\/[^/]+\/|N8-(?=\d{4}-\d{2}-\d{2}補歸檔\/))(\d{4}-\d{2})(?:-\d{2}補歸檔\/牌譜\/[^/]+)?\/[^/]+\.txt$/; // 平常按月放；11/2 那批補歸檔的在另一個資料夾
const N8_KEY_URL = 'https://github.com/settings/personal-access-tokens/new?name=poker-lab-read&description=' + encodeURIComponent('撲克網站讀牌譜，只能讀') + '&expires_in=366&contents=read';

function n8Cfg() { return S.settings.n8src || {}; }
function n8On() { return !!(n8Cfg().token && n8Cfg().repo); }
function n8Since() { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - (N8_MONTHS - 1)); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; }

/* 讀 GitHub；404 回傳 null（分支可能已經併掉），其他錯誤丟出白話原因 */
async function n8Get(path, token, raw) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 60000);
  try {
    const r = await fetch('https://api.github.com' + path, { cache: 'no-store', signal: ac.signal,
      headers: { Authorization: 'Bearer ' + token, Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json' } });
    if (r.status === 404) return null;
    if (r.status === 401) throw new Error('鑰匙過期或不對，請重新貼一把');
    if (r.status === 403 || r.status === 429) throw new Error('GitHub 暫時不給讀，等一下會再試');
    if (!r.ok) throw new Error('GitHub 回報 ' + r.status);
    return raw ? await r.text() : await r.json();
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('等太久沒回應');
    throw e instanceof TypeError ? new Error('連不上網路') : e;
  } finally { clearTimeout(t); }
}
async function n8Heads(repo, token) {
  const out = {};
  for (const b of N8_BRANCHES) { const r = await n8Get(`/repos/${repo}/git/ref/heads/${b}`, token); if (r) out[b] = r.object.sha; }
  return out;
}
/* 鑰匙看得到哪個私人庫就用哪個，要有牌譜資料夾才算 */
async function n8FindRepo(token) {
  const repos = await n8Get('/user/repos?visibility=private&per_page=100', token) || [];
  for (const { full_name } of repos) for (const sha of Object.values(await n8Heads(full_name, token)))
    if ((await n8Files(full_name, sha, token)).length) return full_name;
  throw new Error('這把鑰匙看不到放牌譜的私人庫，建立時「Only select repositories」要選到它');
}
async function n8Tree(repo, sha, token) { return (await n8Get(`/repos/${repo}/git/trees/${sha}?recursive=1`, token))?.tree || []; }
async function n8Files(repo, sha, token) {
  return (await n8Tree(repo, sha, token)).filter(x => x.type === 'blob' && N8_PATH.test(x.path)).map(x => ({ sha: x.sha, path: x.path, month: x.path.match(N8_PATH)[1] }));
}

/* 看有沒有新牌譜；同時只跑一個，後來的等同一個結果 */
function n8Check(manual) {
  if (!n8On()) return Promise.resolve();
  if (!N8.busy) {
    if (!manual && Date.now() - N8.at < 30000) return Promise.resolve();
    N8.at = Date.now(); N8.busy = n8Load().finally(() => { N8.busy = null; });
  }
  return N8.busy;
}
async function n8Load() {
  const { repo, token } = n8Cfg(), seen = S.settings.n8seen || {}, since = n8Since();
  let added = 0, bad = 0;
  try {
    n8Status('檢查有沒有新牌譜…');
    const all = await n8Heads(repo, token);
    for (const r of await n8Get(`/repos/${repo}/git/matching-refs/heads/claude/`, token) || []) all[r.ref] = r.object.sha; // 整理牌局的分支
    const heads = Object.fromEntries(N8_BRANCHES.filter(b => all[b]).map(b => [b, all[b]]));
    if (!Object.keys(heads).length) throw new Error('這把鑰匙看不到放牌譜的私人庫');
    const mark = JSON.stringify([3, all, since]); // 3＝體檢分析這版，舊紀錄會重查一次
    if (seen.mark !== mark) {
      const files = new Map();
      for (const sha of new Set(Object.values(heads))) for (const f of await n8Files(repo, sha, token)) if (f.month >= since) files.set(f.sha, f);
      const done = new Set(seen.files || []), todo = [...files.values()].filter(f => !done.has(f.sha)).sort((a, b) => b.path.localeCompare(a.path));
      const have = new Set(S.hands.map(h => h.key)); let n = 0;
      const save = m => setSetting('n8seen', { mark: m, files: [...done] });
      const worker = async () => {
        for (let f; (f = todo.shift());) {
          const text = await n8Get(`/repos/${repo}/git/blobs/${f.sha}`, token, true), batch = [];
          if (text == null) throw new Error('有牌譜檔讀不到');
          for (const raw of splitHands(text)) {
            const h = parseHand(raw, f.path.split('/').pop());
            if (!h.id || !h.heroPos) { bad++; continue; }
            if (have.has(h.key)) continue;
            have.add(h.key); h.auto = 1; batch.push(h);
          }
          if (batch.length) { await DB.put('hands', batch); added += batch.length; }
          done.add(f.sha); n8Status(`讀取新牌譜 ${++n}／${n + todo.length} 個檔，${added.toLocaleString()} 手…`);
        }
      };
      try { await Promise.all([1, 2, 3, 4].map(worker)); }
      catch (e) { todo.length = 0; throw e; }
      finally { S.hands = await DB.all('hands'); await save(seen.mark || ''); } // 中途斷線，讀完的檔下次不用重讀
      await n8LoadAtlas(repo, all, token);
      await save(mark);
    }
    n8Status(`${added ? `新到 ${added.toLocaleString()} 手` : '已是最新'}（${new Date().toLocaleTimeString()} 檢查）${bad ? `，${bad} 手無法解析` : ''}`);
  } catch (e) { n8Status('自動讀牌譜失敗：' + e.message, true); }
  if (added) { toast(`牌譜庫新到 ${added.toLocaleString()} 手`); n8Redraw(); }
}
/* Claude 整理好的場景與逐街分析（體檢分析頁、復盤工作台顯示）。放在哪個整理分支不寫死：有這份檔的分支裡，用最近更新的那個。
   只存在這台瀏覽器，不進試算表同步。手牌原文另外一個檔，因為有些手比自動讀取的月份更早。 */
async function n8LoadAtlas(repo, heads, token) {
  let best = null; const looked = new Set();
  for (const sha of new Set(Object.values(heads))) {
    const tree = await n8Tree(repo, sha, token), f = tree.find(x => N8_ATLAS_PATH.test(x.path)); if (!f) continue;
    const r = tree.find(x => N8_RAW_PATH.test(x.path)), id = f.sha + '+' + (r?.sha || ''); if (looked.has(id)) continue; looked.add(id);
    const at = (await n8Get(`/repos/${repo}/git/commits/${sha}`, token))?.committer?.date || '';
    if (!best || at > best.at) best = { f, r, id, at };
  }
  if (!best || S.settings.n8atlas?.sha === best.id) return;
  n8Status('讀取 Claude 整理好的分析…');
  const html = await n8Get(`/repos/${repo}/git/blobs/${best.f.sha}`, token, true), raw = best.r ? await n8Get(`/repos/${repo}/git/blobs/${best.r.sha}`, token, true) : '';
  const line = html && html.match(/^const D=(.*);\r?$/m); if (!line) throw new Error('Claude 整理的分析格式讀不懂');
  const d = JSON.parse(line[1]);
  await setSetting('n8atlas', { sha: best.id, scenes: d.scenes, hands: d.hands, deep: d.deep, raw: raw || '' });
  toast('Claude 的分析更新了'); n8Redraw();
}
/* 手牌編號 → 屬於哪個場景、Claude 的判斷 */
function n8AtlasMap() {
  const a = S.settings.n8atlas; if (!a) return new Map();
  if (N8.mapSha !== a.sha) {
    N8.map = new Map(); N8.mapSha = a.sha;
    for (const s of a.scenes) for (const x of s.hands) N8.map.set(x.id, { s, x });
    N8.raw = new Map(splitHands(a.raw || '').map(t => [t.match(/^Poker Hand #(\w+)/)?.[1], t]));
  }
  return N8.map;
}
/* 找一手牌：牌譜庫有就用，沒有（較早的手）就從原文解析 */
function n8FindHand(key) {
  const h = S.hands.find(x => x.key === key); if (h) return h;
  n8AtlasMap(); const t = N8.raw?.get(key); return t ? parseHand(t, '整理過的手') : null;
}

/* 牌譜庫開著就重畫，保留捲動位置；正在打字篩選時不打斷 */
function n8Redraw() {
  if (!['hands', 'checkup'].includes(current)) return;
  if (/^(INPUT|SELECT)$/.test(document.activeElement?.tagName || '')) return n8Status(N8.msg + '，再點一下這頁就會顯示');
  const y = window.scrollY; go(current, PAGES[current].arg); window.scrollTo(0, y);
}
function n8Status(t, bad) {
  N8.msg = t; N8.bad = !!bad;
  const el = document.getElementById('n8Msg'); if (el) { el.textContent = t; el.style.color = bad ? '#e57373' : ''; }
}

/* 牌譜庫頁的卡片 */
function n8CardHTML() {
  const form = `<ol class="small" style="margin:8px 0;padding-left:20px;line-height:1.8">
      <li>按 <a href="${esc(N8_KEY_URL)}" target="_blank" rel="noopener">建立鑰匙</a>，名稱、期限、只能讀都已經填好。</li>
      <li>「Repository access」選 <b>Only select repositories</b>，挑放牌譜的那個私人庫。</li>
      <li>拉到最下面按 <b>Generate token</b>，複製後貼到這裡。</li></ol>
    <div class="row"><input id="n8Key" type="password" autocomplete="off" placeholder="github_pat_…" style="flex:1;min-width:200px"><button class="btn pri" id="n8Save">接上</button></div>`;
  const msg = `<span class="small muted" id="n8Msg" ${N8.bad ? 'style="color:#e57373"' : ''}>${esc(N8.msg)}</span>`;
  return n8On()
    ? `<div class="card"><div class="row"><b>牌譜自動進來</b><button class="btn sm" id="n8Now">現在檢查</button>${msg}</div>
      <p class="small faint" style="margin:6px 0 0">筆電說「傳N8」傳完，這頁開著約 1 分鐘內會出現。自動讀最近 ${N8_MONTHS} 個月。</p>
      <details class="small" ${N8.bad ? 'open' : ''}><summary>換鑰匙</summary>${form}</details></div>`
    : `<div class="card"><h2>牌譜自動進來</h2><p class="small muted">設定一次就好，手機和其他登入的裝置會跟著接上。之後筆電說「傳N8」，新牌就會自己出現在這裡。</p>${form}${msg}</div>`;
}
function n8Bind() {
  const now = document.getElementById('n8Now'); if (now) now.onclick = () => n8Check(true);
  document.getElementById('n8Save').onclick = async () => {
    const token = document.getElementById('n8Key').value.trim();
    if (!token.startsWith('github_pat_')) return n8Status('要貼 github_pat_ 開頭的鑰匙（只能讀一個庫的那種）', true);
    n8Status('確認鑰匙…');
    try { const repo = await n8FindRepo(token); await setSetting('n8src', { repo, token, at: new Date().toISOString() }); }
    catch (e) { return n8Status(e.message, true); }
    N8.msg = ''; N8.bad = false; if (current === 'hands') go('hands'); n8Check(true);
  };
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') n8Check(); });
window.addEventListener('online', () => n8Check());
setInterval(() => { if (['hands', 'checkup'].includes(current) && document.visibilityState === 'visible') n8Check(); }, 60000);
