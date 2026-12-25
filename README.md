<h1 align="center">🐈‍⬛ Liko-AEE — Appearance Editing Extension</h1>
<h3 align="center">外觀編輯拓展</h3>

<div align="center">

![Version](https://img.shields.io/badge/version-0.9.4-purple.svg)
![License](https://img.shields.io/badge/License-Custom%20(Copyleft)-purple.svg)
![BondageClub](https://img.shields.io/badge/BondageClub-Compatible-pink.svg)

</div>

**中文** | [English](./README.en.md)

一個 BondageClub UserScript 插件，為更衣室提供現代化的外觀編輯介面與獨立的專屬衣櫃系統。  

---

## ✨ 主要功能

**🎨 外觀編輯**

逐圖層或整件衣服調整位移、旋轉、縮放、繪製優先度，可直接在畫布上拖曳操作；另附進階調色盤（HSV、色彩和諧、滴管取色、已存色票）。  

**👗 專屬衣櫃**

獨立於遊戲原生存檔的服裝管理介面，支援線上／本地／SPS 三種儲存來源，並提供搜尋、標籤、最愛，以及 BCX 相容的匯出／匯入。  

**🖱 操作輔助**

懸停高亮、懸停試穿、服裝複製／貼上、部件搜尋器，以及獨立的檢視控制面板（人物位移縮放、背景、姿勢快選）等，加快換裝與比對流程。部件搜尋器可依原始名稱、目前語言譯名、類型與部位尋找衣服或道具，並預覽其所有部件及出現部位。

**🧪 實驗性功能**

變形（傾斜等進階調整）、鏡射與鏡射複製、自由繪圖（含遮罩、單手套等預設工具）。這些效果皆由 AEE 本地渲染，只有同樣安裝 AEE 的人才看得到；其中僅自由繪圖可在設定中獨立開關，變形與鏡射目前沒有獨立開關。  

---

## 📦 安裝方式

### 透過插件管理器（推薦）

- **FUSAM**：安裝 [FUSAM](https://sidiousious.gitlab.io/bc-addon-loader/) 後，於 BC 設定頁的 **ADD-ON** 分頁找到 **Liko-AEE** 並啟用。
- **Liko PCM**：若已安裝 [Liko PCM](https://awdrrawd.github.io/liko-Plugin-Repository/)，可直接在插件列表啟用 AEE。
- **BC Mod Manager**：若已安裝 [BC Mod Manager](https://inkerbot.github.io/bc-mod-manager/)，可直接在插件列表啟用 AEE。

### 手動安裝

<details>
<summary>Tampermonkey / Violentmonkey</summary>

👉 **[Install Liko-AEE.user.js](https://raw.githubusercontent.com/awdrrawd/BC-AEE/main/loader.user.js)**

</details>

<details>
<summary>書籤安裝</summary>

```javascript
javascript:(function(){
  var s=document.createElement('script');
  s.src="https://github.com/awdrrawd/liko-Plugin-Repository/raw/refs/heads/main/Plugins/Liko-AEE.user.js?"+Date.now();
  s.type="text/javascript";
  s.crossOrigin="anonymous";
  document.head.appendChild(s);
})();
```

</details>

<details>
<summary>瀏覽器控制台</summary>

```javascript
import(`https://github.com/awdrrawd/liko-Plugin-Repository/raw/refs/heads/main/Plugins/Liko-AEE.user.js?v=${(Date.now()/10000).toFixed(0)}`);
```

</details>

---

## ⚠️ 注意事項

實驗性功能（變形、鏡射、自由繪圖）皆由 AEE 本地渲染，沒有安裝 AEE 的人看不到效果；可能與部分物品不完全相容。目前僅自由繪圖能在設定中停用，變形與鏡射沒有獨立開關。  

---

## 🙏 技術來源

懸停外框、畫布拾取與任意變形功能（alpha 遮罩、像素命中、重疊部件輪換、拖移／縮放／旋轉控制框等）參考並改寫自 **星漣 XinLian132243 / BCMod**：<https://github.com/XinLian132243/BCMod>

---

## 🧭 開發文件

- [AEE 架構與擴充指南](./docs/說明/architecture.md)
- [文件分類與未完成事項](./docs/README.md)
- [互動式功能分支圖](https://awdrrawd.github.io/BC-AEE/docs/architecture/index.html)

---

## 🛠 本地開發與測試

需要 Node.js 24（與 CI 相同）。

```bash
npm ci        # 依 package-lock.json 安裝相依套件
npm run dev   # 建置並持續監看，預覽伺服器在 http://localhost:5174
```

在 Tampermonkey / Violentmonkey 安裝 [loader.local.user.js](./loader.local.user.js)，停用正式版 loader，然後重新整理 BC。修改程式碼後，等建置完成再重新整理即可。Windows 在 `npm ci` 之後也可以直接執行 `run_dev.bat`。若 5174 已被占用，預覽伺服器會改用其他埠號，本地 loader 會讀不到，請先關閉占用的程式。

提交 PR 前執行與 CI 相同的檢查：

```bash
npm run lint
npm test
npm run check:docs
npm run check:i18n
npm run build

# 瀏覽器測試（遮罩像素、滾輪）（第一次需下載 Chromium）
npx playwright install chromium
npm run test:architecture
```

`npm run build` 會依 `package.json` 版本更新兩份 README 的版本徽章，有變動請一併提交。`npm run check:bc` 會連線檢查上游 BC 是否有相容性變動。

---

## 📄 授權

本專案採用自訂授權條款（借鑑 GPLv3 的著佐權精神，並附加商業使用之實質修改門檻），並非 MIT、也非官方 GPLv3，完整條文請見 [LICENSE](./LICENSE)。散布或修改本專案時，請保留授權聲明並標示原作者與協力者。  

Copyright © 2026 Likolisu · Contributors: InkerBot, Tao MUSE

---

🐾 Made with 🐾 by **Likolisu**
