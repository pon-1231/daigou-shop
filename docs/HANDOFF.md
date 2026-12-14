# daigou-shop 交接筆記（2026-10-03）

新的 session 接手時先讀這份。專案本身的使用說明看 [README.md](../README.md)。

---

## 1. 這次 session 做了什麼

### 庫存系統上線（commit `c3b54f3`，已 push）

新增第三個分頁 `/stock.html`「庫存管理」。四個設計決定是跟使用者討論後定的，**不要擅自改掉**：

| 決定 | 選的做法 | 為什麼 |
|---|---|---|
| 經營模式 | 兩種混用 | 有些商品囤現貨、有些客人下單才去中國調貨 → 所以有 `track_stock` 開關，不是所有商品都管庫存 |
| 扣帳時機 | **訂單成立就扣** | 最直覺。沒有做「已出貨才扣 / 先算佔用」那套三個數字的版本 |
| 進貨紀錄 | **留流水帳** | 可追溯「為什麼只剩 3 個」，而且做法上不會出 bug |
| 庫存 0 | 還是能加入購物車 | 代購本來就能預購，只顯示紅字警告 |

**核心架構（兩句話）：**

1. **「目前庫存」不是一個欄位，而是 `stock_movements` 這張流水帳的 `delta` 加總。** 這樣永遠不會出現「欄位數字跟進出貨紀錄對不上」。330 個 SKU 的量級，每次 API 全撈回來自己加完全沒負擔（`src/routes/stock.js` 的 `sumStockByItem()`）。
2. **訂單的庫存異動跟著 `order_id` 整批重算**，跟 `order_items` 本來就是 replace-all 同一套策略（`src/routes/orders.js` 的 `syncOrderStock()`）。所以編輯訂單、丟垃圾桶、從垃圾桶還原**全部自動正確**，程式裡沒有任何「比對前後差異」的邏輯 —— 要改這塊之前先想清楚，這是刻意的。

**其他要知道的：**
- `track_stock` 預設 **false**。330 個 SKU 一次全開，使用者會看到 330 筆「庫存 0」紅色警示。按「+進貨」會自動幫忙打開追蹤。
- 低庫存門檻：全站預設 5（`stock.js` 的 `DEFAULT_LOW_STOCK_THRESHOLD`），每個商品可用 `low_stock_threshold` 覆寫，null 就是用預設。
- `order_items.priced_item_id` 是這次新加的，**是整個自動扣庫存的地基**。前端購物車本來就帶著 `product.id`，只是送出時被丟掉，現在補上了。舊訂單沒有這個欄位，所以不會回頭扣歷史訂單的庫存 —— 這是對的，進貨時填的數字就是「現在手上實際有幾個」，已經反映過歷史銷售了。
- 商品清單縮圖一定要 `loading="lazy"`。測試時展開 330 筆沒有 lazy load 直接把瀏覽器卡死。

### Schema 改動

已經**直接跑在線上資料庫**了（用 `pg` 直連，不是請使用者貼 SQL），同時也補進 `supabase-schema.sql` 的 `4c.` 區塊留檔。

```
priced_items.track_stock            boolean not null default false
priced_items.low_stock_threshold    integer              -- null = 用全站預設 5
order_items.priced_item_id          uuid references priced_items(id) on delete set null
stock_movements (新表)               -- delta / reason / order_id / note
```

---

## 2. ✅ Supabase 搬家（2026-10-03 已完成）

舊專案 `zokxrgmofiqbobtxycbs`（不屬於使用者帳號，管不到）已經搬到使用者自己帳號（`ansonhsiao2002-8336's projects`）底下的新專案 **`buocrbnwoisidzlkqouu`**（region: ap-southeast-1）。

**做完的事**：
1. `supabase-schema.sql` 跑進新專案建表
2. 資料整批搬完，筆數核對一致：`priced_items` 383、`orders` 18、`order_items` 154、`order_history` 12、`stock_movements` 4、`sales_records` 5；外鍵無孤兒紀錄
3. Storage `sales-photos` bucket（public）另建 + 60 張圖全部搬過去，DB 裡 `photo_url` 的網域已批次改成新專案
4. 本機 `.env` 與 Render 的 `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` / `DATABASE_URL` 三個環境變數都已更新，Render 重新部署過，網站確認正常

舊專案還是留著當備援（反正也刪不掉），備份 `C:\Users\陳有朋\Desktop\daigou-shop-備份-2026-10-03\`（7 張表 JSON，不含 Storage 圖片）也留著。**這件事不用重做。**

---

## 3. 操作這個專案最有用的一招

`.env` 的 `DATABASE_URL` 可以直接用 `pg` 連，身分是 **`postgres` 最高權限**：

```bash
cd "C:/Users/陳有朋/Desktop/daigou-shop" && node -e "
require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
pool.query('select count(*) from priced_items').then(r => { console.log(r.rows); return pool.end(); });
"
```

DDL、資料稽核、搬家全部不需要使用者進 Supabase 網頁貼 SQL。這招在這個專案裡用途很大。

---

## 4. 本機怎麼跑 / 怎麼測

- `.claude/launch.json` **沒有** daigou-shop 的設定（只有別的專案的），所以 `preview_start({name:"daigou-shop"})` 會啟動錯的專案。要自己 `cd daigou-shop && npm start`（port 3100），再 `preview_start({url:"http://localhost:3100"})`。
- 登入密碼在 `.env` 的 `APP_PASSWORD`。
- 訂單 route 用 **multer**，只吃 `multipart/form-data`。寫測試腳本時要用 `FormData`，送 urlencoded 會得到「訂單至少要有一樣商品」。
- 2026-10-03 這次 Browser 工具的 **screenshot 一直 timeout**（頁面本身正常回應 JS）。驗證前端改用 `javascript_tool` 讀 DOM，一樣能真實觸發事件委派。
- **測試一定要清乾淨**。這是有真實資料在用的專案（330 筆商品、12 張有效訂單）。測試商品固定用 `【測試用-可刪除】` 前綴 + `sort_group='__TEST__'`，跑完用 `/permanent` 硬刪。

---

## 5. 使用者的習慣與偏好

- 講**繁體中文**。本名陳有朋，叫「有朋」。
- **「之後我說好了都幫我push」** —— 這個專案測試確認沒問題後，不用再問就能 commit + push。
- 會直接丟截圖報 bug，期待你看圖找出問題，不要反問一堆。
- **數字要自己重算，不要憑記憶**。之前我講錯編號，他直接問「為什麼不是 11」，是他對的。遇到數字對不上就重新查一次線上資料。
- 刪檔案優先用 `~/.claude/scripts/trash.ps1` 丟資源回收桶，不要直接硬刪。

---

## 6. 幾個容易搞混的點

- **`sort_group`（分類群組 A~E）跟 `category_label`（價格級距：小額/中價/高價）是兩回事。** `item_no` 是在 `sort_group` 裡各自獨立編號的。這兩個「分類」我之前搞混過好幾次。
- `priced_items` 目前 **1 列 = 1 個規格組合**，`sizes`/`color` 含逗號多值的舊資料已經是 **0 筆**。所以庫存可以直接掛在 `priced_items` 上，一列就是一個 SKU。
- `order_items` **沒有數量欄位**，一件存一行。records.html 是「送出時展開、讀回來合併」做出數量的感覺（commit `28b058d`）。庫存流水帳則會把同商品合併成一筆 `-N`，不是 N 筆 `-1`。
- 免費方案：**Render 只會休眠不會消失**（醒來等 30–60 秒）；**Supabase 閒置約一週會暫停**。想一勞永逸就用 UptimeRobot 每 5 分鐘 ping `https://daigou-shop.onrender.com`，兩個問題一起解決。
- **商品的顏色/規格清單排序是照固定色票，不是建立時間。** `pricing.html`（商品清單的「顏色:」摘要）跟 `records.html`（選商品時的尺寸/款式清單）各自有一份一模一樣的 `COLOR_ORDER` 常數 + `colorRank()` 函式（兩邊沒有共用模組，改的話兩個檔案都要改）：
  - `COLOR_ORDER = ['紅','粉','橘','橙','黃','綠','青','藍','紫','黑','白','棕','灰','金','銀','彩色']`
  - 完全比對得到的值（例如單純的「紅」）排前面；比對不到的複合色（「紅黑」「紫粉」「冰藍」「黑白」這種）改成找字串裡含哪個基礎色，歸類排在那個色系附近（「紅黑」含「紅」→排在「紅」旁邊）；再比對不到的（尺寸、款式名稱這種非顏色的值）維持原本相對順序排在最後，不受影響
  - 這是 2026-10-15 改的，之前是「第一次出現的順序」（＝建立時間），新增/編輯顏色會直接掉到清單最後面、跟相近色系斷開，使用者拿「冥河虞影 徽章展示架」這個商品的實際順序（紅、紅黑、粉、紫粉、橙、黃、綠、青、冰藍、淺藍、深藍、紫、黑、黑白、白）當驗收基準，改完兩個頁面都測過對得上
