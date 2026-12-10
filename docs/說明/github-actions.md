# GitHub Actions 與手動設定

[文件索引](../README.md) · [互動架構圖](https://awdrrawd.github.io/BC-AEE/docs/architecture/index.html)

設定日期：2026-09-12；2026-12-10 依目前 main 重新核對（測試數量、驗證狀態、已過時的敘述）。工作流與 Dependabot 設定已在專案中，是否實際執行以 GitHub Actions 頁面為準。本文件沒有宣稱已變更遠端 Settings 或成功部署。

## 自動執行內容

唯一的 CI／部署入口是 [ci.yml](../../.github/workflows/ci.yml)，顯示名稱為 **AEE CI**，main push 只有這一套 Pages 部署。

| Job／服務 | 內容 | 失敗或警告的效果 |
| --- | --- | --- |
| `Code and docs` | `npm ci`、lint、所有 `scripts/test-*.mjs`、文件參照、翻譯報告 | lint／回歸／文件錯誤阻擋建置與部署；翻譯差異只警告，JSON 格式或值型別錯誤仍失敗。 |
| `Architecture browser` | Chromium 在 1280、1600、390 px 三種視窗執行 5 個測試（共 15 項）：架構圖 16 個功能的 SVG 端點、舊網址轉跳／搜尋／檔案連結／縮放，以及自由繪圖遮罩像素（R132 Map 與 R133 ImageCache 兩種圖片快取）與 range 滾輪行為 | 失敗阻擋建置與部署，保留截圖及 trace；HTML 報告保留 7 天。 |
| `Build` | 前兩個 job 通過後執行 TypeScript／Vite 建置、輸出 JS／CSS 原始及 gzip 體積、檢查 README 版本同步 | 失敗不部署。體積是該次提交的報告，目前不比較基準或設定阻擋門檻。 |
| `Deploy Pages` | 只部署同一次 main 工作流建置並上傳的 `dist/` artifact | 使用 `github-pages` environment；只有此 job 取得 `pages: write`、`id-token: write`。 |
| Dependabot | 每週六台北時間 08:03 檢查 npm 與 GitHub Actions | 建立更新 PR，不自動合併；npm minor／patch 分組，`bc-stubs` 與 major 更新獨立；新版本發布滿 7 天才提出（安全性更新不受影響）。 |
| BC compatibility | 每週一台北時間 09:07（可手動執行，可指定 BC 分支或標籤；步驟在 Bondage-College-Mirror 的共用 workflow）以[程式碼鏡像](https://github.com/awdrrawd/Bondage-College-Mirror/tree/bondageclub)比對 AEE 掛鉤的 BC 函式，見 [bc-compat.yml](../../.github/workflows/bc-compat.yml) | 與基準不同時建立或更新一則標籤為 `bc-compat` 的 issue；不阻擋 PR 與部署，只有檢查本身出錯才讓該工作流失敗。需要 `issues: write`，不需額外 Secrets；可用儲存庫變數 `BC_REPO_URL`、`BC_REF` 換來源。 |

`pull_request` 指向 main 時執行檢查與建置；main push 執行檢查、建置與部署。Actions 頁面的 **Run workflow** 可手動執行；選擇 main 會在通過後部署，其他分支只檢查與建置。新的 PR 提交取消同一 PR 的舊檢查，main 執行不主動中止進行中的部署。

瀏覽器測試直接開啟本機 HTML，不需要 BC 帳號、遊戲伺服器或另起網站。這些測試不取代遊戲內及第三方模組驗收。`npm run build` 的 postbuild 會把架構圖與舊路徑轉址放入 `dist/docs/`，隨既有 Pages artifact 發布。Markdown 與原始碼仍在 GitHub 檢視；發布版架構圖中的檔案連結會指向倉庫。

## 你需要在 GitHub 設定的部分

1. **確認工作流與 `dependabot.yml` 已合併到 main。** 排程（BC compatibility）與 Dependabot 只讀預設分支，只存在功能分支上的檔案不會啟用。`package.json`、`package-lock.json`、scripts、tests、Playwright 設定、docs、`.github` 下的 YAML 要一起提交；不要提交 `node_modules`、瀏覽器下載、測試報告或個人衣櫃匯出檔（`.gitignore` 已排除 `dist/`、報告目錄、根目錄的 `sample.json`／`test-*.json` 與 `.env*`）。
2. **Settings → Actions → General：確認允許 GitHub Actions 執行。** 若有 action 白名單，須允許本工作流使用的 GitHub 官方 `actions/*`。不用將預設 Workflow permissions 改成整個儲存庫可寫；工作流自行為部署 job 宣告所需權限。
3. **Settings → Pages → Build and deployment → Source：選擇 GitHub Actions。** 如果原本就是此模式，保持即可。設定後第一次 main 執行會使用既有 Pages 網址。[GitHub 官方設定說明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
4. **Settings → Environments → github-pages：確認部署規則允許 main。** 建議 Deployment branches and tags 限定 main。若想要完全自動部署，不設定 Required reviewers；若你保留此審核規則，每次部署就需要手動批准。工作流已指定 environment，尚未存在時 GitHub 可以建立，但分支保護設定仍須你確認。
5. **建議啟用 main 合併門檻：Settings → Rules → Rulesets → New branch ruleset。** 將狀態設為 Active、目標設為 main，啟用 Require a pull request before merging 及 Require status checks to pass，加入 **Code and docs**、**Architecture browser**、**Build** 三個檢查。先讓工作流成功執行一次，再從 GitHub 列表選取實際的檢查名稱；不要把只在 main 執行的 Deploy Pages 加成 PR 必要檢查。建議要求分支與 main 保持最新。不需要強制指定其他人批准，單人維護也能使用。[Rulesets 官方說明](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)

沒有設定第 5 項時，CI 仍會執行且失敗不部署，但 GitHub 不一定阻止你合併失敗的 PR。Rulesets 是否可用依儲存庫可見性與方案而異，可依 GitHub 顯示的選項設定。

**不需要新增 PAT、npm token、BC 帳號或任何自訂 Secrets。** GitHub 提供工作流 token 與部署所需 OIDC。Dependabot 的版本更新由 [dependabot.yml](../../.github/dependabot.yml) 啟用；若另外想收到已知漏洞通知／修復 PR，可在 Settings 的 security 功能頁啟用 Dependabot alerts／security updates，這與每週版本更新是分開的設定。

## 本機執行與維護

建議 Node.js 24，CI 固定使用同一個 major。首次安裝與完整檢查：

```sh
npm ci
npm run lint
npm test
npm run check:docs
npm run check:i18n
npx playwright install chromium
npm run test:architecture
npm run build
npm run report:size
```

`npm test` 會自動收集 `scripts/test-*.mjs`，目前共 47 個（含 CI 檢查器測試 `test-ci-checks.mjs` 與語系佔位符測試 `test-i18n-placeholders.mjs`）；新增符合命名的腳本不需要修改 YAML。每個腳本在獨立 Node 程序執行，失敗或逾時會使整體失敗。

文件檢查涵蓋根 README、docs 下的 Markdown／HTML 靜態本地檔案或目錄參照，以及架構圖的來源檔案與功能 ID；大小寫也必須正確。它不連外查遠端網址、不解析 Markdown 章節錨點，也不是完整 Markdown 語法解析器。改變架構圖 `features` 資料格式時，須同步維護檢查器。

翻譯以執行期預設語言 EN 為參照，比對所有 locale（包含目前未開放選取的 AR）的缺少／多餘 key、空字串及 `{variable}` 參數；不判定翻譯語意或品質。AEE 的 i18next 使用單大括號插值（`src/i18n/i18n.ts`），`{{variable}}` 不會被替換而直接顯示在畫面上，檢查器與 `test-i18n-placeholders.mjs` 都會把它視為錯誤。要在本機嚴格攔截差異，可執行 `npm run check:i18n -- --strict`。

若本機 Chromium 下載暫時不可用，但已有 Edge，可在 PowerShell 使用：

```powershell
$env:PLAYWRIGHT_CHANNEL = 'msedge'
npm run test:architecture
Remove-Item Env:PLAYWRIGHT_CHANNEL
```

這只影響本機選擇；GitHub Linux runner 仍安裝 Playwright Chromium。失敗時從 Actions 執行頁下載 `architecture-report`，解壓後執行 `npx playwright show-report <playwright-report 目錄>`。[Playwright CI 文件](https://playwright.dev/docs/ci-intro)

BC compatibility 的用法與基準更新見[上游與模組相容性追蹤](../持續追蹤/upstream-compatibility.md)。GitHub 會在公開倉庫 60 天沒有活動後停用排程工作流，停用時到 Actions 頁手動重新啟用即可。

調整 `package.json` 版本後執行 `npm run sync-version` 並提交 README；Build 會檢查版本同步，避免 CI 產生未提交的版本修正。工作流不會自行 commit、push 或合併更新 PR；`dist/` 不納入版本控制（見 `.gitignore`），Pages 使用當次建置產物。

## 驗證狀態

2026-12-10 在 Linux 沙箱（Node.js 22.23.5；CI 使用 Node 24）依目前 main 加上本次文件／檢查器修正實測：

- `npm ci`、`npm run lint`（0 errors、41 個既有 React Compiler 警告）、`npm test`（47/47）、`npm run check:docs`（235 個本地參照、16 個架構功能）、`npm run check:i18n -- --strict`（12 個語系 key、插值參數與空值檢查均無差異）、`npm run build` 皆通過；`app.js` 為 1835.7 KiB（gzip 668.3 KiB），仍超過 1000 kB 的 chunk 警告門檻。
- `test:architecture` 15 項（5 個測試 × 3 種視窗）在 Chromium 全數通過。沙箱無法下載專案鎖定版本的 Playwright 瀏覽器，改用預裝的 Chromium 執行；官方 Chromium 在 GitHub Actions 的結果仍以實際執行為準。
- `npm audit --omit=dev` 為 0；開發依賴剩 4 項 high，皆來自型別專用的 `bc-stubs` 依賴鏈（見[上游與模組相容性追蹤](../持續追蹤/upstream-compatibility.md)）。
- YAML 已解析驗證；GitHub 託管 runner、Pages environment 和遠端權限尚未實際執行驗證。
