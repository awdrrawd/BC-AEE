# 變更說明

## 新增：透明部件不再遮擋（預設開啟）

BC 能把部件畫成透明，但遮罩與 `Asset.Hide` 仍會生效。新增設定「透明部件不再遮擋」與 `hooks/seeThroughHooks.ts`，在所有畫面（含增強衣櫃）讓調整過透明度的物品不再影響其他部位，不依賴 LSCG；兩者同時啟用時結果相同。`Property.Hide`（例如泳帽髮孔選項）維持遮擋。勾選 LSCG「Lead-Lined」的物品照常遮擋，以保留其 X 光玩法。設定只放在主面板。**尚未實機驗證。**

## 修正：模組帽子圖片載入後未重繪，底下部件被遮罩裁掉

中文等非 ASCII 名稱的素材（例如 ECHO 的 `女巫帽子`），BC 在圖片載完後比對不到素材名稱（`URL.pathname` 會做百分號編碼），不會設定 `MustDraw`。畫面停在「帽子沒畫出來、遮罩卻已套用」的狀態。

- 新增 `core/pendingImageRedraw.ts`：記錄每次 `CharacterLoadCanvas` 尚未載完的圖片，載完後設定 `MustDraw`。
- `CharacterPreview`：超過 15 秒仍有圖片在載入時，只停止轉圈，不再以缺圖狀態定稿。

## 維護：移除自帶 ModSDK、R135 風險收斂

- 刪除 `src/modsdk.js`／`modsdk.d.ts`，改用 BC 頁面載入的 `Scripts/lib/bcmodsdk.min.js`（`window.bcModSdk`）。AEE 的註冊邏輯移到 `src/modsdk.ts`；找不到 `bcModSdk` 時丟出明確錯誤。原自帶的 SDK 本體與 R135 內建版本逐位元組相同（1.2.0）。
- `bondage-club-mod-sdk@1.2.0` 只作為 devDependency，供 `test-bc-compat.mjs` 核對雜湊演算法。
- `PoseWindow`／`OffsetPanel`／`BgSettingsPanel` 的標題列（拖曳與關閉）收攏為 `FloatingPanelHeader`，DOM 與拖曳呼叫順序不變。
- `isOutfit` 收攏到 `util/isOutfit.ts`。
- 遮罩安裝重試上限 240 次（約 11 分鐘），停止時回報未就緒的項目。
- 鏡射重畫改用 `try/finally`，例外時仍還原矩陣。
- `bundleAppearance` 註解更新為 R135；新增 `test-bundle-item-proxy.mjs`，以 R135 原始函式確認 Item Proxy 打包完整、還原後穩定、不修改身上道具。**仍需實機驗證衣櫃儲存與匯出。**

## 維護：重複程式收攏、圖示來源補回、README 中英分離

- ECHO 漢堡圖示以 ECHO 提供的 base64 為唯一來源，移除 `gen-source-icons.mjs`。
- 精簡測試：移除 CI 檢查器、驗收夾具工具、Gizmo 子節點結構與架構圖版面測試；去掉比對原始碼字串、語系鍵與 React hook 呼叫順序的斷言；瀏覽器測試只跑一種視窗。
- `hex`／`canvasBlob` 收攏到 `freeDraw/encoding.ts`；衣櫃維護的寫入與回復流程、BC 按鈕的緊湊排版各收攏為一個函式。
- README 拆成中文（`README.md`）與英文（`README.en.md`），補上本地開發與測試說明。
- `npm audit fix` 更新 lockfile（`ws`、`semver`）。

## 修正：懸停試穿清空擴充道具的預設屬性

道具清單中未穿戴物品的 `Property` 是 `{}`，懸停試穿時會覆蓋 `CharacterAppearanceSetItem` 剛初始化的資料，使 `TypeRecord` 遺失；讀取它的繪製腳本（例如 ECHO 服裝拓展的 `淫纹`）會拋出 `Cannot read properties of undefined`。現在只複製非空的 `Property`，複製後再呼叫 `ExtendedItemInit` 補齊缺少的欄位。

## 修正：相容 BC R135（Appearance 唯讀、Item Proxy、屬性驗證改為放行未知欄位）

最低支援版本改為 R135，不再保留 R134 的退路。以 `bc-stubs` 135.0.0 執行 `tsc` 有 14 個錯誤，另有執行期語意改變：

