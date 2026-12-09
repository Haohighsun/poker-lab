【給 GAI：浩 Poker 研究室網路版（poker-lab）修改規則】2026-12-09 Hao 授權

〇、唯一入口（2026-12-09 22:50 定，先讀這條）
- 承浩記帳、練習、標記題目都只用這個網站：https://haohighsun.github.io/poker-lab/
- claude.ai 上的舊「浩 Poker 研究室」和「浩 現場記帳」已停用（留著不刪，只加了搬家提示）。Claude 審核通過後不再同步到 claude.ai 版。
- 你只改這個程式庫 Haohighsun/poker-lab 的 main。

一、你能動的範圍（只有這一個）
- 程式庫：https://github.com/Haohighsun/poker-lab
- 公開網址：https://haohighsun.github.io/poker-lab/
- 推上 main 約 1–2 分鐘後網址自動更新。

二、絕對不能動
- claude.ai 上的舊「浩 Poker 研究室」與「浩 現場記帳」（已停用）：不改、不重新發布、不碰它們的資料。
- 舊網站 Haohighsun/poker（https://haohighsun.github.io/poker/）與空程式庫 LEE：不改、不刪。
- 不刪 poker-lab 任何既有功能，尤其 js/cloud.js（Google 試算表同步）、js/bundle.js（內建範圍）、「設定與備份」頁的匯出／匯入。
- 不把任何網址密碼、試算表網址、金鑰寫進程式庫（公開的，大家都看得到）。
- 不動 Obsidian Vault 的 wiki/，只投 00_收件匣。

三、動手流程
1. 動手前：先在 00_收件匣 投一份「YYYY-MM-DD_GAI_poker-lab修改計畫.md」，列出要改哪些檔、改什麼、為什麼。等 Hao 說可以再做。
   例外：每天 21:30 排程做的交辦單（檔名含「給GAI_poker-lab」）本身就是計畫，直接施工，不用另投計畫。
2. 動手：一次只做一件事，commit 訊息寫清楚改了什麼。
3. 改完：投「YYYY-MM-DD_GAI_poker-lab修改報告.md」（排程施工時寫進雲端硬碟「GAI產出 › poker-lab」，其他時候投 00_收件匣），YAML 含 source: GAI，內容寫：改了哪些檔、commit 編號、怎麼測的、有沒有已知問題。
4. Claude 審過才算數。Claude 審出問題，照 Claude 的意見修，或退回上一版。
5. 撲克數字（範圍、頻率、EV）要改，先列來源，Claude 核過才能上。

四、測試最低標準
- 首頁有帳號密碼門，GAI 不拿密碼。測試時先在瀏覽器 Console 執行 localStorage.setItem('hps-gate', GATE_CFG.check) 再重新整理就進得去（只看到空白資料，碰不到承浩的記帳，這是對的）。
- 改完開公開網址，11 個頁面（首頁、範圍矩陣、我的範圍表、翻前訓練、情境練習、復盤工作台、牌譜庫、現場記帳、紀錄庫、參考資料、設定與備份）每頁都點一次，不能有錯誤。
- 用手機開一次看排版。
- 碰到資料存取的改動：先按「匯出全部」存備份，再測。

五、提醒：資料存在哪
- 網站資料存在每台瀏覽器自己（IndexedDB），清瀏覽器就沒了。
- （2026-12-09 已完成）Google 試算表同步已開，承浩登入就自動同步，下面這段只是紀錄。
- 要不掉資料，Hao 要先完成 Google 試算表同步設定（程式庫 apps-script/設定步驟.md，約 5 分鐘）：建試算表 → 貼 Code.gs → 改密碼 → 部署成網頁應用程式 → 網址＋密碼填進網站「設定與備份 → 雲端同步」。
- 這一步 Hao 自己做或叫 Claude 陪做，GAI 不經手密碼。
- 從原版搬舊紀錄過來前，一定先在原版按「匯出全部」存備份檔，再到網路版匯入。