- **同一個 `item_no` 底下有好幾個不同名稱的商品（不是顏色/尺寸變體，是完全獨立的商品，只是想排在一起）時，使用者會自己在名稱最前面手動加「(1)」「(2)」「(3)」當排序依據**（例如 B 區 9 號的「(1) 暗黑毒蘋果 壓克力展示框（適用3.5寸）」「(2) ...適用5寸」「(3) ...適用6寸」、A 區 5 號的「(1) 哥德風叉子」「(2) 哥德風餐刀」）。`pricing.html`/`records.html` 的 `sortByItemNo()` 已經改成：item_no 相同時優先看名稱開頭的這個編號（`nameOrderPrefix()`），沒有編號才照建立時間排，兩個檔案一樣要一起改。2026-11-05 加的，之前同一個 item_no 底下只比建立時間，使用者手動編的號碼沒被看，畫面順序照樣會跑掉。
- **庫存可以跨規格共用（2026-11-10 加的功能）。** 情境：同一批貨拆成不同包裝賣（例如「可變色乾燥劑」的「50包/袋」整袋賣、「1包」拆開賣），兩個是獨立的 `priced_items` 列，但物理上是同一批庫存，不該各自算各自的數字。
  - `priced_items.stock_group_id`（nullable uuid）：同一組的商品填一樣的值，null 代表沒有共用（絕大多數商品都是 null，不受影響）
  - `priced_items.stock_unit_size`（預設 1）：這個規格的 1 個＝幾個「基本單位」，例如「50包/袋」填 50、「1包」填 1
  - `stock_movements.delta` 永遠存「基本單位」的量。進貨/調整(+/−)時前端會先乘上 `stock_unit_size` 再送出；「設定為」(盤點)例外，直接操作基本單位不乘；訂單結帳扣庫存在 `orders.js` 的 `applyOrderStockMovements()` 也會乘
  - `stock.js` 的 `sumStockByItem()` 算的時候會把同一個 `stock_group_id` 底下**所有**商品的異動紀錄（不管個別有沒有開 `track_stock`）加起來，同一組的每個規格顯示出來的庫存數字是一樣的
  - **目前沒有串 UI 讓使用者自己設定共用**（怕過度開發，用的人不多），要連結兩個規格直接用 `pg` 改這兩個欄位就好（參考 2026-11-10 的 commit）
  - 測過：顯示、進貨、調整、盤點設定、訂單扣帳、其中一個規格停止追蹤後另一個還是算得出共用池、不影響沒設定共用的一般商品，全部正常

---

## 7. 沒做 / 刻意不做的

- 「已出貨才扣庫存、待處理算佔用」的三數字版本 —— 使用者選了「訂單成立就扣」，別自作主張加回來。
- 舊 Render 服務的歸屬沒查出來，使用者說放著不管（現在用的是 `https://daigou-shop.onrender.com`）。
- commit `c3b54f3` 的訊息開頭多了一個 `@`（here-string 語法打錯），內容完整。要清掉得 force push，被使用者的 `permissions.deny` 擋著，就留著了。

---

## 8. 賣貨便訂單匯入（2026-11-16 加的功能，commit `2809cfe`）

新分頁 `/import.html`：上傳賣貨便匯出的 `.xlsx`，自動比對哪些訂單已經key過（略過）、哪些是新的，新訂單裡的商品再比對商品庫，比對有信心的直接可匯入、沒信心的標紅字讓使用者手動處理，確認後才真正建單。

**幾個刻意的設計決定，不要擅自改掉：**

- **去重靠訂單編號，不是比對商品或日期。** 使用者習慣把賣貨便的訂單編號接在顧客名稱後面（`handle/CM2611153257095`），所以掃現有 `orders.customer_name` 找 `CM\d{10,}` 就能準確判斷哪些已經key過。這個判斷方式完全依賴這個命名慣例——如果以後顧客名稱欄位不再帶訂單編號，這條路就會失效，要先確認這個慣例還在才能信任比對結果。
- **商品比對要兩個訊號都對才算有信心（`src/routes/importFeebee.js` 的 `matchItem()`）**：用「編號前綴（如 A3.）」鎖定 `sort_group`+`item_no` 縮小候選範圍，再同時核對「顏色字串有沒有出現在商品名稱裡」跟「賣貨便單價跟商品庫 `final_price` 是否一致」。只要有一個不成立，就整筆標 `needs_review` 讓人工選，不會因為編號對了就自動信任顏色或價格——這是故意保守，寧可多幾筆要人工確認，也不要悄悄建錯金額/成本的訂單。
- **`POST /api/import/feebee/parse` 只做解析+比對，不寫資料庫。** 確認匯入時前端是直接迴圈呼叫既有的 `POST /api/orders`（跟 `records.html` 既有的批次改狀態 `bulkApply` 一樣的模式），沒有另外寫 bulk-create 的後端端點，折價驗證、庫存扣帳全部沿用原本單筆建單的邏輯，零風險。
- **賣貨便匯出檔的 `!ref`（尺寸標籤）有時是壞的，只標到標題列。** `exceljs` 讀這個檔案不受影響（`worksheet.rowCount` 是對的，不是從壞掉的 `!ref` 算出來），所以解析時一律用 `rowCount` 往下讀，不要用任何依賴 `!ref` 的寫法（例如某些函式庫的 `sheet_to_json` 預設行為）。
- **審核畫面的手動輸入欄位同時聽 `input` 跟 `change`**（`import.html` 的 `onOrderListEvent`）。只聽 `change`（失焦才觸發）的話，使用者打完字直接點「確認匯入」有時候會來不及失焦，畫面看起來填好了但 `resolved` 狀態沒跟上——這是測試時真的踩到的坑，不是假設性風險。

沒做的：沒有做真正的 bulk-create 後端端點（前端逐筆呼叫，速度夠用，330 筆等級的量沒問題）；沒有處理 `.xls`（舊格式）或 CSV，只收 `.xlsx`。

### 8a. 賣貨便「訂單合併」偵測（2026-11-17 加的，commit `238c598`）

賣貨便的「訂單合併」：客人分兩次下單（A、B），賣貨便後台會多生一筆合併訂單（C），**A、B 不會被刪除**，匯出檔裡三筆都還在。如果照原本的去重邏輯（只看訂單編號本身在不在系統裡），A、B 會被當成兩筆全新訂單匯入，但這個客人的消費其實早就用合併後的 C 記過帳了——匯入 A、B 會讓金額重複算兩次。

