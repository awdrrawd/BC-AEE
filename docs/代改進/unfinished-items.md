# AEE 未完成事項

[文件索引](../README.md) · [互動架構圖](https://awdrrawd.github.io/BC-AEE/docs/architecture/index.html)

架構層級的改善另見[架構檢查與調整順序](./architecture-review.md)。需求來源見 [dev 功能訴求與移植計畫](./dev-review.md)。

本文件只記錄尚未完成或尚未找到可靠解法的功能。已完成的架構與實作不保留試錯紀錄，改寫到對應的正式文件。

優先順序：第 1 項最優先，其餘依編號。每項的狀態以該項內標註的日期為準；2026-12-08 重新核對了第 1 項與第 7 項的現況（2026-12-10 補正第 1 項的 catch 計數與 `flags-engine.js`），其餘項目仍沿用 2026-09 的彙整，未重新以程式與實機逐項驗證。

## 1. 靜默 catch 與錯誤隱藏（最優先）

### 原則

`catch` 的目的是讓遊戲不因這個錯誤而崩潰，不是讓錯誤消失。AEE 的 bug（例如 `TypeError`）若與 BC 切換畫面時的暫時性失敗看起來一樣，出問題時主控台就什麼都沒有。處理方式依情境分三種，工具都在 `src/core/reportError.ts`：

1. **已知且無害的特定錯誤**（已被釋放的指標捕捉、tainted canvas、格式嗅探時的解析失敗）：用 `ignoreExpected(label, error, names)` 或 `ignoreParseError(label, error)`，只放行具名的錯誤，其餘照常回報。
2. **其他吞掉的錯誤**：用 `reportOnce(label, error)`。保留完整 error 與 stack，流程照舊繼續；同一呼叫點最多 3 則不同訊息，每幀執行的程式不會洗版。
3. **「失敗」與「沒有資料」意義不同**：不能回傳預設值後再把預設值寫回去。失敗時要保留原資料並回報。

空 catch（包含只有註解的）不再接受，由 ESLint `no-restricted-syntax` 擋下（含空的 `.catch(() => {})`）。理由寫進回報的 `label`，不要只寫註解。涵蓋範圍是 `src/**/*.{ts,tsx}`；`.js` 不受 ESLint 檢查。

### 2026-12-08 現況

`src/` 約有 193 個 catch（2026-12-10 以 `catch (`／`catch {`／`.catch(` 計）。TS／TSX 的空 catch 已清為 0。過廣的 `try`（包住大段 AEE 邏輯）優先處理，已改為回報或縮窄到具名錯誤的包括：

- `aeePresence` 聊天訊息處理：原本把整個 handler 的錯誤當成「第三方 payload 格式錯誤」吞掉，現在只有非 JSON 保持靜默。
- `AssetPartsSearchPanel` 影像邊界計算（13 行 try）、`characterCanvas` 的 `drawImage`、`uiController` 三處 `AppearanceMenuBuild`／`AppearancePreviewBuild`、`CharacterPreview` 重建畫布、`mask-system` 預載角色畫布。
- 指標捕捉（`input.ts`、`pointerDragController`、`dragScroll`）只放行 `InvalidStateError`／`NotFoundError`；縮圖匯出只放行 `SecurityError`。
- `layeringHideController`：WCE 設定存在但讀不出來時，原本回傳空預設值，之後寫回會覆蓋玩家與 WCE 共用的 `WCEOverrides`。現在保持原值、不同步、回報警告，當次覆寫仍然生效。
- `wardrobeMigration`：查詢圖層原點失敗時，該物品保持原樣、不列入清單並回報。原本會被當成「沒事」，若同時有鍵名更新會變成只改一半。刻意不標成 `conflict`，因為對話框預設把 conflict 當成「捨棄」，暫時性失敗會因此丟掉舊資料。
- `appearancePickerController.alphaData`：只有 `SecurityError` 快取為「沒有邊界」，其他失敗 2 秒後重試。
- 格式嗅探（`wardrobeFile`、`appearanceBundle`）只放行解析錯誤，其餘回報；流程不變。
- `readJson`：JSON 損毀或形狀不符時，先把原字串另存到 `liko-aee-corrupt:<key>`（只保留第一份、上限 20 萬字元、不自動刪除），再回傳預設值。這是新定的規則，仍可調整。
- 另有 `bc.ts`、`layerLabels`、`propertySanitize`、`clothSourceFilterController`、`wardrobeHooks`、`fontStore`、`backgroundController`、`wardrobeStorage`、`studioOauth`、`removeKey` 等補上回報。

回歸測試：`scripts/test-silent-catch.mjs`，以及 `test-r132-layer-migration.mjs` 內的遷移失敗案例。已用還原舊行為的方式確認這些測試會失敗。

### 尚未處理

1. **`i18n/flags-engine.js`**：AEE 自行維護（檔頭過去誤標為上游產生，已更正）。旗幟圖片載入失敗的三處空 `.catch(() => {})`（最後一處在語言下拉選單，2026-12-10 補上）已改為每種原因只警告一次；`get`／`status` 對不支援國家的 `catch` 屬於預期情況，保留。此檔不受 ESLint 檢查，要擋空 catch 需另外納入規則範圍。
2. **保留的少數有理由 catch**：`storage.ts` 的 `area()`（存取 `localStorage` 屬性本身會丟錯）、`hiddenArousalHook` 與 `appearanceHooks` 約 450 行（讀取未宣告的 BC 全域）、`bcImageCompat.nowMs`、`library.ts` 的 `peekLibraryPage`（預期的帳號切換錯誤）。尚未實機逐項驗證。
3. **Hook 吞錯的語意**：`AppearanceRun`、`ItemColorFireExit` 吞掉 `next(args)` 的例外後回傳 `undefined`，可能是 BC 或其他 mod 的錯誤，也可能讓 BC 狀態只做一半。需實機確認哪些情境真的會丟例外，再決定縮小範圍或改成明確的降級處理。
4. **`readJson` 備份的清理時機**：目前不自動刪除，需決定是否在設定頁提供檢視／清除。儲存原則已記錄於[設定與資料儲存原則](../說明/settings-storage.md)。
5. **無綁定 `catch {`**：目前仍有數十處，多為上述有理由的情況。ESLint 尚無內建規則可只禁止它而不誤傷；待 2 處理完再評估。

## 2. 雲端衣櫃與繪圖可靠性（dev 功能訴求）

本輪已實作單槽索引、100→984 容量、等待保存、SPS metadata 隔離、帳號範圍認證、繪圖 session 與內容 hash 圖片；正式行為見 [SPS 衣櫃](../說明/sps-wardrobe.md) 與 [SPS 自由繪圖](../說明/sps-free-draw.md)。

仍需完成遊戲內驗收、伺服器條件提交或等效的跨裝置衝突機制、舊記錄的安全清理。SPS cursor 分頁契約已核對並補上測試。請測試不同 AEE 版本共存、網路中斷及其他模組在繪圖預覽期間保存角色的情境。需求來源見 [dev 功能訴求與移植計畫](./dev-review.md)。

## 3. 面板收納動畫統一

### 目前狀態

- 圖層管理器具有可辨識的向右滑出與淡出效果。
- 側邊工具列、控制面板與設定頁雖已共用部分 CSS transition／keyframe，實機觀察仍與修改前相近，沒有達到一致的滑入、滑出與淡化效果。
- 部分面板在 `open` 變成 `false` 後會立即從 React tree 卸載。這類面板即使套用 exit class，也沒有機會播放離場動畫。
- 控制面板在整齊模式下長期保持掛載，只替換內頁內容；它和真正開啟／關閉的浮動面板不是同一種生命週期。

### 下次處理方法

不要再個別增加 CSS class。先建立統一的動畫元件或 hook，至少支援三種情境：

1. `docked`：由畫布邊緣滑入／滑出並淡化，例如側邊控制面板、圖層管理器。
2. `floating`：原位淡入／淡出，例如位移、旋轉、透明度、背景與姿勢面板。
3. `page`：同一容器內保留新舊頁面並進行切換，例如一般控制頁、圖層頁與設定頁。

共用處理必須負責 presence：關閉時保留舊內容直到 exit animation 結束，再卸載 DOM。不能只切換 className。建議擴充 `src/components/view-controls/useAnimatedPresence.ts`，或建立 `AnimatedPanelPresence` 與 `AnimatedPanelPage` 元件，統一 duration、easing、進出方向、opacity、`pointer-events`、快速反覆開關與 `prefers-reduced-motion`。

### 驗證清單

- 一般模式開啟／關閉設定頁。
- 編輯模式在一般控制、圖層、透明度與設定頁間切換。
- 整齊模式與自由模式的所有浮動工具。
- 視圖控制、背景子選單、背景設定、位移與姿勢面板。
- 調色盤展開／收納。
- 圖層管理器開啟／關閉。
- 快速連點開關時不閃跳、不留下透明但可點擊的 DOM。

## 4. 舊 CustomDraw 批次遷移

- 已提供目前選取衣櫃的手動批次遷移：先下載備份，所有圖片上傳成功後才替換引用。其他衣櫃與目前穿戴人物不自動掃描；仍待真實遊戲驗收。
- 來源：[SPS 自由繪圖](../說明/sps-free-draw.md)。

## 5. 圖片與雲端記錄資源管理

- SPS 繪圖來源改用最多 96 筆的 Data URL LRU，避免撤銷仍被 BC 引用的 Blob URL；本地匯入仍正常撤銷短期 URL。
- 尚需實機量測 BC／遮罩等其他快取的總記憶體。雲端舊圖片與衣櫃記錄保留；已加入唯讀衣櫃封存、未引用紀錄報告，以及透過既有匯入預覽還原的路徑，尚不執行刪除。跨裝置競爭與服務端一致性限制仍待解決。
- 來源：[SPS 自由繪圖](../說明/sps-free-draw.md)、[SPS 衣櫃](../說明/sps-wardrobe.md)。

## 6. 全域 AccountUpdate 容量保護

- 自由繪圖現有預警不能涵蓋其他模組或道具造成的完整 payload 超限。
- 待在共用人物保存／AccountUpdate 層檢查實際傳輸資料，並回報來源與大小；文件記錄約 180K，實作前應重新核對遊戲限制。
- 來源：[SPS 自由繪圖](../說明/sps-free-draw.md)。

## 7. ESLint 10／React Hooks 7 規則遷移

使用 `reactHooks.configs.flat['recommended-latest']`，避免誤用 legacy plugins 陣列設定。新版啟用的 `use-memo`、`refs`、`immutability`、`set-state-in-effect` 暫設為 warning；Hooks 呼叫順序與依賴檢查保持既有設定。此次檢查有 41 則 Compiler 規則警告，尚未解決，需逐項調整並驗證拖曳、面板切換、衣櫃與外部資料同步後，才恢復為 error。不可用批次移動到 effect 或延遲 setState 的方式僅消除警告。

## 持續追蹤與驗證狀態

第 2 至 6 項於 2026-09-02 依 DOCS 彙整，未重新以程式與實機逐項驗證；第 1 項與第 7 項已於 2026-12-08 核對，2026-12-10 補正。上游文字變形與 LSCG 面板穩定性移至[相容性追蹤](../持續追蹤/upstream-compatibility.md)；頭髮／五官白名單退場與遊戲內驗收另見[白名單追蹤](../持續追蹤/transform-whitelist.md)。

## 已完成實作說明索引

- 服裝／道具拾取、詳細標籤、懸停閃爍與外框：[外觀拾取與懸停](../說明/appearance-picking-and-hover.md)