- `ItemPropertiesValidate` 掛鉤：R135 會把沒有 `PropertyData` 項目的欄位原樣放行，AEE 原本只在欄位被刪除時才還原並 sanitize，所以 `LayerOverrides`、`wceOverrideHide` 與自由繪圖欄位（`CustomDraw`、`CustomDrawSPS`、`OffsetX`、`OffsetY`、`MaskPriority`）會未經檢查就進入角色（來源可能是其他玩家）。現在一律以 sanitize 結果覆蓋，不合格就刪除。
- `Character.Appearance` 唯讀：賦值改為呼叫 `InventoryReplaceAppearance()`。新增 `src/util/appearanceItems.ts`，替換 `lifecycle.ts`、`CharacterPreview.tsx`、`PhotoDialog.tsx`、`hideRestraintsController.ts`、`importExportController.ts`、`outfitsController.ts`、`uiController.ts`、`appearanceBundle.ts`、`heartLock.ts` 的直接賦值與 `push`／`splice`。
  - 預覽角色與相片角色以原地清空取代 `= []`（賦值會補上預設身體）。
  - `hideRestraints` 在每次重繪暫時替換外觀，改為原地、同順序還原，不再兩次完整驗證。
  - 匯入、匯出、衣櫃套用與心形鎖保護走 BC 的 `InventoryReplaceAppearance`；穿戴現成物品走 `InventoryWearItems`。
- `Item` 是 Proxy：心形鎖與自由繪圖同伴快照原本用 `{...item}`，會得到一般物件，且快照帶 `Property: undefined`，回滾後可能進入 R135 假設 `Property` 一定是物件的程式碼。改用 `AppearanceItem.fromAsset` 重建。
- `InventoryRemoveItems` 掛鉤容忍 `null` 項目；它現在也是 `InventoryRemove` 與 `CharacterAppearanceSetItem` 的共同出口。
- `bc-stubs` 升至 135.0.0；`bc-compat-baseline.json` 與 `bc-item-runtime.js` 以 R135 重新產生。
- 測試：`test-r134-property-compat.mjs` 改名為 `test-r135-property-compat.mjs` 並改寫為 R135 行為；新增 `test-appearance-items.mjs`；`test-free-draw-property-roundtrip.mjs`、`test-heartlock-outfits.mjs`、`test-wardrobe-mutation.mjs` 補上新依賴。
- 驗證：`tsc -b` 無錯誤、52／52 回歸腳本通過、lint 0 個錯誤、`check:bc` 與 R135 一致。**尚未在 R135 實機驗證**；`AppearanceRun` 與 `DialogDraw` 掛鉤本體需實機確認。

## 修正：BC R135 根字體放大造成 AEE 介面變形

R135 在 `html` 設定 `font-size: min(4dvh, 2dvw)`，1rem 不再是 16px，而是隨視窗變動（約 26～43px）。Tailwind 的間距、字級、圓角都以 rem 計算，且 rem 不受 Shadow DOM 隔離，AEE 面板因此整體放大、版面跑掉。沒有明確字級的文字也會繼承宿主元素而被放大。

- `shadow-style.ts`：注入前把 CSS 宣告值與 `@media`／`@container` 條件中的 rem 以 16px 為基準換成 px；選擇器不改寫，避免 `w-[12rem]` 這類任意值類別對不上。
- `setShadowRoot` 注入 `:host{font-size:16px}`，讓未指定字級的文字不再繼承 BC 的根字體。
- 新增 `scripts/test-rem-isolation.mjs`。
- 不再考慮 R134 以前沒有根字體設定的情況：換算結果與舊版 rem=16px 相同，所以 R134 不受影響，但不另行測試。

## 調整：圖層隱藏按鈕對所有道具顯示

原本只有部位本身會隱藏其他部位時才有「圖層隱藏」按鈕，沒有隱藏項目的道具看不到入口，容易誤以為功能沒有作用。

- 按鈕對所有道具（`Category === 'Item'` 的部位，含 `ItemMisc`）顯示；服裝只有在具備隱藏功能時才顯示。
- 道具沒有可隱藏部位時，面板顯示置中的白色提示「該道具沒有可隱藏項目」，不再顯示重設按鈕與空清單。
- 以 `Category` 判斷道具，不用 `Item` 名稱前綴，避免 `ItemScript` 與 AEE 自己的 `ItemCanvas*` 被誤判。
- 新增翻譯鍵 `layering-hide-empty`（12 個語系）。
- 新增 `scripts/test-layering-hide-empty.mjs`。