- **賣貨便匯出的資料裡沒有明講「這筆是合併訂單」的欄位**，是用「同一個帳號 + 金額加總剛好對得上系統裡已存在的某筆訂單」反推（`detectMergeSuspects()`）。只在同一個帳號底下比對，不跨帳號比，避免金額剛好相同但其實無關的訂單被誤判。
- **使用者明確選了「標紅字讓我手動確認」**，不要改成自動略過或自動匯入：疑似合併的訂單會在卡片裡跳出紅色警告框，要勾「我確認過了，這筆真的要匯入」才能放行，邏輯位置在 `import.html` 的 commit 前檢查，跟商品 `needs_review` 紅字是分開但平行的兩道關卡。
- 真實驗證過的案例：帳號 `omomo_ouo` 的兩筆新訂單 290+810=1100，剛好等於系統裡已存在的訂單總額——這組數字只是這次踩到的真實例子，不是寫死在程式裡的規則。

### 8b. 「新增商品」改用圖片選圖面板（2026-11-17 加的，commit `f21137b`）

「新增商品」(例如補飛機盒這種包材) 原本只是陽春的文字搜尋+下拉選單，使用者反映體驗太簡陋、有東西搜不到，要求做到跟 `records.html` 新增訂單選商品一樣的圖片網格體驗。

- **`import.html` 的圖庫/選規格邏輯是直接從 `records.html` 搬過來的同一套算法**（`COLOR_ORDER`/`colorRank`/`groupOptions`/`groupProducts`/`sortByItemNo`/`groupBySortGroup`/`groupStock`），不是重新發明。以後 `records.html` 這幾個函式的排序/分組規則改了，`import.html` 要記得跟著改，不然兩邊挑商品的順序/分組會長得不一樣。
- `src/routes/importFeebee.js` 的 parse 端點 `catalog` 欄位因此改成**回傳完整商品庫原始欄位**（不是精簡摘要），前端才做得出二維顏色×尺寸分組。
- **故意沒搬過來的**：`records.html` picker 裡「新增尺寸／編輯這個尺寸的成本售價」那些商品庫管理功能，匯入頁面只需要「挑一個已存在的商品」，不需要能改商品庫本身。
- 共用一個 `#pickerPanel`（不是每個商品都各自一份 gallery），用 `state.picker.{orderIdx,itemIdx}` 記住現在是在幫哪張訂單、哪一行選；`itemIdx` 是 `null` 代表新增一行，不是 `null` 代表「編輯」時原地換掉那一行的 `resolution`（不會變成重複兩行）。
- 另外呼叫一次 `/api/stock` 取得庫存數字（只有開啟追蹤的商品才有），跟 `records.html` 的 `stockById` 同一套顯示邏輯（售完/低於門檻/正常三種顏色）。

### 8c. 淨利/贈品/備註/回購次數/可編輯名稱（2026-11-17 加的，commit `49f2d4a`）

**數量欄位改小會自動拆成兩筆，不是單純的數量編輯器。** 這是使用者講清楚實際情境才定案的：賣貨便同一筆 qty=2，客人常常在備註寫「兩個要不同顏色」，但系統只認qty數字、不會讀備註文字去拆。改成 `oi-qty-input` 的 `change` 事件裡，新數字比原本小就把差額拆成緊接在後面的新一行（`JSON.parse(JSON.stringify(it))` 深複製，兩行从此各自獨立解析/設贈品），數字變大則單純加數量，没有「從哪裡補」的對應關係不用特別處理。**不要改成單純的『改數字』，拆分這個副作用是刻意的。**

**贈品邏輯直接照搬 `records.html` 購物車的 `.cr-gift`**：`it.isGift` + `it.giftOriginalPrice` 備份，切成贈品時 `resolution.price` 歸零、`giftOriginalPrice` 存舊值，取消時換回來——不是用「售價===0」反推是不是贈品，這個決定從很早之前就定了，這次只是在匯入頁面重用同一套。

**每樣商品一律顯示完整卡片**（縮圖/名稱/規格/成本→售價），不再有「比對成功就收合成一行字」的省略顯示——`itemCardHtml()` 永遠畫，下面的下拉選單/搜尋/手動輸入控制區才按照原本的收合規則決定要不要顯示。

**回購次數的定義是「下這筆單當下，已經有幾筆更早的訂單」**，不是「總共買過幾次」——`importFeebee.js` 用 `repeatCountByHandle`（小寫比對，跟 `records.html` 的 `customerKey()` 同一套）；`records.html` 的既有訂單列表也補了同樣的提示，用 `created_at` 早於這筆的數量去算，兩邊定義要維持一致，不要有一邊改了另一邊沒跟著改。

**顧客名稱/訂單備註改成可編輯欄位時故意不整個 `renderNewOrders()`**（直接寫 state，commit 時才讀），原因跟 `pickerSearch` 一樣：重畫會把正在打字的欄位整個換掉、游標跟焦點都不見。

**選圖面板選完不自動關**：`applyPickerResult()` 不再呼叫 `closePicker()`，改成重置 `itemIdx=null`（下一次選預設變「新增」）再重畫，「✕ 完成」按鈕才是真正關閉的動作——一次訂單常常要連續補好幾樣東西（飛機盒+贈品+⋯），選一個就關掉要重開很煩。

## 9. `records.html` 刪除確認 + 編輯訂單誤判缺貨（2026-11-20 加的）

**刪除訂單（軟刪/永久刪）加了 `confirm()` 確認框**，訊息裡帶客人名稱。沒有特別的設計取捨，單純補一個使用者要求的安全網。

**編輯既有訂單時，購物車的「庫存不夠」警示原本會誤判成真的缺貨，其實沒有：**

- 根因：`stockOf(productId)` 讀的是 `/api/stock` 當下的**即時**庫存，而這張訂單早就存在資料庫裡、自己原本訂的量已經反映在這個即時數字上了。`syncOrderStock()`（`src/routes/orders.js`）的做法是「整批重算」——存檔時先把這張訂單的舊 `stock_movements` 全部刪掉再依新內容重新套用，所以如果編輯時數量沒超過原本訂的量，淨庫存變化其實是 0。但購物車渲染那段邏輯（`records.html` 大約 1264-1270 行）直接拿 `item.qty` 跟這個已經扣過自己的即時庫存比，等於多扣了一次，會錯誤顯示「庫存只剩 X 個，缺 Y 個」，即使實際上完全沒問題。
- 修法：進編輯模式時（`editOrder()`）把「這張訂單原本每個商品各訂了幾件」記進 `editingOriginalQtyByProduct`，離開編輯模式（`exitEditMode()`）要清空。購物車渲染算 `avail` 時，如果是編輯模式且這個商品有原本的配額，就把配額加回去再跟 `item.qty` 比，這樣「維持原數量不動」永遠不會誤判，但如果編輯時真的把數量往上調到超過「原配額+目前庫存」，警示依然會正確跳出來。
- 已用真實資料庫（紙箱庫存 7 → 下單扣 5 剩 2）驗證兩種情況：維持原數量 5 不跳警示；改成 8（超過原本配額 7）正確跳出「缺 1 個」。測試訂單事後刪乾淨。
- **這個邏輯只套用在「編輯既有訂單」，新增訂單（包括 `import.html` 匯入流程走的都是全新 `POST /api/orders`）不受影響**，因為新訂單沒有「原本配額」這個概念，`stockOf()` 的即時數字本來就是對的比較基準。

## 10. `import.html` 細節修正（2026-11-24 加的）

