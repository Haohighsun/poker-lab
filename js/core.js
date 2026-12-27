/* 浩 Poker 研究室｜核心：本機儲存(IndexedDB)、工具函式、頁面切換 */
'use strict';
const APP = { name: '浩 Poker 研究室', version: '0.1.0', schema: 1 };
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }; // 本地日期（台灣凌晨不會少一天）
const r1 = n => Math.round(n * 10) / 10;
const pct = (n, d = 1) => (n * 100).toFixed(d) + '%';

function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2200);
}
function download(name, text, type = 'text/markdown') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('已複製'); }
  catch { const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('已複製'); }
}

/* ---------- IndexedDB：records / ranges / hands / refs / settings ---------- */
const DB = {
  name: 'hao-poker-studio', ver: 1, db: null, mem: null,
  stores: ['records', 'ranges', 'hands', 'refs', 'settings'],
  async open() {
    try {
      this.db = await new Promise((res, rej) => {
        const rq = indexedDB.open(this.name, this.ver);
        rq.onupgradeneeded = () => { for (const s of this.stores) if (!rq.result.objectStoreNames.contains(s)) rq.result.createObjectStore(s, { keyPath: 'id' }); };
        rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error);
      });
    } catch (e) {
      console.warn('IndexedDB 無法使用，改用記憶體（關閉即消失）', e);
      this.mem = Object.fromEntries(this.stores.map(s => [s, new Map()]));
    }
  },
  mode() { return this.db ? 'IndexedDB（本機瀏覽器）' : '記憶體暫存（關閉頁面即消失，請記得匯出）'; },
  async all(store) {
    if (this.mem) return [...this.mem[store].values()];
    return new Promise((res, rej) => { const rq = this.db.transaction(store).objectStore(store).getAll(); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
  },
  async put(store, items) {
    items = Array.isArray(items) ? items : [items];
    if (this.mem) { items.forEach(i => this.mem[store].set(i.id, i)); return; }
    return new Promise((res, rej) => { const tx = this.db.transaction(store, 'readwrite'); const os = tx.objectStore(store); items.forEach(i => os.put(i)); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  },
  async del(store, id) {
    if (this.mem) { this.mem[store].delete(id); return; }
    return new Promise((res, rej) => { const tx = this.db.transaction(store, 'readwrite'); tx.objectStore(store).delete(id); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  },
  async clear(store) {
    if (this.mem) { this.mem[store].clear(); return; }
    return new Promise((res, rej) => { const tx = this.db.transaction(store, 'readwrite'); tx.objectStore(store).clear(); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
  }
};

/* 全域狀態（從 DB 載入） */
const S = { records: [], ranges: [], hands: [], refs: [], settings: {}, files: new Map() /* 本次載入的圖片 File，不存 DB */ };
async function loadState() {
  [S.records, S.ranges, S.hands, S.refs] = await Promise.all(['records', 'ranges', 'hands', 'refs'].map(s => DB.all(s)));
  const st = await DB.all('settings'); S.settings = Object.fromEntries(st.map(x => [x.id, x.value]));
}
async function setSetting(id, value) { S.settings[id] = value; await DB.put('settings', { id, value }); }

/* ---------- 配色主題 ---------- */
/* 主題：p1-p5 為主色；base 為底色組。來源網址記在 src。 */
const THEMES = {
  violet: { name: '紫晶', src: 'coolors.co/531cb3-944bbb-aa7bc3-cc92c2-dba8ac', p: ['531cb3', '944bbb', 'aa7bc3', 'cc92c2', 'dba8ac'],
    base: { bg: '#120d1c', panel: '#1b1429', panel2: '#241b36', line: '#382b52', text: '#f3eef8', muted: '#a99cbf', faint: '#6f6488', fold: '#2c2440', field: '#140f20', side: '#1d1230' } },
  sky: { name: '晴空（淺色）', src: 'colorhunt.co/palette/f4baa3f4f0e2a6c8e2619dc6', p: ['619dc6', '7fb0d4', 'a6c8e2', 'f4baa3', 'f4baa3'],
    base: { bg: '#f4f0e2', panel: '#fffdf6', panel2: '#ece6d3', line: '#d9d0b8', text: '#23303b', muted: '#5d6b78', faint: '#93a0ab', fold: '#e3dcc8', field: '#ffffff', side: '#e9e2cd' } },
  teal: { name: '深海青（預設）', src: 'colorhunt.co/palette/040d12183d3d5c837493b1a6', p: ['5c8374', '5c8374', '93b1a6', '93b1a6', '93b1a6'],
    base: { bg: '#040d12', panel: '#0b1a1f', panel2: '#183d3d', line: '#24504d', text: '#e8f0ec', muted: '#93b1a6', faint: '#5c8374', fold: '#13282a', field: '#07141a', side: '#0b1a1f' } },
  navy: { name: '海軍（淺色）', src: 'colorhunt.co/palette/f1f6f9394867212a3e9ba4b5', p: ['394867', '212a3e', '9ba4b5', '9ba4b5', '394867'],
    base: { bg: '#f1f6f9', panel: '#ffffff', panel2: '#e3e9ee', line: '#cdd5de', text: '#212a3e', muted: '#4f5b72', faint: '#9ba4b5', fold: '#dde3ea', field: '#ffffff', side: '#e3e9ee' } },
  mist: { name: '霧藍（淺色）', src: 'colorhunt.co/palette/89a8b2b3c8cfe5e1daf1f0e8', p: ['6b8e99', '89a8b2', '89a8b2', 'b3c8cf', '89a8b2'], // 主色比 89a8b2 加深一點，白字按鈕才看得清楚
    base: { bg: '#f1f0e8', panel: '#fbfaf5', panel2: '#e5e1da', line: '#d3cec4', text: '#2b3a40', muted: '#5c6f76', faint: '#97a8ad', fold: '#e5e1da', field: '#ffffff', side: '#e5e1da' } },
};
function parsePalette(text) {
  const hex = (String(text).match(/[0-9a-fA-F]{6}/g) || []).map(h => h.toLowerCase());
  if (hex.length < 4) return null;
  while (hex.length < 5) hex.push(hex[hex.length - 1]);
  return hex.slice(0, 5);
}
function hexLum(h) { const n = parseInt(h, 16); const c = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
function applyTheme() {
  const t = S.settings.theme || { preset: 'teal' };
  const preset = THEMES[t.preset] || THEMES.teal; // 找不到（例如已移除的森林）就用預設
  const p = t.custom || preset.p;
  const base = t.custom ? (hexLum(p[0]) > .5 ? THEMES.sky.base : THEMES.violet.base) : preset.base;
  const st = document.documentElement.style;
  p.forEach((h, i) => st.setProperty('--p' + (i + 1), '#' + h));
  for (const k in base) st.setProperty('--' + k, base[k]);
  document.documentElement.dataset.light = hexLum(base.bg.slice(1)) > .5 ? '1' : '';
}

/* ---------- 頁面切換 ---------- */
const PAGES = {};
const NAV = [
  ['home', '◎', '首頁總覽'],
  ['ranges', '▦', '翻前範圍矩陣'],
  ['myrange', '✎', '我的範圍表'],
  ['train', '◆', '翻前訓練'],
  ['drills', '◇', '情境練習'],
  ['review', '♠', '復盤工作台'],
  ['hands', '▤', '牌譜庫'],
  ['checkup', '⌁', '體檢分析'],
  ['live', '$', '現場記帳'],
  ['records', '◈', '紀錄庫'],
  ['refs', '❖', '本機參考資料'],
  ['settings', '⚙', '設定與備份'],
];
let current = 'home';
function go(page, arg) {
  current = page;
  $$('.nav button').forEach(b => b.classList.toggle('on', b.dataset.p === page));
  const onBtn = $('.nav button.on'), navEl = $('#nav'); // 手機版選單是一排，把目前頁面的按鈕捲到中間
  if (onBtn && navEl && navEl.scrollWidth > navEl.clientWidth) navEl.scrollLeft = onBtn.offsetLeft - (navEl.clientWidth - onBtn.offsetWidth) / 2;
  const m = $('#main'); m.innerHTML = ''; m.oninput = m.onchange = null; document.onmouseup = document.onmousedown = null;
  PAGES[page].render(m, arg);
  window.scrollTo(0, 0);
  try { localStorage.setItem('hps-page', page); } catch {}
}
async function boot() {
  await DB.open(); await loadState();
  if (typeof gateCheck === 'function') await gateCheck(); // 帳號密碼門（js/gate.js）
  if (typeof loadBundle === 'function') await loadBundle(); // 只有 claude.ai 發布版有 bundle.js：自動載入內建範圍
  applyTheme();
  $('#nav').innerHTML = NAV.map(([k, i, l]) => `<button data-p="${k}"><span>${i}</span>${l}</button>`).join('');
  $$('#nav button').forEach(b => b.onclick = () => go(b.dataset.p));
  $('#storeMode').textContent = DB.mode();
  let start = 'home'; try { start = localStorage.getItem('hps-page') || 'home'; } catch {}
  go(PAGES[start] ? start : 'home');
  if (window.__gatePull && typeof cloudPull === 'function') { window.__gatePull = false; await cloudPull(true); go(current); if (typeof n8Check === 'function') n8Check(true); } // 新裝置登入後自動拉同步資料
}
document.addEventListener('DOMContentLoaded', boot);
