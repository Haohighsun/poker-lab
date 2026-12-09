/* 網路版：內建範圍檔，第一次開啟或版本更新時自動載入（build_web.py 產生） */
const BUNDLE = { ver: '202612022327', files: ['ranges/gto-cash9-200.json', 'ranges/gto-mtt8-100.json', 'ranges/gto-mtt8-short.json', 'ranges/gto-mtt9-32.json', 'ranges/est-fill.json', 'ranges/hao-cash.json', 'ranges/my-adj.json'] };
async function loadBundle() {
  if (S.settings.bundleVer === BUNDLE.ver) return;
  let n = 0, nAdj = 0; const stamp = {};
  for (const f of BUNDLE.files) {
    try {
      const d = await (await fetch(f)).json();
      const rs = (d.ranges || []).filter(x => x && typeof x.id === 'string');
      if (rs.length) { await DB.put('ranges', rs); n += rs.length; rs.forEach(x => stamp[x.id] = x.updatedAt || ''); }
      const adj = d.settings && d.settings.myAdj;
      if (adj) {
        const cur = structuredClone(S.settings.myAdj || {});
        for (const rid in adj) for (const h in adj[rid]) { const x = adj[rid][h], o = cur[rid] && cur[rid][h]; if (!o || (x.at || '') > (o.at || '')) { (cur[rid] ||= {})[h] = x; nAdj++; } }
        await setSetting('myAdj', cur);
      }
    } catch (e) { console.warn('內建範圍載入失敗', f, e); }
  }
  await setSetting('bundleStamp', stamp); await setSetting('bundleVer', BUNDLE.ver); await loadState();
  setTimeout(() => toast(`已載入內建範圍 ${n} 張、我的修正 ${nAdj} 手`), 400);
}
