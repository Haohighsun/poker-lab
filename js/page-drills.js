/* 翻後情境練習（2026-11-30）：用承浩真實手牌＋同類變化題反覆練「該棄、該跟、該加注」。
   題庫在 js/drills-data.js；成績存在 S.settings.drillStat（同一個瀏覽器）。答錯的題目優先再出。 */
'use strict';
const DR = { cur: null, picked: null };
const DR_ACT = { fold: '棄牌', call: '跟注', raise: '加注', check: '過牌', bsmall: '下小注（約 1/3 池）', bbig: '下大注（約 2/3 池以上）' };
const DR_ACT_CLS = { fold: 'fold', call: 'call', check: 'check', raise: 'bet', bsmall: 'bsmall', bbig: 'bbig' };
const DR_ACT_COLOR = { fold: '#ef4444', call: '#60a5fa', check: '#9ca3af', raise: '#22c55e', bsmall: '#2dd4bf', bbig: '#f97316' };
/* 有 mix（各動作大約頻率）的題目照翻前訓練計分：最常用的動作（或 60% 以上）算對，20% 以上算半對（2026-12-01） */
function drResult(d, act) {
  if (!d.mix) return act === d.answer ? 'ok' : 'bad';
  const v = d.mix[act] || 0, mx = Math.max(...Object.values(d.mix));
  return v >= mx - 5 || v >= 60 ? 'ok' : v >= 20 ? 'half' : 'bad';
}
const drStat = () => Object.assign({ n: 0, right: 0, byTheme: {}, wrong: {}, last: '' }, S.settings.drillStat || {});
const drCfg = () => Object.assign({ theme: '', src: '' }, S.settings.drillCfg || {});
function drPool(c = drCfg()) { return DRILLS.filter(d => (c.theme ? d.theme === c.theme : d.theme !== 'pre') && (!c.src || d.src === c.src)); } // 「全部」不含翻牌前主題 ③（承浩 2026-12-01），要練就單獨選
/* 出題：錯題（答錯次數 > 0）優先，其次沒做過的，最後隨機；不連續出同一題 */
function drPick(pool, st, rnd = Math.random) {
  if (!pool.length) return null;
  const notLast = pool.length > 1 ? pool.filter(d => d.id !== st.last) : pool;
  const wrong = notLast.filter(d => (st.wrong[d.id] || 0) > 0);
  const fresh = notLast.filter(d => !(st.seen || {})[d.id]);
  const from = wrong.length ? wrong : fresh.length ? fresh : notLast;
  return from[Math.floor(rnd() * from.length)];
}
function drGrade(d, act, st) {
  const res = drResult(d, act), ok = res !== 'bad', pt = res === 'ok' ? 1 : res === 'half' ? 0.5 : 0, t = st.byTheme[d.theme] || { n: 0, r: 0 };
  st.n++; t.n++; st.right += pt; t.r += pt; st.byTheme[d.theme] = t;
  if (d.src === 'gen') { st.last = d.id; return ok; } // 隨機題不進錯題本
  st.seen = Object.assign({}, st.seen, { [d.id]: true });
  st.wrong = Object.assign({}, st.wrong, { [d.id]: ok ? Math.max(0, (st.wrong[d.id] || 0) - 1) : (st.wrong[d.id] || 0) + 1 });
  st.last = d.id; return ok;
}
/* 文字裡的牌（K♠9♠7♦）改成牌面圖示，跟公牌同一種樣式 */
const DR_SUIT = { '♠': 's', '♥': 'h', '♦': 'd', '♣': 'c' };
function drCardify(text) {
  return drActs(esc(text)).replace(/(?:[AKQJT2-9][♠♥♦♣]){1,5}/g, m => cardsHTML(parseCards(m.replace(/([AKQJT2-9])([♠♥♦♣])/g, (_, r, su) => r + DR_SUIT[su] + ' ').trim())));
}
/* 動作關鍵字上色：下注／加注綠、跟注藍、棄牌紅、全下琥珀、過牌灰 */
function drActs(html) {
  return html.replace(/(全下|過牌加注|3-bet|加注|下注|開(?=\s?\d)|跟注|平跟|過牌|棄牌)/g, w => {
    const k = w === '全下' ? 'allin' : /跟/.test(w) ? 'call' : w === '過牌' ? 'check' : w === '棄牌' ? 'fold' : 'bet';
    return `<span class="act ${k}">${w}</span>`;
  });
}
/* 迷你牌桌：對手在上（紅框，含讀牌數字），你在下（綠框，含手牌），中間公牌與底池 */
/* 牌桌：跟翻前訓練同一套 N8 樣式（2026-12-01 承浩）：對手在上、你在下，圓形頭像＋名牌、HUD 圓圈、下注籌碼、中央公牌與底池膠囊 */
function drHudTag(read) {
  const g = re => { const x = read.match(re); return x ? x[1] : null; };
  const cells = [['VPIP', g(/入池\s*(\d+(?:\.\d+)?)%/)], ['PFR', g(/加注\s*(\d+(?:\.\d+)?)%/)], ['3BET', g(/3-bet\s*(\d+(?:\.\d+)?)%/)]].filter(c => c[1] !== null);
  if (!cells.length) return `<div class="tr-hud dr-hudtext">${esc(read.replace(/^[^：]*：/, '').split(/[；]/)[0])}</div>`;
  return `<div class="tr-hud">${cells.map(([l, v]) => `<div><b>${v}%</b><i>${l}</i></div>`).join('')}</div>`;
}
function drTableHTML(d) {
  const m = d.spot.match(/你\s*([^，,]+)[，,]\s*對手\s*([^｜|]+)[｜|]\s*有效\s*([^｜|（(]+)/) || [];
  const eff = (m[3] || '').replace(/（[^）]*）/g, '').trim(), hs = d.stacks ? d.stacks[0] : eff, vs = d.stacks ? d.stacks[1] : eff;
  const vpos = (m[2] || '對手').replace(/（[^）]*）/g, ''), hpos = m[1] || '你';
  return `<div class="n8-wrap dr-n8"><div class="n8-table"><div class="n8-felt"></div>
    <div class="trs n8-seat acted has-hud" style="left:50%;top:6%">${drHudTag(d.read)}<div class="n8-ava">${esc(vpos)}</div><div class="n8-plate"><div class="n8-stk">${esc(vs)}</div></div></div>
    ${d.bet ? `<div class="n8-bet" style="left:50%;top:25%"><i></i>${drActs(esc(d.bet))}</div>` : ''}
    <div class="dr-mid"><div class="bigcards">${d.board ? cardsHTML(parseCards(d.board)) : '<div class="dr-pre">翻 牌 前</div>'}</div><div class="n8-pot">底池：${esc(d.pot || '—')}</div></div>
    <div class="trs n8-seat me" style="left:50%;top:94%"><div class="tr-mycards bigcards">${cardsHTML(parseCards(d.hero))}</div><div class="n8-plate"><div class="pos">你 ${esc(hpos)}</div><div class="n8-stk">${esc(hs)}</div></div></div>
  </div></div>`;
}
/* 位置、有效籌碼、對手類型：放大、上色，一眼看到 */
function drFactsHTML(d) {
  const m = d.spot.match(/你\s*([^，,]+)[，,]\s*對手\s*([^｜|]+)[｜|]\s*有效\s*([^｜|]+)/) || [];
  const box = (k, v, color, stack) => `<div class="stat dr-fact" style="border-left:4px solid ${color}"><div class="k">${k}</div><div class="dr-fact-row"><div class="v" style="color:${color}">${esc(v || '—')}</div>${stack ? `<div class="dr-stack"><span>籌碼</span>${esc(stack)}</div>` : ''}</div></div>`;
  const stk = d.stacks || [];
  const read = esc(d.read).replace(/(很緊|非常緊|很鬆|鬆又積極|很鬆又積極|偏被動|被動|積極|未知|樣本不到 20 手|從沒 3-bet 過)/g, '<b style="color:var(--warn)">$1</b>');
  return `<div class="row dr-facts">${box('你的位置', m[1], 'var(--good)', stk[0])}${box('對手位置', m[2], 'var(--bad)', stk[1])}${box('有效籌碼', (m[3] || '').replace(/（[^）]*）/g, '').trim(), 'var(--warn)')}</div>
    <div class="notice info" style="font-size:14px">對手讀牌：${read}</div>
    <p class="small muted" style="margin:4px 0">${esc(d.spot.split(/[｜|]/)[0])}</p>`;
}
function drQuestionHTML(d) {
  return `<div class="card">
    <div class="small muted">${esc(DRILL_THEMES[d.theme] || '')}｜${d.src === 'own' ? '你的真實手牌' : d.src === 'gen' ? '隨機題（自動產生）' : '同類變化題（示範情境）'}</div>
    <h2 style="margin:6px 0">${esc(d.title)}</h2>
    ${drFactsHTML(d)}
    ${drTableHTML(d)}
    <ol class="dr-lines">${d.lines.map(l => `<li>${drCardify(l)}</li>`).join('')}</ol>
    <p><b>${esc(d.q)}</b></p>
    <div id="drBtns">${(d.opts || ['fold', 'call', 'raise']).map(a => `<button class="btn" data-a="${a}">${DR_ACT[a]}</button>`).join(' ')}</div>
    <div id="drAns"></div></div>`;
}
function drAnswerHTML(d, act) {
  const res = drResult(d, act);
  const tag = a => `<span class="act ${DR_ACT_CLS[a]}" style="font-size:15px">${DR_ACT[a]}</span>`;
  const mix = d.mix ? `<table class="t small" style="margin-top:8px">${Object.entries(d.mix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<tr${k === act ? ' style="background:var(--panel2)"' : ''}><td>${tag(k)}</td><td style="width:55%"><div class="meter" style="margin:3px 0"><i style="width:${v}%;background:${DR_ACT_COLOR[k]}"></i></div></td><td>約 ${v}%</td></tr>`).join('')}</table><p class="small faint">頻率是依 solver 整理與教學文章推估的大約值（推論），不是 solver 原始輸出。</p>` : '';
  return `<div class="dr-vs"><div>你選 ${tag(act)}</div><div>${d.mix ? '最常用' : '答案'} ${tag(d.answer)}</div><div style="color:${res === 'ok' ? 'var(--good)' : res === 'half' ? 'var(--warn)' : 'var(--bad)'}">${res === 'ok' ? '✔ 答對' : res === 'half' ? '△ 半對（混合頻率）' : '✘ 答錯'}</div></div>${mix}
    ${d.cost ? `<div class="notice warn" style="margin-top:8px">實際結果：${esc(d.cost)}</div>` : ''}
    <ul class="small">${d.why.map(w => `<li>${drCardify(w)}</li>`).join('')}</ul>
    <p class="small">對應紅線：<b>${esc(d.rule)}</b>（第二大腦 wiki/撲克/紅線/）${d.hand ? `<br>手牌卡：${esc(d.hand)}` : ''}</p>
    ${d.refs.length ? `<p class="small">延伸閱讀：${d.refs.map(r => `<a href="${esc(r.u)}" target="_blank" rel="noopener">${esc(r.t)}</a>`).join('｜')}</p>` : ''}
    <p class="small faint">範圍與勝率除標「精確」外都是推論，未跑 solver。</p>
    <label class="f small" style="margin-top:8px">我的想法（選填，會一起複製）<textarea id="drNote" rows="2" placeholder="例：我覺得這手應該跟，因為對手很鬆"></textarea></label>
    <div class="row" style="margin-top:8px"><button class="btn pri" id="drNext">下一題</button><button class="btn" id="drAI">📋 複製這題給 AI 討論</button>${typeof flagBtnHTML === 'function' ? flagBtnHTML() : ''}</div>`;
}
PAGES.drills = {
  render(m) {
    const c = drCfg(), st = drStat(), pool = drPool(c);
    const rate = (r, n) => n ? `${Math.round(r / n * 100)}%（${Math.round(r * 10) / 10}/${n}）` : '—';
    const wrongN = Object.values(st.wrong).filter(x => x > 0).length;
    m.innerHTML = `<h1>情境練習</h1>
      <p class="sub">用你復盤過的手牌加上同類變化題，反覆練「該棄、該跟、該加注」。以翻牌後為主；主題 ③ 是翻牌前（平跟還是加注），不想練可以在「主題」挑別的。答錯的題目會優先再出。</p>
      <div class="card"><div class="row">
        <label>主題 <select id="drTheme"><option value="">全部</option>${Object.entries(DRILL_THEMES).map(([k, v]) => `<option value="${k}"${c.theme === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>
        <label>題目來源 <select id="drSrc"><option value="">全部</option><option value="own"${c.src === 'own' ? ' selected' : ''}>只出真實手牌</option><option value="variant"${c.src === 'variant' ? ' selected' : ''}>只出變化題</option><option value="gen"${c.src === 'gen' ? ' selected' : ''}>只出隨機題（牌面判讀，無限題）</option></select></label>
        <button class="btn" id="drReset">清空成績</button></div>
        <p class="small muted">題庫 ${pool.length} 題＋牌面判讀隨機題無限｜總答對率 ${rate(st.right, st.n)}｜${Object.entries(st.byTheme).map(([k, t]) => `${esc(DRILL_THEMES[k] || k)} ${rate(t.r, t.n)}`).join('｜') || '還沒作答'}｜錯題本 ${wrongN} 題</p></div>
      <div id="drQ"></div>`;
    $('#drTheme').onchange = async () => { await setSetting('drillCfg', Object.assign(drCfg(), { theme: $('#drTheme').value })); go('drills'); };
    $('#drSrc').onchange = async () => { await setSetting('drillCfg', Object.assign(drCfg(), { src: $('#drSrc').value })); go('drills'); };
    $('#drReset').onclick = async () => { if (!confirm('清空情境練習的成績與錯題本？')) return; await setSetting('drillStat', {}); go('drills'); };
    this.next();
  },
  next() {
    const c = drCfg(), gen = c.src === 'gen' || (!c.src && (c.theme === 'texture' ? Math.random() < 0.5 : !c.theme && Math.random() < 0.2));
    const d = DR.cur = gen && typeof drGenTexture === 'function' ? drGenTexture() : drPick(drPool(), drStat());
    const box = $('#drQ'); if (!box) return;
    if (!d) { box.innerHTML = '<p class="muted">這個篩選沒有題目。</p>'; return; }
    box.innerHTML = drQuestionHTML(d);
    $$('#drBtns button').forEach(b => b.onclick = async () => {
      const st = drStat(), act = b.dataset.a; drGrade(d, act, st); await setSetting('drillStat', st);
      $$('#drBtns button').forEach(x => { x.disabled = true; if (x.dataset.a === d.answer) x.classList.add('pri'); });
      $('#drAns').innerHTML = drAnswerHTML(d, act);
      $('#drNext').onclick = () => go('drills');
      $('#drAI').onclick = () => copyText(drAIText(d, act, $('#drNote').value));
      if (typeof flagBind === 'function') flagBind($('#drAns'), { page: 'drills', drill: String(d.id || ''), mine: act, answer: d.answer },
        () => drAIText(d, act, $('#drNote').value), () => $('#drNote').value);
    });
  },
};