**商品候選選單一定要顯示完整商品名稱，不能只看顏色+價格。** 真實資料裡同一個 `item_no`（如 A5）底下可能有兩個完全不同的商品（例如「哥德風叉子」跟「哥德風餐刀」），剛好同色同價——選單原本只顯示顏色+價格，這種情況下兩個選項長得一模一樣，使用者分不出來、感覺像「名稱不完整」。`oi-candidate-select` 的 `<option>` 文字改成「完整商品名稱（顏色）· 價格」，`itemCardHtml()` 也加回原始排序編號徽章（`sortGroup+itemNo`，例如「A19」），兩邊都串到 `priced_items.sort_group`/`item_no`，從後端 `candidateView`（`importFeebee.js` 的 `buildCandidateMatch`）一路透傳到前端的 `resolution.sortGroup`/`itemNo`——所有會建立 `resolution` 的路徑（自動比對、下拉選單選、圖片選圖面板選）都要記得帶這兩個欄位，漏一個那個路徑選出來的商品就不會有編號徽章。

**價格一律用 `Math.round()` 顯示，不留小數點**：`import.html` 的 `fmt()` 原本沒有四捨五入（跟 `records.html`/`pricing.html` 的慣例不一樣），商品成本/售價如果是資料庫裡的原始浮點數（例如 `118.10699999999999`）就會整串顯示出來。手動輸入成本/售價欄位的預設值也補上 `Math.round()`，使用者看到的／沒特別去動的數字都會是整數。**實際存進 `order_items` 的 `cost`/`sold_price` 不受影響**——跟 `records.html` 的 `addProductToCart()` 一樣,是故意保留原始精度（只有畫面顯示跟使用者自己輸入的欄位要整數），不要為了這個需求去動 `buildItemsPayload()`。

**選商品的圖片選圖面板（`#pickerGallery`）滾動位置要保留，點了商品不能跳回最上面**：這個容器是 `orderCardHtml()` 動態插進訂單卡片裡的 DOM，不是頁面載入時就固定存在的節點——任何觸發 `renderNewOrders()` 整個訂單列表重畫的操作（設贈品、改數量、選下拉選單……）都會把舊的 `#pickerGallery` 整個砍掉重建成一個全新、`scrollTop=0` 的容器。一開始想用 `'scroll'` 事件監聽器記錄捲動位置，但在測試環境裡發現**程式設定 `scrollTop` 不會可靠觸發 `'scroll'` 事件**（非同步派送，重畫往往比事件先發生），改成在真正造成節點被砍掉的那一刻（`renderNewOrders()` 的 `$('orderList').innerHTML = ...` 之前、`pickerSearch` 的 `input` 事件處理常式裡）同步讀一次 `el.scrollTop` 存進模組變數 `pickerGalleryScrollTop`，`renderPickerGallery()` 本身只負責還原、不要在裡面覆寫這個變數（它拿到的 `el` 常常已經是剛重建的新節點，讀到的會是 0，把前面存好的值蓋掉）。`records.html` 的 `#productGallery` 不會被外部重畫砍掉、是固定節點，所以那邊維持原本「函式自己存+還原」的簡單寫法就夠。

**庫存提醒（「此商品剩餘 X 個，目前扣除 N 個庫存」）順便補了一個既有的時序 bug**：`/api/stock` 是在 `renderNewOrders()` 之後才打的，原本沒有任何東西在它回來之後重畫過畫面，導致剛解析完的當下庫存數字（跟圖庫的售完/剩餘標籤）都還沒出現，要等使用者隨便做點什麼觸發重畫才會補上來。現在 `/api/stock` 的 `.then()` 最後補一行 `renderNewOrders()`，解析完立刻就能看到庫存提醒。

## 11. 數量相關三個修正（2026-11-24 加的）

**商品卡片顯示的成本/售價改成「單價 × 數量」的總額，不是單價。** 原本 `itemCardHtml()` 的 `fmt(cost) + ' → ' + fmt(price)` 用的是 `itemEffectiveCost(it)`/`itemEffectivePrice(it)` 的原始回傳值（單價），但 `currentOrderTotal()`/`currentOrderProfit()` 算訂單總額時都有乘上 `it.qty`——使用者把數量從 1 調到 10，訂單總額正確變成 10 倍，但那張商品卡片上的數字卻紋風不動，看起來像「最上面對、下面這行是錯的」。修法很單純：`itemCardHtml()` 裡的 `cost`/`price` 直接乘上 `it.qty` 再顯示，是真實發生過的使用者回報，不是假設性問題。

**「新增商品」加的品項，改數量不應該觸發自動拆分。** `oi-qty-input` 的 `change` 事件原本只要數量變小就無條件拆成兩行（見本檔第 8c 節）——這個設計是為了解決賣貨便解析出來的商品「客人備註裡可能藏著要分兩色」的不確定性。但使用者自己用「新增商品」圖片選圖面板手動加的品項（`it.addedManually === true`），當下就已經確定規格了，調降數量只是單純的數量變動，不該也拆出一行一模一樣的重複商品，使用者會以為是刪不掉的 bug（實際上是新多出來一行要刪兩次才會乾淨）。現在拆分邏輯多判斷一個 `!it.addedManually` 條件。

**商品編號的「子編號」格式沒處理，賣貨便原始商品名稱比對失敗。** 商品庫同一個 `item_no` 底下有時塞了兩個完全不同的商品（例如 A12 底下「(1) 信中花語-玫瑰」跟「(2) 信中花語-向日葵」，用名稱開頭的「(1)」「(2)」人工排序/區分——跟 `records.html`/`pricing.html` 的 `nameOrderPrefix()` 同一套慣例），賣貨便匯出的編號因此會變成「A12-2.」這種「字母+主編號-子編號」格式。原本 `itemNoPrefix()` 的 regex 只認「字母+數字+句點」，碰到中間多一截「-2」會直接比對失敗（連 `matchByName()` 退路也救不回來，因為那段退路只會去掉開頭純數字編號，不會去掉字母開頭的編號），導致整筆商品明明商品庫裡找得到、卻一直顯示「編號跟名稱都比對不到」。修法：`itemNoPrefix()` 的 regex 多認一段可選的 `-(\d{1,2})` 子編號，`importFeebee.js` 新增跟前端同名的 `nameOrderPrefix()`，抓到子編號後先把候選商品縮小到名稱開頭數字符合的那一組，再進去跑原本的顏色+價格雙訊號比對——縮小不到（子編號在商品庫裡其實沒有對應）就退回用全部候選，不會比對更差。已經拿真實資料庫驗證過（A12-2.信中花語-向日葵...正確比對到「(2) 信中花語-向日葵」的「原色」/「白色」，A12-1.正確比對到「(1) 信中花語-玫瑰」，不會混到彼此）。

## 12. 編號+顏色對得上、只有價格不一致時改成自動採用（2026-11-24 加的）

**`buildCandidateMatch()` 原本碰到「編號跟顏色都唯一對到一個候選、但價格跟商品庫對不起來」會整筆卡成 `needs_review`/`price_mismatch`，強迫使用者手動確認。** 使用者反映這個情況幾乎都是「賣場那邊調過售價，但商品庫（或賣貨便那邊）還沒跟著更新」，不是真的比對不準——而且因為賣場常常調價，這種情況出現的頻率很高，每筆都要手動點確認太累。

