# 下一輪工作：移除舊版相容之後

[文件索引](../README.md) · 前置：[R132 相容性調整](../說明/r132-compatibility.md)「移除舊版相容」一節

整理日期：2026-12-11。BC 基準為 R134（`bc-stubs` 134.0.0）；R132／R133 的執行期相容分支已在「移除 R132／R133 舊版相容」PR 刪除。以下是該 PR **刻意沒做**或**做完後才看得到**的項目，依優先順序排列。

## 1. 以 R134 重新產生 `scripts/fixtures/r132-item-runtime.js`（最優先）

### 為什麼要做

這個夾具是 R132 的原函式摘錄，`scripts/test-r132-compatibility.mjs` 在 VM 內執行它來驗證自由繪圖的存檔、壓縮、還原。R134 的對應邏輯已經改版，**夾具驗證的是一個已不存在的執行環境**，通過不代表 R134 正常。

2026-12-11 以 R134 鏡像逐函式比對（忽略空白）：

| 夾具內函式 | 與 R134 相比 |
| --- | --- |
| `ItemPropertiesCompress` | 不同（R134 改走 `PropertyData[propName].compress`、`ItemPropertiesGetBundleProperties`） |
| `ItemPropertiesDecompress` | 不同 |
| `ExtendedItemInit` | 不同（R134 先跑 `ItemPropertiesValidate()`，再跑 NOARCH `Init()`，並多一個 `log` 參數） |
| `ExtendedItemCreateCallback`／`ExtendedItemCreateCallbacks` | 不同 |
| `ServerBundledItemFromAppearanceItem`／`ServerBundledItemToAppearanceItem` | 不同 |
| `ExtendedItemParseScriptHooks` | 相同 |
| `NoArch`、`ExtendedItemGatherOptions`、`ExtendedItemInitPropertyIgnore` | 仍存在，內容尚未逐項比對 |

R134 新增的 `ItemPropertiesValidate` 正是「自由繪圖無限重送」那個 bug 的來源；夾具裡沒有它，所以 R132 版測試抓不到這類問題。`scripts/test-r134-property-compat.mjs` 只重演了 `ItemPropertiesValidate` ＋ `NoArch.Init` 這一段，沒有涵蓋完整的壓縮／解壓縮往返。

### 要做的事

1. 新增 `scripts/fixtures/bc-item-runtime.js`，從 R134 原始碼摘錄上表的函式，並補入 `ItemPropertiesValidate`、`PropertyData`（只需 AEE 用到的欄位條目）與其依賴。沿用現有格式：檔首記錄來源提交，每個來源區段附 SHA256，程式碼不得修改（只可刪 lint 指令）。
2. 把 `test-r132-compatibility.mjs` 改名為 `test-free-draw-property-roundtrip.mjs`，讀新夾具。原有的覆蓋項目都要保留：內嵌圖片、SPS 引用、預設值省略、清空圖片、舊完整屬性存檔、外觀大小估算、跨兩個獨立 VM 的還原、資產重載、顏色入口、選取分類重建。
3. 新增 R134 才有的案例：每個 DrawingBoard 經過 `ItemPropertiesValidate` 後不會被判為已修改；一份外觀經 `ValidationSanitizeProperties` 重複載入結果穩定；`LayerOverrides`、`wceOverrideHide` 在驗證後被還原。
4. 刪除 `r132-item-runtime.js`。
5. 讓夾具可重新產生：寫一支 `scripts/gen-bc-fixture.mjs`，從 `--bc-dir` 抽出函式並寫入 SHA256。之後 BC 升版時只要重跑並看 diff，不必人工摘錄。可併入 `check-bc-compat.mjs` 的每週比對：夾具雜湊與 BC 現況不符時，在同一則 `bc-compat` issue 提示。

### 驗收

- 在夾具中刻意移除 `sanitizeFreeDrawProperties` 保留 `CustomDraw: ''` 的那段，新測試必須失敗（確認它抓得到 R134 的無限重送 bug）。
- `npm test`、`npm run check:docs`、`node scripts/check-bc-compat.mjs --bc-dir <R134>` 全部通過。

## 2. 把名稱與文件中的版本標籤整理乾淨