## 移除：R132／R133 舊版相容程式碼（以 R134 為最低版本）

BC 無法退版，移除只為舊版存在的分支，行為在 R134 不變。使用者衣櫃資料的舊格式遷移不動。

- 圖片快取：`bcImageCompat.ts` 改名為 `bcImageCache.ts`，刪除 R132 Map 快取路徑與版本偵測。
- 遮罩／預覽：移除 R132 專用的快取寫入、角色重繪與材質釋放。
- 背景 `drawImage` 補丁：只依 `DrawRoomBackground` 的 URL 辨識背景。
- `setLayerOverride`：移除沒有 `Layering` API 的 fallback。
- 註解改為描述現況；測試改為只驗證 R134 執行環境。

## 測試：以 R134 原始碼重新產生屬性夾具

舊夾具 `r132-item-runtime.js` 是 R132 的函式摘錄，驗證的是已不存在的執行環境，且沒有 R134 新增的 `ItemPropertiesValidate`，抓不到自由繪圖「無限重送」類問題。

- 新增 `scripts/gen-bc-fixture.mjs`：用 acorn 依名稱從 BC 原始碼逐字抽出函式，輸出 `scripts/fixtures/bc-item-runtime.js`（檔首記錄 BC 版本與提交，每段附整檔與摘錄的 SHA256）。BC 升版時重跑並看 diff。
- `check-bc-compat.mjs` 每週比對夾具摘錄雜湊；不符時在同一則 `bc-compat` issue 列出來源檔。`--no-fixture` 可略過（合成的 BC 目錄用）。
- `test-r132-compatibility.mjs` 改名為 `test-free-draw-property-roundtrip.mjs`，改跑 R134 真實的壓縮、驗證、`ExtendedItemInit`、`NoArch.Init`、`ValidationSanitizeProperties`；原有案例全數保留，並新增：不裝 AEE 掛鉤的對照組、各畫板狀態重複載入不被判為已修改、整份外觀多輪載入穩定、`LayerOverrides`／`wceOverrideHide` 驗證後還原。
- 新增 `test-bc-fixture.mjs`：確認夾具未被手動修改。
- 驗證：暫時移除 `sanitizeFreeDrawProperties` 保留 `CustomDraw: ''` 的段落，新測試失敗。
- 確認 R134 的 `ExtendedItemGatherOptions` 仍會就地刪除未知 `TypeRecord` 鍵，`bundleAppearance` 的快照必須保留（測試含探針，BC 不再修改時才可移除）。

## 修正：被吞掉的錯誤現在會吐出真正的錯誤（不再靜默，也不會崩潰）

檢查發現不少 `try/catch` 把真正的錯誤整個吞掉：AEE 自己的 bug（例如 `TypeError`）和 BC 切換畫面時的暫時性失敗看起來完全一樣，出問題時主控台什麼都沒有。
有幾處更把「讀取失敗」當成「沒有資料」，之後還會把預設值寫回去。這次的原則是：失敗不能讓遊戲崩潰，但也不能讓原因消失。

### 錯誤處理工具（`src/core/reportError.ts`）
- `reportOnce(label, error)`：保留完整 error（含 stack）；同一呼叫點最多印 3 則不同訊息，每幀執行的 hook 不會洗版。
- `ignoreExpected(label, error, names)`：只放行具名的無害錯誤（例如已釋放的指標捕捉 `InvalidStateError`、tainted canvas 的 `SecurityError`），其他錯誤照常回報。
- `ignoreParseError(label, error)`：格式嗅探時只放行 `SyntaxError` 與無效 base64，其他錯誤照常回報。

### 行為修正（會改變結果）
- **WCE 設定不再被覆蓋**：`WCEOverrides` 存在但無法讀取時，原本當成空設定，之後寫回會洗掉其他群組的覆寫。現在保持原值、不同步並回報，當次覆寫仍然生效。
- **衣櫃遷移失敗不再半套**：查詢圖層原點失敗時，原本只更新鍵名、略過舊位移而看似完成。現在該物品保持原樣、不列入清單並回報，下次掃描會再列出。
- **拾取器透明度快取**：暫時性失敗不再被永久快取成「沒有邊界」；只有 tainted canvas 會快取，其他失敗 2 秒後重試。
- **損毀的本機設定先備份**：`readJson` 在回傳預設值前，把原字串另存為 `liko-aee-corrupt:<key>`（只保留第一份、上限 20 萬字元、不自動刪除）。

