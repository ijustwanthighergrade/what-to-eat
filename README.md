# 今天吃什麼 🎡

## 為什麼做這個

一群人吃飯最難的是「決定」：誰來選、吃哪一類、哪一家、誰付錢。這個網頁把四件事都交給轉盤，並且用 Google 地圖的資料幫你找附近的店、整理評論重點。

## 這是什麼

- **靜態網頁（static website）**：只有 HTML、CSS、JavaScript 檔案，沒有後端、沒有資料庫、沒有登入。比喻：一份印好的傳單，每個人拿到手各自使用，不需要櫃台幫你處理。之後可以放在 GitHub Pages（GitHub 提供的免費靜態網頁空間）。
- **自帶金鑰（BYOK，Bring Your Own Key）**：找附近店家要用 Google 地圖服務，Google 要求用「API 金鑰」（一串像會員卡號的英數字）識別使用者。這個網頁讓**每個使用者填自己的金鑰**，存在自己瀏覽器裡，只送給 Google。申請方式見 [docs/金鑰申請教學.md](docs/金鑰申請教學.md)。
- **localStorage**：瀏覽器內建的小型儲存空間，資料留在你的裝置上、關掉網頁也不會消失。比喻：貼在你自己冰箱上的便條紙，別人看不到。

流程（單頁、分步驟卡片、手機優先）：
① 今天誰在 → ② 誰來選轉盤 → ③ 料理類別轉盤 → ④ 附近店家清單（篩選、勾選）→ ⑤ 店家轉盤 → ⑥ 誰付錢轉盤。
每一步都可以跳過或重轉。沒有金鑰時 ①②⑥ 照常可用；④ 會提示需要金鑰，並提供「手動輸入店名」。

## 怎麼在本機跑

需要 Node.js（本專案用 v24 測試；只用 Node 內建功能，**不需要 `npm install`**，專案沒有任何第三方套件）。

```
node scripts/serve.js
```

也可以用 `npm start`。但在 Windows PowerShell 裡打 `npm start` 可能出現「因為這個系統上已停用指令碼執行」：這是 PowerShell 的**執行原則（Execution Policy，決定能不能執行 `.ps1` 腳本的安全設定）**擋住了 `npm.ps1`。不用改安全設定，改打 `npm.cmd start`（批次檔版本，不受這個設定限制）或直接用上面的 `node scripts/serve.js` 即可。

線上版：<https://ijustwanthighergrade.github.io/what-to-eat/>（GitHub Pages）。

然後開 <http://localhost:5173>。（伺服器只綁在本機 127.0.0.1。）

定位（`navigator.geolocation`）與地圖載入在 `localhost` 可以用；放到網路上必須是 `https` 網址。

## 怎麼跑測試

```
node --test          # 或 npm.cmd test（PowerShell 擋 npm 時）
```

測試涵蓋：抽籤（`pickIndex`）、距離、排序、預算篩選、排除吃過、評論節錄、公平權重、匯出入、Place 轉換、轉盤角度、靜態伺服器與安全檢查。

## 資料存在哪

全部在你瀏覽器的 localStorage，有兩個 key：

| key | 內容 |
|---|---|
| `what-to-eat:data` | 成員、當天到場名單、料理類別、設定、吃過紀錄（只有 place ID 與日期）、付款紀錄、手動店名 |
| `what-to-eat:apiKey` | 你的 Google 金鑰（獨立存放，**匯出時不會包含**） |

**不會**存的東西：Google 回傳的店名、地址、評論（Google 政策不允許長期存放，只允許存 place ID）。

到場名單決定：每天自動重設。開啟時若存的日期不是今天，就重設成「所有成員都到場」。

## 隱私與 Google 政策

- 金鑰只在你的瀏覽器與 Google 之間傳送；不 `console.log`、不放進網址、不被匯出。
- 找店用 Google 官方的 Maps JavaScript API（`Place.searchByText`），由瀏覽器直接呼叫，不經過任何我們的伺服器。
- 顯示 Google 資料的區塊標示「Google Maps」並加 `translate="no"`；每則評論顯示作者名稱（連結）與頭像，並附「在 Google 地圖查看」連結；評論區註明「評論依 Google 的相關性排序」；使用 AI 摘要時標示「Google AI 摘要」與 Google 提供的免責文字。
- 頁面上所有 Google 回傳的文字與使用者輸入，都用 `textContent` 或建立節點顯示，不拼 HTML（避免 XSS，也就是惡意文字被當成程式執行）。
- 每次「找附近店家」會因為要讀評論與摘要而使用較高等級的計費項目（Text Search Enterprise + Atmosphere），費用請見教學文件與官方定價頁。

## 金鑰說明放在哪

頁面最上方「Google 金鑰設定」有簡短說明，完整步驟連到 `docs/金鑰申請教學.md`（用伺服器開啟時，瀏覽器會直接顯示文字內容）。

## 匯出／匯入

「備份與還原」卡片可下載 JSON 檔（含 `schemaVersion: 1`，不含金鑰）。匯入時會先檢查格式，不合格就拒絕並說明原因、完全不寫入；合格時會先問你是否覆蓋。

## 檔案結構

```
index.html            頁面骨架
css/style.css         樣式（手機優先）
js/app.js             畫面組裝與事件
js/wheel.js           Canvas 轉盤繪製、動畫與角度計算
js/pick.js            依權重抽籤 pickIndex（純函式）
js/shops.js           距離、排序、預算、排除吃過、評論節錄（純函式）
js/fairness.js        付錢公平權重（純函式）
js/storage.js         localStorage 讀寫、匯出、匯入、驗證
js/places.js          載入 Maps JS API、searchByText、Place 轉純物件
js/config.js          預設類別、預算、價位等級推估表、關鍵字、常數
js/dates.js           日期工具（純函式）
scripts/serve.js      零依賴靜態伺服器
test/*.test.js        測試
docs/金鑰申請教學.md   金鑰申請步驟
docs/任務書.md         需求書
```
