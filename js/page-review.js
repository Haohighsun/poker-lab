/* 復盤工作台：原始牌譜數據 → 精確數學／勝率 → 各家 AI 觀點 → 決策邊界，匯出 Markdown */
'use strict';
const SPOT_TAGS = ['開池', '隔離limp', '面對開池', '3bet底池有位置', '3bet底池無位置', '4bet底池', '面對全下', '開池後面對全下', '短碼推棄', 'BB防守', 'SB對BB', '多人底池', '河牌抓詐唬', '河牌取價', '河牌詐唬', '泡沫期', '決賽桌'];
const QUALITY = ['', 'Good Play', 'Marginal', 'Mistake', 'Major Mistake', 'Insufficient Data'];
const CAUSE = ['', 'Bad Beat', 'Variance', 'Strategy Mistake', 'Execution Mistake', 'Tilt', '無'];

const RV = { hand: null, dp: -1, f: null, eq: null, recId: null, base: null /* 上次載入或存檔時的欄位內容；null＝下次畫面畫好時重記 */ };
function blankReview() {
  return { title: '', date: today(), format: 'MTT', venue: 'N8', handId: '', blinds: '', heroPos: '', villPos: '', effBB: '', heroCards: '', board: '',
    sidePotBB: 0, potBB: '', betBB: '', callBB: '', stackBB: '', myBetBB: '', spot: '', villain: '', villCards: '', villTop: '', eqStreet: 'river', line: '', thought: '',
    ai: { claude: '', gpt: '', gemini: '', other: '' }, quality: '', cause: '', how: '', redline: '', missing: '', summary: '', tags: '',
    villRangeText: '', villRangeId: '', villComp: 'all', potV: 3, facingRaise: false, lineSel: {} };
}

/* 發牌前每人放進的錢，直接讀原始牌譜（已存的舊牌譜也適用）：
   live＝算進翻前跟注門檻的盲注與 straddle（straddle 是「加到」），dead＝前注與補盲死錢。
   沒有原始牌譜時退回只看 SB／BB／前注。 */
const POSTS = new WeakMap();
function postsOf(h) {
  if (POSTS.has(h)) return POSTS.get(h);
  const live = {}, dead = {};
  if (h.raw) {
    for (const line of String(h.raw).split('\n')) {
      const t = line.trim(); if (t === '*** HOLE CARDS ***') break; let m;
      if ((m = t.match(/^(.+?): posts (?:the )?ante \$?([\d,.]+)/))) dead[m[1]] = (dead[m[1]] || 0) + num(m[2]);
      else if ((m = t.match(/^(.+?): posts (?:small|big) blind \$?([\d,.]+)/))) live[m[1]] = (live[m[1]] || 0) + num(m[2]);
      else if ((m = t.match(/^(.+?): (?:posts )?straddle \$?([\d,.]+)/))) live[m[1]] = num(m[2]);
      else if ((m = t.match(/^(.+?): posts (?:a )?(?:dead blind|missed blind)?\s*\$?([\d,.]+)/))) dead[m[1]] = (dead[m[1]] || 0) + num(m[2]);
    }
  } else {
    h.seats.forEach(s => { if (s.pos === 'SB') live[s.name] = h.sb; if (s.pos === 'BB') live[s.name] = h.bb; if (h.ante) dead[s.name] = h.ante; });
  }
  const p = { live, dead }; POSTS.set(h, p); return p;
}

/* 從解析後牌譜找出 Hero 的每個決策點（當下底池、要跟多少） */
function decisionPoints(h) {
  const bb = h.bbVal || 1, out = [];
  let pot = 0;
  h.streets.forEach((st, si) => {
    const commit = {}; let maxTo = 0, lastAgg = null;
    pot = st.potStart;
    if (si === 0) { const { live } = postsOf(h); Object.assign(commit, live); maxTo = Math.max(h.bb, ...Object.values(live)); }
    st.actions.forEach((a, ai) => {
      if (a.who === 'Hero' && a.act !== 'return') {
        const toCall = Math.max(0, maxTo - (commit.Hero || 0));
        out.push({ si, ai, street: st.name, act: a.act, amtBB: a.amt / bb, potNowBB: pot / bb, toCallBB: toCall / bb, board: st.board, streetPotBB: st.potStart / bb, nOpp: oppInHand(h, si, ai),
          aggBB: lastAgg ? lastAgg.amt / bb : 0, facingRaise: !!lastAgg && lastAgg.act === 'raise' && toCall > 0 });
      }
      if (a.act === 'return') { pot -= a.amt; return; }
      if ((a.act === 'bet' || a.act === 'raise') && a.who !== 'Hero') lastAgg = a;
      if (a.amt) { pot += a.amt; commit[a.who] = a.to || ((commit[a.who] || 0) + a.amt); maxTo = Math.max(maxTo, commit[a.who]); }
    });
  });
  return out;
}

/* 欄位內容的比對字串：數字和文字視為相同（畫面讀回來的都是文字） */
function reviewSnap() { return JSON.stringify(RV.f, (k, v) => typeof v === 'number' ? String(v) : v); }
function reviewDirty() { return !!RV.f && RV.base != null && reviewSnap() !== RV.base; }
/* 清掉上一手留下的東西；recId 沒清的話，下一手會存進上一手的紀錄 */
function resetReview() { Object.assign(RV, { f: blankReview(), hand: null, dp: -1, eq: null, bd: null, eqHand: null, eqHTML: '', preset: null, recId: null, base: null }); }
function reviewRecord() { return RV.recId ? S.records.find(r => r.id === RV.recId) : undefined; }
function saveBoxHTML() {
  const rec = reviewRecord();
  return `<button class="btn pri" id="recSave">${rec ? '更新這一筆' : '存成新的一筆'}</button>${rec?.prev ? '<button class="btn" id="recUndo">復原上一版</button>' : ''}
    <span class="small muted">${rec ? `會更新紀錄庫裡的「${esc(rec.title || '未命名')}」，更新前的內容會留成上一版。` : '這手還沒存過，會在紀錄庫新增一筆。'}</span>`;
}
/* 換下一手之前：這手有改過還沒存就先問 */
function guardUnsaved(next) {
  if (!reviewDirty()) return next();
  const d = $('#unsavedDlg'), rec = reviewRecord();
  $('#unsavedMsg').textContent = `「${RV.f.title || RV.f.handId || '未命名手牌'}」${rec ? '有改過，還沒更新到紀錄庫' : '還沒存到紀錄庫'}。`;
  $('#unsavedSave').textContent = rec ? '更新這一筆，再換' : '存成新的一筆，再換';
  $('#unsavedSave').onclick = async () => { d.close(); await PAGES.review.save(); next(); };
  $('#unsavedDrop').onclick = () => { d.close(); RV.base = null; next(); };
  $('#unsavedStay').onclick = () => d.close();
  d.showModal();
}