- 改成：編號+顏色唯一比對到的情況直接當作 `matched` 採用，**售價用賣貨便這次匯出的 `unitPrice`（賣場現場售價，當下最準）**，**成本還是用商品庫的 `actual_cost`**（賣貨便沒有成本資訊，這個只能信商品庫）。
- 但不是靜默覆蓋——`matched` 物件上會多標 `priceMismatch: true` + `catalogPrice`（商品庫原本的售價），前端 `itemCardHtml()` 在卡片下面多畫一行不擋匯入的紅字提示「⚠ 商品庫目前售價 NT$X，此筆以賣貨便價格 NT$Y 匯入」——這個提示的用意不是要你每筆都去改，是讓你自己判斷「這真的是調價，還是操作上漏了什麼（例如忘記把某樣東西設成贈品，導致價格看起來對不上）」，使用者原話舉的例子就是這個。
- 已拿真實資料庫驗證（A13 羽筆情箋/青，商品庫售價 170、賣貨便單價 160 → 正確採用，`cost` 維持商品庫的 130.06，`price` 變成 160，`priceMismatch`/`catalogPrice` 正確附上）。
- **沒有改的部分**：`colorMatches.length > 1`（比對到多個顏色候選，無法自動判斷是哪一個）、`no_color_match`（顏色完全對不起來）這兩種情況還是照舊卡 `needs_review`，因為這兩種是真的有歧義，不是單純調價問題，不能比照辦理自動採用。

## 13. `addDays()` 出貨期限少算一天（2026-11-24 加的）

**批次預設的「訂購日 + N 天 = 出貨期限」算出來的日期，在非 UTC+0 時區下會少一天。** 原本 `addDays()` 用 `new Date(dateStr + 'T00:00:00')` 建日期物件——沒帶時區的日期字串會被當成瀏覽器/伺服器的**本地時區**解析，再用 `setDate()`/`toISOString()` 加減天數、轉回字串時，本地時區跟 UTC 不同就會跨到前一天或後一天（`records.html`/`pricing.html`/`stock.html` 的 `formatDateTime()` 先前也踩過同一種時區 bug，見本檔其他地方的修正記錄）。真實發生過的案例：訂購日 2026-11-22、天數 21，應該是 2026-12-13，卻存成 2026-12-12。

- 修法：改用 `Date.UTC(y, m-1, d+days)` 全程只用 UTC 計算，不經過任何本地時區轉換，純粹當日曆日期加減。已用模擬 fetch 攔截確認實際送到 `/api/orders` 的 `shipBy` 值變成正確的 `2026-12-13`。
- **這個 bug 只發生在新匯入當下算出貨期限的那一刻**，已經存進資料庫、`ship_by` 已經算錯的舊訂單不會自動修正，要去 `records.html` 編輯該筆訂單手動把出貨期限改對。

## 14. 候選商品的顏色描述不完整（2026-11-24 加的）

**`buildCandidateMatch()` 原本只看 `c.color || c.spec1_value` 當作「這個候選商品的顏色」，但商品庫裡同一個 `item_no` 底下如果同時有「款式」跟「顏色」兩種變化（例如 B3 雜誌風壓克力卡磚&徽章磚：`color`/`spec1_value` 存的其實是款式「58mm方形徽章磚」「長形小框（內框65*90mm）」，真正的顏色反而存在 `sizes`/`spec2_value`），只挑一個欄位就會漏掉顏色——候選選單上只看得到款式、看不到顏色，使用者反映「沒辦法選」。

- 修法：新增 `descriptorsOf(c)`，把 `color`/`sizes`/`spec1_value`/`spec2_value` 四個欄位裡所有「有填值」的去重後全部收集成一組描述（這個商品到底用哪個欄位存款式/顏色，不用事先知道，有填的都算）。`candidateView.color` 改成這組描述用「・」join 起來的完整字串（例如「長形小框（內框65*90mm）・黑」），前端的候選下拉選單、商品卡片上顯示的規格都是這個完整字串，不會再只看到一半。
- 顏色比對邏輯也跟著改：原本「`remainder` 裡有沒有包含 `color`」改成「這組描述裡**每一段**都要出現在 `remainder` 裡才算對上」——只要求其中一段對上的話，同一個編號下不同款式但顏色剛好相同的候選會全部被誤判成候選，反而製造出新的假歧義。
- 已用真實資料庫驗證：簡單商品（A13，只有單一 `color` 欄位）結果不受影響；B3 這種雙欄位商品，描述完整收集到「款式+顏色」兩段，款式文字如果跟賣貨便原始文字字面一致（例如都寫「65*90mm」）就能正確自動比對，字面不一致（賣貨便寫「6.5*9.1cm」、商品庫寫「65*90mm」，單位/寫法不同）會正確判定成比對不到、交給使用者手動選——**不會因為比對不到就誤選錯的候選**，候選清單上的描述則一定是完整的。

## 15. 三個小修正（2026-11-25 加的）

- **`records.html` 的訂單備註：純空白（只有空格）不再顯示空的提示框**，條件從 `o.note` 改成 `o.note && o.note.trim()`。`.oc-note` 也補上 `white-space: pre-wrap`——備註裡如果有換行空行，沒有這個 CSS，HTML 預設會把連續換行擠成一個空格，空行看起來會變成「有個空格」而不是真的空行。
- **`stock.html` 點「開始追蹤」直接跳出填庫存的對話框**，不用先翻到上面「追蹤中的庫存」清單重新找到同一個商品才能填數量。做法：`patchSettings(id, {trackStock:true})` 完成、`load()` 重新抓資料後，立刻呼叫既有的 `openMove(id, 'set')` 開盤點對話框——沿用「+進貨」「調整」按鈕本來就在用的同一套 modal，沒有另外做新 UI。
- **`stock.html` 的「追蹤中的庫存」「還沒追蹤庫存的商品」兩份清單，字母分類（A/B/C...）底下的商品列表加了左邊縮排**（`.stock-list` 的 `padding-left` 從 0 改成 18px），分類標題跟底下商品視覺上才分得出層次，不會擠在同一條線上。`renderGroupedInto()`/`groupBySortGroup()` 這兩份清單共用的分組邏輯本來就有，這次只是補視覺縮排，沒有動分組邏輯本身。
  - **後續調整（同一天）**：兩份清單的分類預設展開/收合方向對調過一次——「追蹤中的庫存」是常回來看的主要畫面，改回預設展開；「還沒追蹤庫存的商品」商品量通常更多、不常看，改成預設收合。兩邊都保留「使用者正在搜尋/篩選時自動展開結果」的行為（`renderGroupedInto()` 新增的 `startOpen` 參數）。

## 16. 訂單卡片加手動收合（2026-11-25 加的）

**`records.html` 的訂單列表加了手動收合功能**：訂單一多，每張都展開著滑下去很不方便。`.oc-top`（客人名稱+日期那一行）右邊加一顆 `▾` 收合鈕，點了之後卡片加上 `collapsed` class，CSS 隱藏除了 `.oc-top` 以外的所有內容（狀態、出貨期限、商品清單、金額、備註、操作鈕），收合鈕本身轉 90 度變成 `▸` 當作視覺提示。

- **收合狀態要撐過重畫**：訂單列表只要有任何操作（編輯、篩選、換頁、到貨勾選……）都會整個重畫一次，所以收合的訂單 id 記在模組層級的 `collapsedOrderIds`（跟既有的 `selectedOrderIds` 同一個模式），重畫時讀這個 Set 決定要不要加 `collapsed` class，不是單純在 DOM 上切 class（不然重畫一次就全部打回展開）。
- **收合是純前端狀態，不存進資料庫**，重新整理頁面會全部恢復展開——這是故意的，使用者要的是「滑的時候方便」，不是要幫每張訂單記住一個永久偏好設定。
- **使用者後來說錯了對象**：原本以為要收合的是「單張訂單卡片」，後來澄清其實指的是批次勾選後跳出來的彙總明細（`#bulkSummary`，列出勾選的好幾張訂單總共買了什麼），因為勾選一多清單會拉很長。單張訂單卡片的收合功能還是留著（不衝突，兩個是獨立功能），只是不是這次真正要解決的問題。