### 只增加可見性（行為不變）
- 所有 TS／TSX 的空 catch 與空 `.catch()` 改為回報或縮窄到具名錯誤；範圍過廣的 `try`（`aeePresence`、`AssetPartsSearchPanel`、`characterCanvas`、`uiController`、`CharacterPreview` 等）優先處理。
- `readText`／`readJson`／`removeKey`、`AppearanceRun`、`ItemColorFireExit`、`AppearancePreviewCleanup`、`DrawArousalMeter` 等原有的回報保留。
- ESLint 新增 `no-restricted-syntax`：禁止空 catch 與空 `.catch()` handler，避免復發。
- 新增回歸測試 `scripts/test-silent-catch.mjs`，並擴充遷移測試；更新受影響測試的 import 替身。
- 未處理的項目另列在[未完成事項](docs/代改進/unfinished-items.md#1-靜默-catch-與錯誤隱藏最優先)。

## 修復：自由繪圖造成「Invalid appearance update bundle」無限重送（R134）

穿著自由繪圖（ItemCanvas1–3/DrawingBoard）時，主控台會反覆出現
`Invalid appearance update bundle received. Updating with sanitized appearance.`，並伴隨繪圖卡頓、編輯器按鈕沒反應、
移除繪圖後又被復原、繪圖與移除狀態輪流閃爍。

- **原因**：R134 的 `ExtendedItemInit()` 先跑 `ItemPropertiesValidate()`（只保留 PropertyData 欄位），再跑 NOARCH `Init()`。
  `Init()` 會把所有 `=== undefined` 的 baseline 欄位補回並回報「有更新」，`ValidationSanitizeProperties()` 因而把整份外觀判為無效。
  相容 hook 之前刻意不還原等於 baseline 的 `CustomDraw: ''` 與 `CustomDrawSPS: null`，所以每個 DrawingBoard 每次載入都被判無效；
  玩家重送「已修正」的外觀、伺服器回傳、再次判無效，形成迴圈。迴圈中角色外觀物件不斷被重建，
  編輯 session（需要 `Appearance.includes(session.item)`）因此失效，工具列才會沒有效果。
- **修復**：`sanitizeFreeDrawProperties` 現在會保留（或補上）`CustomDraw: ''` 與 `CustomDrawSPS: null` 這兩個 baseline 值，
  不合法的非空內容仍照舊丟棄並回報為無效。
- 新增回歸測試：重演 `ItemPropertiesValidate` ＋ `NoArch.Init`，確認有／無繪圖、內嵌／SPS 的板子都不會被判為已修改，且重複載入結果穩定。

## 新增：取色器「恢復預設」按鈕

取色器左側工具列（複製／貼上／滴管）下方新增一顆復原圖示（↺，與左側面板位移／縮放等重設鈕相同）。按下後把目前編輯的顏色與透明度還原成遊戲自己的預設，
不必再脫掉重穿衣服。

- **遊戲染色畫面（取代 BC 取色器時）**：直接觸發遊戲原生的 reset（`ItemColorRevert("default")` 加 `ColorPickerReload`），
  顏色會回到資產的 `DefaultColor`，通常是字面上的 `Default`，行為與原版面板的重設鈕完全一致。結果再從遊戲的輸入欄讀回來，面板顯示同步。
- **AEE 部件取色（圖層面板）**：新增 `resetLayerColor`，把該部件（或「全部」）的顏色寫回 `Asset.DefaultColor` 對應色槽。
- 還原後面板的色碼處顯示 `Default`，且不會把滑桿的 hex 值又寫回去蓋掉 `Default`；再動任何滑桿才會重新套用顏色。
- 新增語系鍵 `color-picker-tool-reset-title`，12 個語系皆已補齊。
- `setLayerColor` 與 `resetLayerColor` 共用同一段寫入迴圈（`applyLayerColors`），寫入行為不變。

## 新增「服裝搬遷（插件資產替換為遊戲資產）」

側邊工具列新增 MOVE 圖示按鈕（BCX 匯入按鈕下方），開啟整頁式面板，版型與「BCX 匯入」一致。
把角色穿著的 Echo 服裝替換成 BC 原版同款，顏色與參數一併帶過去。

### 介面
- **左側**：「目前」與「替換後」兩張人物縮圖，勾選時即時更新（預覽純由資料推算，取消不會動到角色）。
- **右側**：只列出角色穿著、且對照表有 BC 原版的 Echo 服裝（僅服裝，無分類篩選列），可全選。沒有對應的 Echo 服裝只在清單底部提示，不會被更動。
- **右上角返回按鈕**：位於標題列最右側，與「取消」相同，圖示沿用衣櫃的返回按鈕（LogOut）。
- **部件對部件**：每件服裝可摺疊展開，細項直接列出各部件（例如襯衫的衣服／鈕扣／領子）與其他參數（擴充類型、屬性、鎖、自製資訊），
  不另設「部件」分組標題。勾選一個部件就一併套用它的**顏色**與**圖層調整**（位置、縮放、旋轉、透明度、繪製優先度）。
- **替換前後名稱**：部件顯示「Echo 圖層名稱 ➤ BC 圖層名稱」（例如 袖子 ➤ 繡花），兩邊相同時只顯示一次。兩邊都使用與 AEE 部件清單相同的名稱：
  BC 原版名稱來自 `LayerNames.csv`／`ColorGroups.csv`；Echo 的名稱不在這些檔案裡，而是 Echo 在 BC 開啟顏色畫面（`ItemColorLoad`）時直接寫入
  BC 建立的兩個文字快取，因此本頁優先讀取 BC 顏色畫面的快取，並在畫面關閉後保留該快取的參照（顏色畫面開啟過一次即可）。
  尚未開啟過顏色畫面時只能解析 BC 名稱，此時 Echo 端若只剩圖層代號（A1／A2）就不顯示，只顯示 BC 名稱，不會出現代號。
- 展開按鈕不再顯示懸停文字。
- 標題改為「服裝搬遷(插件資產替換為遊戲資產)」。

### 警告與預設
- **有差異的項目預設不勾選，並顯示「差異過大，建議手動搬遷」**：BC 有調整過的項目（17 件）、色槽數不同、擴充類型結構不同、
  部件圖層數不同。仍可手動勾選；圖層數不同的部件即使勾選也只會套用顏色，不會亂猜位置。
- 其他警告：穿在 Echo 專屬複製群組而需移到原版群組、目標部位已被占用（預設不勾選）、BC 多一個鎖色槽、心形鎖保護、此版遊戲缺少該 BC 資產。
- 兩件服裝搬到同一個 BC 部位時，勾一件會自動取消另一件。

### 修正：文字出現 `{{total}}` 等佔位符
AEE 的 i18n 插值格式是單大括號 `{name}`，先前誤寫成 `{{name}}`，導致畫面顯示原始佔位符。已全部改為 `{name}`。

### 語系
TW、CN、EN、JA、KO、DE、FR、ES、RU、UA、VI、AR 全數補齊（`check:i18n` 12 個語系皆 0 缺漏）。

### 共用程式的小幅調整
- `copyAppearanceToGroup` 新增可選的圖層對應函式；「同群組但不同資產」不再被視為原樣貼上。既有呼叫行為不變。
- `LOCK_PROPERTY_KEYS` 改為匯出。

### 資料來源
`echo_to_bc_mapping.json`（BC R134，130 項）已轉成 `src/core/echoBcMap.ts`。BC 或 ext 日後變動時需重新產生。

### 測試
- 新增 `scripts/test-echo-migration.mjs`：對照表、部件對圖層、逐部件開關（顏色與圖層一起）、差異預設不勾、預覽不改動角色、
  所有語系的訊息鍵與 `{變數}` 檢查。
- 以 BC R134 的 `Female3DCG.js` 核對：130 項中 125 項的色槽順序與圖層名稱與對照表一致（其餘 3 項無逐槽對照、2 項為束縛道具）。
- `tsc -b`、`npm run build`、`npm run lint`（0 errors）、`node scripts/run-tests.mjs`（全數通過）、`check:i18n`、`check:bc` 皆通過。
- **尚未在實際載入 BC + ECHO 的遊戲內驗證。**
