# 架構檢查與調整順序

[文件索引](../README.md) · [互動架構圖](https://awdrrawd.github.io/BC-AEE/docs/architecture/index.html) · [架構指南](../說明/architecture.md)

檢查日期：2026-09-12；2026-12-10 重新核對下方行數、建置體積與已完成項目。範圍是目前工作樹的程式入口、模組依賴、生命週期、文件與建置流程；不包含遊戲伺服器或第三方模組的實機驗收。

## 結論

現有 hooks → controllers → core 與 React UI 的分工足以支援目前功能，建議逐步收斂責任，無須整個重寫或立刻改成全新的目錄架構。優先處理可驗證的資源生命週期與大型 controller，再考慮搬動檔案。下表保留檢查結果與調整方向，皆為尚未完成的改善建議；已完成的項目移到文末「已完成」。

| 順序 | 現況與證據 | 建議及完成條件 |
| --- | --- | --- |
| 1 | `components/mask-system/freeDraw/spsDrawing.ts` 已改用 96 筆 Data URL LRU，淘汰不撤銷其他渲染器仍使用的來源；短期匯入 URL 維持回收。 | 繼續實機量測 BC 與遮罩等下游快取；驗證換槽、跨房與超過 96 張後圖片正確，總記憶體不持續增加。 |
| 2 | `controllers/uiController.ts` 同時管理 Property 編輯、面板定位、懸停與試穿，已有 1097 行；`appearancePickerController.ts` 有 968 行，結合 capture、命中測試、外框與 UI 狀態。 | 依功能拆出 hover／try-on 與編輯命令，保留原公開 API 作轉接；幾何純函式繼續集中 `core/pickerTransform.ts`。以現有 hover、transform、item identity 回歸腳本確認行為。行數只是定位線索，不是單獨拆檔的理由。 |
| 3 | `features/mask/index.ts` 只有兩個轉匯出，真實功能與儲存仍在 `components/mask-system/`，hooks 也直接匯入其 access 模組。 | 先補足功能公開入口，減少外部對內部路徑的直接依賴，再逐步搬移非 UI 模組到 `features/mask/`；UI 留在 components，遷移一組就測一組。 |
| 4 | `hooks/index.ts` 集中初始化，但 `app.tsx` 沒有統一卸載流程；WebGL prototype 包裝保留至頁面結束，各 listener、timer、cache 的清理由功能自行管理。 | 如果需要熱重載或動態停用，讓安裝函式回傳可重複執行的 dispose，集中反向清理；還原 prototype 前確認仍是自己的 wrapper，避免覆蓋其他模組。首次安裝、重複安裝、停止後重啟均須驗證。 |
| 5 | 正式建置的 `app.js` 約 1.84 MiB（2026-12-10 實測 1835.8 KiB，gzip 668.4 KiB），超過現有 1000 kB 警告門檻；動態 bootstrap 仍載入單一大型 app chunk。 | 先量測載入時間與常用功能，再評估衣櫃、搜尋器或調色盤的延遲載入；保留遊戲 hooks 安裝順序，確認 userscript 跨來源載入正常，不以提高門檻代替改善。 |

## 不應誤判的地方

- `settings.ts` 對 `theme.ts` 的 `UiStyle` 是 `import type`；反向的 settings 值匯入不構成同等的執行期循環。不能僅因文字掃描出環就當成初始化錯誤。
- `core` 目前兼任共享狀態與 React 訂閱，不是純領域層；若日後要在非 React 環境重用，才將 subscription hook 與狀態本體分離。
- 部件搜尋器唯讀使用 BC 資產與圖片介面，可維持單一 UI 功能；新增 controller 應有可共享的流程或副作用責任。
- 白名單、LSCG 與 BC 上游限制仍在[持續追蹤](../持續追蹤/upstream-compatibility.md)，不能以本次靜態檢查宣稱已解決。

## 已完成

- 架構圖：修復 SVG 與節點座標系不一致造成的連線偏移；統一入口為 `docs/architecture/index.html`，保留舊路徑轉跳；補齊 Markdown 導覽、設定儲存文件索引、實際啟動順序、分層例外與 WebGL 生命週期說明（2026-09-12）。
- 驗證與 CI：統一 `npm test`，PR／main 的 lint、回歸腳本、文件連結、翻譯、架構圖瀏覽器測試與建置，並以檢查結果控制 Pages 部署。內容與目前數字見 [GitHub Actions 與手動設定](../說明/github-actions.md)；啟用 main 合併門檻仍是 GitHub 端的手動設定。
- 衣櫃／SPS 整理（2026-09-13）：移除三個無呼叫的匯出入口／常數、只寫不讀的繪圖 session 欄位及相關空操作；批次衣櫃快照共用同一身分檢查閉包；載入與封存統一 key 和索引驗證，遷移前後保留相同來源比對。沒有把仍需保留的舊繪圖格式讀取、兩層保存門檻或跨模組 session 身分檢查誤刪為死碼。這屬於該批模組範圍的整理，不代表全倉庫或 React Compiler 警告已清除（現況見[未完成事項](./unfinished-items.md)第 7 項）。