/* 複製這題給 AI 討論（2026-12-01 承浩）：題目、牌、行動、你的選擇、答案與頻率、理由、紅線 */
function drAIText(d, act, note) {
  const nm = a => DR_ACT[a] || a;
  const res = { ok: '判答對', half: '判半對', bad: '判答錯' }[drResult(d, act)];
  return `請幫我討論一題情境練習。我想知道答案為什麼是這樣、什麼情況下可以不一樣。

## 題目
- 主題：${DRILL_THEMES[d.theme] || d.theme}｜${d.src === 'own' ? '我的真實手牌' : d.src === 'gen' ? '隨機題（規則產生）' : '變化題'}｜${d.title}
- 情境：${d.spot}
- 雙方籌碼：${d.stacks ? `我 ${d.stacks[0]}、對手 ${d.stacks[1]}` : '（未列）'}
- 對手讀牌：${d.read}
- 我的手牌：${d.hero}${d.board ? `｜公牌：${d.board}` : '｜翻牌前'}
- 底池：${d.pot || '—'}｜對手動作：${d.bet || '—'}
- 行動：${d.lines.join(' ')}
- 問題：${d.q}

## 答案
- 我選：${nm(act)}（${res}）
- 題目答案：${nm(d.answer)}${d.mix ? `｜大約頻率：${Object.entries(d.mix).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${nm(k)} ${v}%`).join('、')}（推論，不是 solver 原始輸出）` : ''}
- 理由：${d.why.join(' ')}
- 對應紅線：${d.rule}${d.hand ? `｜手牌卡：${d.hand}` : ''}

## 我的想法
${(note || '').trim() || '（未填）'}

請回答：
1. 這個答案的依據（賠率、對手範圍、牌面、位置、籌碼深度）？
2. 對 N8 微級別玩家池，或對不同類型的對手，可以怎麼調整？
3. 如果題目或答案有不合理的地方，請指出，討論後請 Claude 修正題庫或規則。
不要編造 solver 精確數字；沒有依據的請標「推論」。`;
}