## 17. 批次勾選彙總明細加收合（2026-11-25 加的，接續第 16 節）

**`buildSelectedOrdersSummaryHtml()` 回傳的 HTML 改成 `<details class="ocs-details">` 包起來**：標題列（「已選 N 張訂單，共 M 件」）永遠看得到，逐項明細（`.ocs-row`）收進 `<details>` 的內容裡，點標題展開/收合——用意跟第 16 節的訂單卡片收合一樣，都是「勾選/清單一多會拉很長」，但這次要收合的是彙總明細本身，不是單張訂單卡片。

- **開關狀態要撐過重畫，但不能用跟訂單卡片一樣的「記 id 進 Set」模式**：這個彙總明細整份都是重新生成的單一區塊（不是像訂單卡片那樣逐張有自己的 id），所以用一個模組層級的布林值 `bulkSummaryOpen` 記住目前是開是關，預設 `false`（收合）。
- **`<details>` 的 `toggle` 事件不會冒泡**，沒辦法用既有「委派綁在外層容器」的慣例，`updateBulkBar()` 裡 `summary.innerHTML = ...` 重畫完之後，要重新抓出新長出來的 `<details class="ocs-details">` 節點，直接把 `toggle` 監聽器綁上去（讀 `detailsEl.open` 寫回 `bulkSummaryOpen`）——每次重畫都要重綁，不是綁一次就夠。

## 18. `stock.html` 同名商品依規格再分一層收合（2026-11-25 加的）

**使用者反映「還沒追蹤庫存的商品」裡 A 分類有 269 筆，但其實很多是同一個商品只差顏色**（例如「雞尾酒高腳杯 壓克力打卡棒」一次七八種顏色，每個顏色各自一列）——分類數字看起來嚇人，其實商品種類沒那麼多。

- 新增 `groupByName(items)`，在既有的 `groupBySortGroup()`（依字母分類）底下再依商品 `name` 分一層；`itemsListHtml(items, rowHtml)` 是新的共用渲染函式，同名只有一筆就照舊顯示單一行，同名有多筆（不同顏色/規格）就收成一個 `<details class="stock-name-group">`，標題顯示代表縮圖+商品名稱+「共 N 種規格」，點開才看得到每個顏色各自的庫存/門檻/操作按鈕。
- `renderGroupedInto()` 內部原本直接 `g.items.map(rowHtml)` 的兩個地方（單一分類、多分類）都改呼叫 `itemsListHtml()`，**「追蹤中的庫存」「還沒追蹤庫存的商品」兩份清單共用同一套邏輯，兩邊都會套用這個分組**，不是只套用在使用者截圖的那份清單。
- 這一層是**預設收合**（`<details>` 沒有 `open` 屬性），不像字母分類那層有 `startOpen` 參數可以依搜尋狀態自動展開——同名商品群組目前沒有這個智慧展開邏輯，使用者如果搜尋到剛好命中某個被收合的規格，還是要自己點開才看得到。

## 19. 數字輸入框的滾輪防呆推廣到全站（2026-12-02 加的）

**`pricing.html` 之前已經加過「滾輪滾到數字輸入框上時自動失焦」擋掉瀏覽器原生的滾輪調整數值行為（見第 2a 節左右、2026-11 的修正）。使用者後來問「全站還有哪裡用到滾輪」，發現這個防呆只套在 `pricing.html` 一頁，其他三頁（`records.html`/`import.html`/`stock.html`）的數字輸入框都還是裸的，滾輪照樣會誤觸改到數量/成本/售價/門檻等欄位。**

- 同一段 `document.addEventListener('wheel', ...)` 複製貼到另外三個頁面的 `<script>` 最前面（`records.html`/`stock.html` 是 IIFE，貼在 `(function () {` 之後；`import.html` 沒有包 IIFE，直接貼在 `<script>` 開頭）——四個頁面各自一份，不是共用檔案，之後任何一頁要改這段邏輯記得四個地方都要改（這個專案本來就沒有共用 JS 模組，是既有慣例）。
- 已用瀏覽器實測四個頁面：分別 focus 一個可見的 `number` 輸入框、dispatch 一個 `wheel` 事件，確認 `document.activeElement` 會變回非該輸入框（代表成功失焦、滾輪不會再改到數值）。`import.html` 的 `shipDays`、`stock.html` 的門檻輸入框因為預設被收合/隱藏起來，測試時用 JS 強制展開才能 focus 到，不是這個防呆本身有問題。

## 20. 「+新增尺寸」誤繼承顏色（2026-12-02 加的）

**使用者截圖回報：在 `records.html` 的選尺寸面板，對一個商品按「+新增尺寸」新增一筆（例如代購商品底下打「甜蜜雙頻雙人立牌」），存檔後這筆卻莫名其妙多了一個不相干的顏色標籤（例如「🎨愛戀立牌」）。**

- 根因：`buildPricedItemPayload(tpl, ...)` 的 `color: tpl.color || ''` 永遠照抄傳進來的樣板物件的顏色，而「+新增尺寸」用的樣板 `currentPickerTemplate = options[0].product`——也就是這個商品名稱底下**排序最前面那一筆**的顏色，不管跟現在要加的這筆有沒有關係。對「同名商品只是尺寸不同、顏色其實都一樣」的正常情況這樣做沒問題；但「代購商品」這種特殊用法是拿 `color` 欄位存「品項」名稱、每一筆代表完全不同的東西，繼承第一筆的顏色就是把不相干的值硬套上去。
- 修法：`openSizePicker()` 開面板時，用原本就有在算的 `colorCount`（這個商品名稱底下有幾種不同顏色）順便記一個 `currentPickerColorUniform = colorCount <= 1`。「+新增尺寸」存檔時，顏色不統一（`colorCount > 1`，代表各筆顏色本來就各自不同、沒有一個「大家都一樣」的值可以繼承）就不要把樣板的顏色帶進新的這一筆，讓它保持空白；顏色統一的正常情況（`colorCount <= 1`）維持原本「繼承第一筆顏色」的行為不變。
- **已修正一筆真實資料**：使用者截圖裡「代購商品」底下「甜蜜雙頻雙人立牌」那一筆，誤繼承的 `color: '愛戀立牌'` 已經用 `PUT /api/priced-items/:id` 改回 `color: null`，`sizes` 等其他欄位沒有動。**這是歷史上這個 bug 造成的既有資料，其他商品底下如果也有類似「顏色欄位莫名其妙多了一個不相干的值」的情況，程式邏輯沒辦法自動分辨哪些是真的 bug 殘留、哪些是本來就合理的共用顏色，要靠使用者自己發現了再個別反映。**

## 21. 商品分類加「不賣」慣例，「未分類」「不賣」預設收合（2026-12-02 加的）

**使用者想把賣不好的商品（例如 A 區 20 號）移去一個「不賣」分類，但紀錄留著不刪，而且希望「未分類」「不賣」這兩個分類預設收合，不要跟其他正常分類（A/B/C...）一樣攤開佔畫面。**

