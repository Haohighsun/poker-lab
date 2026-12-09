/* 雲端同步（GitHub 網路版專用，2026-12-09）：把紀錄存到 Hao 自己的 Google 試算表。
   試算表端是 Apps Script 網頁應用程式（apps-script/Code.gs）。網址與密碼只存在這台瀏覽器，不在程式庫裡。
   開網頁時先從試算表拉最新一份合併（同 id 以較新的為準），之後有改動就 20 秒後自動上傳整份。 */
const CLOUD = { busy: false, timer: null, quiet: 0, last: '' };

function cloudCfg() { return S.settings.cloud || {}; }
function cloudOn() { const c = cloudCfg(); return !!(c.url && c.key); }

async function cloudCall(body) {
  const c = cloudCfg();
  const r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: c.key, ...body }) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json().catch(() => { throw new Error('回傳不是 JSON，網址可能貼錯（要 /exec 結尾的網頁應用程式網址）'); });
  if (!j.ok) throw new Error(j.err || '試算表回報失敗');
  return j;
}

/* 要上傳的內容：跟「匯出全部」一樣，但不含內建範圍（沒改過的）、不含雲端設定本身 */
function cloudPayload() {
  const stamp = S.settings.bundleStamp || {};
  const settings = { ...S.settings }; delete settings.cloud; delete settings.bundleStamp; delete settings.bundleVer;
  return { app: APP.name, schemaVersion: APP.schema, appVersion: APP.version, exportedAt: new Date().toISOString(),
    records: S.records, ranges: S.ranges.filter(r => stamp[r.id] !== (r.updatedAt || '')), refs: S.refs, hands: S.hands, settings };
}

async function cloudPush(manual) {
  if (!cloudOn() || CLOUD.busy) return;
  CLOUD.busy = true; cloudStatus('上傳中…');
  try {
    const j = await cloudCall({ action: 'put', device: navigator.userAgent.slice(0, 120), data: JSON.stringify(cloudPayload()) });
    CLOUD.last = new Date().toLocaleTimeString(); cloudStatus(`已存到試算表 ${CLOUD.last}`);
    if (manual) toast('已存到 Google 試算表');
  } catch (e) { cloudStatus('上傳失敗：' + e.message, true); if (manual) toast('上傳失敗：' + e.message); }
  CLOUD.busy = false;
}

async function cloudPull(manual) {
  if (!cloudOn()) return;
  cloudStatus('從試算表讀取中…');
  try {
    const j = await cloudCall({ action: 'get' });
    if (!j.data) { cloudStatus('試算表還沒有資料'); if (manual) toast('試算表還沒有資料'); return; }
    CLOUD.quiet++; let msg;
    try { msg = await importData(JSON.parse(j.data)); } finally { CLOUD.quiet--; }
    cloudStatus(`已從試算表合併（${j.at || ''}）：${msg}`);
    if (manual) toast('已從試算表合併');
  } catch (e) { cloudStatus('讀取失敗：' + e.message, true); if (manual) toast('讀取失敗：' + e.message); }
}

function cloudSchedule() {
  if (!cloudOn() || CLOUD.quiet) return;
  clearTimeout(CLOUD.timer); CLOUD.timer = setTimeout(() => cloudPush(false), 20000);
  cloudStatus('有改動，20 秒後自動上傳');
}

function cloudStatus(t, bad) {
  CLOUD.msg = t; CLOUD.bad = !!bad;
  const el = document.getElementById('cloudMsg'); if (el) { el.textContent = t; el.style.color = bad ? '#e57373' : ''; }
  const sm = document.getElementById('storeMode'); if (sm) sm.textContent = DB.mode() + (cloudOn() ? '＋Google 試算表' : '');
}

/* 包住 DB 的寫入：有改動就排程上傳（還原、載入內建範圍時不觸發） */
(() => {
  for (const fn of ['put', 'del', 'clear']) {
    const orig = DB[fn]; if (typeof orig !== 'function') continue;
    DB[fn] = async function (store, ...a) {
      const r = await orig.call(this, store, ...a);
      if (!(store === 'settings' && a[0] && [].concat(a[0]).every(x => x && ['cloud', 'bundleStamp', 'bundleVer'].includes(x.id)))) cloudSchedule();
      return r;
    };
  }
  const origLoad = typeof loadBundle === 'function' ? loadBundle : null;
  if (origLoad) loadBundle = async function () { CLOUD.quiet++; try { await origLoad(); } finally { CLOUD.quiet--; } };
})();

/* 開網頁後：先拉雲端合併；離開頁面前若還有沒上傳的改動就立刻送 */
document.addEventListener('DOMContentLoaded', async () => {
  for (let i = 0; i < 60 && !(typeof BUNDLE === 'undefined' || S.settings.bundleVer === BUNDLE.ver); i++) await new Promise(r => setTimeout(r, 500)); // 等內建範圍載完
  if (cloudOn()) { await cloudPull(false); if (current === 'settings') go('settings'); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && CLOUD.timer && cloudOn()) { clearTimeout(CLOUD.timer); CLOUD.timer = null; cloudPush(false); } });

/* 設定頁的卡片 */
function cloudCardHTML() {
  const c = cloudCfg();
  return `<div class="card"><h2>雲端同步（Google 試算表）</h2>
    <p class="small muted">設好之後：開網頁會先從試算表拉最新資料合併，改動後 20 秒自動上傳。手機、筆電、公司電腦都填同一組就會同步。網址和密碼只存在這台瀏覽器。</p>
    <label class="f">Apps Script 網頁應用程式網址（/exec 結尾）<input id="clUrl" value="${esc(c.url || '')}" placeholder="https://script.google.com/macros/s/…/exec"></label>
    <label class="f">密碼（跟 Apps Script 裡 KEY 一樣）<input id="clKey" type="password" value="${esc(c.key || '')}"></label>
    <div class="row" style="margin-top:8px"><button class="btn pri" id="clSave">儲存並測試</button><button class="btn" id="clPush">立刻上傳</button><button class="btn" id="clPull">從試算表拉下來合併</button></div>
    <p class="small" id="cloudMsg">${esc(CLOUD.msg || (cloudOn() ? '已設定' : '還沒設定'))}</p></div>`;
}
function cloudBind() {
  const b = id => document.getElementById(id);
  b('clSave').onclick = async () => {
    await setSetting('cloud', { url: b('clUrl').value.trim(), key: b('clKey').value.trim() });
    if (!cloudOn()) return cloudStatus('網址和密碼都要填', true);
    try { await cloudCall({ action: 'ping' }); cloudStatus('連線成功'); await cloudPull(true); await cloudPush(true); }
    catch (e) { cloudStatus('連線失敗：' + e.message, true); }
  };
  b('clPush').onclick = () => cloudPush(true);
  b('clPull').onclick = () => cloudPull(true);
}
