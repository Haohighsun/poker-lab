/* GG / Natural8 文字牌譜解析（Cash: "Poker Hand #HD…"、MTT: "Poker Hand #TM…"）
   只讀取文字，不修改原檔。金額一律換算成 BB。 */
'use strict';
const num = s => parseFloat(String(s).replace(/[$,]/g, ''));

function splitHands(text) {
  return String(text).replace(/\r/g, '').split(/(?=^Poker Hand #)/m).map(s => s.trim()).filter(s => s.startsWith('Poker Hand #'));
}

function posLabels(n) {
  if (n === 2) return ['BTN', 'BB'];
  return ['BTN', 'SB', 'BB', ...tailLabels(n - 3)];
}
/* 盲注後到 CO 的名稱：6 人 UTG/HJ/CO；9 人 UTG/UTG+1/UTG+2/LJ/HJ/CO */
function tailLabels(k) {
  const all = ['UTG', 'UTG+1', 'UTG+2', 'LJ', 'HJ', 'CO'];
  const lab = all.slice(all.length - k);
  if (lab.length >= 3) lab[0] = 'UTG'; // 4–5 人桌保留 HJ/CO 命名
  if (lab.length === 5) lab[1] = 'UTG+1';
  return lab;
}

function parseHand(raw, sourceFile = '') {
  const L = raw.split('\n');
  const h = { id: '', raw, sourceFile, format: 'CASH', date: '', time: '', tourney: '', level: '', sb: 0, bb: 0, ante: 0,
    table: '', maxSeats: 0, button: 0, seats: [], hero: null, heroCards: [], board: [], streets: [], showdown: [], collected: {},
    totalPot: 0, rake: 0, warnings: [] };
  const m0 = L[0].match(/^Poker Hand #(\S+?):\s*(.*?)\s*-\s*(\d{4}\/\d{2}\/\d{2})\s+(\d{2}:\d{2}:\d{2})/);
  if (!m0) { h.warnings.push('無法辨識首行'); return h; }
  h.id = m0[1]; h.date = m0[3].replace(/\//g, '-'); h.time = m0[4];
  const head = m0[2];
  if (/^TM|Tournament/.test(h.id + head)) {
    h.format = 'MTT';
    const t = head.match(/Tournament #(\d+),\s*(.*?)\s+Hold'em/); if (t) h.tourney = t[2];
    const lv = head.match(/Level(\d+)\(([\d,.]+)\/([\d,.]+)(?:\(([\d,.]+)\))?\)/);
    if (lv) { h.level = lv[1]; h.sb = num(lv[2]); h.bb = num(lv[3]); }
  } else {
    const bl = head.match(/\(\$?([\d.]+)\/\$?([\d.]+)/); if (bl) { h.sb = num(bl[1]); h.bb = num(bl[2]); }
  }
  const tb = (L[1] || '').match(/Table '([^']*)'\s+(\d+)-max\s+Seat #(\d+) is the button/);
  if (tb) { h.table = tb[1]; h.maxSeats = +tb[2]; h.button = +tb[3]; }

  const byName = {};
  let street = 'preflop', i = 2;
  const pot = { total: 0 };          // 目前底池（含前注、盲注）
  const streetCommit = {};           // 本街每人已投入
  const invested = {};               // 全手每人投入
  let cur = { name: 'preflop', board: [], potStart: 0, actions: [] };
  const add = (who, amt) => { invested[who] = (invested[who] || 0) + amt; pot.total += amt; };

  for (; i < L.length; i++) {
    const line = L[i].trim(); if (!line) continue;
    let m;
    if ((m = line.match(/^Seat (\d+): (.+?) \(([$\d,.]+) in chips/)) && street === 'preflop' && !h.streets.length && !cur.actions.length) {
      const s = { seat: +m[1], name: m[2], stack: num(m[3]), pos: '', cards: [] };
      h.seats.push(s); byName[s.name] = s; continue;
    }
    if ((m = line.match(/^(.+?): posts (?:the )?ante \$?([\d,.]+)/))) { add(m[1], num(m[2])); h.ante = Math.max(h.ante, num(m[2])); continue; }
    if ((m = line.match(/^(.+?): posts small blind \$?([\d,.]+)/))) { add(m[1], num(m[2])); streetCommit[m[1]] = num(m[2]); if (byName[m[1]]) byName[m[1]].pos = 'SB'; continue; }
    if ((m = line.match(/^(.+?): posts big blind \$?([\d,.]+)/))) { add(m[1], num(m[2])); streetCommit[m[1]] = num(m[2]); if (byName[m[1]]) byName[m[1]].pos = 'BB'; continue; }
    if ((m = line.match(/^(.+?): (?:posts )?straddle \$?([\d,.]+)/))) { // GG：straddle 金額為「加到」
      const to = num(m[2]), a = to - (streetCommit[m[1]] || 0); add(m[1], a); streetCommit[m[1]] = to; h.straddle = true; continue; }
    if ((m = line.match(/^(.+?): posts (?:a )?(?:dead blind|missed blind)?\s*\$?([\d,.]+)/))) { add(m[1], num(m[2])); continue; } // 補盲為死錢，不計入當街已投入
    if (line === '*** HOLE CARDS ***') { cur.potStart = pot.total; continue; }
    if ((m = line.match(/^Dealt to (.+?) \[(.+?)\]/))) {
      const cs = parseCards(m[2]); if (byName[m[1]]) byName[m[1]].cards = cs;
      if (m[1] === 'Hero') { h.hero = 'Hero'; h.heroCards = cs; }
      continue;
    }
    if ((m = line.match(/^\*\*\* (?:(FIRST|SECOND|THIRD) )?(FLOP|TURN|RIVER) \*\*\*\s*(.*)$/))) {
      if (m[1]) { // 多次發牌：只解析第一條公牌
        if (!h.multiRun) h.warnings.push('多次發牌（run it twice/three times），只解析第一條公牌');
        h.multiRun = true; if (m[1] !== 'FIRST') { street = 'done'; continue; }
      }
      h.streets.push(cur);
      street = m[2].toLowerCase();
      for (const k in streetCommit) delete streetCommit[k];
      const cs = parseCards(m[3]); h.board = cs;
      cur = { name: street, board: cs.slice(), potStart: pot.total, actions: [] };
      continue;
    }
    if (/^\*\*\* (.*SHOWDOWN|SUMMARY) \*\*\*/.test(line)) { if (street !== 'done' && street !== 'summary') { h.streets.push(cur); street = 'summary'; } if (/SUMMARY/.test(line)) street = 'summary'; continue; }
    if (street === 'summary' || street === 'done') {
      if ((m = line.match(/^Total pot \$?([\d,.]+)(?: \| Rake \$?([\d,.]+))?/))) { h.totalPot = num(m[1]); h.rake = num(m[2] || 0); }
      if ((m = line.match(/^Board \[(.+)\]/))) h.board = parseCards(m[1]);
      if ((m = line.match(/^(.+?) collected \$?([\d,.]+) from/))) h.collected[m[1]] = (h.collected[m[1]] || 0) + num(m[2]);
      if ((m = line.match(/^(.+?): shows \[(.+?)\]/))) h.showdown.push({ name: m[1], cards: parseCards(m[2]) });
      continue;
    }
    if ((m = line.match(/^Uncalled bet \(\$?([\d,.]+)\) returned to (.+)$/))) { const a = num(m[1]); invested[m[2]] -= a; pot.total -= a; cur.actions.push({ who: m[2], act: 'return', amt: a }); continue; }
    if ((m = line.match(/^(.+?) collected \$?([\d,.]+) from/))) { h.collected[m[1]] = (h.collected[m[1]] || 0) + num(m[2]); continue; }
    if ((m = line.match(/^(.+?): shows \[(.+?)\]/))) { h.showdown.push({ name: m[1], cards: parseCards(m[2]) }); if (byName[m[1]]) byName[m[1]].cards = parseCards(m[2]); continue; }
    if ((m = line.match(/^(.+?): (folds|checks|calls|bets|raises)\s*(.*)$/))) {
      const who = m[1], act = m[2], rest = m[3]; const allin = /all-in/.test(rest);
      const potBefore = pot.total; let amt = 0, to = 0;
      if (act === 'calls' || act === 'bets') { amt = num(rest.match(/\$?([\d,.]+)/)[1]); to = (streetCommit[who] || 0) + amt; }
      if (act === 'raises') { const r = rest.match(/\$?([\d,.]+) to \$?([\d,.]+)/); to = num(r[2]); amt = to - (streetCommit[who] || 0); }
      if (amt) { add(who, amt); streetCommit[who] = to; }
      cur.actions.push({ who, act: act.replace(/s$/, ''), amt, to, allin, potBefore });
      continue;
    }
  }
  if (street !== 'summary' && street !== 'done') h.streets.push(cur);

  /* 位置：依按鈕順時針；SB/BB 以實際下盲為準 */
  const seats = h.seats.slice().sort((a, b) => a.seat - b.seat);
  const bi = seats.findIndex(s => s.seat >= h.button);
  const order = bi < 0 ? seats : [...seats.slice(bi), ...seats.slice(0, bi)];
  const labels = posLabels(order.length);
  const sbP = order.find(s => s.pos === 'SB'), bbP = order.find(s => s.pos === 'BB');
  if (bbP && order.length > 2) {
    order.forEach(s => s.pos = '');
    const btn = order[0]; btn.pos = 'BTN';
    if (sbP) sbP.pos = 'SB'; bbP.pos = 'BB';
    const startIdx = order.indexOf(bbP);
    const rest = []; for (let k = 1; k < order.length; k++) { const s = order[(startIdx + k) % order.length]; if (!s.pos) rest.push(s); }
    const lab = tailLabels(rest.length);
    rest.forEach((s, k) => s.pos = lab[k] || 'MP');
  } else order.forEach((s, k) => s.pos = s.pos || labels[k]);

  h.bbVal = h.bb || 1;
  h.invested = invested;
  const heroSeat = byName['Hero'];
  if (heroSeat) {
    h.heroPos = heroSeat.pos; h.heroStackBB = heroSeat.stack / h.bbVal;
    const others = h.seats.filter(s => s.name !== 'Hero').map(s => s.stack);
    h.effBB = Math.min(heroSeat.stack, Math.max(0, ...others)) / h.bbVal;
    h.heroNet = ((h.collected['Hero'] || 0) - (invested['Hero'] || 0));
    h.heroNetBB = h.heroNet / h.bbVal;
    h.heroClass = h.heroCards.length === 2 ? handClass(h.heroCards[0], h.heroCards[1]) : '';
    const pre = h.streets[0]?.actions.filter(a => a.who === 'Hero') || [];
    h.vpip = pre.some(a => a.act === 'call' || a.act === 'raise' || a.act === 'bet');
    h.pfr = pre.some(a => a.act === 'raise');
    h.sawFlop = h.streets.length > 1 && !h.streets[0].actions.some(a => a.who === 'Hero' && a.act === 'fold');
    h.heroFoldStreet = (h.streets.find(s => s.actions.some(a => a.who === 'Hero' && a.act === 'fold')) || {}).name || '';
    h.spot = preflopSpot(h);
  }
  h.key = h.id;
  return h;
}

/* Hero 翻前第一次行動的情境：RFI / vs Limp / vs Open / vs 3bet+ / BB 被 walk */
function preflopSpot(h) {
  const acts = h.streets[0]?.actions || []; let raises = 0, limps = 0;
  for (const a of acts) {
    if (a.who === 'Hero') {
      const base = raises === 0 ? (limps ? 'vs Limp' : 'RFI') : raises === 1 ? 'vs Open' : raises === 2 ? 'vs 3-bet' : 'vs 4-bet+';
      return base;
    }
    if (a.act === 'raise' || (a.act === 'bet')) raises++;
    else if (a.act === 'call' && raises === 0) limps++;
  }
  return '未行動';
}

/* 給 UI 用：每街整理成 BB 單位 */
function handToView(h) {
  const bb = h.bbVal || 1;
  const pos = Object.fromEntries(h.seats.map(s => [s.name, s.pos]));
  return h.streets.map(st => ({
    name: st.name, board: st.board, potBB: st.potStart / bb,
    actions: st.actions.map(a => ({ ...a, pos: pos[a.who] || '', amtBB: a.amt / bb, toBB: a.to / bb, potBB: (a.potBefore || 0) / bb,
      pctPot: a.potBefore && (a.act === 'bet' || a.act === 'raise') ? a.amt / a.potBefore : null }))
  }));
}
const ACT_ZH = { fold: '棄牌', check: '過牌', call: '跟注', bet: '下注', raise: '加注', return: '退回未跟注' };
const STREET_ZH = { preflop: '翻牌前', flop: '翻牌', turn: '轉牌', river: '河牌' };
