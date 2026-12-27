/* 雲端同步（GitHub 網路版專用，2026-12-09）：把紀錄存到 Hao 自己的 Google 試算表。
   試算表端是 Apps Script 網頁應用程式（apps-script/Code.gs）。網址與密碼只存在這台瀏覽器，不在程式庫裡。
   開網頁時先從試算表拉最新一份合併（同 id 以較新的為準），之後有改動就自動上傳整份（現場記帳與紀錄 3 秒後，其他 20 秒後）。
   還沒傳成功的改動會記在 localStorage，失敗就自動重試，下次打開網頁也會補傳。 */
const CLOUD = { busy: false, timer: null, quiet: 0, last: '', rev: 0, fails: 0 };
const CLOUD_PENDING = 'hps-cloud-pending', CLOUD_RETRY = [15, 60, 180, 600]; // 重試間隔（秒）
function cloudPending() { if (CLOUD.pending == null) try { CLOUD.pending = localStorage.getItem(CLOUD_PENDING) === '1'; } catch { CLOUD.pending = false; } return CLOUD.pending; }
function cloudSetPending(on) { CLOUD.pending = on; try { on ? localStorage.setItem(CLOUD_PENDING, '1') : localStorage.removeItem(CLOUD_PENDING); } catch {} }

function cloudCfg() { return S.settings.cloud || {}; }
function cloudOn() { const c = cloudCfg(); return !!(c.url && c.key); }

async function cloudCall(body) {
  const c = cloudCfg();
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), 60000); // 手機切到背景時連線可能卡住，不能一直等
  let r;
  try { r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ key: c.key, ...body }), signal: ac.signal }); }
  catch (e) { throw new Error(ac.signal.aborted ? '等太久沒回應' : '連不上網路或試算表'); }
  finally { clearTimeout(t); }
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json().catch(() => { throw new Error('回傳不是 JSON，網址可能貼錯（要 /exec 結尾的網頁應用程式網址）'); });
  if (!j.ok) throw new Error(j.err || '試算表回報失敗');
  return j;
}

/* 要上傳的內容：跟「匯出全部」一樣，但不含內建範圍（沒改過的）、不含雲端設定本身 */
function cloudPayload() {
  const stamp = S.settings.bundleStamp || {};
  const settings = { ...S.settings }; delete settings.cloud; delete settings.bundleStamp; delete settings.bundleVer; delete settings.n8seen; delete settings.n8atlas;
  return { app: APP.name, schemaVersion: APP.schema, appVersion: APP.version, exportedAt: new Date().toISOString(),
    records: S.records, ranges: S.ranges.filter(r => stamp[r.id] !== (r.updatedAt || '')), refs: S.refs, hands: S.hands.filter(h => !h.auto), settings }; // 自動讀進來的牌譜每台自己讀，不佔同步
}

/* 這台有、雲端沒有（或比較舊）的資料。現場記帳有刪除標記，可以逐場比；
   其他資料沒有刪除標記，只算雲端那份存檔之後才改的，免得把別台刪掉的又傳回去 */
function cloudMissing(data) {
  const live = data.settings?.liveSessions || {}, at = data.exportedAt || '', mine = cloudPayload();
  if (Object.entries(S.settings.liveSessions || {}).some(([id, x]) => x && (!live[id] || (x.updatedAt || '') > (live[id].updatedAt || '')))) return true;
  return ['records', 'ranges', 'refs'].some(k => { const m = new Map((data[k] || []).map(x => [x.id, x.updatedAt || ''])); return mine[k].some(x => (x.updatedAt || '') > at && (x.updatedAt || '') > (m.get(x.id) || '')); });
}

async function cloudPush(manual) {
  if (!cloudOn()) { if (manual) toast('這台還沒接上雲端同步'); return; }
  if (!CLOUD.pulled) { cloudSetPending(true); return cloudPull(manual); } // 這次開網頁還沒成功合併過雲端就不能上傳，否則會蓋掉別台的新資料；合併完會接著上傳
  if (CLOUD.busy) { if (manual) toast('正在上傳，請等一下'); else cloudLater(5); return; }
  clearTimeout(CLOUD.timer); CLOUD.timer = null;
  CLOUD.busy = true; cloudStatus('上傳中…');
  const rev = CLOUD.rev;
  try {
    await cloudCall({ action: 'put', device: navigator.userAgent.slice(0, 120), data: JSON.stringify(cloudPayload()) });
    CLOUD.fails = 0; CLOUD.busy = false;
    if (rev === CLOUD.rev) cloudSetPending(false); else cloudLater(3); // 上傳途中又有改動，再傳一次
    CLOUD.last = new Date().toLocaleTimeString(); cloudStatus(`已存到試算表 ${CLOUD.last}`);
    if (manual) toast('已存到 Google 試算表');
  } catch (e) { CLOUD.busy = false; cloudSetPending(true); cloudFailed('上傳失敗：' + e.message, manual); }
}

/* 同時只跑一個讀取，後來的等同一個結果 */
function cloudPull(manual) {
  if (!CLOUD.pulling) CLOUD.pulling = cloudPullOnce(manual).finally(() => { CLOUD.pulling = null; });
  return CLOUD.pulling;
}
async function cloudPullOnce(manual) {
  if (!cloudOn()) return;
  cloudStatus('從試算表讀取中…');
  let data, at;
  try {
    const j = await cloudCall({ action: 'get' }); at = j.at;
    if (!j.data) { cloudStatus('試算表還沒有資料'); if (manual) toast('試算表還沒有資料'); }
    else {
      data = JSON.parse(j.data); CLOUD.quiet++; let msg;
      try { msg = await importData(data); } finally { CLOUD.quiet--; }
      CLOUD.fails = 0; cloudStatus(`已從試算表合併（${at || ''}）：${msg}`);
      if (manual) toast('已從試算表合併');
    }
  } catch (e) { CLOUD.needPull = true; cloudFailed('讀取失敗：' + e.message, manual); return; }
  CLOUD.needPull = false; CLOUD.pulled = true;
  if (cloudPending() || (data && cloudMissing(data))) { cloudSetPending(true); await cloudPush(false); } // 上次沒傳成功的，現在補傳
}

