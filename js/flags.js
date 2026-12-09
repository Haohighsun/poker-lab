/* 標記討論（2026-12-02 承浩）：只在 claude.ai 網頁版有作用。
   手機練習覺得怪 → 按「🚩 標記討論」＋寫想法 → 存進網頁資料庫 flags。
   回筆電開工時 Claude 用 ArtifactData 讀 flags：備註有「結論：」就直接寫進我的修正，否則先算數討論。
   本機版沒有 window.claude，按鈕不會出現。 */
const FLAGS = { db: null };
(async () => {
  try {
    if (!window.claude || typeof window.claude.use !== 'function') return;
    const db = await window.claude.use('db'); if (!db) return;
    FLAGS.db = db;
    if (typeof current !== 'undefined' && current === 'train' && typeof TR !== 'undefined' && TR.ans) go('train'); // 已答題時補畫按鈕
  } catch (e) { console.warn('標記討論無法使用', e); }
})();
function flagBtnHTML() {
  return FLAGS.db ? '<button class="btn" data-flag>🚩 標記討論</button>' : '';
}
/* meta：{page, rid, hand, mine, answer}；getText() 回傳整題描述，getNote() 回傳我的想法 */
function flagBind(root, meta, getText, getNote) {
  const b = (root || document).querySelector('[data-flag]'); if (!b || !FLAGS.db) return;
  b.onclick = async () => {
    b.disabled = true; b.textContent = '儲存中…';
    try {
      await FLAGS.db.collection('flags').add(Object.assign({}, meta, {
        text: String(getText() || '').slice(0, 6000), note: String(getNote() || '').slice(0, 2000),
        at: new Date().toISOString(), status: 'open'
      }));
      b.textContent = '✔ 已標記'; toast('已標記，回筆電 Claude 會看。想法裡寫「結論：…」會直接照改');
    } catch (e) {
      b.disabled = false; b.textContent = '🚩 標記討論';
      toast('標記失敗：' + (e && (e.code || e.message) || '連不上'));
    }
  };
}
