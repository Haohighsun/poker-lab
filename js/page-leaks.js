/* 抓漏洞：你一直重複犯哪些錯。這頁只看「跨很多手的同一個毛病」；單獨一手怎麼打，點進去接到復盤工作台。
   資料由 Claude 從牌譜整理（js/n8.js 讀進來）。次數是 Claude 的判斷，不是 solver。 */
'use strict';
const LK_CLS = { ok: 'exact', mid: 'approx', bad: 'none' }, LK_V = { 打錯: 'none', 可討論: 'approx', 打得對: 'exact' };
const lkBB = v => `<b class="${v >= 0 ? 'pos' : 'neg'}">${v > 0 ? '+' : ''}${r1(v)}BB</b>`;
const lkRed = s => { const repo = n8Cfg().repo; return s.red.length ? s.red.map(r => repo ? `<a href="https://github.com/${esc(repo)}/blob/main/${encodeURI('wiki/撲克/紅線/' + r + '.md')}" target="_blank" rel="noopener">${esc(r)}</a>` : esc(r)).join('、') : '還沒有'; };

PAGES.leaks = {
  render(m, arg) {
    this.arg = arg;
    const a = S.settings.n8atlas; n8AtlasMap();
    if (!a) {
      m.innerHTML = `<h1>抓漏洞</h1><p class="sub">看你一直重複犯哪些錯，照次數排。</p>
        <div class="notice info">${n8On() ? '還沒有讀到整理好的資料，讀到就會出現在這裡。' : '先到「牌譜庫」接上鑰匙，資料就會自動出現在這裡。'}</div>
        <div class="row"><button class="btn pri" onclick="go('hands')">到牌譜庫</button> <span class="small muted" id="n8Msg">${esc(N8.msg)}</span></div>`;
      n8Check(); return;
    }
    const s = arg?.n && a.scenes.find(x => x.n === arg.n);
    m.innerHTML = s ? this.one(s, a) : this.list(a);
    $$('[data-leak]', m).forEach(b => b.onclick = () => go('leaks', { n: +b.dataset.leak }));
    $$('[data-hand]', m).forEach(b => b.onclick = () => n8FindHand(b.dataset.hand) ? go('review', { handKey: b.dataset.hand }) : toast('這手的原始牌譜還沒讀到'));
    n8Check();
  },
  list(a) {
    const by = [...a.scenes].sort((x, y) => y.c.bad - x.c.bad || y.c.maybe - x.c.maybe), leaks = by.filter(s => s.c.bad), rest = by.filter(s => !s.c.bad);
    const bad = leaks.reduce((t, s) => t + s.c.bad, 0), max = leaks[0]?.c.bad || 1, last = a.scenes.map(s => s.c.last).sort().pop();
    return `<h1>抓漏洞</h1>
      <p class="sub">看你一直重複犯哪些錯，照次數排。想看單獨一手怎麼打，點進去會接到「復盤工作台」。</p>
      <div class="grid g4">${[['重複犯的錯', `${bad} 次`, `分成 ${leaks.length} 種`], ['最常犯', leaks[0] ? `${leaks[0].c.bad} 次` : '—', leaks[0] ? esc(leaks[0].leak) : ''], ['挑出來看過', `${n8AtlasMap().size} 手`, `最近一手 ${esc(last)}`]]
        .map(([k, v, t]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="small muted">${t}</div></div>`).join('')}</div>
      <div class="card"><h2>錯誤排行</h2>${leaks.map((s, i) => `<button class="lk-row" data-leak="${s.n}"><span class="lk-no">${i + 1}</span>
        <span><b>${esc(s.leak)}</b><span class="lk-bar"><i style="width:${s.c.bad / max * 100}%"></i></span>
        <span class="small muted">同樣的錯 <b class="neg">${s.c.bad} 次</b>｜類似情況 ${s.c.n} 手，輸 ${s.c.lose} 手｜最近 ${esc(s.c.last)}</span></span></button>`).join('') || '<p class="muted">目前沒有重複犯的錯。</p>'}
        <p class="small faint">對錯是 Claude 看牌譜的判斷，沒跑 solver。這些手是挑出來的，常常是輸大錢的，不代表你平常的成績。</p></div>
      ${rest.length ? `<details class="card"><summary>目前沒重複犯錯的 ${rest.length} 種情況</summary>${rest.map(s => `<button class="lk-row" data-leak="${s.n}"><span class="lk-no">✓</span><span><b>${esc(s.title)}</b><span class="small muted">${s.c.n} 手${s.c.maybe ? `，可討論 ${s.c.maybe} 手` : ''}</span></span></button>`).join('')}</details>` : ''}`;
  },
  one(s, a) {
    const rank = { 打錯: 0, 可討論: 1, 打得對: 2 }, rep = s.hands.find(x => x.id === s.rep), rest = s.hands.filter(x => x !== rep).sort((x, y) => rank[x.v] - rank[y.v]);
    const row = x => { const h = a.hands[x.id], b = h.streets[h.streets.length - 1].board;
      return `<button class="lk-hand" data-hand="${esc(x.id)}"><span class="hm-top"><span class="hm-cards">${cardsHTML(parseCards(h.hero))}</span><b>${esc(h.me)}</b><span class="hm-res">${lkBB(+h.net)}</span></span>
        ${b ? `<span class="hm-board">${cardsHTML(parseCards(b))}</span>` : ''}
        <span><span class="tag ${LK_V[x.v] || ''}">${esc(x.v)}</span>${x.at ? `<span class="small muted">問題在${esc(x.at)}</span>` : ''}</span>${x.diff ? `<span class="small">${esc(x.diff)}</span>` : ''}</button>`; };
    return `<button class="btn sm" onclick="go('leaks')">← 回錯誤排行</button>
      <h1 style="margin-top:12px">${esc(s.leak)}</h1><p class="sub">${esc(s.what)}</p>
      <div class="grid g4">${[['同樣的錯', `${s.c.bad} 次`, s.c.maybe ? `另有 ${s.c.maybe} 手可討論` : ''], ['類似情況', `${s.c.n} 手`, `贏 ${s.c.win}、輸 ${s.c.lose}${s.c.tie ? `、平分 ${s.c.tie}` : ''}`], ['合計', [s.c.cash, s.c.mtt].filter(v => v != null).map(lkBB).join('／'), [s.c.cash != null && '現金局', s.c.mtt != null && '比賽'].filter(Boolean).join('／')], ['最近一次', esc(s.c.last.slice(5)), '']]
        .map(([k, v, t]) => `<div class="stat"><div class="k">${k}</div><div class="v">${v}</div><div class="small muted">${t}</div></div>`).join('')}</div>
      <div class="card"><h2>下次怎麼做</h2><p><b>${esc(s.next)}</b></p><p class="small">對應紅線：${lkRed(s)}</p></div>
      <div class="card"><h2>代表手</h2>${rep ? row(rep) : ''}${rest.length ? `<h3>同一類的其他 ${rest.length} 手</h3><div class="lk-hands">${rest.map(row).join('')}</div>` : ''}
        <p class="small faint">點一手，用復盤工作台打開。</p></div>`;
  }
};

/* 牌譜庫列表上的小標籤：這手屬於哪個漏洞 */
function leakTag(key) {
  const g = n8AtlasMap().get(key); if (!g) return '';
  return `<span class="tag ${LK_V[g.x.v] || ''}" title="${esc(g.s.leak)}">Claude：${esc(g.x.v)}</span>`;
}

/* 復盤工作台裡的「Claude 怎麼看這手」 */
function leakPanel(key) {
  const g = n8AtlasMap().get(key), d = g && S.settings.n8atlas.deep[key]; if (!d) return '';
  const street = p => `<details class="lk-st" ${p.gc === 'ok' ? '' : 'open'}><summary><b>${esc(p.t)}</b> <span class="tag ${LK_CLS[p.gc] || ''}">${esc(p.g)}</span></summary>
    <p>${esc(p.say)}</p>
    <div class="grid g4">${(p.st || []).map(([k, v, n, t]) => `<div class="stat"><div class="k">${esc(k)} <span class="tag ${t === '精確' ? 'exact' : 'approx'}">${esc(t)}</span></div><div class="v" style="font-size:18px">${esc(v)}</div><div class="small muted">${esc(n)}</div></div>`).join('')}</div>
    ${p.tb ? `<h3>${esc(p.tb.c)}</h3><div class="scroll"><table class="t"><tr>${p.tb.h.map(x => `<th>${esc(x)}</th>`).join('')}</tr>${p.tb.r.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table></div>` : ''}
    ${p.rows ? `<h3>他可能有什麼牌</h3><div class="scroll"><table class="t"><tr><th>他有</th><th>幾組</th><th>估計占比</th><th>你的勝率</th></tr>${p.rows.map(([n, c, q, e]) => `<tr><td>${esc(n)}</td><td>${c}</td><td>${q}%</td><td>${e}%</td></tr>`).join('')}</table></div>` : ''}
    ${p.rng ? `<p>${esc(p.rng)}</p>` : ''}${p.edge ? `<p><b>${esc(p.edge)}</b></p>` : ''}</details>`;
  return `<div class="card" id="leakPanel"><div class="row"><h2 style="margin:0">Claude 怎麼看這手</h2><span class="tag ${LK_V[g.x.v] || ''}">${esc(g.x.v)}</span></div>
    <p class="small">屬於：<a href="#" data-leak="${g.s.n}">${esc(g.s.leak)}</a>（同樣的錯 ${g.s.c.bad} 次）</p>
    <p><b>比較好的打法：</b>${esc(d.best)}</p>${d.parts.map(street).join('')}
    <p style="margin-top:12px"><b>${esc(d.hd)}：</b>${esc(d.why)}</p>${d.luck ? `<p class="small muted">${esc(d.luck)}</p>` : ''}<p><b>這個對手：</b>${esc(d.read)}</p>
    ${g.x.old ? `<p><b>以前復盤怎麼看：</b>${esc(g.x.old)}</p>` : ''}${g.x.gap ? `<p class="small muted">${esc(g.x.gap)}</p>` : ''}${g.x.mine ? `<p><b>你自己的話：</b>${esc(g.x.mine)}</p>` : ''}
    <details class="small muted"><summary>範圍怎麼設、怎麼算的</summary><p style="white-space:pre-line">${esc(d.how)}</p></details></div>`;
}
function leakBind(el) { $$('#leakPanel [data-leak]', el).forEach(a => a.onclick = e => { e.preventDefault(); go('leaks', { n: +a.dataset.leak }); }); }