function cloudLater(sec) { clearTimeout(CLOUD.timer); CLOUD.timer = setTimeout(cloudRetry, sec * 1000); }
function cloudRetry() { CLOUD.timer = null; return CLOUD.needPull ? cloudPull(false) : cloudPending() ? cloudPush(false) : undefined; }
function cloudFailed(msg, manual) {
  cloudLater(CLOUD_RETRY[Math.min(CLOUD.fails++, CLOUD_RETRY.length - 1)]);
  cloudStatus(msg, true); if (manual) toast(msg);
}

function cloudSchedule(sec = 20) {
  if (CLOUD.quiet) return;
  CLOUD.rev++; cloudSetPending(true); // 還沒接上同步也先記著，接上後就會補傳
  if (!cloudOn()) return cloudBar();
  cloudLater(sec); cloudStatus('有改動，等一下自動上傳');
}

/* 畫面上方的提示條：平常不出現，沒傳成功或這台沒接上同步時才顯示（手機版看不到側欄的狀態） */
function cloudBar() {
  let el = document.getElementById('cloudBar'); const off = !cloudOn(), show = off ? cloudPending() : CLOUD.bad;
  if (!show) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = 'cloudBar'; el.className = 'cloud-bar'; el.innerHTML = '<span></span><button class="btn sm"></button>'; document.body.prepend(el); }
  $('span', el).textContent = off ? '⚠ 這台還沒接上雲端，資料只存在這台' : `⚠ ${cloudPending() ? '有資料還沒存上雲端，會自動再試' : '讀不到雲端資料，會自動再試'}（${CLOUD.msg}）`;
  const b = $('button', el); b.textContent = off ? '登入接上' : '現在重試';
  b.onclick = () => { if (!off) return cloudRetry(); try { localStorage.removeItem('hps-gate'); } catch {} location.reload(); };
}

function cloudStatus(t, bad) {
  CLOUD.msg = t; CLOUD.bad = !!bad;
  const el = document.getElementById('cloudMsg'); if (el) { el.textContent = t; el.style.color = bad ? '#e57373' : ''; }
  cloudBar();
  const sm = document.getElementById('storeMode'); if (sm) sm.textContent = DB.mode() + (cloudOn() ? '＋Google 試算表' : '');
}

/* 包住 DB 的寫入：有改動就排程上傳（還原、載入內建範圍時不觸發） */
(() => {
  for (const fn of ['put', 'del', 'clear']) {
    const orig = DB[fn]; if (typeof orig !== 'function') continue;
    DB[fn] = async function (store, ...a) {
      const r = await orig.call(this, store, ...a);
      if (!(store === 'settings' && a[0] && [].concat(a[0]).every(x => x && ['cloud', 'bundleStamp', 'bundleVer', 'n8seen', 'n8atlas'].includes(x.id))) && !(store === 'hands' && fn === 'put' && [].concat(a[0]).every(x => x && x.auto))) cloudSchedule(store === 'records' || (store === 'settings' && a[0]?.id === 'liveSessions') ? 3 : 20);
      return r;
    };
  }
  const origLoad = typeof loadBundle === 'function' ? loadBundle : null;
  if (origLoad) loadBundle = async function () { CLOUD.quiet++; try { await origLoad(); } finally { CLOUD.quiet--; } };
})();

/* 開網頁後：先拉雲端合併；離開頁面前若還有沒上傳的改動就立刻送，沒送成功的留著下次補 */
document.addEventListener('DOMContentLoaded', async () => {
  for (let i = 0; i < 60 && !(typeof BUNDLE === 'undefined' || S.settings.bundleVer === BUNDLE.ver); i++) await new Promise(r => setTimeout(r, 500)); // 等內建範圍載完
  if (cloudOn()) { await cloudPull(false); if (current === 'settings') go('settings'); else if (current === 'live') PAGES.live.draw(); } else if (cloudPending()) cloudBar();
  if (typeof n8Check === 'function') { if (['hands', 'checkup'].includes(current)) go(current); await n8Check(true); } // 鑰匙可能剛從試算表同步過來，合併完再讀牌譜
});
document.addEventListener('visibilitychange', () => { if (!cloudOn()) return;
  if (document.visibilityState === 'hidden') { if (cloudPending() && !CLOUD.busy) cloudPush(false); }
  else if (cloudPending() || CLOUD.needPull) cloudLater(1); }); // 切回來時補傳
window.addEventListener('online', () => { if (cloudOn() && (cloudPending() || CLOUD.needPull)) cloudLater(1); });

/* 設定頁的卡片 */
function cloudCardHTML() {
  const c = cloudCfg();
  return `<div class="card"><h2>雲端同步（Google 試算表）</h2>
    <p class="small muted">設好之後：開網頁會先從試算表拉最新資料合併，改動後自動上傳，沒傳成功會自己重試，下次打開也會補傳。手機、筆電、公司電腦都填同一組就會同步。網址和密碼只存在這台瀏覽器。</p>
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