- `test-r132-appearance.mjs`、`test-r132-layer-migration.mjs` 測的是 R134 仍在運作的功能（顏色入口、未命名圖層、衣櫃遷移），檔名與 `console.log` 的 R132／R133 字樣改成功能名稱。
- `docs/說明/r132-compatibility.md` 現在同時是 R132／R133／R134 的歷史記錄，與「舊資料遷移（R132）」的使用說明混在一起。建議拆成：衣櫃舊資料遷移的使用說明（保留，使用者仍會用）、以及 BC 版本適配的歷史記錄（只增不改）。
- 衣櫃設定中的「舊資料遷移（R132）」標籤是使用者看得到的，確認是否改成不綁版本的名稱（需同步 12 個語系與 `check:i18n`）。

## 3. 這次沒動、但值得下一輪決定的項目

| 項目 | 位置 | 說明 |
| --- | --- | --- |
| AEE 自己的舊資料遷移 | `core/storage.ts`、`core/wardrobeStorage.ts`（`migrateLegacyExtensionWardrobe`、`readLegacyLocalWardrobe`、`CUSTOM_BG_KEY`）、`core/spsWardrobe.ts`（`isSpsLegacyKey`） | 不是 BC 版本相容，是 AEE 早期版本的資料。是否移除取決於還有多少使用者停在舊版；需要使用者／發佈數據決定，不是技術問題。 |
| 讀取舊 `LayerOverrides` 位移 | `core/bc.ts` `getAssetBaseXY` 附近、`hooks/renderHooks.ts`、`util/copyAppearance.ts` | 渲染舊 R131 前存檔的 `DrawingLeft/Top` 所需，屬於舊服裝熱修，依需求保留。若衣櫃遷移對話框已讓使用者搬完資料，可評估之後移除渲染端的讀取。 |
| `typeof X === 'function'` 守衛 | `uiController.ts`（`AppearanceMenuBuild`、`AppearancePreviewBuild`）、`appearancePickerController.ts`、`layerManagerController.ts` 等 | 這些函式在 R134 都存在。載入順序用的守衛不能刪；純為 R132 API 變動加的可以刪，但每處要看是否位於「BC 尚未載入完」的路徑，並同步更新以替身提供全域的測試。 |
| 傾斜／鏡射的 WebGL 原型補丁 | `hooks/renderHooks.ts` `installWebGlPrototypePatch` | 無替代掛點，必須保留。風險：影響整頁所有 WebGL2 呼叫、沒有還原機制。可補一個關閉功能時還原原型的路徑，並在 `drawArrays` 的鏡射重畫加錯誤保護。 |
| 背景 `drawImage` 補丁 | `controllers/backgroundController.ts` | 目前已只依 `DrawRoomBackground` 的 URL 判斷，且只在 Appearance／Crafting 畫面處理。若 BC 日後提供背景繪製掛點，可改用 ModSDK hook。 |
| `mask-system/index.ts` 輪詢安裝 | `attemptInstall` | 載入順序用；BC 改名函式時會以 5 秒間隔永遠重試。建議達到上限後回報一次明確的錯誤並停止。 |
| `appearanceBundle.ts` 的 TypeRecord 快照 | `bundleAppearance` | 註解寫「R132 壓縮會原地修改 TypeRecord」。R134 是否仍會修改未驗證；防禦性複製成本低，建議先保留，驗證後再改註解或刪除。 |

## 4. 遊戲內驗收（程式碼檢查無法取代）

本輪只有自動測試與型別檢查。移除相容分支後，以下需要在 R134 實機確認：

1. 自由繪圖遮罩：穿戴、位移、換房、重登，遮罩範圍正確（`masking.ts` 的快取寫入已改）。
2. 衣櫃預覽縮圖：反覆開關衣櫃，記憶體與 WebGL 材質數量不持續增加（`releaseNamedTextures` 已刪，R134 理論上不需要，實測確認）。
3. 外觀編輯與製作畫面的自訂背景（顏色、圖片、格線）仍會套用。
4. 傾斜／翻轉之外的圖層位移、縮放、旋轉寫入原生屬性並可在原生圖層面板看到。
5. 顏色畫面按「取消」後，AEE 改過的圖層位移被還原。