- **「移去不賣分類」這件事本來就不用改程式**：`pricing.html` 的「分類群組」欄位本來就是自由輸入（不是寫死的 A~E 選項，UI 上的 hint 字就寫「也可以直接打字改成別的名稱」），商品原本的 `sort_group` 只要改成打「不賣」兩個字，就會自動歸到一個新的「不賣」分類群組裡，商品紀錄完全沒有被刪除或動到其他欄位——這部分使用者自己在 `pricing.html` 編輯商品時就能做，不需要等這次修改。
- **真正需要改程式的是「未分類」「不賣」預設收合**：這兩個分類在**四個地方**都有各自依 `sort_group` 分組、用 `<details>` 收合的畫面，原本全部都是寫死 `open = true`（或 `stock.html` 的 `startOpen` 參數對所有分類一視同仁）：
  1. `pricing.html` 的 `renderSavedList()`（商品庫清單）
  2. `records.html` 的 `renderGallery()`（新增訂單選商品的圖庫）
  3. `import.html` 的 `renderPickerGallery()`（匯入訂單「新增商品」的選圖面板，跟 2 是同一套邏輯但各自一份檔案）
  4. `stock.html` 的 `renderGroupedInto()`（追蹤中/未追蹤庫存兩份清單）
- 四個地方都改成：分類名稱是「未分類」或「不賣」就不展開，其他分類維持原本行為不變。`stock.html` 比較特別，原本就有「搜尋時自動展開篩選結果」的 `startOpen` 參數（見第 15/17 節），改成 `startOpen && 分類不是未分類/不賣` 兩個條件都要成立才展開——意思是即使正在搜尋，「未分類」「不賣」裡搜到的結果還是不會自動展開，使用者要自己點開才看得到（這是刻意的，這兩個分類本來就是「平常不太需要看」的雜物堆）。
- **已用真實資料庫驗證**：資料庫裡剛好已經有使用者自己建的「不賣（1）」（`pricing.html`/`records.html`/`import.html`）跟「不賣（18）」（`stock.html` 未追蹤清單）分類，四個頁面都正確顯示收合、其他分類（A/B/C/D/E/G/X）都正確維持展開。

## 22. `pricing.html` 分類快速選按鈕改成動態（2026-12-02 加的）

**使用者發現分類群組輸入框的下拉選單（`<datalist>`）會列出商品庫裡所有已經在用的分類（含「不賣」「G」「X」），但上面的快速選按鈕永遠只有寫死的 A~E，問要不要把其他已經在用的代號也加進快速按鈕。**

- `GROUP_QUICK_PICKS`（寫死陣列）改成 `GROUP_QUICK_DEFAULT = ['A','B','C','D','E']`（永遠先列出來，當作「就算商品庫是空的也給預設選項」的基礎）+ 一個新函式 `currentGroupQuickPicks()`：從 `allSavedItems` 收集所有已經在用的 `sort_group`，扣掉已經在預設清單裡的 A~E，剩下的（例如使用者自己建的「不賣」「G」「X」）排序後接在後面。`renderGroupQuickButtons()` 改呼叫這個函式即時算，不是讀寫死的常數。
- **踩到一個順序 bug**：頁面一開始 `allSavedItems`是空陣列，`renderGroupQuickButtons()` 在商品資料回來『之前』就先跑過一次（只會看到 A~E）；商品資料非同步抓回來後原本只呼叫了 `refreshGroupOptions()`（更新下拉選單），沒有重新呼叫 `renderGroupQuickButtons()`，導致快速按鈕永遠只顯示 A~E，資料其實早就回來了只是沒有重畫。補上這一行之後才在瀏覽器裡實測確認按鈕正確長出「不賣」「G」「X」。

## 23. 「不賣」分類排序移到最後一批、未分類之前（2026-12-02 加的）

**使用者發現「不賣」這個分類在分類清單/圖庫/快速選按鈕裡，用中文排序規則（`localeCompare(..., 'zh-Hant')`）會被排到「A」前面去，要求把它移到「X」後面（也就是所有正常字母分類的最後面，但還是在「未分類」前面）。**

- 四個檔案（`pricing.html` 的 `groupByCategory()`、`records.html`/`import.html`/`stock.html` 各自的 `groupBySortGroup()`）裡，原本只有「未分類固定排最後」這一條排序規則，現在都加上「不賣排在未分類前面、但排在其他所有正常分類後面」：

  ```js
  order.sort(function (a, b) {
    if (a === '未分類') return 1;
    if (b === '未分類') return -1;
    if (a === '不賣') return 1;
    if (b === '不賣') return -1;
    return a.localeCompare(b, 'zh-Hant');
  });
  ```

- `pricing.html` 的 `currentGroupQuickPicks()`（第 22 節新增的動態快速選按鈕）也用同樣規則把「不賣」排到其他額外分類（例如「G」「X」）後面，跟商品庫清單的排序看起來一致，不會「清單裡不賣排最後、快速按鈕卻排中間」兩邊對不起來。
- 已用真實資料庫驗證四個頁面的分類順序都變成 `A, B, C, D, E, G, X, 不賣, 未分類`。

## 24. `import.html` 補上折價顯示+手動調整總金額（2026-12-13 加的）

**使用者截圖回報一筆真實訂單：匯入後的訂單正確存了「折價 NT$30：賣貨便折價券/運費券抵扣」，但匯入審核畫面上完全沒有顯示這個折價，使用者在匯入當下看不出這張訂單有問題（實際上是客人用了免運券，金額本來就該變少，不是比對錯誤）。**

- **後端其實早就算對了，只是前端沒有顯示**：`importFeebee.js` 的 `parseSheet()` 早就有解析「使用賣家折價券抵扣(C)/使用平台運費券折抵(D)/使用平台折價券折抵(E)」這三個賣貨便欄位（`discC`/`discD`/`discE`），`discountAmount = discC+discD+discE`、`discountReason` 固定文字「賣貨便折價券/運費券抵扣」也早就算好、也早就有跟著訂單一起送到前端（`state.newOrders[i].discountAmount`），送出匯入時也早就正確帶進 `POST /api/orders` 的 `discountAmount`/`discountReason` 欄位——問題只在 `orderCardHtml()` 從來沒有把這個欄位渲染出來，使用者在審核畫面上完全看不到，只能等匯入完去 `records.html` 才看得到。
- **新增 `orderDiscountHtml(o, idx)`**，畫在每張訂單卡片的商品清單下面、備註欄位上面：
  - `discountAmount !== 0` 時顯示一行紅字提示（`⚠ 這筆訂單折價 NTX，請確認理由：...`），讓使用者在審核當下就看得到、不用等匯入完才發現金額對不上。
  - 一個「總金額」數字輸入框（`.oc-total-override`），填的是折價後、客人實際付的金額，留空等於沒有折價——**完全比照 `records.html` 新增訂單表單既有的 `orderTotalOverride` 邏輯**（`itemsRawTotal(o) - 總金額輸入值 = discountAmount`），新增了 `itemsRawTotal(o)` 這個「不扣折價的商品售價總和」輔助函式。這個欄位不只能顯示賣貨便自動抓到的折價，使用者也可以對**任何一筆訂單**（不只是系統偵測到有折價的）手動填總金額來調整，滿足「其他沒問題的訂單也要能手動改金額」的需求。
  - `discountAmount !== 0` 時才出現的「折價/調整理由」文字輸入框（`.oc-discount-reason`），自動偵測到的訂單會預先帶入「賣貨便折價券/運費券抵扣」，使用者也可以自己改。
  - 確認匯入（`commitBtn`）送出前新增一道驗證：金額有調整（`discountAmount !== 0`）但理由是空的就擋下來、跳 toast 提示，跟 `records.html` 新增訂單、`orders.js` 後端的「有調整金額一定要填理由」是同一條規則。