PAGES.review = {
  render(m, arg) {
    if (!RV.f) resetReview();
    if (arg && reviewDirty()) { // 先留在沒存的這手，問完再換；點的就是同一手則直接接著做
      const next = arg, sameHand = arg.handKey && RV.hand?.key === arg.handKey; arg = null;
      if (!sameHand) setTimeout(() => { if (current === 'review') guardUnsaved(() => go('review', next)); }, 0);
    }
    if (arg?.handKey) { const h = S.hands.find(x => x.key === arg.handKey); if (h) this.loadHand(h); }
    if (arg?.hand && !arg.handKey) { resetReview(); RV.f.title = arg.hand; RV.preset = arg.hand; }
    if (arg?.record) this.loadRecord(arg.record);
    const f = RV.f, h = RV.hand;
    m.innerHTML = `
      <h1>復盤工作台</h1>
      <p class="sub">三層分開：<b>原始牌譜數據</b>／<b>各家 AI 觀點</b>／<b>最後可執行的決策邊界</b>。數學區標示 <span class="tag exact">精確</span><span class="tag approx">近似／啟發式</span><span class="tag none">需 solver</span>。</p>
      <div class="card row" style="border-color:var(--p2)"><button class="btn pri" id="allRun" style="font-size:16px;padding:10px 18px">⚡ 一鍵分析</button><button class="btn" id="aiCopy" style="font-size:16px;padding:10px 18px">📋 複製全部給 AI</button><span class="small muted">一鍵分析：算勝率、決策邊界、牌面結構，並在 ⑦ 空白欄位寫入計算草稿（不覆蓋你寫過的）。複製給 AI：把這手所有資訊整理成一段提問，貼到 Claude／GPT 直接討論。</span>${h && typeof n8Tag === 'function' ? n8Tag(h.key).replace('>場景', '>看整理好的復盤：場景') : ''}</div>
      <div class="grid g2">
        <div class="card">
          <h2>① 輸入這手牌</h2>
          <textarea id="ggPaste" placeholder="貼上一手 N8／GG 文字牌譜（Poker Hand #… 整段），或到「牌譜庫」點一手直接帶入"></textarea>
          <div class="row" style="margin-top:6px"><button class="btn pri" id="ggParse">解析牌譜</button><button class="btn" onclick="go('hands')">從牌譜庫挑</button><button class="btn" id="rvReset">清空重來</button></div>
          <h3>情境（可手動修改）</h3>
          <div class="row">
            ${inp('date', '日期', 'date')}${selF('format', '賽制', ['MTT', 'CASH', '現場MTT', '現場CASH'])}${inp('venue', '平台／場館')}${inp('handId', 'Hand ID')}
            ${inp('blinds', '盲注／前注')}${selF('heroPos', 'Hero 位置', ['', ...POSITIONS])}${selF('villPos', '對手位置', ['', ...POSITIONS])}${inp('effBB', '有效 BB', 'number')}
            ${pickField('heroCards', 'Hero 手牌（點選 2 張）', 2)}${pickField('board', '公牌（點選，依翻牌→轉牌→河牌順序）', 5)}${selF('spot', '情境標籤', ['', ...SPOT_TAGS])}${inp('villain', '對手（名稱／類型）')}${pickField('villCards', '對手手牌（有攤牌才填，點選 2 張）', 2)}
          </div>
          <label class="f" style="margin-top:8px">行動線摘要（手動輸入用；已解析牌譜可留白）<textarea id="f_line">${esc(f.line)}</textarea></label>
          ${RV.preset ? `<div class="notice info">從範圍矩陣帶入手牌類別 ${esc(RV.preset)}，請填實際花色。</div>` : ''}
        </div>
        <div class="card">
          <h2>② 原始牌譜數據 <span class="tag exact">只抄來源</span></h2>
          <div id="rvStreets">${h ? streetsHTML(h) : '<p class="muted">解析牌譜後顯示逐街：公牌、進街底池、每個行動的 BB 與佔底池比例。</p>'}</div>
        </div>
      </div>

      <div class="card">
        <h2>③ 決策點數學 <span class="tag exact">精確</span></h2>
        ${h ? `<p class="small muted" style="margin:0 0 6px">下面是這手牌裡<b>每一次輪到你行動的時間點</b>。點一個，下方的底池、下注、跟注額就換成<b>那一刻</b>的數字，重算賠率、MDF、SPR。按「⚡ 一鍵分析」會用目前選的這個時間點。</p>
          <div class="row small" style="margin-bottom:8px">${decisionPoints(h).map((d, i) => { const c = d.toCallBB ? decisionPots(h, d).callBB : 0; /* 扣掉籌碼不夠時退回的部分 */ return `<button class="btn sm ${i === RV.dp ? 'pri' : ''}" data-dp="${i}" title="${d.toCallBB ? `輪到你時要跟 ${r1(c)}BB；你實際${ACT_ZH[d.act]}` : `沒人下注；你實際${ACT_ZH[d.act]}`}">${i + 1}. ${STREET_ZH[d.street]}：你${ACT_ZH[d.act]}${d.toCallBB ? `（當時要跟 ${r1(c)}BB）` : '（沒人下注）'}</button>`; }).join('') || '（Hero 沒有行動）'}</div>
          ${RV.dp >= 0 && decisionPoints(h)[RV.dp] ? (() => { const d = decisionPoints(h)[RV.dp]; return `<div class="notice info">目前分析：<b>第 ${RV.dp + 1} 個決策點｜${STREET_ZH[d.street]}</b>，${d.toCallBB ? `你面對要跟 ${r1(+RV.f.callBB || d.toCallBB)}BB，實際選擇<b>${ACT_ZH[d.act]}</b>` : `沒人下注，你選擇<b>${ACT_ZH[d.act]}</b>（主動行動，沒有跟注賠率可算）`}。</div>`; })() : ''}` : ''}
        <div class="row">
          ${inp('potBB', '可爭底池 P：含對手下注、不含本次跟注（BB）', 'number')}${inp('sidePotBB', '邊池（Hero 無份，BB）', 'number')}${inp('betBB', '對手這次投入 B（BB，扣退回）', 'number')}${inp('callBB', '我要跟注（BB）', 'number')}${inp('stackBB', '決策前剩餘有效籌碼（BB）', 'number')}${inp('myBetBB', '若我下注（BB）', 'number')}
        </div>
        <div id="rvMath" class="grid g4" style="margin-top:12px"></div>
      </div>
      <div id="rvBound">${this.boundaryHTML()}</div>
      <div id="rvLine">${lineRangeHTML()}</div>

      <div class="grid g2">
        <div class="card">
          <h2>④ 勝率：我的手牌 vs 對手範圍 <span class="tag exact">蒙地卡羅</span></h2>
          <div class="row">
            <label class="f">用已存範圍<select id="vrSel"><option value="">（不使用）</option>${S.ranges.flatMap(r => [[r.id, rangeTitle(r)], ...((S.settings.myAdj || {})[r.id] && Object.keys(S.settings.myAdj[r.id]).length ? [['adj:' + r.id, rangeTitle(r) + '（含我的修正）']] : [])]).map(([v, l]) => `<option value="${esc(v)}" ${v === f.villRangeId ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
            <label class="f">取範圍中的<select id="vrComp">${[['all', '全部非棄牌'], ['raise', 'Raise＋All-in'], ['call', 'Call']].map(([v, l]) => `<option value="${v}" ${f.villComp === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          </div>
          <label class="f" style="margin-top:8px">或直接輸入對手範圍（例：TT+,AQs+,AKo,KQs）<input id="vrText" value="${esc(f.villRangeText)}"></label>
          <div class="row" style="margin-top:8px"><label class="f">或假設對手用「前 X% 手牌」<input id="f_villTop" type="number" min="1" max="100" step="any" style="width:110px" value="${esc(f.villTop)}" placeholder="例：20"></label>
            <label class="f">勝率用哪一街的公牌<select id="f_eqStreet">${[['preflop', '翻牌前（全下當下）'], ['flop', '翻牌'], ['turn', '轉牌'], ['river', '河牌']].map(([v, l]) => `<option value="${v}" ${f.eqStreet === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
          <p class="small faint">「前 X%」依各手牌對隨機手牌的勝率排序（可驗證的數學），X 是你的假設，不是 GTO 範圍。優先順序：輸入的範圍 → 已存範圍 → 前 X%。</p>
          <div class="row" style="margin-top:8px"><button class="btn pri" id="eqRun">計算勝率</button><span class="small muted">只算「攤牌勝率」，不含後續街下注與可實現勝率。</span></div>
          <div id="rvEq" style="margin-top:10px">${RV.eqHTML || ''}</div>
        </div>
        <div class="card">
          <h2>⑤ 牌面結構與概念 <span class="tag approx">啟發式</span></h2>
          <div id="rvTex"></div>
          <div class="notice">這裡是通用原則，<b>不是</b> solver 頻率。要精確的下注頻率與 EV，請用 GTO Wizard／TexasSolver 跑這個牌面，把結果貼進 ⑥ 的「其他」。</div>
        </div>
      </div>

      <div class="grid g2">
        <div class="card">
          <h2>⑥ 我當時怎麼想／各家 AI 觀點</h2>
          <label class="f">我當時怎麼想（只寫當下已知資訊）<textarea id="f_thought">${esc(f.thought)}</textarea></label>
          ${[['claude', 'Claude'], ['gpt', 'GPT'], ['gemini', 'Gemini'], ['other', '其他（solver 截圖結論、教練、書）']].map(([k, l]) => `<label class="f" style="margin-top:8px">${l}<textarea data-ai="${k}">${esc(f.ai[k])}</textarea></label>`).join('')}
        </div>
        <div class="card">
          <h2>⑦ 結論與決策邊界</h2>
          <div class="row">${selF('quality', '決策品質（與輸贏無關）', QUALITY)}${selF('cause', '結果原因（需有證據）', CAUSE)}</div>
          <label class="f" style="margin-top:8px">該怎麼做<textarea id="f_how">${esc(f.how)}</textarea></label>
          <label class="f" style="margin-top:8px"><b style="color:var(--p5)">下次紅線</b>（一句話、可執行）<input id="f_redline" value="${esc(f.redline)}" placeholder="例：面對 15–25BB 全下，先數清楚對手剩幾 BB 再決定"></label>
          <label class="f" style="margin-top:8px">缺什麼資料才能確定<input id="f_missing" value="${esc(f.missing)}" placeholder="例：沒跑 solver、獎金結構未知"></label>
          <label class="f" style="margin-top:8px">一句話總結<input id="f_summary" value="${esc(f.summary)}"></label>
          <label class="f" style="margin-top:8px">標題<input id="f_title" value="${esc(f.title)}" placeholder="例：AJo 開池後跟大盲 20BB 全下"></label>
          <div class="row" style="margin-top:12px">
            <button class="btn pri" id="mdPreview">預覽 Markdown</button>
            <button class="btn" id="mdDl">下載手牌卡 .md</button>
            <button class="btn" id="ruleDl">下載紅線卡 .md</button>
          </div>
          <div class="row" id="saveBox" style="margin-top:8px">${saveBoxHTML()}</div>
          <p class="small muted">下載的 .md 放進 Obsidian 的 <code>00_收件匣</code>，或交給 Claude 整理寫回 wiki/撲克。</p>
        </div>
      </div>
      <dialog id="aiDlg"><h2>複製給 AI 的完整提問</h2><p class="small muted">已自動複製。貼到 Claude（POKER PRO 專案）或 GPT 就能直接討論；回覆可以貼回 ⑥。</p><pre class="md" id="aiBox"></pre><div class="row"><button class="btn pri" id="aiCopy2">再複製一次</button><button class="btn" onclick="this.closest('dialog').close()">關閉</button></div></dialog>
      <dialog id="unsavedDlg"><h2>這手還沒存</h2><p id="unsavedMsg"></p><div class="row"><button class="btn pri" id="unsavedSave"></button><button class="btn danger" id="unsavedDrop">不存，直接換</button><button class="btn" id="unsavedStay">留在這手</button></div></dialog>
      <dialog id="mdDlg"><h2>Markdown 預覽</h2><pre class="md" id="mdBox"></pre><div class="row"><button class="btn pri" id="mdCopy">複製</button><button class="btn" onclick="this.closest('dialog').close()">關閉</button></div></dialog>`;
    this.bind(); this.calc(); this.texture(); bindLineRange(); bindPickers(() => { RV.eq = null; RV.eqHand = null; RV.bd = null; RV.eqHTML = ''; $('#rvBound').innerHTML = ''; $('#rvEq').innerHTML = ''; this.calc(); this.texture(); $('#rvLine').innerHTML = lineRangeHTML(); bindLineRange(); });
    if (RV.base == null) { this.keep(); RV.base = reviewSnap(); }
  },
  loadHand(h) {
    resetReview(); RV.hand = h;
    const f = RV.f;
    const vill = (() => { const dps = h.streets.flatMap(s => s.actions).filter(a => a.who !== 'Hero' && (a.act === 'raise' || a.act === 'bet')); const w = dps[dps.length - 1]?.who; return h.seats.find(s => s.name === w); })();
    Object.assign(f, { date: h.date, format: h.format, venue: 'N8', handId: h.id, blinds: h.format === 'MTT' ? `Lv${h.level} ${h.sb}/${h.bb}${h.ante ? ' ante ' + h.ante : ''}` : `${h.sb}/${h.bb}${h.ante ? ' ante ' + h.ante : ''}${h.straddle ? '（有 straddle）' : ''}`,
      heroPos: h.heroPos || '', villPos: vill?.pos || '', villain: vill ? vill.name : '', effBB: r1(effVs(h, vill)), heroCards: (h.heroCards || []).map(cardStr).join(''), board: h.board.map(cardStr).join(' '),
      title: `${h.heroClass} ${h.heroPos} ${h.spot}`, eqStreet: h.streets[h.streets.length - 1]?.name || 'preflop', villCards: ((vill && h.showdown.find(x => x.name === vill.name)) || h.showdown.find(x => x.name !== 'Hero') || { cards: [] }).cards.map(cardStr).join('') });
    const dps = decisionPoints(h); const lastFacing = dps.map((d, i) => [d, i]).filter(([d]) => d.toCallBB > 0).pop();
    if (lastFacing) this.useDP(lastFacing[1], false);
  },
  loadRecord(rec) { rec = S.records.find(r => r.id === rec.id) || rec; if (rec.fields?.review) { const old = structuredClone(rec.fields.review); /* 要複製，不然還沒按存檔就會改到紀錄庫裡的那筆 */ resetReview(); RV.f = Object.assign(blankReview(), old);
    if (!old.potV) { RV.f.potV = 2; if (+old.betBB > 0 && old.potBB !== '') RV.f.potBB = r1(+old.potBB + +old.betBB); } RV.recId = rec.id; RV.hand = rec.fields.handKey ? S.hands.find(x => x.key === rec.fields.handKey) || null : null; RV.dp = -1;
    if (RV.hand) {
      const ds = decisionPoints(RV.hand);
      const index = Number.isInteger(old.dpIndex) ? old.dpIndex : ds.map((d, i) => [d, i]).filter(([d]) => d.street === old.eqStreet && d.toCallBB > 0).pop()?.[1];
      if (index != null && ds[index]) {
        RV.dp = index;
        if (old.potV !== 3) { const pots = decisionPots(RV.hand, ds[index]); Object.assign(RV.f, { potBB: pots.potBB, callBB: pots.callBB, sidePotBB: pots.sidePotBB, potV: 3, dpIndex: index }); }
      }
    } } },
  useDP(i, rerender = true) {
    const d = decisionPoints(RV.hand)[i]; if (!d) return; if (!reviewDirty()) RV.base = null; /* 只是切換決策點不算改過 */ RV.dp = i; RV.bd = null; RV.eq = null; RV.eqHTML = '';
    const f = RV.f;
    const pots = decisionPots(RV.hand, d), callable = pots.callBB;
    // P 只含 Hero 可爭的籌碼；P + C 是跟注後主池，邊池與未跟注退回另計。
    const refund = d.toCallBB - callable;
    f.potBB = +pots.potBB.toFixed(9); f.callBB = +callable.toFixed(9); f.sidePotBB = +pots.sidePotBB.toFixed(9); f.potV = 3; f.dpIndex = i;
    f.betBB = d.toCallBB ? r1(Math.max(0, (d.aggBB || d.toCallBB) - refund)) : ''; f.facingRaise = !!d.facingRaise;
    const h = RV.hand;
    f.stackBB = r1(Math.max(0, (+f.effBB || effVs(h, null)) - investedBefore(h, d)));
    const ss = streetStartSPR(h, d.si); f.sprStack = ss ? r1(ss.eff) : ''; f.sprPot = ss ? r1(ss.pot) : ''; f.nOpp = d.nOpp;
    f.eqStreet = d.street;
    if (rerender) { const y = window.scrollY; go('review'); window.scrollTo(0, y); } // 保留捲動位置，不跳回頁首
  },
  /* 把畫面上的欄位讀回 RV.f */
  keep() {
    const f = RV.f;
    $$('[id^="f_"]').forEach(el => { const k = el.id.slice(2); if (k in f) f[k] = el.value; });
    $$('[data-ai]').forEach(el => f.ai[el.dataset.ai] = el.value);
    f.villRangeText = $('#vrText').value; f.villRangeId = $('#vrSel').value; f.villComp = $('#vrComp').value;
  },
  bind() {
    const f = RV.f, self = this, keep = () => self.keep();
    $('#main').oninput = e => { keep(); if (/potBB|sidePotBB|betBB|callBB|stackBB|myBetBB/.test(e.target.id)) self.calc(); if (/board|heroCards/.test(e.target.id)) self.texture(); };
    $('#main').onchange = e => { keep(); if (e.target.id === 'f_eqStreet') { $('#rvLine').innerHTML = lineRangeHTML(); bindLineRange(); } };
    $('#ggParse').onclick = () => {
      const hs = splitHands($('#ggPaste').value); if (!hs.length) return toast('找不到「Poker Hand #」開頭的牌譜');
      const h = parseHand(hs[0], '貼上'); if (!h.heroPos) return toast('解析失敗：找不到 Hero');
      keep(); guardUnsaved(() => { self.loadHand(h); go('review'); toast(hs.length > 1 ? `貼了 ${hs.length} 手，只解析第一手` : '已解析'); });
    };
    $('#rvReset').onclick = () => { keep(); guardUnsaved(() => { resetReview(); go('review'); }); };
    $$('[data-dp]').forEach(b => b.onclick = () => { keep(); self.useDP(+b.dataset.dp); });
    $('#eqRun').onclick = () => { keep(); self.equity(); };
    if (typeof n8BindTags === 'function') n8BindTags($('#main'));
    $('#allRun').onclick = () => { keep(); self.analyzeAll(); };
    $('#aiCopy').onclick = () => { keep(); if (!RV.bd) self.boundary(); const t = aiPromptText(); $('#aiBox').textContent = t; $('#aiDlg').showModal(); copyText(t); };
    $('#aiCopy2').onclick = () => copyText($('#aiBox').textContent);
    $('#mdPreview').onclick = () => { keep(); $('#mdBox').textContent = reviewMarkdown(); $('#mdDlg').showModal(); };
    $('#mdCopy').onclick = () => copyText($('#mdBox').textContent);
    $('#mdDl').onclick = () => { keep(); download(fileSafe(`${f.date}_手牌_${f.title || f.handId || '未命名'}.md`), reviewMarkdown()); };
    $('#ruleDl').onclick = () => { keep(); if (!f.redline.trim()) return toast('先寫「下次紅線」'); download(fileSafe(`${f.redline.trim().slice(0, 40)}.md`), ruleMarkdown()); };
    this.bindSaveBox();
  },
  bindSaveBox() {
    $('#recSave').onclick = () => { this.keep(); this.save(); };
    const undo = $('#recUndo'); if (undo) undo.onclick = async () => {
      this.keep(); const rec = reviewRecord(); if (!rec?.prev) return;
      if (!confirm(undoPrevText(rec) + (reviewDirty() ? '\n注意：畫面上還沒存的修改會不見。' : ''))) return;
      const back = await restorePrev(rec.id); RV.base = null;
      if (back.fields?.review) go('review', { record: back }); else { resetReview(); go('records'); }
      toast('已換回上一版');
    };
  },
  /* 開著紀錄庫的某一筆就更新那筆，否則新增一筆 */
  async save() {
    const f = RV.f, old = reviewRecord(), now = new Date().toISOString();
    const rec = { id: RV.recId || uid(), type: 'hand', date: f.date, title: f.title || f.handId || '未命名手牌', content: handFactsText(), analysis: Object.entries(f.ai).filter(([, v]) => v.trim()).map(([k, v]) => `【${k}】${v}`).join('\n\n'),
      tags: [f.spot, f.format, f.quality].filter(Boolean), review: [f.how, f.redline && '紅線：' + f.redline].filter(Boolean).join('\n'),
      fields: { location: f.venue, stakes: `${f.blinds}，${f.effBB}BB`, hero: `${f.heroPos} ${f.heroCards}`, villain: `${f.villPos} ${f.villain}`, stage: f.spot, result: RV.hand ? r1(RV.hand.heroNetBB) + 'BB' : '', review: structuredClone(f), handKey: RV.hand?.key || '' },
      createdAt: old?.createdAt || now, updatedAt: now };
    RV.recId = rec.id; RV.base = reviewSnap(); // 寫入前就記好：寫入途中又改字、換手或連按，才不會漏提醒或存錯筆
    try { await putRecord(rec); } catch (e) { if (RV.f === f) RV.base = ''; toast('存檔失敗：' + e.message); throw e; }
    if ($('#saveBox')) { $('#saveBox').innerHTML = saveBoxHTML(); this.bindSaveBox(); }
    toast(old ? '已更新這一筆' : '已在紀錄庫新增一筆');
  },
  calc() {
    const f = RV.f, P = +f.potBB || 0, B = +f.betBB || 0, C = f.callBB === '' ? B : +f.callBB || 0, St = +f.stackBB || 0, X = +f.myBetBB || 0;
    const items = [];
    if (C > 0 && P > 0) {
      items.push(['主池（Hero 可爭）', `${r1(P + C)}BB`, '含 Hero 本次跟注'], ['邊池（Hero 無份）', `${r1(+f.sidePotBB || 0)}BB`, '不計入跟注所需勝率']);
      items.push(['跟注所需勝率', pct(C / (P + C)), `可爭底池 ${r1(P)}BB，要跟 ${r1(C)}BB；賠率 ${r1(P / C)} : 1`]);
      if (B > 0 && P > B) {
        items.push(['下注佔底池', pct(B / (P - B), 0), `${r1(B)}BB 打 ${r1(P - B)}BB（下注前底池）`]);
        const multi = (+f.nOpp || 1) > 1, mw = (multi ? `<br><b style="color:var(--warn)">多人底池（${f.nOpp} 位對手），此數字不適用，僅供參考</b>` : '') + (f.facingRaise ? '<br><b style="color:var(--warn)">面對加注，此數字僅供參考</b>' : '');
        items.push(['MDF（最低防守頻率）', pct((P - B) / P), '單挑時：低於此頻率防守，對手任意兩張詐唬就獲利' + mw]);
        items.push(['對手純詐唬需要的棄牌率', pct(B / P), '單挑時：對手純詐唬的損益平衡棄牌率' + mw]);
      }
    }
    if (X > 0) items.push(['我下注需對手棄牌', pct(X / (P + X)), `${r1(X)}BB 打 ${r1(P)}BB（純詐唬）`]);
    if (+f.sprStack > 0 && +f.sprPot > 0) items.push([`${STREET_ZH[f.eqStreet] || '本街'}開始 SPR`, r1(+f.sprStack / +f.sprPot), `當街開始：有效 ${f.sprStack}BB ÷ 底池 ${f.sprPot}BB`]);
    else if (St > 0 && P > 0) items.push(['SPR（手動估算）', r1(St / P), `剩餘 ${r1(St)}BB ÷ 底池 ${r1(P)}BB；解析牌譜後會改用當街開始的數字`]);
    if (St > 0 && C > 0 && St > C) items.push(['跟注後 SPR', r1((St - C) / (P + C)), `若跟注：剩 ${r1(St - C)}BB ÷ 底池 ${r1(P + C)}BB`]);
    if (RV.eq && C > 0) {
      const need = C / (P + C), d = RV.eq.eq - need;
      items.push(['勝率 vs 所需', `${pct(RV.eq.eq)} vs ${pct(need)}`, d >= 0 ? '純攤牌勝率夠跟（未計後續街）' : '純攤牌勝率不夠，需要隱含賠率或對手常詐唬']);
      items.push(['跟注 EV（只看攤牌）', `${r1(RV.eq.eq * (P + C) - C)}BB`, '＝勝率×最終底池－跟注額；不含後續下注']);
    }
    $('#rvMath').innerHTML = items.length ? items.map(([k, v, s]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="small muted">${s}</div></div>`).join('')
      : '<p class="muted small">填入「底池」和「我要跟注」，或在上方選一個 Hero 決策點。</p>';
  },
  /* 勝率：對實際手牌（若有）＋對範圍；quiet=true 時不跳提示（一鍵分析用） */
  equity(quiet) {
    const f = RV.f, hero = parseCards(f.heroCards), board = eqBoard(), vc = parseCards(f.villCards);
    const fail = m => { if (!quiet) toast(m); return false; };
    if (hero.length !== 2) return fail('Hero 手牌要兩張');
    const all = [...hero, ...parseCards(f.board), ...vc];
    if (new Set(all).size !== all.length) return fail('牌有重複');
    if (vc.length && vc.length !== 2) return fail('對手手牌要選 2 張');
    const vr = villRange();
    if (!vr && vc.length !== 2) return fail('先選對手手牌、已存範圍、輸入範圍，或填「前 X%」');
    let html = '';
    // 多人攤牌：所選對手在攤牌名單內、且攤牌的對手不只一位時，把所有攤牌手牌一起算
    const sameCards = (a, b) => a.length === b.length && a.every(c => b.includes(c));
    // GG 會讓已棄牌的人亮牌（2026-12-03 QQ 那手：翻牌前棄牌的 8de7ee47 亮 K8），這些人不算攤牌對手
    const folded = new Set(((RV.hand && RV.hand.streets) || []).flatMap(st => (st.actions || []).filter(a => a.act === 'fold').map(a => a.who)));
    const sdOthers = ((RV.hand && RV.hand.showdown) || []).filter(x => x.name !== 'Hero' && !folded.has(x.name) && x.cards && x.cards.length === 2);
    const multi = vc.length === 2 && sdOthers.length >= 2 && sdOthers.some(x => sameCards(x.cards, vc)) && !sdOthers.flatMap(x => x.cards).some(c => hero.includes(c) || board.includes(c));
    if (multi) {
      const t1 = performance.now(), vills = sdOthers.map(x => x.cards), x = equityMulti(hero, vills, board);
      const parts = [`Hero ${pct(x.eq)}`, ...vills.map((v, i) => `${v.map(cardStr).join('')} ${pct(x.eqs[i + 1])}`)];
      RV.eqHand = { ...x, multi: true, label: parts.join('｜'), players: vills.length + 1 };
      html += `<div class="stat" style="margin-bottom:10px"><div class="k">${cardsHTML(hero)} 對 所有攤牌手牌（${vills.length + 1} 家）${vills.map(v => cardsHTML(v)).join(' ')}｜${board.length ? '公牌 ' + cardsHTML(board) : '翻牌前'}</div>
        <div class="v">${pct(x.eq)} ${x.exact ? '<span class="tag exact">窮舉精確</span>' : `<span class="small muted">±${pct(1.96 * x.se)}（95%）</span>`}</div>
        <div class="meter"><i style="width:${x.eq * 100}%"></i></div><div class="small muted">${parts.join('｜')}｜${x.n.toLocaleString()} ${x.exact ? '種發牌' : '次模擬'}｜${Math.round(performance.now() - t1)}ms</div>
        <div class="small faint">多人全下要同時贏過所有人；平手按並列人數平分。攤牌後才知道的資訊：只用來看運氣成分，不能拿來評價當時的決策。</div></div>`;
    } else if (vc.length === 2) {
      const t1 = performance.now(), x = equityVsHand(hero, vc, board); RV.eqHand = x;
      html += `<div class="stat" style="margin-bottom:10px"><div class="k">${cardsHTML(hero)} 對 對手實際手牌 ${cardsHTML(vc)}｜${board.length ? '公牌 ' + cardsHTML(board) : '翻牌前'}</div>
        <div class="v">${pct(x.eq)} ${x.exact ? '<span class="tag exact">窮舉精確</span>' : `<span class="small muted">±${pct(1.96 * x.se)}（95%）</span>`}</div>
        <div class="meter"><i style="width:${x.eq * 100}%"></i></div><div class="small muted">贏 ${pct(x.win)}｜平 ${pct(x.tie)}｜${x.n.toLocaleString()} ${x.exact ? '種發牌' : '次模擬'}｜${Math.round(performance.now() - t1)}ms</div>
        <div class="small faint">攤牌後才知道的資訊：只用來看運氣成分，不能拿來評價當時的決策。</div></div>`;
    } else RV.eqHand = null;
    RV.eq = null;
    if (vr) {
      const t0 = performance.now(), e = equityVsRange(hero, board, vr.map, 30000);
      if (e) {
        RV.eq = { ...e, label: vr.label };
        const bd = rangeBreakdown(board, vr.map, hero);
        html += `<div class="stat"><div class="k">${cardsHTML(hero)} 對 ${esc(vr.label)}（${e.combos} 組合，已扣阻擋牌）｜${board.length ? '公牌 ' + cardsHTML(board) : '翻牌前'}</div>
          <div class="v">${pct(e.eq)} <span class="small muted">±${pct(1.96 * e.se)}（95%）</span></div>
          <div class="meter"><i style="width:${e.eq * 100}%"></i></div><div class="small muted">贏 ${pct(e.win)}｜平 ${pct(e.tie)}｜${e.n.toLocaleString()} 次模擬｜${Math.round(performance.now() - t0)}ms</div></div>
          ${bd ? `<h3>對手範圍在這個牌面的牌力分布</h3><table class="t small">${bd.map((v, i) => v > 0.0005 ? `<tr><td>${CAT_NAME[i]}</td><td style="width:60%"><div class="meter" style="margin:3px 0"><i style="width:${v * 100}%"></i></div></td><td>${pct(v)}</td></tr>` : '').join('')}</table><p class="small faint">只算已成牌型，不含聽牌。</p>` : ''}`;
      } else html += '<p class="muted">對手範圍跟你的牌／公牌全部衝突。</p>';
    }
    RV.eqHTML = html; $('#rvEq').innerHTML = html; this.calc(); return true;
  },
  /* 決策邊界：對手範圍要寬到前幾 % 你跟注才划算（只看攤牌勝率／chip EV） */
  boundary() {
    const f = RV.f, hero = parseCards(f.heroCards), board = eqBoard();
    const P = +f.potBB || 0, B = +f.betBB || 0, C = f.callBB === '' ? B : +f.callBB || 0;
    RV.bd = null;
    if (hero.length !== 2 || !(C > 0)) return;
    const need = C / (P + C);
    const steps = [3, 5, 8, 10, 12, 15, 20, 25, 30, 40, 50, 65, 80, 100];
    const rows = steps.map(x => { const e = equityVsRange(hero, board, topPctRange(x), 8000); return { x, eq: e ? e.eq : null }; }).filter(r => r.eq != null);
    const first = rows.find(r => r.eq >= need);
    RV.bd = { need, rows, threshold: first ? first.x : null, street: f.eqStreet, P, B, C };
  },
  boundaryHTML() {
    const b = RV.bd; if (!b) return '';
    const hc = parseCards(RV.f.heroCards), cls = hc.length === 2 ? handClass(hc[0], hc[1]) : '';
    const sentence = b.threshold == null ? `就算對手用 100% 手牌，${cls} 的攤牌勝率也不到所需的 ${pct(b.need)}：純看攤牌勝率不該跟。`
      : b.threshold <= 3 ? `${cls} 對最緊的前 3% 範圍就有 ${pct(b.need)} 以上勝率：幾乎任何範圍都該跟。`
      : `對手範圍寬於「前 ${b.threshold}%」時，${cls} 跟注才達到所需的 ${pct(b.need)} 勝率；比這更緊就該棄。`;
    return `<div class="card" style="border-color:var(--p4)"><h2>決策邊界 <span class="tag exact">計算</span><span class="tag approx">範圍寬度是假設</span></h2>
      ${b.street !== 'preflop' ? '<div class="notice warn" style="font-size:15px"><b>⚠ 未經牌面與下注線篩選，僅供參考。</b>「前 X%」只按翻牌前牌力排序，大對子會被算進去，但它們未必會在這個牌面走這條下注線。請改用下方「依下注線組範圍」勾出對手真正會這樣打的牌。</div>' : ''}
      <p><b style="font-size:16px">${sentence}</b></p>
      ${(+RV.f.nOpp || 1) > 1 ? `<div class="notice warn small">多人底池（${RV.f.nOpp} 位對手）：這張表只對一位對手計算，實際要同時贏過所有人，真實勝率會更低，門檻會更緊。</div>` : ''}
      <table class="t small"><tr><th>對手範圍</th><th>例</th><th>${cls} 勝率</th><th>夠不夠跟（需 ${pct(b.need)}）</th></tr>
      ${b.rows.map(r => `<tr${r.x === b.threshold ? ' style="background:var(--panel2)"' : ''}><td>前 ${r.x}%</td><td class="faint">${esc(rangeTopLabel(r.x).split(',').slice(0, 6).join(','))}${r.x > 5 ? '…' : ''}</td><td>${pct(r.eq)}</td><td class="${r.eq >= b.need ? 'pos' : 'neg'}">${r.eq >= b.need ? '夠，跟' : '不夠，棄'}</td></tr>`).join('')}</table>
      <p class="small faint">只算攤牌勝率（chip EV）。${/MTT/.test(RV.f.format) ? 'MTT 有 ICM 壓力時，實際需要的勝率會更高，要用 HRC 確認。' : ''}翻牌後用「前 X%」只是粗估，因為對手的範圍已經被前面的行動過濾。每列 8,000 次模擬，誤差約 ±1%。</p></div>`;
  },
  texture() {
    const el = $('#rvTex'); if (!el) return;
    const b = parseCards(RV.f.board);
    const allinPre = RV.hand && RV.hand.streets.length > 1 && RV.hand.streets.slice(1).every(st => !st.actions.length);
    let html = allinPre ? '<div class="notice info">這手翻牌前就全下，之後的公牌只影響結果、不影響決策。重點看「翻牌前／籌碼深度」與決策邊界。</div>' : '';
    html += b.length >= 3 ? textureHTML(b.slice(0, 3), b) : '';
    html += preflopNotes();
    el.innerHTML = html || '<p class="muted small">選公牌後顯示牌面結構。</p>';
  },
  /* 一鍵分析：勝率 → 決策邊界 → 牌面 → 草稿 */
  analyzeAll() {
    const f = RV.f;
    if (parseCards(f.heroCards).length !== 2) return toast('先選 Hero 手牌，或解析一手牌譜');
    $('#rvEq').innerHTML = '<p class="muted">分析中…</p>';
    setTimeout(() => {
      RV.eqHTML = '';
      this.equity(true);
      if (!RV.eqHTML) RV.eqHTML = '<p class="small muted">沒有指定對手範圍：請看下方「決策邊界」表（對手前 X% 的各種假設）。也可以在上方填「前 X%」看單一假設。</p>';
      this.boundary();
      const n = fillDrafts();
      go('review');
      $('#rvEq').innerHTML = RV.eqHTML; this.calc();
      $('#rvBound').innerHTML = this.boundaryHTML();
      toast(n ? `分析完成，⑦ 已填入 ${n} 個草稿欄位` : '分析完成');
      $('#rvBound').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  }
};

/* 勝率用的公牌：依選擇的街截取 */
function eqBoard() { const b = parseCards(RV.f.board), n = { preflop: 0, flop: 3, turn: 4, river: 5 }[RV.f.eqStreet || 'river']; return b.slice(0, Math.min(n, b.length)); }
/* 對手範圍來源：輸入文字 → 已存範圍 → 前 X% */
function villRange() {
  const f = RV.f;
  if (f.villRangeText.trim()) { const m = parseRange(f.villRangeText); if (Object.keys(m).length) return { map: m, label: '輸入範圍 ' + f.villRangeText.trim() }; }
  const isAdj = String(f.villRangeId).startsWith('adj:'), r = S.ranges.find(x => x.id === String(f.villRangeId).replace(/^adj:/, ''));
  if (r) { const m = rangeWeights(isAdj ? { ...r, grid: mergedGrid(r) } : r, f.villComp); if (Object.keys(m).length) return { map: m, label: rangeTitle(r) + (isAdj ? '（含我的修正）' : '') + (isInfer(r) ? '（推論範圍，不是 GTO）' : '') }; }
  const x = +f.villTop; if (x > 0 && x <= 100) return { map: topPctRange(x), label: `前 ${x}% 手牌（假設）` };
  return null;
}
/* 翻牌前／籌碼深度提示（通用原則） */
function preflopNotes() {
  const f = RV.f, eff = +f.effBB || 0, hc = parseCards(f.heroCards);
  if (!eff && hc.length !== 2) return '';
  const cls = hc.length === 2 ? handClass(hc[0], hc[1]) : '';
  const notes = [];
  if (cls) {
    const rank = HAND_RANK.indexOf(cls); let acc = 0; for (let i = 0; i <= rank; i++) acc += comboCount(HAND_RANK[i]);
    notes.push(`${cls} 在 169 種起手牌中排第 ${rank + 1}（含它約前 ${r1(acc / 1326 * 100)}%），對隨機手牌勝率 ${pct(HAND_RANK_EQ[cls])}。`);
  }
  if (eff) {
    if (eff <= 10) notes.push(`有效 ${r1(eff)}BB：推／棄區，幾乎不再開小注；跟全下看對手推牌範圍寬度。`);
    else if (eff <= 20) notes.push(`有效 ${r1(eff)}BB：開池後被全下很常見，開池前就要決定被推回來跟不跟。`);
    else if (eff <= 40) notes.push(`有效 ${r1(eff)}BB：3-bet 全下（reshove）是主要武器之一。`);
    else notes.push(`有效 ${r1(eff)}BB：深籌碼，翻後可操作空間大，位置與可實現勝率更重要。`);
  }
  if (/MTT/.test(f.format)) notes.push('MTT：接近錢圈、決賽桌，或對手籌碼能淘汰你時，ICM 會讓跟注範圍變緊，需要 HRC 確認。');
  return notes.length ? `<h3>翻牌前／籌碼深度</h3><ul class="small">${notes.map(n => `<li>${n}</li>`).join('')}</ul>` : '';
}
/* 把計算結果寫進 ⑦ 的空白欄位（不覆蓋已寫內容） */
function fillDrafts() {
  const f = RV.f, b = RV.bd, hc = parseCards(f.heroCards), cls = hc.length === 2 ? handClass(hc[0], hc[1]) : '';
  let n = 0; const put = (k, v) => { if (v && !String(f[k] || '').trim()) { f[k] = v; n++; } };
  const stName = STREET_ZH[f.eqStreet] || '';
  if (b) {
    put('how', `（計算草稿）${stName}底池 ${r1(b.P)}BB（含對手下注），跟 ${r1(b.C)}BB 需要 ${pct(b.need)} 勝率。` +
      (b.threshold == null ? `${cls} 對任何範圍都不夠，純看攤牌該棄。` : `${cls} 在對手範圍寬於前 ${b.threshold}% 時才夠跟；關鍵是判斷對手在這個位置、這個籌碼量的範圍有沒有這麼寬。`) +
      (b.street !== 'preflop' ? '（翻牌後的「前 X%」未經牌面與下注線篩選，僅供參考；請用「依下注線組範圍」勾出對手會這樣打的牌。）' : '') +
      (RV.eq ? `以「${RV.eq.label}」計算，勝率 ${pct(RV.eq.eq)}，${RV.eq.eq >= b.need ? '夠跟' : '不夠跟'}。` : ''));
    if (b.threshold != null && b.threshold > 3 && b.street === 'preflop') put('redline', `${cls}${f.heroPos ? ' 在 ' + f.heroPos : ''}、有效約 ${f.effBB}BB 面對${stName}要跟 ${r1(b.C)}BB：對手範圍估計寬於前 ${b.threshold}% 才跟`);
  }
  put('missing', [/MTT/.test(f.format) ? '未含 ICM（需 HRC 與獎金結構）' : '', '對手範圍是假設，需要這位對手或玩家池的實際頻率', f.eqStreet !== 'preflop' ? '翻後未跑 solver' : '', '1 手樣本'].filter(Boolean).join('；'));
  if (RV.eq && b) put('summary', `${cls} 對 ${RV.eq.label} 勝率 ${pct(RV.eq.eq)}，需要 ${pct(b.need)}。`);
  return n;
}
/* 複製給 AI：把這手所有資訊整理成一段提問 */
function aiPromptText() {
  const f = RV.f, b = RV.bd;
  const ai = [['claude', 'Claude'], ['gpt', 'GPT'], ['gemini', 'Gemini'], ['other', '其他']].filter(([k]) => f.ai[k].trim());
  const tex = $('#rvTex') ? $('#rvTex').innerText.trim() : '';
  const eqLines = [];
  if (RV.eq) eqLines.push(`- 對 ${RV.eq.label}：Hero 勝率 ${pct(RV.eq.eq)}（±${pct(1.96 * RV.eq.se)}）`);
  if (RV.eqHand) eqLines.push(RV.eqHand.multi ? `- ${STREET_ZH[f.eqStreet] || ''}時對所有攤牌手牌（${RV.eqHand.players} 家）：${RV.eqHand.label}（攤牌後資訊，只看運氣）` : `- ${STREET_ZH[f.eqStreet] || ''}時對實際手牌 ${f.villCards}：${pct(RV.eqHand.eq)}（攤牌後資訊，只看運氣）`);
  return `請用「Poker Strategy Coach 復盤協作協議」幫我復盤這手牌。輸出順序：【牌局重建】→【GTO Baseline】→【ICM／Bounty】（適用才寫）→【Exploit 分析】→【決策評價】→【最佳替代方案】→【一句話總結】。先講結論再講理由。
規則：只用當時已知資訊評價決策，攤牌後的資訊只能看運氣；沒跑 solver 的數字要標「推論」，不要編造精確頻率；決策品質分 Good Play／Marginal／Mistake／Major Mistake／Insufficient Data，結果原因分 Bad Beat／Variance／Strategy Mistake／Execution Mistake／Tilt／無。最後給我一條「下次紅線」（一句話、可執行）。

## 原始牌譜數據
${handFactsText()}
${f.villain ? `對手：${f.villPos} ${f.villain}` : ''}

## 決策點數學（本機計算）
${mathText()}
${eqLines.length ? eqLines.join('\n') : ''}
${b ? `\n## 決策邊界（本機計算，只看攤牌勝率）\n- 跟注需要 ${pct(b.need)} 勝率\n${b.rows.map(r => `- 對手前 ${r.x}%：Hero 勝率 ${pct(r.eq)}${r.eq >= b.need ? '（夠）' : '（不夠）'}`).join('\n')}\n- 門檻：${b.threshold == null ? '任何範圍都不夠' : `對手範圍寬於前 ${b.threshold}% 才夠跟`}\n- 「前 X%」依對隨機手牌勝率排序，是假設不是 GTO 範圍${b.street !== 'preflop' ? '\n- ⚠ 翻牌後：這張表未經牌面與下注線篩選，僅供參考（大對子未必會走這條線）' : ''}${(+f.nOpp || 1) > 1 ? `
- 多人底池（${f.nOpp} 位對手）：這裡只對一位對手計算，實際要同時贏過所有人，真實勝率會更低` : ''}` : ''}
${lineRangeText()}
${tex ? `\n## 牌面／籌碼深度（啟發式，非 solver）\n${tex}` : ''}

## 我當時怎麼想
${f.thought || '（未填）'}
${ai.length ? `\n## 其他 AI／來源已有的看法\n${ai.map(([k, l]) => `- ${l}：${f.ai[k].trim()}`).join('\n')}` : ''}
${f.how || f.redline ? `\n## 我目前的結論草稿\n- 該怎麼做：${f.how || '（未填）'}\n- 紅線：${f.redline || '（未填）'}` : ''}

${f.eqStreet && f.eqStreet !== 'preflop' ? '請特別回答：對手走這條下注線，合理會有哪些牌型（價值、詐唬各有哪些、大約幾組）？我的決策在那個範圍下是否正確？' : '請特別回答：這個位置、這個籌碼深度下，對手合理的範圍大概是前幾 %？我的決策在那個範圍下是否正確？'}`.replace(/\n{3,}/g, '\n\n');
}

/* 與主要對手的有效籌碼（BB）；找不到對手時用全桌最大對手 */
function effVs(h, vill) {
  const hero = h.seats.find(s => s.name === 'Hero'); if (!hero) return 0;
  return vill ? Math.min(hero.stack, vill.stack) / (h.bbVal || 1) : (h.effBB || 0);
}
function investedBefore(h, d) {
  // Hero 在這個決策點之前已投入的籌碼（BB），含前注、盲注、straddle
  return investedBy(h, 'Hero', d);
}

function textureHTML(flop, all) {
  const ranks = flop.map(c => c >> 2).sort((a, b) => b - a), suits = flop.map(c => c & 3);
  const sc = new Set(suits).size, paired = new Set(ranks).size < 3;
  const high = ranks[0];
  const lowR = ranks.map(r => r === 12 ? -1 : r).sort((a, b) => b - a);
  const span = Math.min(ranks[0] - ranks[2], lowR[0] - lowR[2]); // A 可當 1，A-3-4 視為連接
  const tags = [];
  tags.push(sc === 1 ? '單色（三張同花）' : sc === 2 ? '兩色（有同花聽牌）' : '彩虹');
  if (paired) tags.push('公對');
  if (!paired && span <= 4) tags.push('連接（順子聽牌多）'); else if (!paired && span <= 6) tags.push('半連接'); else tags.push('分散');
  tags.push(high >= 10 ? `高牌面（${RCHAR[high]} 高）` : high >= 7 ? '中牌面' : '低牌面');
  const wet = (sc <= 2 ? 1 : 0) + (span <= 4 && !paired ? 1 : 0) + (sc === 1 ? 1 : 0);
  const notes = [];
  if (high >= 10 && wet === 0) notes.push('乾燥高牌面：通常對翻前加注者有利，常見做法是小尺寸、高頻率持續下注。');
  if (wet >= 2) notes.push('濕潤牌面：雙方都有很多聽牌，防守方範圍連接性好；下注者常用較大尺寸、較低頻率，並加強保護。');
  if (paired) notes.push('公對牌面：成牌組合少，雙方大多是空氣或一對；小尺寸持續下注常見，加注範圍偏極化。');
  if (high <= 7 && !paired) notes.push('低牌面：BB 防守範圍（小對子、同花連張）擊中機會較高，開池者的優勢較小。');
  if (sc === 1) notes.push('單色牌面：手上有該花色的 A 或 K 阻擋牌很重要；三張以上同花才成牌的範圍差異大。');
  if (all.length >= 4) { const t = all[3]; notes.push(`轉牌 ${cardStr(t)}：比對它是否完成同花／順子、是否為高張（改變範圍優勢）。`); }
  if (all.length >= 5) notes.push('河牌：區分取值、抓詐唬、詐唬三種目的，再決定尺寸。');
  return `<div style="margin-bottom:8px">${cardsHTML(all)}</div><div>${tags.map(t => `<span class="tag">${t}</span>`).join('')}</div><ul class="small">${notes.map(n => `<li>${n}</li>`).join('')}</ul>`;
}

function streetsHTML(h) {
  const v = handToView(h), pos = Object.fromEntries(h.seats.map(s => [s.name, s.pos]));
  const seats = h.seats.map(s => `<span class="tag">${s.pos} ${s.name === 'Hero' ? '<b>Hero</b>' : esc(s.name.slice(0, 8))} ${r1(s.stack / h.bbVal)}BB</span>`).join('');
  const result = h.showdown.length ? '<h3>攤牌</h3>' + h.showdown.map(s => `<div class="small">${pos[s.name] || ''} ${esc(s.name === 'Hero' ? 'Hero' : s.name.slice(0, 8))} ${cardsHTML(s.cards)}</div>`).join('') : '';
  return `<div class="small muted">${esc(h.id)}｜${h.format}${h.tourney ? ' ' + esc(h.tourney) : ''}｜${h.date} ${h.time}｜${h.seats.length} 人｜盲注 ${h.sb}/${h.bb}${h.ante ? ' ante ' + h.ante : ''}</div>
    <div style="margin:6px 0">${seats}</div>
    <div>Hero：${cardsHTML(h.heroCards)} <b>${h.heroPos}</b>｜有效 ${r1(h.effBB)}BB｜結果 <b class="${h.heroNetBB >= 0 ? 'pos' : 'neg'}">${h.heroNetBB >= 0 ? '+' : ''}${r1(h.heroNetBB)}BB</b></div>
    ${h.warnings.length ? `<div class="notice">${h.warnings.map(esc).join('；')}</div>` : ''}
    ${v.map(st => `<div class="street"><div class="hd">${STREET_ZH[st.name]} ${st.board.length ? cardsHTML(st.board) : ''}<span class="small muted">${st.name === 'preflop' ? '盲注＋前注' : '進街底池'} ${r1(st.potBB)}BB</span></div>
      <ul class="small">${st.actions.filter(a => a.act !== 'fold' || a.who === 'Hero').map(a => `<li class="${a.who === 'Hero' ? 'hero-act' : ''}">${a.pos} ${a.who === 'Hero' ? 'Hero' : ''} ${actText(a, st.name)}</li>`).join('')}
      ${!st.actions.length ? '<li class="faint">雙方已全下，沒有新決策</li>' : ''}${st.actions.some(a => a.act === 'fold' && a.who !== 'Hero') ? `<li class="faint">其他 ${st.actions.filter(a => a.act === 'fold' && a.who !== 'Hero').length} 人棄牌</li>` : ''}</ul></div>`).join('')}
    ${['flop', 'turn', 'river'].filter(n => !v.some(s => s.name === n)).map(n => `<div class="small faint">${STREET_ZH[n]}：手牌已結束，沒有此街決策。</div>`).join('')}
    ${result}
    <h3>你的決策點</h3><ul class="small">${heroDecisionLines(h).map(l => `<li>${esc(l)}</li>`).join('')}</ul>`;
}

/* 決策點 (si, ai) 當下仍在場（尚未棄牌）的對手數 */
function oppInHand(h, si, ai) {
  const folded = new Set();
  h.streets.forEach((st, k) => st.actions.forEach((a, j) => { if (a.act === 'fold' && (k < si || (k === si && j < ai))) folded.add(a.who); }));
  return h.seats.filter(s => s.name !== 'Hero' && !folded.has(s.name)).length;
}
/* 當街開始的 SPR：有效籌碼（Hero 與仍在場對手中最大者取小）÷ 當街開始底池 */
function streetStartSPR(h, si) {
  const st = h.streets[si]; if (!st) return null;
  const bb = h.bbVal || 1, hero = h.seats.find(s => s.name === 'Hero'); if (!hero) return null;
  const d = { si, ai: 0 };
  // 翻牌前以盲注、前注之後為起點
  const heroRem = hero.stack / bb - investedBy(h, 'Hero', si === 0 ? { si: 0, ai: 0 } : d);
  const folded = new Set(); h.streets.slice(0, si).forEach(x => x.actions.forEach(a => { if (a.act === 'fold') folded.add(a.who); }));
  const opp = h.seats.filter(s => s.name !== 'Hero' && !folded.has(s.name)).map(s => s.stack / bb - investedBy(h, s.name, d));
  const eff = Math.min(heroRem, Math.max(0, ...opp)), pot = st.potStart / bb;
  return eff > 0 && pot > 0 ? { eff, pot } : null;
}
/* 賽事名稱與賞金判斷、參與玩家的後手（蓋得住／被蓋住） */
function handContextLines(h) {
  const out = [], bb = h.bbVal || 1, hero = h.seats.find(s => s.name === 'Hero');
  if (h.format === 'MTT') {
    const bounty = /bounty|pko|knockout|mystery|賞金|獵人/i.test(h.tourney || '');
    out.push(`賽事：${h.tourney || '名稱未知'}｜Level ${h.level}｜${bounty ? '名稱含賞金字樣，可能是賞金賽（Bounty／PKO），需確認賞金' : '名稱沒有賞金字樣，判斷為一般賽（非賞金賽）'}`);
  } else if (h.table) out.push(`桌名：${h.table}（Cash）`);
  if (hero) {
    const acted = new Set(h.streets.flatMap(st => st.actions).filter(a => a.who !== 'Hero' && a.act !== 'fold' && a.act !== 'return').map(a => a.who));
    const parts = h.seats.filter(s => acted.has(s.name)).map(s => `${s.pos} ${r1(s.stack / bb)}BB（${s.stack >= hero.stack ? '蓋得住 Hero' : '被 Hero 蓋住'}）`);
    out.push(`Hero 起始後手 ${r1(hero.stack / bb)}BB；參與這手的對手：${parts.length ? parts.join('、') : '無（其他人都直接棄牌）'}`);
    h.seats.filter(s => acted.has(s.name)).forEach(s => out.push(villainReadLine(h, s)));
  }
  return out;
}
/* 對手讀牌：只用「同一張桌（MTT 另需同賽事）、時間早於這手」的已載入牌譜，避免用到之後才知道的資訊。
   GG 匿名碼只在當天同桌有效，所以不跨桌合併。 */
function villainHistory(h, name) {
  const key = x => `${x.date} ${x.time}`, now = key(h), seen = new Set();
  return (S.hands || []).filter(x => x && x.id !== h.id && x.table === h.table && x.format === h.format && (h.format !== 'MTT' || x.tourney === h.tourney)
    && key(x) < now && (x.seats || []).some(s => s.name === name) && !seen.has(x.id) && seen.add(x.id));
}
function villainReadLine(h, s) {
  const hs = villainHistory(h, s.name), n = hs.length, tag = `${s.pos} ${s.name.slice(0, 8)}`;
  if (!n) return `對手讀牌｜${tag}：這手之前沒有同桌紀錄（剛坐下，或該場牌譜未載入）`;
  let vp = 0, pf = 0, tb = 0; const sd = [];
  hs.forEach(x => {
    const pre = (x.streets[0] || { actions: [] }).actions;
    const mine = pre.filter(a => a.who === s.name);
    if (mine.some(a => a.act === 'call' || a.act === 'raise' || a.act === 'bet')) vp++;
    if (mine.some(a => a.act === 'raise')) pf++;
    const ri = pre.findIndex(a => a.who === s.name && a.act === 'raise');
    if (ri > 0 && pre.slice(0, ri).some(a => a.act === 'raise')) tb++;
    const show = (x.showdown || []).find(z => z.name === s.name); if (show) sd.push(show.cards.map(cardStr).join(''));
  });
  const v = vp / n, p = pf / n;
  const type = n < 20 ? '樣本不到 20 手，只當參考' : [v >= 0.4 ? '很鬆' : v <= 0.15 ? '很緊' : '一般鬆緊', vp && pf / vp < 0.35 ? '偏被動' : vp && pf / vp > 0.6 ? '偏積極' : ''].filter(Boolean).join('、');
  return `對手讀牌（這手之前、同桌，依時間）｜${tag}：${n} 手｜入池 ${pct(v)}｜加注 ${pct(p)}｜3-bet ${tb} 次｜攤牌 ${sd.length ? sd.join('、') : '無'}｜${type}`;
}
/* 某玩家在決策點 d 之前已投入的籌碼（BB），含前注與盲注 */
function investedBy(h, who, d) {
  const { live, dead } = postsOf(h); let inv = (live[who] || 0) + (dead[who] || 0);
  h.streets.forEach((st, si) => st.actions.forEach((a, ai) => { if (a.who !== who) return; if (si < d.si || (si === d.si && ai < d.ai)) inv += a.act === 'return' ? -a.amt : a.amt; }));
  return inv / (h.bbVal || 1);
}
/* 只讀決策前的投入。超過第二大投入的是未跟注退回，不是邊池。
   主池在此泛指 Hero 可爭的所有層；前注、盲注與棄牌死錢只計一次。 */
function decisionPots(h, d) {
  const bb = h.bbVal || 1, hero = h.seats.find(s => s.name === 'Hero');
  const invested = h.seats.map(s => investedBy(h, s.name, d));
  const hi = h.seats.findIndex(s => s.name === 'Hero');
  const callBB = Math.min(d.toCallBB, Math.max(0, (hero?.stack || 0) / bb - (invested[hi] || 0)));
  if (!d.toCallBB || (d.nOpp ?? oppInHand(h, d.si, d.ai)) <= 1) {
    const refundBB = Math.max(0, d.toCallBB - callBB), potBB = d.potNowBB - refundBB;
    return { callBB, potBB, mainPotBB: potBB + callBB, sidePotBB: 0, refundBB };
  }
  const cap = (invested[hi] || 0) + callBB;
  if (hi >= 0) invested[hi] += callBB;
  // potNow may include extra dead posts not represented by investedBy; preserve them.
  const dead = Math.max(0, d.potNowBB + callBB - invested.reduce((a, b) => a + b, 0));
  const mainPotBB = dead + invested.reduce((sum, amount) => sum + Math.min(amount, cap), 0);
  const sorted = invested.slice().sort((a, b) => b - a);
  const refundBB = Math.max(0, (sorted[0] || 0) - (sorted[1] || 0));
  const sidePotBB = Math.max(0, d.potNowBB + callBB - refundBB - mainPotBB);
  return { callBB, mainPotBB, sidePotBB, refundBB, potBB: mainPotBB - callBB };
}

/* Hero 每個決策點的底池、賠率；翻牌開始的 SPR —— 寫進原始數據，避免把「盲注＋前注」誤當成跟注時的底池 */
function heroDecisionLines(h) {
  const out = [], bb = h.bbVal || 1, hero = h.seats.find(s => s.name === 'Hero');
  if (!hero) return out;
  decisionPoints(h).forEach(d => {
    if (d.toCallBB > 0) {
      const pots = decisionPots(h, d), callable = pots.callBB, potBefore = pots.potBB;
      out.push(`Hero 決策｜${STREET_ZH[d.street]}：輪到你時可爭底池 ${r1(potBefore)}BB，主池（Hero 可爭，含跟注）${r1(pots.mainPotBB)}BB，邊池（Hero 無份）${r1(pots.sidePotBB)}BB，要跟 ${r1(callable)}BB，跟注需 ${pct(callable / (potBefore + callable))} 勝率${d.nOpp > 1 ? `（多人底池，${d.nOpp} 位對手）` : ''}；實際${ACT_ZH[d.act]}`);
    } else out.push(`Hero 決策｜${STREET_ZH[d.street]}：沒有人下注，底池 ${r1(d.potNowBB)}BB；實際${ACT_ZH[d.act]}${d.amtBB ? ' ' + r1(d.amtBB) + 'BB' : ''}`);
  });
  const flop = h.streets.find(s => s.name === 'flop');
  if (flop) {
    const d = { si: 1, ai: 0 }, heroRem = hero.stack / bb - investedBy(h, 'Hero', d);
    const folded = new Set(h.streets[0].actions.filter(a => a.act === 'fold').map(a => a.who));
    const live = h.seats.filter(s => s.name !== 'Hero' && !folded.has(s.name));
    // 多人底池：以翻牌第一個下注者對 Hero 的有效籌碼計算；沒人下注才用最深的對手
    const firstBet = flop.actions.find(a => a.who !== 'Hero' && (a.act === 'bet' || a.act === 'raise')) || flop.actions.find(a => a.who !== 'Hero' && a.act === 'call');
    const vs = (firstBet && live.find(s => s.name === firstBet.who)) || null;
    const opp = (vs ? [vs] : live).map(s => s.stack / bb - investedBy(h, s.name, d));
    const eff = Math.min(heroRem, Math.max(0, ...opp)), pot = flop.potStart / bb;
    if (eff > 0 && pot > 0) out.push(`翻牌開始 SPR：有效籌碼 ${r1(eff)}BB ÷ 翻牌底池 ${r1(pot)}BB ≈ ${r1(eff / pot)}${vs && live.length > 1 ? `（對翻牌${vs === live.find(x => x.name === (flop.actions.find(a => a.who !== 'Hero' && (a.act === 'bet' || a.act === 'raise')) || {}).who) ? '下注者' : '跟注者'} ${vs.pos}）` : ''}`);
  }
  return out;
}
function handFactsText() {
  const f = RV.f, h = RV.hand;
  const lines = [`情境：${f.date}｜${f.handId || 'Hand ID 待確認'}｜${f.format}｜${f.venue}｜Hero ${f.heroPos || '待確認'} ${f.heroCards}｜盲注 ${f.blinds || '待確認'}｜有效 ${f.effBB || '待確認'}BB`];
  if (h) lines.push(...handContextLines(h));
  if (h) {
    handToView(h).forEach(st => {
      lines.push(`${STREET_ZH[st.name]}${st.board.length ? ' [' + st.board.map(cardStr).join(' ') + ']' : ''}（${st.name === 'preflop' ? '盲注＋前注' : '進街底池'} ${r1(st.potBB)}BB）：` +
        (st.actions.filter(a => a.act !== 'fold' || a.who === 'Hero').map(a => `${a.pos}${a.who === 'Hero' ? '(Hero)' : ''} ${actText(a, st.name)}`).join('，') || '雙方已全下，沒有新決策'));
    });
    ['flop', 'turn', 'river'].filter(n => !h.streets.some(s => s.name === n)).forEach(n => lines.push(`${STREET_ZH[n]}：手牌已結束，沒有此街決策。`));
    heroDecisionLines(h).forEach(l => lines.push(l));
    if (h.showdown.length) lines.push('攤牌：' + h.showdown.map(s => `${s.name === 'Hero' ? 'Hero' : s.name.slice(0, 8)} [${s.cards.map(cardStr).join(' ')}]`).join('；'));
    if (f.villCards && !h.showdown.some(s => s.name !== 'Hero')) lines.push(`對手手牌：${f.villCards}`);
    if (RV.eqHand) lines.push(RV.eqHand.multi ? `${STREET_ZH[f.eqStreet] || ''}時勝率（對所有攤牌手牌，${RV.eqHand.players} 家）：${RV.eqHand.label}${RV.eqHand.exact ? '（窮舉）' : '（模擬）'}，攤牌後資訊，不用來評價決策` : `${STREET_ZH[f.eqStreet] || ''}時勝率（對實際手牌）：Hero ${pct(RV.eqHand.eq)}${RV.eqHand.exact ? '（窮舉）' : '（模擬）'}，攤牌後資訊，不用來評價決策`);
    lines.push(`結果：Hero ${h.heroNetBB >= 0 ? '+' : ''}${r1(h.heroNetBB)}BB`);
  } else { if (f.line) lines.push(`行動線：${f.line}`); if (f.villCards) lines.push(`對手手牌：${f.villCards}`); if (RV.eqHand) lines.push(`當下勝率（對實際手牌）：Hero ${pct(RV.eqHand.eq)}，攤牌後資訊，不用來評價決策`); }
  return lines.join('\n');
}

function mathText() {
  const f = RV.f, P = +f.potBB || 0, B = +f.betBB || 0, C = f.callBB === '' ? B : +f.callBB || 0;
  const out = [];
  if (C > 0 && P > 0) {
    out.push(`- 決策點：可爭底池 ${r1(P)}BB（含對手下注、不含本次跟注），跟注 ${r1(C)}BB`, `- 主池（Hero 可爭，含跟注）${r1(P + C)}BB；邊池（Hero 無份）${r1(+f.sidePotBB || 0)}BB`, `- 跟注所需勝率 ${pct(C / (P + C))}（精確）`);
    if (B > 0 && P > B) {
      const warn = [(+f.nOpp || 1) > 1 ? `多人底池（${f.nOpp} 位對手），此數字不適用` : '', f.facingRaise ? '面對加注，此數字僅供參考' : ''].filter(Boolean).join('；');
      out.push(`- 對手這次投入 ${r1(B)}BB（下注前底池 ${r1(P - B)}BB）；MDF ${pct((P - B) / P)}；對手純詐唬需要的棄牌率 ${pct(B / P)}${warn ? '：' + warn : '（單挑，精確）'}`);
    }
  }
  if (+f.sprStack > 0 && +f.sprPot > 0) out.push(`- ${STREET_ZH[f.eqStreet] || '本街'}開始 SPR ≈ ${r1(+f.sprStack / +f.sprPot)}（當街開始：有效 ${f.sprStack}BB ÷ 底池 ${f.sprPot}BB）`);
  else if (+f.stackBB && P > 0) out.push(`- SPR（手動估算）≈ ${r1(+f.stackBB / P)}（剩餘 ${r1(+f.stackBB)}BB ÷ 底池 ${r1(P)}BB）`);
  if (+f.stackBB > C && C > 0) out.push(`- 跟注後 SPR ≈ ${r1((+f.stackBB - C) / (P + C))}（跟注後：剩 ${r1(+f.stackBB - C)}BB ÷ 底池 ${r1(P + C)}BB）`);
  if (RV.eq) out.push(`- 攤牌勝率 ${pct(RV.eq.eq)}（±${pct(1.96 * RV.eq.se)}，蒙地卡羅 ${RV.eq.n} 次）vs 對手範圍：${villRange()?.label || ''}。只算攤牌，不含後續街與可實現勝率。`);
  return out.length ? out.join('\n') : '- （未計算）';
}

function reviewMarkdown() {
  const f = RV.f, h = RV.hand, d = today();
  const fm = { result: h ? r1(h.heroNetBB) : '待確認' };
  const ai = [['claude', 'Claude'], ['gpt', 'GPT'], ['gemini', 'Gemini'], ['other', '其他']].filter(([k]) => f.ai[k].trim());
  return `---
title: ${f.date} 手牌 ${f.title || '未命名'}
type: source
card: hand
status: active
created: ${d}
updated: ${d}
tags: [撲克, poker/手牌, poker/${/MTT/.test(f.format) ? 'MTT' : 'CASH'}]
sources: [${h?.sourceFile && h.sourceFile !== '貼上' ? JSON.stringify(h.sourceFile) : ''}]
date: ${f.date}
venue: "${f.venue}"
format: ${f.format}
hand_id: ${f.handId || '待確認'}
blinds: ${f.blinds || '待確認'}
position: ${f.heroPos || '待確認'}
eff_bb: ${f.effBB || '待確認'}
hero: "${f.heroCards}"
spot: "${f.spot}"
villain: "${f.villPos} ${f.villain}"
villain_cards: "${f.villCards}"
result_bb: ${fm.result}
quality: "${f.quality}"
cause: "${f.cause}"
rule: ""
verified: 未跑solver
---

# ${f.date} ${f.title || '未命名手牌'}

${f.summary ? `> ${f.summary}\n` : ''}
## 一、原始事實（只抄來源）

${handFactsText().split('\n').map(l => '- ' + l).join('\n')}

## 二、我當時怎麼想

${f.thought || '（未填）'}

## 三、數學與各家 AI 看法

**數學（浩 Poker 研究室計算）**

${mathText()}

${ai.length ? ai.map(([k, l]) => `- **${l}（${d}）**：${f.ai[k].trim()}`).join('\n') : '- （尚無 AI 觀點）'}

## 四、結論與決策邊界

| 欄位 | 結論 |
|---|---|
| 決策品質 | ${f.quality || '待判斷'} |
| 結果原因 | ${f.cause || '待判斷'} |

- 該怎麼做：${f.how || '（未填）'}
- 紅線：${f.redline || '（未填）'}
- 缺什麼資料才能確定：${f.missing || '（未填）'}

## 相關頁面

- [[wiki/撲克/逐街復盤固定格式]]
- [[wiki/撲克/復盤前的資訊清單]]
`;
}

function ruleMarkdown() {
  const f = RV.f, d = today();
  return `---
title: ${f.redline.trim()}
type: concept
card: rule
status: seed
created: ${d}
updated: ${d}
tags: [撲克, poker/紅線]
sources: []
format: ${/MTT/.test(f.format) ? 'MTT' : 'CASH'}
spot: "${f.spot}"
eff_bb: "${f.effBB}"
evidence_count: 1
confidence: 低
verified: 未跑solver
---

# ${f.redline.trim()}

- **情境**：${f.format} ${f.heroPos} ${f.spot}，有效 ${f.effBB}BB，${f.heroCards} ${f.board ? '｜公牌 ' + f.board : ''}
- **做法**：${f.how || '（未填）'}
- **紅線**：${f.redline.trim()}
- **證據**：${f.date} ${f.handId || ''} ${f.title}（1 手樣本，暫定）
- **還缺什麼**：${f.missing || '（未填）'}

## 相關頁面

- [[wiki/撲克/卡片模板]]
`;
}

const fileSafe = s => s.replace(/[\\/:*?"<>|\n]/g, '-');
function inp(k, label, type = 'text') { return `<label class="f">${label}<input id="f_${k}" type="${type}" ${type === 'number' ? 'step="any" style="width:110px"' : ''} value="${esc(RV.f[k])}"></label>`; }
function selF(k, label, opts) { return `<label class="f">${label}<select id="f_${k}">${opts.map(o => `<option ${String(o) === String(RV.f[k]) ? 'selected' : ''} value="${esc(o)}">${esc(o || '（未選）')}</option>`).join('')}</select></label>`; }

/* ---------- 點選選牌盤：點欄位打開，點牌加入／取消，用過的牌變灰 ---------- */
function pickField(k, label, max) {
  return `<div class="f pick-wrap" data-pk="${k}" data-max="${max}" style="min-width:${max === 2 ? 150 : 250}px">${label}
    <input type="hidden" id="f_${k}" value="${esc(RV.f[k])}">
    <div class="cardfield" tabindex="0">${pickChips(k)}</div><div class="picker hidden"></div></div>`;
}
function pickChips(k) {
  const cs = parseCards(RV.f[k]);
  if (!cs.length) return '<span class="faint">點這裡選牌</span>';
  return cs.map((c, i) => (k === 'board' && (i === 3 || i === 4) ? '<span class="faint">｜</span>' : '') + cardHTML(c)).join('');
}
function pickerHTML(k, max) {
  const mine = parseCards(RV.f[k]);
  const other = new Set(['heroCards', 'board', 'villCards'].filter(x => x !== k).flatMap(x => parseCards(RV.f[x])));
  const rows = [3, 2, 1, 0].map(s => `<div class="pk-row">${[...RANKS].map(rc => {
    const c = RCHAR.indexOf(rc) * 4 + s, on = mine.includes(c), dis = other.has(c) || (!on && mine.length >= max);
    return `<button type="button" class="pc ${SUITS[s]} pk ${on ? 'on' : ''}" data-c="${c}" ${other.has(c) ? 'disabled' : ''} ${dis && !other.has(c) ? 'data-full="1"' : ''}>${rc}${SUIT_SYM[SUITS[s]]}</button>`; }).join('')}</div>`).join('');
  return `<div class="row small" style="justify-content:space-between;margin-bottom:6px"><span>已選 ${mine.length}/${max}${k === 'board' ? '｜下一張：' + (mine.length < 3 ? '翻牌' : mine.length === 3 ? '轉牌' : mine.length === 4 ? '河牌' : '已滿') : ''}</span>
    <span><button type="button" class="btn sm" data-pkact="undo">退一張</button> <button type="button" class="btn sm" data-pkact="clear">清空</button> <button type="button" class="btn sm pri" data-pkact="close">完成</button></span></div>${rows}`;
}
function bindPickers(onChange) {
  $$('.pick-wrap').forEach(w => {
    const k = w.dataset.pk, max = +w.dataset.max, pk = $('.picker', w), field = $('.cardfield', w);
    const set = cs => { RV.f[k] = cs.map(cardStr).join(k === 'board' ? ' ' : ''); $('#f_' + k).value = RV.f[k]; field.innerHTML = pickChips(k); pk.innerHTML = pickerHTML(k, max); onChange(); };
    const open = () => { $$('.picker').forEach(p => p !== pk && p.classList.add('hidden')); pk.innerHTML = pickerHTML(k, max); pk.classList.remove('hidden');
      pk.style.left = '0px'; const r = pk.getBoundingClientRect(); if (r.right > innerWidth - 8) pk.style.left = Math.max(-r.left + 8, innerWidth - 8 - r.right) + 'px'; };
    field.onclick = open; field.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } };
    pk.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const cs = parseCards(RV.f[k]);
      if (b.dataset.pkact === 'close') return pk.classList.add('hidden');
      if (b.dataset.pkact === 'clear') return set([]);
      if (b.dataset.pkact === 'undo') return set(cs.slice(0, -1));
      const c = +b.dataset.c; if (b.disabled) return;
      if (cs.includes(c)) return set(cs.filter(x => x !== c));
      if (cs.length >= max) return toast(`最多 ${max} 張，先取消一張`);
      const next = [...cs, c]; set(next);
      if (next.length === max) pk.classList.add('hidden');
    };
  });
  document.onmousedown = e => { if (!e.target.closest('.pick-wrap')) $$('.picker').forEach(p => p.classList.add('hidden')); };
}

/* 行動文字：加注寫「加注到」，翻前不顯示佔底池比例 */
function actText(a, street) {
  const amt = a.act === 'raise' ? `加注到 ${r1(a.toBB)}BB` : ACT_ZH[a.act] + (a.amt ? ' ' + r1(a.amtBB) + 'BB' : '');
  const p = a.pctPot && street !== 'preflop' ? `（${pct(a.pctPot, 0)} 底池）` : '';
  return amt + p + (a.allin ? '，全下' : '');
}
