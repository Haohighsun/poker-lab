/**
 * 浩 Poker 研究室｜雲端同步（貼進 Google 試算表的「擴充功能 → Apps Script」）
 * 每次上傳新增一列：時間、裝置、大小、分段數、資料（每格最多 45000 字，超過就往右邊格子接）。
 * 只留最近 KEEP 份，舊的自動刪掉。網頁開啟時讀最後一列。
 */
// 密碼不寫在程式裡：第一次執行「初始化」會自動產生一組，存在指令碼屬性，並顯示在「設定」工作表 B1。
const KEEP = 30;                   // 保留幾份歷史
const SHEET = '同步紀錄';
const CHUNK = 45000;

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, err: '格式錯誤' }); }
  if (!b || !b.key || b.key !== getKey_()) return out_({ ok: false, err: '密碼不對' });
  if (b.action === 'ping') return out_({ ok: true });
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = sheet_();
    if (b.action === 'put') {
      const s = String(b.data || ''); const parts = [];
      for (let i = 0; i < s.length; i += CHUNK) parts.push('~' + s.slice(i, i + CHUNK)); // 前面加 ~，避免試算表把 = + 數字開頭當公式或數字
      const row = [new Date(), String(b.device || '').slice(0, 120), s.length, parts.length].concat(parts);
      const rg = sh.getRange(sh.getLastRow() + 1, 1, 1, row.length); rg.offset(0, 4, 1, parts.length || 1).setNumberFormat('@'); rg.setValues([row]);
      const extra = sh.getLastRow() - 1 - KEEP; if (extra > 0) sh.deleteRows(2, extra);
      return out_({ ok: true, at: new Date().toISOString() });
    }
    if (b.action === 'get') {
      const last = sh.getLastRow(); if (last < 2) return out_({ ok: true, data: '' });
      const head = sh.getRange(last, 1, 1, 4).getValues()[0];
      const n = Number(head[3]) || 0;
      const data = n ? sh.getRange(last, 5, 1, n).getValues()[0].map(function (x) { return String(x).slice(1); }).join('') : '';
      return out_({ ok: true, data: data, at: Utilities.formatDate(head[0], 'Asia/Taipei', 'yyyy-MM-dd HH:mm') });
    }
    return out_({ ok: false, err: '不認得的動作' });
  } finally { lock.releaseLock(); }
}

function 初始化() {
  const k = getKey_();
  const sh = setupSheet_();
  sh.getRange('A1:B1').setValues([['密碼（貼到網頁「雲端同步」）', k]]);
  sheet_();
  return k;
}

function getKey_() {
  const p = PropertiesService.getScriptProperties();
  let k = p.getProperty('KEY');
  if (!k) { k = Utilities.getUuid().replace(/-/g, ''); p.setProperty('KEY', k); }
  return k;
}

function setupSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName('設定') || ss.insertSheet('設定');
}

function doGet() { return out_({ ok: true, msg: '浩 Poker 研究室同步端，網頁用 POST 連線' }); }

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.insertSheet(SHEET); sh.appendRow(['時間', '裝置', '字數', '分段', '資料…']); sh.setFrozenRows(1); }
  return sh;
}
function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
