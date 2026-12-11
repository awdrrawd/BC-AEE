# 下一輪工作：移除舊版相容之後

[文件索引](../README.md) · 前置：[R132 相容性調整](../說明/r132-compatibility.md)「移除舊版相容」一節

整理日期：2026-12-11。BC 基準為 R134（`bc-stubs` 134.0.0）；R132／R133 的執行期相容分支已在「移除 R132／R133 舊版相容」PR 刪除。以下是該 PR **刻意沒做**或**做完後才看得到**的項目，依優先順序排列。

## 1. 以 R134 重新產生屬性夾具（已完成）

已新增 `scripts/gen-bc-fixture.mjs` 與 `scripts/fixtures/bc-item-runtime.js`，並刪除 `r132-item-runtime.js`；測試改名為 `test-free-draw-property-roundtrip.mjs` 並加入 R134 案例；`check-bc-compat.mjs` 每週比對夾具雜湊。刻意移除 `sanitizeFreeDrawProperties` 的基準值保留段時，新測試會失敗。細節見 `CHANGES.md`。

後續：夾具中仍用替身的部分（`ValidationSanitizeProperties` 的其餘 sanitizer、資產登記表）若 BC 改動這些路徑，需補進產生器。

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
| `appearanceBundle.ts` 的 TypeRecord 快照 | `bundleAppearance` | 註解寫「R132 壓縮會原地修改 TypeRecord」。已驗證：R134 的 `ExtendedItemGatherOptions` 仍會就地刪除未知 `TypeRecord` 鍵，快照必須保留；註解可改為描述此現況。 |

## 4. 遊戲內驗收（程式碼檢查無法取代）

本輪只有自動測試與型別檢查。移除相容分支後，以下需要在 R134 實機確認：

1. 自由繪圖遮罩：穿戴、位移、換房、重登，遮罩範圍正確（`masking.ts` 的快取寫入已改）。
2. 衣櫃預覽縮圖：反覆開關衣櫃，記憶體與 WebGL 材質數量不持續增加（`releaseNamedTextures` 已刪，R134 理論上不需要，實測確認）。
3. 外觀編輯與製作畫面的自訂背景（顏色、圖片、格線）仍會套用。
4. 傾斜／翻轉之外的圖層位移、縮放、旋轉寫入原生屬性並可在原生圖層面板看到。
5. 顏色畫面按「取消」後，AEE 改過的圖層位移被還原。
