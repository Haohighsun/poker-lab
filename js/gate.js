/* 帳號密碼門（防君子，2026-12-09）
   程式裡不放帳號密碼本身，只放「檢查碼」（帳密經 PBKDF2 算出來的雜湊）。
   雲端同步的網址＋密碼用同一組帳密加密後放在 GATE.box，帳密對了才解得開：新裝置登入一次就自動接上同步。
   通過後這台瀏覽器記住（localStorage hps-gate），換密碼後會再問一次。設定在 js/gate-config.js，改密碼請找 Claude 重新產生。 */
const GATE = window.GATE_CFG || null;

async function gateDerive(user, pass) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey('raw', enc.encode(user.trim().toLowerCase() + '\n' + pass), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(GATE.salt), iterations: GATE.iter, hash: 'SHA-256' }, base, 512));
  const check = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bits.slice(0, 32)))].map(b => b.toString(16).padStart(2, '0')).join('');
  return { check, aes: bits.slice(32) };
}
async function gateOpenBox(aes) {
  if (!GATE.box) return null;
  const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('raw', aes, 'AES-GCM', false, ['decrypt']);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(GATE.box.iv) }, key, b64(GATE.box.ct));
  return JSON.parse(new TextDecoder().decode(pt));
}

function gateCheck() {
  if (!GATE || !GATE.check) return Promise.resolve();
  try { if (localStorage.getItem('hps-gate') === GATE.check) return Promise.resolve(); } catch {}
  return new Promise(resolve => {
    const d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:var(--bg,#0b1a1f);padding:20px';
    d.innerHTML = `<form style="width:min(340px,100%);background:var(--panel,#13282a);border:1px solid var(--line,#24504d);border-radius:16px;padding:22px;display:grid;gap:12px;color:var(--text,#e8f0ec)">
      <b style="font-size:20px">浩 Poker 研究室</b><span style="color:var(--muted,#93b1a6);font-size:14px">請登入</span>
      <input id="gtU" autocomplete="username" placeholder="帳號" style="font-size:17px;padding:11px 12px;border-radius:10px;border:1px solid var(--line,#24504d);background:var(--field,#07141a);color:inherit">
      <input id="gtP" type="password" autocomplete="current-password" placeholder="密碼" style="font-size:17px;padding:11px 12px;border-radius:10px;border:1px solid var(--line,#24504d);background:var(--field,#07141a);color:inherit">
      <button style="font-size:17px;padding:11px;border-radius:10px;border:0;background:var(--p1,#5c8374);color:#fff;font-weight:700">登入</button>
      <span id="gtM" style="min-height:1.2em;font-size:14px;color:#e0697a"></span></form>`;
    document.body.append(d);
    const f = d.querySelector('form'); setTimeout(() => d.querySelector('#gtU').focus(), 50);
    f.onsubmit = async e => {
      e.preventDefault(); const m = d.querySelector('#gtM'); m.style.color = 'var(--muted,#93b1a6)'; m.textContent = '確認中…';
      try {
        const { check, aes } = await gateDerive(d.querySelector('#gtU').value, d.querySelector('#gtP').value);
        if (check !== GATE.check) { m.style.color = '#e0697a'; m.textContent = '帳號或密碼不對'; return; }
        try { localStorage.setItem('hps-gate', check); } catch {}
        try { const c = await gateOpenBox(aes); if (c && c.url && c.key && typeof cloudOn === 'function' && !cloudOn()) { await setSetting('cloud', { url: c.url, key: c.key }); window.__gatePull = true; } } catch (err) { console.warn('同步設定解不開', err); }
        d.remove(); resolve();
      } catch (err) { m.style.color = '#e0697a'; m.textContent = '這個瀏覽器不支援登入（' + err.message + '）'; }
    };
  });
}