- `.oc-total-override` 用 `change` 事件（不是 `input`）才觸發整個重畫，因為折價不等於 0 時要多跳出理由欄位，純粹改 state 沒辦法讓那個欄位冒出來；`.oc-discount-reason` 則跟 `oc-note`/`oc-name-input` 一樣用 `input`/`change` 直接改 state、不整個重畫，避免打字打到一半被重畫打斷、游標跑掉。
- **踩到一個雙重 `NT$` 前綴的小 bug**：`.oc-total-override` 的 `placeholder` 原本寫成 `'NT$' + fmt(rawTotal)`，但 `fmt()` 自己就會加 `NT$` 前綴，疊起來變成「NT$NT$200」——跟這次 session 稍早在 `itemCardHtml()` 踩過的同一種 bug，已經拿掉多餘的前綴。
- 已用模擬 fetch 完整測試兩種情境：(1) 系統自動偵測到折價的訂單——紅字提示、總金額欄位、理由欄位都正確顯示/預填；(2) 原本沒有折價的訂單，手動把總金額改小——理由欄位正確冒出來，不填理由送出會被攔下，填了理由後送出的 `discountAmount`/`discountReason` 都正確。

## 25. 客人層級的特殊備註（2026-12-13 加的）

**使用者要的是「這個人」的備註（例如「不噴香氛」），不是「這張訂單」的備註——同一個客人之後回購，不管是 `records.html` 新增訂單還是 `import.html` 匯入訂單，都要自動跳出這個提醒，不用每次重新想/重新打字。這跟既有的訂單備註（`orders.note`，只屬於那一張訂單）是完全分開的兩個概念。**

- **新增資料表 `customer_notes`**（`id`/`customer_key` unique/`note`/`updated_at`），用 `src/routes/customerNotes.js` 兩個端點管理：`GET /api/customer-notes` 回傳全部（前端自己組成 `{key: note}` 的 map，一次抓完不用每個客人各打一次 API）；`PUT /api/customer-notes/:key` 新增/覆蓋，**備註清空就直接刪掉那一列**，不留一堆空白紀錄佔表。身分依據固定用小寫、trim 過的 `customer_key`，跟 `records.html` 既有的 `customerKey(name)`（取 `/` 前面那段）、`importFeebee.js` 既有的 `repeatCountByHandle` 是同一套身分比對邏輯，直接沿用，沒有另外發明一套。
- **`records.html`**：新增訂單表單裡客人名稱欄位下面多一個「客人特殊備註」欄位。`customerName` 打字時（`updateRepeatHint()`）偵測到客人身分（`customerKey`）換了才重新帶入這個客人既有的備註，不是每個字都重載（不然使用者正在打備註會被蓋掉）。「回購第N次」提示列旁邊也會接著顯示備註內容（`🔁 本次為回購第 1 次　⚠ 不噴香氛`）。**備註不是獨立存檔**，是訂單送出（新增或編輯）成功後順便打一次 `PUT /api/customer-notes/:key`，失敗也不影響訂單本身已經存成功（安靜失敗，不特別跳錯誤）。既有的訂單列表卡片也補了一行 `.oc-customer-note`（紅底顯眼，位置在卡片最上面、比訂單自己的備註更顯眼），瀏覽歷史訂單時也看得到這個客人的備註。
- **`import.html`**：每張訂單卡片頭部新增一個可編輯的「客人特殊備註」欄位（`customerNoteHtml()`），身分依據是 `handleOverride || feedbackHandle || customerMasked`（跟送出匯入時組 `customerName` 用的是同一條 fallback 鏈，新增了對應的 `orderCustomerKey(o)` 輔助函式）。解析完成後除了原本就有的 `/api/stock`，多串一次 `/api/customer-notes` 抓全部備註存進 `state.customerNotesByKey`。確認匯入、每筆訂單存檔成功後，比照 `records.html` 的做法，順便存一次這個客人的備註。欄位有內容時邊框變紅、字變紅粗體（`.has-note` class），跟 `records.html` 的視覺語言一致。
- 已用真實資料庫完整測試：`records.html` 新增訂單 → 填客人名稱+備註 → 送出 → 確認 `customer_notes` 表正確存了一筆；重新整理頁面、再打一次同一個客人名稱 → 「回購第1次」跟備註都正確自動跳出來、備註欄位也正確預填；既有訂單列表卡片上也正確顯示紅底備註。`import.html` 用模擬訂單資料（真實的 `/api/customer-notes` fetch 沒有 mock）驗證解析完成後正確抓到剛剛存的備註、欄位正確預填+套用 `.has-note` 樣式。測試訂單跟測試備註事後都刪乾淨。

## 26. `stock.html` 低庫存提示列的文字也能點開庫存紀錄（2026-12-13 加的）

**使用者回報頁面最上面「追蹤中的庫存」警示列裡「已售完」「只剩N個」的文字沒辦法點，下面主清單同一個商品反而點得開，要往下翻找同一個商品才能看紀錄，麻煩。**

- `renderAlert()` 把原本的 `<span class="ar-left">` 換成 `<button type="button" class="ar-left" data-hist="...">`，沿用主清單那邊既有的 `data-hist` 委派點擊邏輯，不用另外寫一套開窗邏輯。
- `.ar-left` 補上 `background:none; border:none; cursor:pointer; padding:0; text-decoration:underline` 蓋掉瀏覽器預設的 button 樣式，視覺上維持原本紅字加粗的樣子，只是多了底線暗示可以點。

## 27. `import.html` 手動選商品時也要跳出金額不符警告（2026-12-14 加的）

**使用者要求：「另外如果商品是自己選擇 導致訂單實際價格跟匯入金額不一樣 這個也要跳出顯示」——`.oi-price-warn` 這個紅字警告原本只有後端 `importFeebee.js` 的 `buildCandidateMatch()` 自動比對時（編號+顏色對得上但單價對不上）才會設定 `priceMismatch`/`catalogPrice`，使用者自己手動選商品（候選下拉選單、或開選圖面板挑圖）時完全沒有這個檢查，商品庫價格跟賣貨便原始單價不一樣也不會有任何提示。**

- **候選下拉選單路徑**（`handleCandidateSelect`）：選到 `source: 'matched'` 的選項時，多比一次 `opt.getAttribute('data-price')`（商品庫現在的售價）跟 `it.unitPrice`（賣貨便這筆原始單價）差距是否超過 0.01。對不上時 `resolution.price` 強制用 `it.unitPrice`（金額以賣貨便實際收的錢為準，不能悄悄被改掉），同時設 `priceMismatch: true, catalogPrice: <商品庫價格>`。
- **選圖面板路徑**（`confirmPickerSelection`）：同樣邏輯，但「新增商品」（`state.picker.itemIdx === null`，例如補加贈品/飛機盒）跟「補選規格」（`itemIdx` 是既有那一行的 index）要分開處理——新增的商品根本沒有對應的賣貨便原始明細可以比對，`origUnitPrice` 給 `null` 直接跳過檢查；只有補選規格、確實有 `state.newOrders[orderIdx].items[itemIdx].unitPrice` 可以比對時才檢查。
- **沒有改任何顯示邏輯**：`itemCardHtml()` 裡 `.oi-price-warn` 的渲染判斷本來就是讀 `it.resolution.priceMismatch`/`catalogPrice`，不管這兩個欄位是後端自動比對設的、還是這次新增的兩條手動選擇路徑設的，顯示效果一模一樣，完全沿用既有的後端比對慣例（見第 12 節）。
- 已用模擬資料驗證三種情境：候選下拉選單選到價格不符的選項（`unitPrice=100` vs 商品庫 `150`）→ `resolution.price` 正確鎖在 100、`priceMismatch:true`、`.oi-price-warn` 正確顯示「商品庫目前售價 NT$150，此筆以賣貨便價格 NT$100 匯入」；選圖面板補選規格（`unitPrice=80` vs `120`）→ 結果一致；選圖面板新增全新商品（`itemIdx===null`）→ 正確不觸發比對、`priceMismatch:false`。全程只操作記憶體裡的模擬訂單物件，沒有寫入任何真實資料庫紀錄，不需要清理。
