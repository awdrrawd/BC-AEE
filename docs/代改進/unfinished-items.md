# AEE 未完成事項

[文件索引](../README.md) · [互動架構圖](https://awdrrawd.github.io/BC-AEE/docs/architecture/index.html)

架構層級的改善另見[架構檢查與調整順序](./architecture-review.md)。

## 雲端衣櫃與繪圖可靠性（dev 功能訴求）

本輪已實作單槽索引、100→984 容量、等待保存、SPS metadata 隔離、帳號範圍認證、繪圖 session 與內容 hash 圖片；正式行為見 [SPS 衣櫃](../說明/sps-wardrobe.md) 與 [SPS 自由繪圖](../說明/sps-free-draw.md)。

仍需完成遊戲內驗收、伺服器條件提交或等效的跨裝置衝突機制、舊記錄的安全清理。SPS cursor 分頁契約已核對並補上測試。請測試不同 AEE 版本共存、網路中斷及其他模組在繪圖預覽期間保存角色的情境。需求來源見 [dev 功能訴求與移植計畫](./dev-review.md)。

本文件只記錄尚未完成或尚未找到可靠解法的功能。已完成的架構與實作不保留試錯紀錄，改寫到對應的正式文件。

## 1. 面板收納動畫統一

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

## 2. 舊 CustomDraw 批次遷移

- 已提供目前選取衣櫃的手動批次遷移：先下載備份，所有圖片上傳成功後才替換引用。其他衣櫃與目前穿戴人物不自動掃描；仍待真實遊戲驗收。
- 來源：[SPS 自由繪圖](../說明/sps-free-draw.md)。

## 3. 圖片與雲端記錄資源管理

- SPS 繪圖來源改用最多 96 筆的 Data URL LRU，避免撤銷仍被 BC 引用的 Blob URL；本地匯入仍正常撤銷短期 URL。
- 尚需實機量測 BC／遮罩等其他快取的總記憶體。雲端舊圖片與衣櫃記錄保留；已加入唯讀衣櫃封存、未引用紀錄報告，以及透過既有匯入預覽還原的路徑，尚不執行刪除。跨裝置競爭與服務端一致性限制仍待解決。
- 來源：[SPS 自由繪圖](../說明/sps-free-draw.md)、[SPS 衣櫃](../說明/sps-wardrobe.md)。

## 4. 全域 AccountUpdate 容量保護

- 自由繪圖現有預警不能涵蓋其他模組或道具造成的完整 payload 超限。
- 待在共用人物保存／AccountUpdate 層檢查實際傳輸資料，並回報來源與大小；文件記錄約 180K，實作前應重新核對遊戲限制。
- 來源：[SPS 自由繪圖](../說明/sps-free-draw.md)。

## 5. 靜默 catch 與錯誤隱藏

2026-12-08 檢查 `src/`（約 163 個 catch、28 個 `.catch(`）。第一批低風險修正已完成：新增 `src/core/reportError.ts` 的 `reportOnce(label, error)`，
把「無記錄」的吞錯改成吞錯加記錄（完整 error 物件、每個呼叫點最多 3 則不同訊息，不洗版），涵蓋 BC 畫布重繪、`mask-system` 的 `/* ignore */`、
`AppearanceRun`／`ItemColorFireExit`／`AppearancePreviewCleanup`／`DrawArousalMeter` 的 hook 包裝，以及 `readText`／`readJson`。行為不變，只增加可見性。

以下項目會改變行為或需要實機驗證，尚未處理：

1. **`readJson` 損毀資料備份**：JSON 損毀或形狀不符時目前只警告並回傳預設值，下次寫入仍會覆蓋原資料。需決定是否先把原字串另存一份備份（要定 key 命名與清理時機）。
2. **`alphaCache` 不快取失敗**（`appearancePickerController.ts`，`catch { result = null }` 之後仍 `alphaCache.set`）：暫時性失敗會被永久快取成「沒有邊界」。直接不快取會讓永久失敗（tainted canvas）每次都重算，需區分 `SecurityError` 與暫時性錯誤再決定。
3. **`wardrobeMigration.ts` `originalLayerPositions` 的 `catch { return result; }`**：遷移流程把失敗當成正常結束。應改為標成 `conflict` 或中止該槽，需補遷移測試。
4. **格式嗅探只攔預期錯誤**：`importExportController.ts`（貼上剪貼簿）、`wardrobeFile.ts`、`appearanceBundle.ts` 的 catch 會把任何例外當成「格式不符」。應只攔 `SyntaxError`，其餘記錄或重拋。
5. **靜默回傳預設值的 catch**：`clothSourceFilterController.ts`、`layeringHideController.ts`、`hooks/wardrobeHooks.ts`、`core/propertySanitize.ts`、`core/bc.ts`（約 102、401 行）、`i18n/flags-engine.js` 等，逐一確認「失敗」與「沒有資料」是否需要區分。
6. **仍保留的有理由空 catch**：約 25 處有明確理由的註解（指標捕捉已釋放、context 已遺失、畫面切換中等）尚未逐項驗證，`uiController.ts` 約 625／637／658 行的 `AppearanceMenuBuild` 亦同。
7. **ESLint 規則**：待 5、6 處理完後，啟用 `no-empty` 的 `allowEmptyCatch: false`，並禁止無綁定的 `catch {`，之後空 catch 必須用 `reportOnce` 或寫明理由。現在啟用會讓約 25 處既有空 catch 全部失敗。
8. **Hook 吞錯的語意**：`AppearanceRun`、`ItemColorFireExit` 吞掉 `next(args)` 的例外後回傳 `undefined`，可能是 BC 或其他 mod 的錯誤，也可能讓 BC 狀態只做一半。需實機確認哪些情境真的會丟例外，再決定縮小範圍或改成明確的降級處理。

## 持續追蹤與驗證狀態

本清單於 2026-09-02 依 DOCS 彙整，未重新以程式與實機逐項驗證。上游文字變形與 LSCG 面板穩定性移至[相容性追蹤](../持續追蹤/upstream-compatibility.md)；頭髮／五官白名單退場與遊戲內驗收另見[白名單追蹤](../持續追蹤/transform-whitelist.md)。

## 已完成實作說明索引

- 服裝／道具拾取、詳細標籤、懸停閃爍與外框：[外觀拾取與懸停](../說明/appearance-picking-and-hover.md)

## ESLint 10／React Hooks 7 規則遷移

使用 `reactHooks.configs.flat['recommended-latest']`，避免誤用 legacy plugins 陣列設定。新版啟用的 `use-memo`、`refs`、`immutability`、`set-state-in-effect` 暫設為 warning；Hooks 呼叫順序與依賴檢查保持既有設定。此次檢查有 41 則 Compiler 規則警告，尚未解決，需逐項調整並驗證拖曳、面板切換、衣櫃與外部資料同步後，才恢復為 error。不可用批次移動到 effect 或延遲 setState 的方式僅消除警告。
